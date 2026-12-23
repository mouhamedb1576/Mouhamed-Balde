import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  Building2,
  Camera,
  Check,
  Film,
  ImagePlus,
  Link2,
  Loader2,
  Music2,
  Pencil,
  Play,
  PlusCircle,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Type,
  Video,
  X,
} from 'lucide-react';
import {
  STORY_BG_STYLES,
  STORY_MUSIC_TAGS,
  type Room,
  type StoryBgStyle,
  type StoryType,
} from '../types';
import { compressImageFile } from '../utils/media';
import { analyzeTextForSenegalPhoneNumbers } from '../utils/phoneDetector';
import { moderateMediaAgainstSenegalPhones } from '../utils/phoneModerationClient';
import { clampToMaxDigits, MAX_ALLOWED_DIGITS } from '../utils/textGuard';
import { formatFcfa } from '../utils/whatsapp';
import {
  buildYouTubeEmbedUrl,
  extractYouTubeVideoId,
  getYouTubeThumbnailUrl,
  type YouTubeTrackSuggestion,
} from '../utils/youtube';
import { PhotoEditorModal } from './PhotoEditorModal';

interface StoryCreatorModalProps {
  open: boolean;
  user: User | null;
  myRooms: Room[];
  allRooms: Room[];
  onClose: () => void;
  onPublishStory: (payload: {
    storyType: StoryType;
    caption: string;
    bgStyle: StoryBgStyle;
    mediaUrl: string;
    mediaDurationSec: number;
    musicLabel: string;
    youtubeVideoId: string;
    youtubeTitle: string;
    roomId: string;
    roomTitle: string;
  }) => Promise<void>;
  onRequireAuth: () => void;
}

const MAX_STORY_IMAGE_DATA_URL_CHARS = 215000;
const MAX_STORY_VIDEO_FILE_BYTES = 520 * 1024;
const MAX_STORY_VIDEO_DATA_URL_CHARS = 740000;

const QUICK_TEXT_PROMPTS = [
  'Chambre disponible dès aujourd’hui à Kolda !',
  'Visite guidée possible cet après-midi.',
  'Nouveau studio propre & calme disponible.',
  'Bon plan loyer mensuel à saisir !',
];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Impossible de lire le fichier vidéo.'));
      }
    };
    reader.onerror = () => reject(new Error('Erreur de lecture du fichier vidéo.'));
    reader.readAsDataURL(file);
  });
}

function probeVideoDurationSec(src: string): Promise<number> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    const done = (sec: number) => {
      video.src = '';
      resolve(sec);
    };
    video.onloadedmetadata = () => {
      const d = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      done(Math.max(0, Math.min(30, d)));
    };
    video.onerror = () => done(0);
    video.src = src;
  });
}

export function StoryCreatorModal({
  open,
  user,
  myRooms,
  allRooms,
  onClose,
  onPublishStory,
  onRequireAuth,
}: StoryCreatorModalProps) {
  const [storyType, setStoryType] = useState<StoryType>('photo');
  const [caption, setCaption] = useState('');
  const [bgStyle, setBgStyle] = useState<StoryBgStyle>('emerald');
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [rawPhotoSource, setRawPhotoSource] = useState<File | string | null>(null);
  const [showPhotoEditor, setShowPhotoEditor] = useState(false);

  const [videoDataUrl, setVideoDataUrl] = useState('');
  const [videoHttpsInput, setVideoHttpsInput] = useState('');
  const [videoDurationSec, setVideoDurationSec] = useState(0);

  const [musicLabel, setMusicLabel] = useState('Visite guidée · Kolda');
  const [youtubeQuery, setYoutubeQuery] = useState('');
  const [youtubeLinkInput, setYoutubeLinkInput] = useState('');
  const [youtubeVideoId, setYoutubeVideoId] = useState('');
  const [youtubeTitle, setYoutubeTitle] = useState('');
  const [youtubeSearchResults, setYoutubeSearchResults] = useState<YouTubeTrackSuggestion[]>([]);
  const [searchingYoutube, setSearchingYoutube] = useState(false);
  const [youtubeNotice, setYoutubeNotice] = useState<string | null>(null);
  const [previewYoutubeAudio, setPreviewYoutubeAudio] = useState(false);

  const [selectedRoomId, setSelectedRoomId] = useState('');

  const [processingMedia, setProcessingMedia] = useState(false);
  const [analyzingMedia, setAnalyzingMedia] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [publishedBatchCount, setPublishedBatchCount] = useState(0);
  const [publishedBannerMsg, setPublishedBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [detectedSources, setDetectedSources] = useState<{
    photo: boolean;
    video: boolean;
    text: boolean;
  }>({ photo: false, video: false, text: false });

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const cameraPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const cameraVideoInputRef = useRef<HTMLInputElement | null>(null);
  const preScanSeqRef = useRef(0);
  const verifiedMediaSignatureRef = useRef<string>('');
  const keepOpenAfterSubmitRef = useRef(false);

  const selectableRooms = useMemo(() => {
    const seen = new Set<string>();
    const combined: Room[] = [];
    for (const r of [...myRooms, ...allRooms]) {
      if (!r.id || seen.has(r.id)) continue;
      seen.add(r.id);
      combined.push(r);
    }
    return combined.slice(0, 40);
  }, [myRooms, allRooms]);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setPublishedBatchCount(0);
    setPublishedBannerMsg(null);
    setPreviewYoutubeAudio(false);
    setYoutubeNotice(null);
    setDetectedSources({ photo: false, video: false, text: false });
    verifiedMediaSignatureRef.current = '';
    keepOpenAfterSubmitRef.current = false;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleBack = (e: Event) => {
      if (showPhotoEditor) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('lk-back-press', handleBack);
    return () => window.removeEventListener('lk-back-press', handleBack);
  }, [open, showPhotoEditor, onClose]);

  if (!open) return null;

  const selectedRoom = selectableRooms.find((r) => r.id === selectedRoomId) ?? null;
  const activeVideoUrl = videoDataUrl || videoHttpsInput.trim();
  const currentBg = STORY_BG_STYLES[bgStyle];

  const runBackgroundMediaPreScan = async (opts: {
    photos?: string[];
    videoUrl?: string;
  }) => {
    if (!user) return;
    const seq = ++preScanSeqRef.current;
    const sig = `${opts.photos?.[0] || ''}|${opts.videoUrl || ''}`;
    verifiedMediaSignatureRef.current = '';
    setAnalyzingMedia(true);
    try {
      const report = await moderateMediaAgainstSenegalPhones({
        user,
        photos: opts.photos,
        videoUrl: opts.videoUrl,
      });
      if (preScanSeqRef.current !== seq) return;
      if (!report.allowed) {
        verifiedMediaSignatureRef.current = '';
        setDetectedSources((prev) => ({
          photo: report.detectedInPhoto || prev.photo,
          video: report.detectedInVideo || prev.video,
          text: report.detectedInText || prev.text,
        }));
        setErrorMsg(report.messageFr);
      } else {
        verifiedMediaSignatureRef.current = sig;
        setDetectedSources((prev) => ({
          photo: opts.photos ? false : prev.photo,
          video: opts.videoUrl ? false : prev.video,
          text: prev.text,
        }));
      }
    } catch {
      verifiedMediaSignatureRef.current = '';
      // Final blocking verification still runs unconditionally in handleSubmit
    } finally {
      if (preScanSeqRef.current === seq) {
        setAnalyzingMedia(false);
      }
    }
  };

  const handlePhotoFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setProcessingMedia(true);
    try {
      const compressed = await compressImageFile(file, 1080, MAX_STORY_IMAGE_DATA_URL_CHARS);
      if (!compressed || compressed.length > 225000) {
        setErrorMsg('Cette image est trop volumineuse après compression. Essayez une autre photo.');
        return;
      }
      setRawPhotoSource(file);
      setPhotoDataUrl(compressed);
      setShowPhotoEditor(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de charger cette photo.');
    } finally {
      setProcessingMedia(false);
    }
  };

  const handleVideoFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    if (!file.type.startsWith('video/')) {
      setErrorMsg('Veuillez choisir un fichier vidéo valide (MP4, WebM, MOV).');
      return;
    }
    if (file.size > MAX_STORY_VIDEO_FILE_BYTES) {
      setErrorMsg(
        'Vidéo trop lourde (> 520 Ko). Enregistrez une courte séquence de 5 à 15 s ou collez un lien HTTPS ci-dessous.'
      );
      return;
    }
    setProcessingMedia(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      if (dataUrl.length > MAX_STORY_VIDEO_DATA_URL_CHARS) {
        setErrorMsg('Vidéo encodée trop volumineuse. Choisissez un clip plus court.');
        return;
      }
      const duration = await probeVideoDurationSec(dataUrl);
      if (duration > 30) {
        setErrorMsg('La story vidéo doit durer 30 secondes maximum.');
        return;
      }
      setVideoDataUrl(dataUrl);
      setVideoHttpsInput('');
      setVideoDurationSec(duration || 12);
      setDetectedSources((prev) => ({ ...prev, video: false }));
      void runBackgroundMediaPreScan({ videoUrl: dataUrl });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de lire cette vidéo.');
    } finally {
      setProcessingMedia(false);
    }
  };

  const handleCaptionInputChange = (rawValue: string) => {
    const rawCheck = analyzeTextForSenegalPhoneNumbers(rawValue);
    const clamped = clampToMaxDigits(rawValue, MAX_ALLOWED_DIGITS);
    const clampedCheck = analyzeTextForSenegalPhoneNumbers(clamped);
    setCaption(clamped);

    if (rawCheck.hasPhoneNumber || clampedCheck.hasPhoneNumber) {
      setDetectedSources((prev) => ({ ...prev, text: true }));
      setErrorMsg(
        'Le texte comporte un numéro de téléphone sénégalais (77, 78, 71, 75, 76 ou 70 à 9 chiffres). Retirez-le avant de continuer.'
      );
    } else if (detectedSources.text) {
      setDetectedSources((prev) => ({ ...prev, text: false }));
      if (!detectedSources.photo && !detectedSources.video) {
        setErrorMsg(null);
      }
    }
  };

  const sanitizeSongTitle = (rawTitle: string): string => {
    return clampToMaxDigits(rawTitle, MAX_ALLOWED_DIGITS)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 96);
  };

  const handleSelectYouTubeTrack = (track: YouTubeTrackSuggestion) => {
    const cleanTitle = sanitizeSongTitle(
      track.author && !track.title.toLowerCase().includes(track.author.toLowerCase())
        ? `${track.title} · ${track.author}`
        : track.title
    );
    setYoutubeVideoId(track.videoId);
    setYoutubeTitle(cleanTitle || 'Son YouTube');
    setYoutubeLinkInput(`https://youtu.be/${track.videoId}`);
    setYoutubeNotice(null);
    setPreviewYoutubeAudio(false);
  };

  const handleYouTubeLinkChange = async (rawValue: string) => {
    setYoutubeLinkInput(rawValue);
    setYoutubeNotice(null);
    const trimmed = rawValue.trim();
    if (!trimmed) {
      return;
    }
    const extracted = extractYouTubeVideoId(trimmed);
    if (!extracted) {
      if (trimmed.length >= 12) {
        setYoutubeNotice(
          'Lien YouTube non reconnu. Collez un lien youtu.be, youtube.com/watch?v=... ou music.youtube.com.'
        );
      }
      return;
    }

    setYoutubeVideoId(extracted);
    setPreviewYoutubeAudio(false);
    if (!youtubeTitle) {
      setYoutubeTitle('Musique YouTube');
    }
    try {
      const resp = await fetch(
        `/api/youtube/search?videoId=${encodeURIComponent(extracted)}`
      );
      if (resp.ok) {
        const data = (await resp.json()) as { track?: YouTubeTrackSuggestion | null };
        if (data.track?.title) {
          const formatted = sanitizeSongTitle(
            data.track.author
              ? `${data.track.title} · ${data.track.author}`
              : data.track.title
          );
          if (formatted) {
            setYoutubeTitle(formatted);
          }
        }
      }
    } catch {
      // Fallback keeps user-editable title
    }
  };

  const handleSearchYouTube = async () => {
    const q = youtubeQuery.trim();
    if (q.length < 2) {
      setYoutubeNotice('Entrez au moins 2 caractères pour rechercher une chanson sur YouTube.');
      return;
    }
    setSearchingYoutube(true);
    setYoutubeNotice(null);
    try {
      const resp = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}`);
      if (!resp.ok) {
        throw new Error('Recherche YouTube temporairement indisponible.');
      }
      const data = (await resp.json()) as {
        tracks?: YouTubeTrackSuggestion[];
        limited?: boolean;
      };
      const list = Array.isArray(data.tracks) ? data.tracks : [];
      setYoutubeSearchResults(list.slice(0, 6));
      if (list.length === 0) {
        setYoutubeNotice(
          'Aucun résultat direct trouvé. Vous pouvez copier-coller directement le lien YouTube du morceau ci-dessous.'
        );
      }
    } catch {
      setYoutubeNotice(
        'Recherche directe indisponible ici — collez simplement un lien YouTube ou YouTube Music ci-dessous.'
      );
    } finally {
      setSearchingYoutube(false);
    }
  };

  const handleClearYouTube = () => {
    setYoutubeVideoId('');
    setYoutubeTitle('');
    setYoutubeLinkInput('');
    setPreviewYoutubeAudio(false);
    setYoutubeNotice(null);
  };

  const handleYouTubeTitleChange = (rawTitle: string) => {
    const rawCheck = analyzeTextForSenegalPhoneNumbers(rawTitle);
    const clamped = clampToMaxDigits(rawTitle, MAX_ALLOWED_DIGITS).slice(0, 96);
    setYoutubeTitle(clamped);
    if (rawCheck.hasPhoneNumber || analyzeTextForSenegalPhoneNumbers(clamped).hasPhoneNumber) {
      setDetectedSources((prev) => ({ ...prev, text: true }));
      setErrorMsg(
        'Le titre du son contient un numéro sénégalais. Retirez-le avant de publier.'
      );
    }
  };

  const resetDraftForNextStory = () => {
    setCaption('');
    setPhotoDataUrl('');
    setRawPhotoSource(null);
    setVideoDataUrl('');
    setVideoHttpsInput('');
    setVideoDurationSec(0);
    setSelectedRoomId('');
    setYoutubeVideoId('');
    setYoutubeTitle('');
    setYoutubeLinkInput('');
    setYoutubeSearchResults([]);
    setYoutubeQuery('');
    setPreviewYoutubeAudio(false);
    setYoutubeNotice(null);
    verifiedMediaSignatureRef.current = '';
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setErrorMsg(null);
    setPublishedBannerMsg(null);

    const rawTextCheck = analyzeTextForSenegalPhoneNumbers(caption);
    const safeCaption = clampToMaxDigits(caption, MAX_ALLOWED_DIGITS).trim().slice(0, 220);
    const safeYoutubeTitle = youtubeVideoId
      ? sanitizeSongTitle(youtubeTitle || 'Musique YouTube')
      : '';

    if (
      rawTextCheck.hasPhoneNumber ||
      analyzeTextForSenegalPhoneNumbers(safeCaption).hasPhoneNumber ||
      analyzeTextForSenegalPhoneNumbers(youtubeTitle).hasPhoneNumber
    ) {
      setDetectedSources({ photo: false, video: false, text: true });
      setErrorMsg(
        'Le texte ou le titre musical comporte un numéro de téléphone sénégalais (77, 78, 71, 75, 76 ou 70 à 9 chiffres). Retirez-le avant de confirmer.'
      );
      return;
    }

    if (storyType === 'photo') {
      if (!photoDataUrl) {
        setErrorMsg('Ajoutez une photo ou prenez un cliché avant de publier votre story.');
        return;
      }
    } else if (storyType === 'video') {
      if (!activeVideoUrl) {
        setErrorMsg('Ajoutez une courte vidéo ou collez un lien HTTPS valide.');
        return;
      }
      if (!videoDataUrl && !/^https:\/\/[^\s]+$/.test(activeVideoUrl)) {
        setErrorMsg('Le lien vidéo doit commencer par https:// sans espace.');
        return;
      }
      if (!videoDataUrl && activeVideoUrl.length > 500) {
        setErrorMsg('Le lien vidéo HTTPS est trop long (max 500 caractères).');
        return;
      }
    } else if (storyType === 'text') {
      if (!safeCaption) {
        setErrorMsg('Écrivez votre message pour publier cette story texte.');
        return;
      }
    }

    setAnalyzingMedia(true);
    setSubmitting(true);
    const shouldKeepOpen = keepOpenAfterSubmitRef.current;
    keepOpenAfterSubmitRef.current = false;
    try {
      const currentMediaSig =
        storyType === 'photo'
          ? `${photoDataUrl}|`
          : storyType === 'video'
            ? `|${activeVideoUrl}`
            : '|';
      const canReuseCleanMediaScan =
        storyType !== 'text' &&
        !safeCaption &&
        !safeYoutubeTitle &&
        Boolean(verifiedMediaSignatureRef.current) &&
        verifiedMediaSignatureRef.current === currentMediaSig;

      const moderation = canReuseCleanMediaScan
        ? {
            allowed: true,
            detectedInPhoto: false,
            detectedInVideo: false,
            detectedInText: false,
            messageFr: '',
          }
        : await moderateMediaAgainstSenegalPhones({
            user,
            caption: [safeCaption, safeYoutubeTitle].filter(Boolean).join(' · '),
            photos:
              storyType === 'photo' &&
              photoDataUrl &&
              verifiedMediaSignatureRef.current !== currentMediaSig
                ? [photoDataUrl]
                : [],
            videoUrl:
              storyType === 'video' && verifiedMediaSignatureRef.current !== currentMediaSig
                ? activeVideoUrl
                : undefined,
          });

      if (!moderation.allowed) {
        verifiedMediaSignatureRef.current = '';
        setDetectedSources({
          photo: moderation.detectedInPhoto,
          video: moderation.detectedInVideo,
          text: moderation.detectedInText,
        });
        setErrorMsg(moderation.messageFr);
        return;
      }

      setDetectedSources({ photo: false, video: false, text: false });
      setAnalyzingMedia(false);

      await onPublishStory({
        storyType,
        caption: safeCaption,
        bgStyle,
        mediaUrl:
          storyType === 'photo' ? photoDataUrl : storyType === 'video' ? activeVideoUrl : '',
        mediaDurationSec: storyType === 'video' ? Math.max(0, Math.min(30, videoDurationSec || 15)) : 0,
        musicLabel: youtubeVideoId
          ? safeYoutubeTitle.slice(0, 60)
          : musicLabel === 'Aucune ambiance'
            ? ''
            : musicLabel,
        youtubeVideoId: youtubeVideoId.trim(),
        youtubeTitle: safeYoutubeTitle,
        roomId: selectedRoom?.id ?? '',
        roomTitle: selectedRoom
          ? clampToMaxDigits(selectedRoom.title, MAX_ALLOWED_DIGITS).trim().slice(0, 120)
          : '',
      });
      resetDraftForNextStory();
      if (shouldKeepOpen) {
        setPublishedBatchCount((c) => {
          const nextCount = c + 1;
          setPublishedBannerMsg(
            `Story n°${nextCount} publiée ! Vous pouvez en ajouter autant que vous voulez : elles seront toutes regroupées dans votre seul bloc story.`
          );
          return nextCount;
        });
      } else {
        onClose();
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Impossible de publier la story pour le moment.'
      );
    } finally {
      setAnalyzingMedia(false);
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-0 sm:p-4 bg-[#14171A]/75 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Créer une story"
      onClick={onClose}
    >
      <div
        className="bg-white w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-3xl sm:rounded-2xl border border-[#E4E7E5] shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-[#E4E7E5] flex items-center justify-between gap-3 bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#0F4C3A] via-[#15803D] to-[#D97706] text-white flex items-center justify-center shrink-0">
              <Film className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[#14171A] truncate">
                Nouvelle Story (24 h)
              </h2>
              <p className="text-[11px] text-[#525C58] truncate">
                Partagez un logement, une visite ou une info en format TikTok.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-[#525C58] hover:text-[#14171A] hover:bg-[#F1F3F2] transition-colors cursor-pointer shrink-0"
            aria-label="Fermer la création de story"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            {/* Live 9:16 Vertical Preview Card */}
            <div className="md:col-span-5 flex justify-center">
              <div
                role={storyType !== 'text' ? 'button' : undefined}
                tabIndex={storyType !== 'text' ? 0 : undefined}
                aria-label={
                  storyType === 'photo'
                    ? 'Appuyez pour choisir une photo depuis votre dossier'
                    : storyType === 'video'
                      ? 'Appuyez pour choisir une vidéo depuis votre dossier'
                      : undefined
                }
                onClick={() => {
                  if (processingMedia) return;
                  if (storyType === 'photo') {
                    photoInputRef.current?.click();
                  } else if (storyType === 'video') {
                    videoInputRef.current?.click();
                  }
                }}
                onKeyDown={(e) => {
                  if (storyType === 'text' || processingMedia) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (storyType === 'photo') {
                      photoInputRef.current?.click();
                    } else if (storyType === 'video') {
                      videoInputRef.current?.click();
                    }
                  }
                }}
                className={`relative w-full max-w-[240px] aspect-[9/16] rounded-3xl overflow-hidden shadow-xl border border-[#14171A]/15 ${currentBg.gradientClass} flex flex-col justify-between ${
                  storyType !== 'text'
                    ? 'cursor-pointer hover:ring-2 hover:ring-[#0F4C3A]/60 active:scale-[0.99] transition-all'
                    : ''
                }`}
              >
                {/* Media Layer */}
                {storyType === 'photo' && photoDataUrl ? (
                  <img
                    src={photoDataUrl}
                    alt="Aperçu de la story"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                ) : storyType === 'video' && activeVideoUrl ? (
                  <video
                    src={activeVideoUrl}
                    className="absolute inset-0 w-full h-full object-cover"
                    autoPlay
                    muted
                    loop
                    playsInline
                  />
                ) : null}

                {/* Subtle Gradient Scrim */}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/70" />

                {/* Top Fake Progress & Music Tag */}
                <div className="relative z-10 p-3 space-y-2">
                  <div className="h-1 w-full rounded-full bg-white/35 overflow-hidden">
                    <div className="h-full w-2/3 bg-white rounded-full" />
                  </div>
                  {(youtubeVideoId || (musicLabel && musicLabel !== 'Aucune ambiance')) && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/50 backdrop-blur-sm text-white text-[10px] font-medium max-w-full">
                      <Music2 className="w-3 h-3 text-[#FDE68A] shrink-0 animate-pulse" aria-hidden="true" />
                      <span className="truncate">
                        {youtubeVideoId ? youtubeTitle || 'Son YouTube' : musicLabel}
                      </span>
                    </div>
                  )}
                </div>

                {/* Center Placeholder / Text Canvas */}
                <div className="relative z-10 px-4 text-center flex-1 flex items-center justify-center">
                  {storyType === 'text' ? (
                    <p className="font-display text-lg font-bold text-white leading-snug break-words drop-shadow">
                      {caption.trim() || 'Votre texte apparaîtra ici en grand format…'}
                    </p>
                  ) : (storyType === 'photo' && !photoDataUrl) ||
                    (storyType === 'video' && !activeVideoUrl) ? (
                    <div className="text-white/90 text-xs space-y-2 px-2">
                      {storyType === 'photo' ? (
                        <ImagePlus className="w-9 h-9 mx-auto text-[#FDE68A]" aria-hidden="true" />
                      ) : (
                        <Video className="w-9 h-9 mx-auto text-[#FDE68A]" aria-hidden="true" />
                      )}
                      <p className="font-semibold leading-snug">
                        {storyType === 'photo'
                          ? 'Appuyez ici pour choisir une photo dans vos dossiers'
                          : 'Appuyez ici pour choisir une vidéo dans vos dossiers'}
                      </p>
                    </div>
                  ) : null}
                </div>

                {/* Bottom Caption & Linked Room Preview */}
                <div className="relative z-10 p-3 space-y-2">
                  {storyType !== 'text' && caption.trim() && (
                    <p className="text-xs text-white font-medium leading-snug drop-shadow line-clamp-3">
                      {caption.trim()}
                    </p>
                  )}
                  {selectedRoom && (
                    <div className="px-2.5 py-1.5 rounded-xl bg-white/90 text-[#14171A] flex items-center gap-2 shadow">
                      <Building2 className="w-3.5 h-3.5 text-[#0F4C3A] shrink-0" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-bold truncate">{selectedRoom.title}</p>
                        <p className="text-[9px] text-[#0F4C3A] font-semibold tabular-nums">
                          {formatFcfa(selectedRoom.priceMonthFcfa)}/mois
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Creation Controls */}
            <div className="md:col-span-7 space-y-4">
              {/* Format Switcher Tabs */}
              <div>
                <span className="block text-[11px] font-semibold text-[#525C58] mb-1.5">
                  Format de story
                </span>
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#F1F3F2] rounded-xl" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={storyType === 'photo'}
                    onClick={() => {
                      setStoryType('photo');
                      setErrorMsg(null);
                    }}
                    className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      storyType === 'photo'
                        ? 'bg-white text-[#0F4C3A] shadow-sm'
                        : 'text-[#525C58] hover:text-[#14171A]'
                    }`}
                  >
                    <Camera className="w-4 h-4" aria-hidden="true" />
                    <span>Photo</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={storyType === 'video'}
                    onClick={() => {
                      setStoryType('video');
                      setErrorMsg(null);
                    }}
                    className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      storyType === 'video'
                        ? 'bg-white text-[#0F4C3A] shadow-sm'
                        : 'text-[#525C58] hover:text-[#14171A]'
                    }`}
                  >
                    <Video className="w-4 h-4" aria-hidden="true" />
                    <span>Vidéo</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={storyType === 'text'}
                    onClick={() => {
                      setStoryType('text');
                      setErrorMsg(null);
                    }}
                    className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      storyType === 'text'
                        ? 'bg-white text-[#0F4C3A] shadow-sm'
                        : 'text-[#525C58] hover:text-[#14171A]'
                    }`}
                  >
                    <Type className="w-4 h-4" aria-hidden="true" />
                    <span>Texte</span>
                  </button>
                </div>
              </div>

              {/* Format-Specific Media Pickers */}
              {storyType === 'photo' && (
                <div className="space-y-2.5">
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      void handlePhotoFileSelected(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={cameraPhotoInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      void handlePhotoFileSelected(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={processingMedia}
                      onClick={() => photoInputRef.current?.click()}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#0F4C3A]/35 bg-[#0F4C3A]/[0.06] hover:bg-[#0F4C3A]/[0.12] text-[#0F4C3A] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <ImagePlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Galerie photo</span>
                    </button>
                    <button
                      type="button"
                      disabled={processingMedia}
                      onClick={() => cameraPhotoInputRef.current?.click()}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#E4E7E5] bg-[#F7F8F7] hover:bg-[#EEF2F0] text-[#14171A] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <Camera className="w-4 h-4 text-[#0F4C3A] shrink-0" aria-hidden="true" />
                      <span>Appareil photo</span>
                    </button>
                  </div>
                  {photoDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!rawPhotoSource) setRawPhotoSource(photoDataUrl);
                        setShowPhotoEditor(true);
                      }}
                      className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#E4E7E5] bg-white hover:bg-[#F7F8F7] text-[#14171A] text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5 text-[#0F4C3A]" aria-hidden="true" />
                      <span>Retoucher, recadrer, dessiner ou ajouter du texte</span>
                    </button>
                  )}
                </div>
              )}

              {storyType === 'video' && (
                <div className="space-y-2.5">
                  <input
                    ref={videoInputRef}
                    type="file"
                    accept="video/*"
                    className="hidden"
                    onChange={(e) => {
                      void handleVideoFileSelected(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={cameraVideoInputRef}
                    type="file"
                    accept="video/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      void handleVideoFileSelected(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={processingMedia}
                      onClick={() => videoInputRef.current?.click()}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#0F4C3A]/35 bg-[#0F4C3A]/[0.06] hover:bg-[#0F4C3A]/[0.12] text-[#0F4C3A] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <Video className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Choisir vidéo</span>
                    </button>
                    <button
                      type="button"
                      disabled={processingMedia}
                      onClick={() => cameraVideoInputRef.current?.click()}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#E4E7E5] bg-[#F7F8F7] hover:bg-[#EEF2F0] text-[#14171A] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <Camera className="w-4 h-4 text-[#0F4C3A] shrink-0" aria-hidden="true" />
                      <span>Filmer (court)</span>
                    </button>
                  </div>
                  <div>
                    <label
                      htmlFor="story-video-https"
                      className="block text-[11px] font-medium text-[#525C58] mb-1"
                    >
                      Ou collez un lien vidéo HTTPS direct (facultatif)
                    </label>
                    <input
                      id="story-video-https"
                      type="url"
                      value={videoHttpsInput}
                      onChange={(e) => {
                        setVideoHttpsInput(e.target.value);
                        if (e.target.value.trim()) setVideoDataUrl('');
                      }}
                      placeholder="https://.../ma-visite-kolda.mp4"
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#E4E7E5] text-xs text-[#14171A] focus:outline-none focus:border-[#0F4C3A]"
                    />
                  </div>
                  {videoDataUrl && (
                    <div className="flex items-center justify-between text-[11px] text-[#0F4C3A] bg-[#0F4C3A]/[0.06] px-3 py-2 rounded-xl">
                      <span>Vidéo chargée ({videoDurationSec || 12} s)</span>
                      <button
                        type="button"
                        onClick={() => {
                          setVideoDataUrl('');
                          setVideoDurationSec(0);
                        }}
                        className="font-semibold underline cursor-pointer"
                      >
                        Retirer
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Gradient Style Selector (shown for Text mode or Photo/Video backdrop) */}
              <div>
                <span className="block text-[11px] font-semibold text-[#525C58] mb-1.5">
                  Couleur d’arrière-plan
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {(Object.keys(STORY_BG_STYLES) as StoryBgStyle[]).map((key) => {
                    const preset = STORY_BG_STYLES[key];
                    const active = bgStyle === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setBgStyle(key)}
                        title={preset.label}
                        className={`min-w-[40px] min-h-[40px] px-2.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                          active
                            ? 'border-[#14171A] ring-2 ring-[#0F4C3A]/30 bg-[#F7F8F7] text-[#14171A]'
                            : 'border-[#E4E7E5] bg-white text-[#525C58] hover:border-[#0F4C3A]'
                        }`}
                      >
                        <span
                          className="w-4 h-4 rounded-full shrink-0 border border-white shadow-sm"
                          style={{ backgroundColor: preset.swatchHex }}
                        />
                        <span className="hidden sm:inline">{preset.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Caption / Main Text */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="story-caption-input"
                    className="text-[11px] font-semibold text-[#525C58]"
                  >
                    {storyType === 'text' ? 'Texte de la story *' : 'Légende (facultative)'}
                  </label>
                  <span className="text-[10px] text-[#525C58] tabular-nums">
                    {caption.length}/220
                  </span>
                </div>
                <textarea
                  id="story-caption-input"
                  rows={storyType === 'text' ? 3 : 2}
                  maxLength={220}
                  value={caption}
                  onChange={(e) => handleCaptionInputChange(e.target.value)}
                  placeholder={
                    storyType === 'text'
                      ? 'Ex : Belle chambre ventilée dispo à Doumassou !'
                      : 'Ajoutez un commentaire rapide (sans numéro de téléphone)…'
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-[#E4E7E5] text-xs sm:text-sm text-[#14171A] focus:outline-none focus:border-[#0F4C3A] resize-none"
                />
                {storyType === 'text' && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {QUICK_TEXT_PROMPTS.map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => handleCaptionInputChange(sample)}
                        className="px-2.5 py-1 rounded-lg bg-[#F7F8F7] hover:bg-[#EEF2F0] border border-[#E4E7E5] text-[10.5px] text-[#14171A] cursor-pointer text-left"
                      >
                        <Sparkles className="w-3 h-3 inline mr-1 text-[#0F4C3A]" aria-hidden="true" />
                        {sample}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* YouTube Song Picker */}
              <div className="rounded-2xl border border-[#E4E7E5] bg-[#F7F8F7]/80 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Music2 className="w-4 h-4 text-[#DC2626]" aria-hidden="true" />
                    <span className="text-xs font-bold text-[#14171A]">
                      Ajouter une chanson depuis YouTube (facultatif)
                    </span>
                  </div>
                  {youtubeVideoId && (
                    <button
                      type="button"
                      onClick={handleClearYouTube}
                      className="text-[11px] font-semibold text-[#8C3B2B] hover:underline cursor-pointer"
                    >
                      Retirer le son
                    </button>
                  )}
                </div>

                {/* Search YouTube tracks */}
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Search
                      className="w-3.5 h-3.5 text-[#525C58] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={youtubeQuery}
                      onChange={(e) => setYoutubeQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSearchYouTube();
                        }
                      }}
                      placeholder="Rechercher un titre ou artiste sur YouTube…"
                      className="w-full min-h-[40px] pl-8 pr-3 py-1.5 rounded-xl border border-[#E4E7E5] bg-white text-xs text-[#14171A] focus:outline-none focus:border-[#0F4C3A]"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={searchingYoutube}
                    onClick={() => void handleSearchYouTube()}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#14171A] hover:bg-[#0F4C3A] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 shrink-0"
                  >
                    {searchingYoutube ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Search className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>Chercher</span>
                  </button>
                </div>

                {/* Search Results List */}
                {youtubeSearchResults.length > 0 && (
                  <div className="max-h-44 overflow-y-auto space-y-1.5 pr-0.5">
                    {youtubeSearchResults.map((track) => {
                      const isSelected = youtubeVideoId === track.videoId;
                      return (
                        <button
                          key={track.videoId}
                          type="button"
                          onClick={() => handleSelectYouTubeTrack(track)}
                          className={`w-full flex items-center gap-2.5 p-2 rounded-xl border text-left transition-colors cursor-pointer ${
                            isSelected
                              ? 'border-[#0F4C3A] bg-[#0F4C3A]/[0.08]'
                              : 'border-[#E4E7E5] bg-white hover:bg-[#EEF2F0]'
                          }`}
                        >
                          <img
                            src={track.thumbnailUrl}
                            alt={track.title}
                            referrerPolicy="no-referrer"
                            className="w-12 h-9 rounded-lg object-cover shrink-0 bg-[#E4E7E5]"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[11.5px] font-semibold text-[#14171A] truncate">
                              {track.title}
                            </p>
                            <p className="text-[10.5px] text-[#525C58] truncate">
                              {track.author}
                              {track.durationText ? ` · ${track.durationText}` : ''}
                            </p>
                          </div>
                          <span
                            className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold shrink-0 ${
                              isSelected
                                ? 'bg-[#0F4C3A] text-white'
                                : 'bg-[#F1F3F2] text-[#14171A]'
                            }`}
                          >
                            {isSelected ? 'Choisi' : 'Choisir'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Paste Direct YouTube / YouTube Music Link */}
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Link2
                      className="w-3.5 h-3.5 text-[#525C58] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="url"
                      value={youtubeLinkInput}
                      onChange={(e) => void handleYouTubeLinkChange(e.target.value)}
                      placeholder="Ou coller un lien YouTube / YouTube Music (youtu.be/...)"
                      className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border border-[#E4E7E5] bg-white text-xs text-[#14171A] focus:outline-none focus:border-[#0F4C3A]"
                    />
                  </div>
                </div>

                {youtubeNotice && (
                  <p className="text-[11px] text-[#8C3B2B] leading-snug">{youtubeNotice}</p>
                )}

                {/* Selected YouTube Song Preview + Editable Display Title */}
                {youtubeVideoId && (
                  <div className="p-2.5 rounded-xl bg-white border border-[#0F4C3A]/30 space-y-2">
                    <div className="flex items-center gap-2.5">
                      <img
                        src={getYouTubeThumbnailUrl(youtubeVideoId)}
                        alt={youtubeTitle || 'Son YouTube'}
                        referrerPolicy="no-referrer"
                        className="w-12 h-9 rounded-lg object-cover shrink-0 bg-[#14171A]"
                      />
                      <div className="min-w-0 flex-1">
                        <label
                          htmlFor="story-youtube-title"
                          className="block text-[10px] font-semibold text-[#525C58] mb-0.5"
                        >
                          Titre affiché sur la story
                        </label>
                        <input
                          id="story-youtube-title"
                          type="text"
                          maxLength={96}
                          value={youtubeTitle}
                          onChange={(e) => handleYouTubeTitleChange(e.target.value)}
                          placeholder="Nom du morceau…"
                          className="w-full px-2 py-1 rounded-lg border border-[#E4E7E5] text-xs font-medium text-[#14171A] focus:outline-none focus:border-[#0F4C3A]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setPreviewYoutubeAudio((p) => !p)}
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#0F4C3A]/10 hover:bg-[#0F4C3A]/20 text-[#0F4C3A] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        {previewYoutubeAudio ? (
                          <>
                            <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                            <span>Écouter</span>
                          </>
                        )}
                      </button>
                    </div>
                    {previewYoutubeAudio && (
                      <div className="rounded-lg overflow-hidden border border-[#E4E7E5] bg-black h-[72px]">
                        <iframe
                          title="Aperçu musique YouTube"
                          src={buildYouTubeEmbedUrl(youtubeVideoId, {
                            autoplay: true,
                            muted: false,
                            controls: true,
                          })}
                          allow="autoplay; encrypted-media; picture-in-picture"
                          className="w-full h-full border-0"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Ambiance / Music Tag + Linked Listing */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="story-music-select"
                    className="block text-[11px] font-semibold text-[#525C58] mb-1"
                  >
                    Ambiance / Étiquette son
                  </label>
                  <select
                    id="story-music-select"
                    value={musicLabel}
                    onChange={(e) => setMusicLabel(e.target.value)}
                    disabled={Boolean(youtubeVideoId)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#E4E7E5] bg-white text-xs text-[#14171A] focus:outline-none focus:border-[#0F4C3A] disabled:opacity-60"
                  >
                    {STORY_MUSIC_TAGS.map((tag) => (
                      <option key={tag} value={tag}>
                        {tag}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="story-room-select"
                    className="block text-[11px] font-semibold text-[#525C58] mb-1"
                  >
                    Associer une annonce (facultatif)
                  </label>
                  <select
                    id="story-room-select"
                    value={selectedRoomId}
                    onChange={(e) => setSelectedRoomId(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#E4E7E5] bg-white text-xs text-[#14171A] focus:outline-none focus:border-[#0F4C3A]"
                  >
                    <option value="">Aucune annonce associée</option>
                    {selectableRooms.map((room) => (
                      <option key={room.id} value={room.id}>
                        {room.title} · {formatFcfa(room.priceMonthFcfa)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Protection Notice */}
              <div className="px-3 py-2 rounded-xl bg-[#0F4C3A]/[0.05] border border-[#0F4C3A]/15 flex items-center gap-2 text-[11px] text-[#14171A]">
                <ShieldCheck className="w-4 h-4 text-[#0F4C3A] shrink-0" aria-hidden="true" />
                <span>
                  {analyzingMedia
                    ? 'Analyse approfondie en cours (détection de numéros cachés dans la photo, vidéo et le texte)…'
                    : 'Contrôle automatique avant publication : aucun numéro sénégalais (77, 78, 71, 75, 76, 70) autorisé dans la photo, vidéo ou texte.'}
                </span>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="px-3.5 py-3 rounded-xl bg-[#8C3B2B]/10 border border-[#8C3B2B]/30 text-xs font-medium text-[#8C3B2B] space-y-1.5"
                >
                  {(detectedSources.photo || detectedSources.video || detectedSources.text) && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="font-bold">Numéro détecté :</span>
                      {detectedSources.photo && (
                        <span className="px-2 py-0.5 rounded-md bg-[#8C3B2B] text-white text-[10.5px] font-semibold">
                          Dans la photo
                        </span>
                      )}
                      {detectedSources.video && (
                        <span className="px-2 py-0.5 rounded-md bg-[#8C3B2B] text-white text-[10.5px] font-semibold">
                          Dans la vidéo
                        </span>
                      )}
                      {detectedSources.text && (
                        <span className="px-2 py-0.5 rounded-md bg-[#8C3B2B] text-white text-[10.5px] font-semibold">
                          Dans le texte
                        </span>
                      )}
                    </div>
                  )}
                  <p className="leading-snug">{errorMsg}</p>
                </div>
              )}

              {publishedBannerMsg && (
                <div className="px-3.5 py-2.5 rounded-xl bg-[#15803D]/10 border border-[#15803D]/30 text-xs font-medium text-[#0F4C3A] flex items-center gap-2">
                  <Check className="w-4 h-4 shrink-0 text-[#15803D]" aria-hidden="true" />
                  <span>{publishedBannerMsg}</span>
                </div>
              )}

              <div className="pt-2 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#E4E7E5] text-xs font-semibold text-[#525C58] hover:text-[#14171A] hover:bg-[#F7F8F7] transition-colors cursor-pointer"
                >
                  {publishedBatchCount > 0 ? 'Terminer' : 'Annuler'}
                </button>
                <button
                  type="submit"
                  disabled={submitting || processingMedia || analyzingMedia}
                  onClick={() => {
                    keepOpenAfterSubmitRef.current = true;
                  }}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0F4C3A] text-[#0F4C3A] hover:bg-[#0F4C3A]/[0.06] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  <PlusCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Publier &amp; ajouter une autre</span>
                </button>
                <button
                  type="submit"
                  disabled={submitting || processingMedia || analyzingMedia}
                  onClick={() => {
                    keepOpenAfterSubmitRef.current = false;
                  }}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 shadow-sm"
                >
                  {submitting || processingMedia || analyzingMedia ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>
                        {processingMedia
                          ? 'Préparation…'
                          : analyzingMedia
                            ? 'Analyse des fichiers…'
                            : 'Publication…'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" aria-hidden="true" />
                      <span>Publier la story (24 h)</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>

      {showPhotoEditor && rawPhotoSource && (
        <PhotoEditorModal
          source={rawPhotoSource}
          mode="listing"
          title="Personnaliser la photo de story"
          onConfirm={(editedDataUrl) => {
            setPhotoDataUrl(editedDataUrl);
            setShowPhotoEditor(false);
            setDetectedSources((prev) => ({ ...prev, photo: false }));
            void runBackgroundMediaPreScan({ photos: [editedDataUrl] });
          }}
          onCancel={() => {
            setShowPhotoEditor(false);
            if (photoDataUrl) {
              void runBackgroundMediaPreScan({ photos: [photoDataUrl] });
            }
          }}
        />
      )}
    </div>
  );
}
