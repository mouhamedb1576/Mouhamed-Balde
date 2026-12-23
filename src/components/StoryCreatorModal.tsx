import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  Building2,
  Camera,
  Check,
  Film,
  ImagePlus,
  Loader2,
  Music2,
  Palette,
  Pencil,
  PlusCircle,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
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
import { formatSecondsMmSs } from '../utils/youtube';
import { PhotoEditorModal } from './PhotoEditorModal';
import { StoryYouTubePicker, type StoryMusicValue } from './StoryYouTubePicker';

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
    youtubeStartSec: number;
    roomId: string;
    roomTitle: string;
  }) => Promise<void>;
  onRequireAuth: () => void;
}

const MAX_STORY_IMAGE_DATA_URL_CHARS = 215000;
const MAX_STORY_VIDEO_FILE_BYTES = 520 * 1024;
const MAX_STORY_VIDEO_DATA_URL_CHARS = 740000;

const QUICK_TEXT_PROMPTS = [
  'Chambre disponible à Kolda !',
  'Visite possible cet après-midi.',
  'Nouveau studio propre & calme.',
];

type OptionalDrawer = 'none' | 'music' | 'color' | 'room';

const EMPTY_MUSIC: StoryMusicValue = {
  videoId: '',
  title: '',
  linkInput: '',
  durationSec: 20,
  startSec: 0,
  trackDurationSec: 0,
};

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
  const [showVideoLinkInput, setShowVideoLinkInput] = useState(false);

  const [musicLabel, setMusicLabel] = useState('Visite guidée · Kolda');
  const [storyMusic, setStoryMusic] = useState<StoryMusicValue>(EMPTY_MUSIC);
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [activeDrawer, setActiveDrawer] = useState<OptionalDrawer>('none');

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
    setActiveDrawer('none');
    setShowVideoLinkInput(false);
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
        setErrorMsg('Image trop volumineuse après compression. Essayez une autre photo.');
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
        'Vidéo trop lourde (> 520 Ko). Prenez un court clip de 5 à 15 s ou utilisez un lien HTTPS.'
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
        'Le texte comporte un numéro sénégalais (77, 78, 71, 75, 76 ou 70). Retirez-le avant de publier.'
      );
    } else if (detectedSources.text) {
      setDetectedSources((prev) => ({ ...prev, text: false }));
      if (!detectedSources.photo && !detectedSources.video) {
        setErrorMsg(null);
      }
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
    setStoryMusic(EMPTY_MUSIC);
    setActiveDrawer('none');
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
    const safeYoutubeTitle = storyMusic.videoId
      ? clampToMaxDigits(storyMusic.title || 'Musique YouTube', MAX_ALLOWED_DIGITS)
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 96)
      : '';

    if (
      rawTextCheck.hasPhoneNumber ||
      analyzeTextForSenegalPhoneNumbers(safeCaption).hasPhoneNumber ||
      analyzeTextForSenegalPhoneNumbers(storyMusic.title).hasPhoneNumber
    ) {
      setDetectedSources({ photo: false, video: false, text: true });
      setErrorMsg(
        'Le texte ou le titre musical comporte un numéro sénégalais (77, 78, 71, 75, 76 ou 70). Retirez-le.'
      );
      return;
    }

    if (storyType === 'photo' && !photoDataUrl) {
      setErrorMsg('Appuyez sur l’aperçu pour choisir une photo.');
      return;
    }
    if (storyType === 'video') {
      if (!activeVideoUrl) {
        setErrorMsg('Appuyez sur l’aperçu pour choisir une vidéo.');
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
    }
    if (storyType === 'text' && !safeCaption) {
      setErrorMsg('Écrivez votre message pour publier cette story.');
      return;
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

      const finalDurationSec =
        storyType === 'video'
          ? Math.max(0, Math.min(30, videoDurationSec || 15))
          : storyMusic.videoId
            ? Math.max(15, Math.min(30, storyMusic.durationSec || 20))
            : 0;

      await onPublishStory({
        storyType,
        caption: safeCaption,
        bgStyle,
        mediaUrl:
          storyType === 'photo' ? photoDataUrl : storyType === 'video' ? activeVideoUrl : '',
        mediaDurationSec: finalDurationSec,
        musicLabel: storyMusic.videoId
          ? safeYoutubeTitle.slice(0, 60)
          : musicLabel === 'Aucune ambiance'
            ? ''
            : musicLabel,
        youtubeVideoId: storyMusic.videoId.trim(),
        youtubeTitle: safeYoutubeTitle,
        youtubeStartSec: storyMusic.videoId
          ? Math.max(0, Math.min(1800, Math.round(storyMusic.startSec || 0)))
          : 0,
        roomId: selectedRoom?.id ?? '',
        roomTitle: selectedRoom
          ? clampToMaxDigits(selectedRoom.title, MAX_ALLOWED_DIGITS).trim().slice(0, 120)
          : '',
      });
      resetDraftForNextStory();
      if (shouldKeepOpen) {
        setPublishedBatchCount((c) => {
          const nextCount = c + 1;
          setPublishedBannerMsg(`Story n°${nextCount} publiée ! Ajoutez la suivante ci-dessous.`);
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

  const toggleDrawer = (drawer: OptionalDrawer) => {
    setActiveDrawer((prev) => (prev === drawer ? 'none' : drawer));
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
        className="bg-white w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-2xl sm:rounded-2xl border border-[#E4E7E5] shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Hidden File Inputs */}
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

        {/* Compact Header */}
        <div className="px-4 py-3 border-b border-[#E4E7E5] flex items-center justify-between gap-3 bg-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-gradient-to-tr from-[#0F4C3A] via-[#15803D] to-[#D97706] text-white flex items-center justify-center shrink-0">
              <Film className="w-4 h-4" aria-hidden="true" />
            </span>
            <h2 className="text-sm sm:text-base font-bold text-[#14171A] truncate">
              Nouvelle story · 24 h
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 flex items-center justify-center rounded-lg text-[#525C58] hover:text-[#14171A] hover:bg-[#F1F3F2] transition-colors cursor-pointer shrink-0"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Streamlined Content */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Format Tabs (Compact) */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#F1F3F2] rounded-xl" role="tablist">
            {(
              [
                { id: 'photo', label: 'Photo', Icon: Camera },
                { id: 'video', label: 'Vidéo', Icon: Video },
                { id: 'text', label: 'Texte', Icon: Type },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={storyType === id}
                onClick={() => {
                  setStoryType(id);
                  setErrorMsg(null);
                  if (id === 'text') setActiveDrawer('none');
                }}
                className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  storyType === id
                    ? 'bg-white text-[#0F4C3A] shadow-sm'
                    : 'text-[#525C58] hover:text-[#14171A]'
                }`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
            {/* Direct Interactive 9:16 Preview */}
            <div className="sm:col-span-5 flex flex-col items-center gap-2">
              <div
                role={storyType !== 'text' ? 'button' : undefined}
                tabIndex={storyType !== 'text' ? 0 : undefined}
                aria-label={
                  storyType === 'photo'
                    ? 'Choisir une photo dans vos dossiers'
                    : storyType === 'video'
                      ? 'Choisir une vidéo dans vos dossiers'
                      : undefined
                }
                onClick={() => {
                  if (processingMedia) return;
                  if (storyType === 'photo') photoInputRef.current?.click();
                  else if (storyType === 'video') videoInputRef.current?.click();
                }}
                onKeyDown={(e) => {
                  if (storyType === 'text' || processingMedia) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (storyType === 'photo') photoInputRef.current?.click();
                    else if (storyType === 'video') videoInputRef.current?.click();
                  }
                }}
                className={`relative w-full max-w-[210px] aspect-[9/16] rounded-3xl overflow-hidden shadow-lg border border-[#14171A]/15 ${currentBg.gradientClass} flex flex-col justify-between ${
                  storyType !== 'text'
                    ? 'cursor-pointer hover:ring-2 hover:ring-[#0F4C3A]/60 active:scale-[0.99] transition-all'
                    : ''
                }`}
              >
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

                <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/70" />

                {/* Top Progress & Music Badge */}
                <div className="relative z-10 p-2.5 space-y-1.5">
                  <div className="h-1 w-full rounded-full bg-white/35 overflow-hidden">
                    <div className="h-full w-2/3 bg-white rounded-full" />
                  </div>
                  <div className="flex items-center justify-between gap-1.5">
                    {storyMusic.videoId ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveDrawer('music');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/60 text-white text-[10px] font-medium max-w-full cursor-pointer"
                      >
                        <Music2 className="w-3 h-3 text-[#FDE68A] shrink-0" aria-hidden="true" />
                        <span className="truncate">{storyMusic.title || 'Musique'}</span>
                        <span className="text-[#FDE68A] tabular-nums shrink-0">
                          {storyMusic.startSec > 0
                            ? `· ${formatSecondsMmSs(storyMusic.startSec)}–${formatSecondsMmSs(
                                storyMusic.startSec + (storyMusic.durationSec || 20)
                              )}`
                            : `· ${storyMusic.durationSec || 20}s`}
                        </span>
                      </button>
                    ) : (
                      <span />
                    )}
                    {storyType === 'photo' && photoDataUrl && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!rawPhotoSource) setRawPhotoSource(photoDataUrl);
                          setShowPhotoEditor(true);
                        }}
                        aria-label="Retoucher la photo et ajouter la musique"
                        className="w-8 h-8 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Center Prompt / Text */}
                <div className="relative z-10 px-3 text-center flex-1 flex items-center justify-center">
                  {storyType === 'text' ? (
                    <p className="font-display text-base font-bold text-white leading-snug break-words drop-shadow">
                      {caption.trim() || 'Votre texte ici…'}
                    </p>
                  ) : (storyType === 'photo' && !photoDataUrl) ||
                    (storyType === 'video' && !activeVideoUrl) ? (
                    <div className="text-white/95 text-[11.5px] space-y-1.5 px-2">
                      {storyType === 'photo' ? (
                        <ImagePlus className="w-8 h-8 mx-auto text-[#FDE68A]" aria-hidden="true" />
                      ) : (
                        <Video className="w-8 h-8 mx-auto text-[#FDE68A]" aria-hidden="true" />
                      )}
                      <p className="font-semibold leading-snug">
                        {storyType === 'photo'
                          ? 'Touchez pour choisir une photo'
                          : 'Touchez pour choisir une vidéo'}
                      </p>
                    </div>
                  ) : null}
                </div>

                {/* Bottom Caption / Room */}
                <div className="relative z-10 p-2.5 space-y-1.5">
                  {storyType !== 'text' && caption.trim() && (
                    <p className="text-[11px] text-white font-medium leading-snug drop-shadow line-clamp-2">
                      {caption.trim()}
                    </p>
                  )}
                  {selectedRoom && (
                    <div className="px-2 py-1 rounded-lg bg-white/90 text-[#14171A] flex items-center gap-1.5 shadow">
                      <Building2 className="w-3 h-3 text-[#0F4C3A] shrink-0" aria-hidden="true" />
                      <p className="text-[9.5px] font-bold truncate flex-1">{selectedRoom.title}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Quick Camera / Replace Row under preview */}
              {storyType === 'photo' && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={processingMedia}
                    onClick={() => cameraPhotoInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-lg bg-[#F1F3F2] hover:bg-[#E4E7E5] text-[11px] font-semibold text-[#14171A] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#0F4C3A]" aria-hidden="true" />
                    <span>Caméra</span>
                  </button>
                  {photoDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!rawPhotoSource) setRawPhotoSource(photoDataUrl);
                        setShowPhotoEditor(true);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#0F4C3A]/10 hover:bg-[#0F4C3A]/15 text-[11px] font-semibold text-[#0F4C3A] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Retoucher / Son</span>
                    </button>
                  )}
                </div>
              )}

              {storyType === 'video' && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={processingMedia}
                    onClick={() => cameraVideoInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-lg bg-[#F1F3F2] hover:bg-[#E4E7E5] text-[11px] font-semibold text-[#14171A] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#0F4C3A]" aria-hidden="true" />
                    <span>Filmer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowVideoLinkInput((v) => !v)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#F1F3F2] hover:bg-[#E4E7E5] text-[11px] font-semibold text-[#525C58] cursor-pointer"
                  >
                    {showVideoLinkInput ? 'Masquer lien' : 'Lien HTTPS'}
                  </button>
                </div>
              )}
            </div>

            {/* Simplified Right Column */}
            <div className="sm:col-span-7 space-y-3">
              {storyType === 'video' && showVideoLinkInput && (
                <input
                  type="url"
                  value={videoHttpsInput}
                  onChange={(e) => {
                    setVideoHttpsInput(e.target.value);
                    if (e.target.value.trim()) setVideoDataUrl('');
                  }}
                  placeholder="https://.../ma-video.mp4"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#E4E7E5] text-xs text-[#14171A] focus:outline-none focus:border-[#0F4C3A]"
                />
              )}

              {storyType === 'video' && videoDataUrl && (
                <div className="flex items-center justify-between text-[11px] text-[#0F4C3A] bg-[#0F4C3A]/[0.06] px-3 py-1.5 rounded-xl">
                  <span>Vidéo prête ({videoDurationSec || 12} s)</span>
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

              {/* Caption */}
              <div>
                <textarea
                  id="story-caption-input"
                  rows={storyType === 'text' ? 3 : 2}
                  maxLength={220}
                  value={caption}
                  onChange={(e) => handleCaptionInputChange(e.target.value)}
                  placeholder={
                    storyType === 'text'
                      ? 'Écrivez votre message…'
                      : 'Ajouter une légende (facultatif)…'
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
                        className="px-2 py-1 rounded-lg bg-[#F7F8F7] hover:bg-[#EEF2F0] border border-[#E4E7E5] text-[10.5px] text-[#14171A] cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3 inline mr-1 text-[#0F4C3A]" aria-hidden="true" />
                        {sample}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Colors shown directly for Text stories */}
              {storyType === 'text' && (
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
                        className={`w-9 h-9 rounded-full border-2 transition cursor-pointer ${
                          active ? 'border-[#14171A] scale-110 shadow' : 'border-white shadow-sm'
                        }`}
                        style={{ backgroundColor: preset.swatchHex }}
                        aria-label={preset.label}
                      />
                    );
                  })}
                </div>
              )}

              {/* Compact Progressive-Disclosure Option Chips */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleDrawer('music')}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer max-w-full ${
                    activeDrawer === 'music' || storyMusic.videoId
                      ? 'border-[#0F4C3A] bg-[#0F4C3A]/10 text-[#0F4C3A]'
                      : 'border-[#E4E7E5] bg-white text-[#14171A] hover:bg-[#F7F8F7]'
                  }`}
                >
                  <Music2 className="w-3.5 h-3.5 text-[#DC2626] shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {storyMusic.videoId
                      ? `${storyMusic.title || 'Musique'} · ${storyMusic.durationSec || 20}s`
                      : 'Musique YouTube'}
                  </span>
                </button>

                {storyType !== 'text' && (
                  <button
                    type="button"
                    onClick={() => toggleDrawer('color')}
                    className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer ${
                      activeDrawer === 'color'
                        ? 'border-[#0F4C3A] bg-[#0F4C3A]/10 text-[#0F4C3A]'
                        : 'border-[#E4E7E5] bg-white text-[#14171A] hover:bg-[#F7F8F7]'
                    }`}
                  >
                    <Palette className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Fond</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => toggleDrawer('room')}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer max-w-full ${
                    activeDrawer === 'room' || selectedRoom
                      ? 'border-[#0F4C3A] bg-[#0F4C3A]/10 text-[#0F4C3A]'
                      : 'border-[#E4E7E5] bg-white text-[#14171A] hover:bg-[#F7F8F7]'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {selectedRoom ? selectedRoom.title : 'Annonce'}
                  </span>
                </button>
              </div>

              {/* Expanded Optional Drawer */}
              {activeDrawer === 'music' && (
                <div className="p-3 rounded-2xl border border-[#E4E7E5] bg-[#F7F8F7] space-y-2.5">
                  <StoryYouTubePicker
                    value={storyMusic}
                    onChange={setStoryMusic}
                    onPhoneError={(msg) => {
                      if (msg) {
                        setDetectedSources((prev) => ({ ...prev, text: true }));
                        setErrorMsg(msg);
                      }
                    }}
                  />
                  {!storyMusic.videoId && (
                    <select
                      value={musicLabel}
                      onChange={(e) => setMusicLabel(e.target.value)}
                      aria-label="Étiquette d’ambiance"
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-[#E4E7E5] bg-white text-xs text-[#14171A] focus:outline-none focus:border-[#0F4C3A]"
                    >
                      {STORY_MUSIC_TAGS.map((tag) => (
                        <option key={tag} value={tag}>
                          {tag}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {activeDrawer === 'color' && storyType !== 'text' && (
                <div className="p-2.5 rounded-xl border border-[#E4E7E5] bg-[#F7F8F7] flex flex-wrap items-center gap-2">
                  {(Object.keys(STORY_BG_STYLES) as StoryBgStyle[]).map((key) => {
                    const preset = STORY_BG_STYLES[key];
                    const active = bgStyle === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setBgStyle(key)}
                        className={`px-2.5 py-1.5 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                          active
                            ? 'border-[#14171A] bg-white text-[#14171A]'
                            : 'border-[#E4E7E5] bg-white/80 text-[#525C58]'
                        }`}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full shrink-0"
                          style={{ backgroundColor: preset.swatchHex }}
                        />
                        <span>{preset.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {activeDrawer === 'room' && (
                <div className="p-2.5 rounded-xl border border-[#E4E7E5] bg-[#F7F8F7]">
                  <select
                    value={selectedRoomId}
                    onChange={(e) => setSelectedRoomId(e.target.value)}
                    aria-label="Associer une annonce"
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-[#E4E7E5] bg-white text-xs text-[#14171A] focus:outline-none focus:border-[#0F4C3A]"
                  >
                    <option value="">Aucune annonce associée</option>
                    {selectableRooms.map((room) => (
                      <option key={room.id} value={room.id}>
                        {room.title} · {formatFcfa(room.priceMonthFcfa)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Compact Security Notice */}
              <div className="flex items-center gap-1.5 text-[10.5px] text-[#525C58]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#0F4C3A] shrink-0" aria-hidden="true" />
                <span>
                  {analyzingMedia
                    ? 'Vérification anti-numéros en cours…'
                    : 'Aucun numéro sénégalais autorisé (photo, vidéo ou texte).'}
                </span>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="px-3 py-2.5 rounded-xl bg-[#8C3B2B]/10 border border-[#8C3B2B]/30 text-xs font-medium text-[#8C3B2B] space-y-1"
                >
                  {(detectedSources.photo || detectedSources.video || detectedSources.text) && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="font-bold">Numéro détecté</span>
                      {detectedSources.photo && <span>(photo)</span>}
                      {detectedSources.video && <span>(vidéo)</span>}
                      {detectedSources.text && <span>(texte)</span>}
                    </div>
                  )}
                  <p className="leading-snug">{errorMsg}</p>
                </div>
              )}

              {publishedBannerMsg && (
                <div className="px-3 py-2 rounded-xl bg-[#15803D]/10 border border-[#15803D]/30 text-xs font-medium text-[#0F4C3A] flex items-center gap-2">
                  <Check className="w-4 h-4 shrink-0 text-[#15803D]" aria-hidden="true" />
                  <span>{publishedBannerMsg}</span>
                </div>
              )}
            </div>
          </div>

          {/* Simple Action Bar */}
          <div className="pt-2 border-t border-[#F1F3F2] flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-3.5 rounded-xl border border-[#E4E7E5] text-xs font-semibold text-[#525C58] hover:text-[#14171A] cursor-pointer"
            >
              {publishedBatchCount > 0 ? 'Terminer' : 'Annuler'}
            </button>
            <button
              type="submit"
              disabled={submitting || processingMedia || analyzingMedia}
              onClick={() => {
                keepOpenAfterSubmitRef.current = true;
              }}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-[#0F4C3A] text-[#0F4C3A] hover:bg-[#0F4C3A]/[0.06] text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              <PlusCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>+ Une autre</span>
            </button>
            <button
              type="submit"
              disabled={submitting || processingMedia || analyzingMedia}
              onClick={() => {
                keepOpenAfterSubmitRef.current = false;
              }}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-5 rounded-xl bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white text-xs font-semibold cursor-pointer disabled:opacity-60 shadow-sm"
            >
              {submitting || processingMedia || analyzingMedia ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>
                    {processingMedia
                      ? 'Préparation…'
                      : analyzingMedia
                        ? 'Vérification…'
                        : 'Publication…'}
                  </span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" aria-hidden="true" />
                  <span>Publier</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {showPhotoEditor && rawPhotoSource && (
        <PhotoEditorModal
          source={rawPhotoSource}
          mode="listing"
          title="Retoucher la photo de story"
          storyMusic={{
            value: storyMusic,
            onChange: setStoryMusic,
          }}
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
