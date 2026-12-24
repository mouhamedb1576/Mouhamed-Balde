import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Building2,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Film,
  ImagePlus,
  Loader2,
  Music2,
  Palette,
  Pencil,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Type,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { usePhotoSwipe } from '../hooks/usePhotoSwipe';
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
  formatSecondsMmSs,
  getYouTubeThumbnailUrl,
  isValidYouTubeVideoId,
} from '../utils/youtube';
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

interface StoryPhotoDraft {
  id: string;
  rawSource: File | string;
  dataUrl: string;
}

const MAX_STORY_IMAGE_DATA_URL_CHARS = 215000;
const MAX_STORY_VIDEO_FILE_BYTES = 520 * 1024;
const MAX_STORY_VIDEO_DATA_URL_CHARS = 740000;
const MAX_STORY_PHOTOS_BATCH = 10;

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

function makePhotoDraftId(): string {
  return `sp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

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

  // Multi-photo draft queue ("coller" plusieurs photos sans publier avant confirmation)
  const [photoItems, setPhotoItems] = useState<StoryPhotoDraft[]>([]);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [editingPhotoIdx, setEditingPhotoIdx] = useState<number | null>(null);

  // TikTok-style full-screen preview before final publication
  const [showTikTokPreview, setShowTikTokPreview] = useState(false);
  const [previewMuted, setPreviewMuted] = useState(false);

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
  const [verifyingForPreview, setVerifyingForPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [publishProgressText, setPublishProgressText] = useState('');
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
  const previewYtIframeRef = useRef<HTMLIFrameElement | null>(null);
  const preScanSeqRef = useRef(0);
  const verifiedMediaSignaturesRef = useRef<Set<string>>(new Set());
  const verifiedTextSigRef = useRef<string>('');
  const photoItemsCountRef = useRef(0);
  photoItemsCountRef.current = photoItems.length;

  const safeActiveIdx =
    photoItems.length > 0 ? Math.min(activePhotoIdx, photoItems.length - 1) : 0;
  const activePhotoItem = photoItems[safeActiveIdx] ?? null;

  const { dragOffsetX, isDragging, consumeDidSwipe, swipeHandlers } = usePhotoSwipe({
    count: storyType === 'photo' ? photoItems.length : 0,
    activeIndex: safeActiveIdx,
    onChangeIndex: setActivePhotoIdx,
    resetKey: `${open}-${showTikTokPreview}`,
  });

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
    setActiveDrawer('none');
    setShowVideoLinkInput(false);
    setShowTikTokPreview(false);
    setEditingPhotoIdx(null);
    setPublishProgressText('');
    setPreviewMuted(false);
    setDetectedSources({ photo: false, video: false, text: false });
  }, [open]);

  // Listen to YouTube onReady inside TikTok preview for smooth music preview
  const previewYoutubeId = isValidYouTubeVideoId(storyMusic.videoId)
    ? storyMusic.videoId.trim()
    : '';
  const previewYoutubeStartSec = Math.max(
    0,
    Math.min(1800, Math.floor(storyMusic.startSec || 0))
  );

  const postPreviewYtCommand = useCallback(
    (func: 'playVideo' | 'pauseVideo' | 'mute' | 'unMute' | 'seekTo', args: unknown[] | string = '') => {
      const win = previewYtIframeRef.current?.contentWindow;
      if (!win) return;
      try {
        win.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
      } catch {
        // Ignore cross-origin errors
      }
    },
    []
  );

  useEffect(() => {
    if (!open || !showTikTokPreview || !previewYoutubeId || editingPhotoIdx !== null) return;
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== previewYtIframeRef.current?.contentWindow) return;
      if (
        typeof event.origin === 'string' &&
        !event.origin.includes('youtube-nocookie.com') &&
        !event.origin.includes('youtube.com')
      ) {
        return;
      }
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.event === 'onReady') {
          postPreviewYtCommand(previewMuted ? 'mute' : 'unMute');
          if (previewYoutubeStartSec > 0) {
            postPreviewYtCommand('seekTo', [previewYoutubeStartSec, true]);
          }
          postPreviewYtCommand('playVideo');
        }
      } catch {
        // Ignore non-JSON messages
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [open, showTikTokPreview, previewYoutubeId, previewYoutubeStartSec, previewMuted, editingPhotoIdx, postPreviewYtCommand]);

  useEffect(() => {
    if (!open || !showTikTokPreview || !previewYoutubeId || editingPhotoIdx !== null) return;
    postPreviewYtCommand(previewMuted ? 'mute' : 'unMute');
  }, [open, showTikTokPreview, previewYoutubeId, previewMuted, editingPhotoIdx, postPreviewYtCommand]);

  useEffect(() => {
    if (!open) return;
    const handleBack = (e: Event) => {
      if (editingPhotoIdx !== null) return;
      e.preventDefault();
      if (showTikTokPreview) {
        setShowTikTokPreview(false);
        return;
      }
      onClose();
    };
    window.addEventListener('lk-back-press', handleBack);
    return () => window.removeEventListener('lk-back-press', handleBack);
  }, [open, editingPhotoIdx, showTikTokPreview, onClose]);

  if (!open) return null;

  const selectedRoom = selectableRooms.find((r) => r.id === selectedRoomId) ?? null;
  const activeVideoUrl = videoDataUrl || videoHttpsInput.trim();
  const currentBg = STORY_BG_STYLES[bgStyle];

  const runBackgroundMediaPreScan = async (opts: {
    photos?: string[];
    videoUrl?: string;
  }) => {
    if (!user) return;
    const photosToScan = (opts.photos || []).filter(
      (url) => url && !verifiedMediaSignaturesRef.current.has(`${url}|`)
    );
    const videoToScan =
      opts.videoUrl && !verifiedMediaSignaturesRef.current.has(`|${opts.videoUrl}`)
        ? opts.videoUrl
        : undefined;
    if (photosToScan.length === 0 && !videoToScan) return;

    const seq = ++preScanSeqRef.current;
    setAnalyzingMedia(true);
    try {
      const report = await moderateMediaAgainstSenegalPhones({
        user,
        photos: photosToScan.length > 0 ? photosToScan : undefined,
        videoUrl: videoToScan,
      });
      if (preScanSeqRef.current !== seq) return;
      if (!report.allowed) {
        for (const url of photosToScan) {
          verifiedMediaSignaturesRef.current.delete(`${url}|`);
        }
        if (videoToScan) {
          verifiedMediaSignaturesRef.current.delete(`|${videoToScan}`);
        }
        setDetectedSources((prev) => ({
          photo: report.detectedInPhoto || prev.photo,
          video: report.detectedInVideo || prev.video,
          text: report.detectedInText || prev.text,
        }));
        setErrorMsg(report.messageFr);
      } else {
        for (const url of photosToScan) {
          verifiedMediaSignaturesRef.current.add(`${url}|`);
        }
        if (videoToScan) {
          verifiedMediaSignaturesRef.current.add(`|${videoToScan}`);
        }
        setDetectedSources((prev) => ({
          photo: photosToScan.length > 0 ? false : prev.photo,
          video: videoToScan ? false : prev.video,
          text: prev.text,
        }));
      }
    } catch {
      // Leave unverified so Publish will verify explicitly
    } finally {
      if (preScanSeqRef.current === seq) {
        setAnalyzingMedia(false);
      }
    }
  };

  // Appends selected photos to the draft queue without publishing existing ones
  const handlePhotoFilesSelected = async (
    inputEl: HTMLInputElement | null,
    fileList: FileList | File[] | null
  ) => {
    const pickedSnapshot = fileList ? Array.from(fileList) : [];
    if (pickedSnapshot.length === 0) {
      if (inputEl) inputEl.value = '';
      return;
    }
    setErrorMsg(null);
    const remainingSlots = Math.max(0, MAX_STORY_PHOTOS_BATCH - photoItems.length);
    if (remainingSlots === 0) {
      setErrorMsg(`Maximum ${MAX_STORY_PHOTOS_BATCH} photos par série de stories.`);
      if (inputEl) inputEl.value = '';
      return;
    }

    const pickedFiles = pickedSnapshot.slice(0, remainingSlots);
    setProcessingMedia(true);
    try {
      const compressedList = await Promise.all(
        pickedFiles.map((file) =>
          compressImageFile(file, 1080, MAX_STORY_IMAGE_DATA_URL_CHARS).catch(() => '')
        )
      );
      const newDrafts: StoryPhotoDraft[] = [];
      pickedFiles.forEach((file, i) => {
        const compressed = compressedList[i];
        if (!compressed || compressed.length > 225000) return;
        newDrafts.push({
          id: makePhotoDraftId(),
          rawSource: file,
          dataUrl: compressed,
        });
      });

      if (newDrafts.length === 0) {
        setErrorMsg('Image trop volumineuse après compression. Essayez une autre photo.');
        return;
      }

      setStoryType('photo');
      const nextStartIdx = photoItemsCountRef.current;
      photoItemsCountRef.current = nextStartIdx + newDrafts.length;
      setPhotoItems((prev) => [...prev, ...newDrafts]);
      setActivePhotoIdx(nextStartIdx);

      // Single photo picked -> open Instagram-style editor immediately
      // Multiple photos picked -> batch-verify in a single request and keep all visible in the strip
      if (newDrafts.length === 1 && !showTikTokPreview) {
        setEditingPhotoIdx(nextStartIdx);
      } else {
        void runBackgroundMediaPreScan({
          photos: newDrafts.map((item) => item.dataUrl),
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de charger cette photo.');
    } finally {
      if (inputEl) inputEl.value = '';
      setProcessingMedia(false);
    }
  };

  const handleRemovePhotoAt = (idx: number) => {
    setPhotoItems((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      setActivePhotoIdx((cur) => {
        if (next.length === 0) return 0;
        if (cur >= next.length) return next.length - 1;
        if (idx < cur) return cur - 1;
        return cur;
      });
      if (next.length === 0 && showTikTokPreview) {
        setShowTikTokPreview(false);
      }
      return next;
    });
    setEditingPhotoIdx(null);
    setDetectedSources((prev) => ({ ...prev, photo: false }));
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

  const resetAllDraft = () => {
    setCaption('');
    setPhotoItems([]);
    setActivePhotoIdx(0);
    setEditingPhotoIdx(null);
    setShowTikTokPreview(false);
    setVideoDataUrl('');
    setVideoHttpsInput('');
    setVideoDurationSec(0);
    setSelectedRoomId('');
    setStoryMusic(EMPTY_MUSIC);
    setActiveDrawer('none');
    setPublishProgressText('');
    setErrorMsg(null);
    verifiedMediaSignaturesRef.current.clear();
    verifiedTextSigRef.current = '';
  };

  const validateDraftBeforePreviewOrPublish = (): {
    ok: boolean;
    safeCaption: string;
    safeYoutubeTitle: string;
  } => {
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
      return { ok: false, safeCaption, safeYoutubeTitle };
    }

    if (storyType === 'photo' && photoItems.length === 0) {
      setErrorMsg('Appuyez sur l’aperçu pour choisir au moins une photo.');
      return { ok: false, safeCaption, safeYoutubeTitle };
    }
    if (storyType === 'video') {
      if (!activeVideoUrl) {
        setErrorMsg('Appuyez sur l’aperçu pour choisir une vidéo.');
        return { ok: false, safeCaption, safeYoutubeTitle };
      }
      if (!videoDataUrl && !/^https:\/\/[^\s]+$/.test(activeVideoUrl)) {
        setErrorMsg('Le lien vidéo doit commencer par https:// sans espace.');
        return { ok: false, safeCaption, safeYoutubeTitle };
      }
      if (!videoDataUrl && activeVideoUrl.length > 500) {
        setErrorMsg('Le lien vidéo HTTPS est trop long (max 500 caractères).');
        return { ok: false, safeCaption, safeYoutubeTitle };
      }
    }
    if (storyType === 'text' && !safeCaption) {
      setErrorMsg('Écrivez votre message pour publier cette story.');
      return { ok: false, safeCaption, safeYoutubeTitle };
    }

    return { ok: true, safeCaption, safeYoutubeTitle };
  };

  // Helper: verifies caption, song title, photos and video against Senegal phone numbers
  const verifyStoryDraftBeforeShowOrPublish = async (
    safeCaption: string,
    safeYoutubeTitle: string
  ): Promise<boolean> => {
    if (!user) return false;
    const photosToCheck =
      storyType === 'photo'
        ? photoItems
            .filter((p) => !verifiedMediaSignaturesRef.current.has(`${p.dataUrl}|`))
            .map((p) => p.dataUrl)
        : [];
    const videoToCheck =
      storyType === 'video' &&
      !verifiedMediaSignaturesRef.current.has(`|${activeVideoUrl}`)
        ? activeVideoUrl
        : undefined;

    const textSig = `${safeCaption}|${safeYoutubeTitle}`;
    const needsTextCheck =
      (Boolean(safeCaption) || Boolean(safeYoutubeTitle)) &&
      verifiedTextSigRef.current !== textSig;
    const needsServerModeration =
      needsTextCheck || photosToCheck.length > 0 || Boolean(videoToCheck);

    if (!needsServerModeration) {
      setDetectedSources({ photo: false, video: false, text: false });
      return true;
    }

    setAnalyzingMedia(true);
    try {
      const moderation = await moderateMediaAgainstSenegalPhones({
        user,
        caption: needsTextCheck
          ? [safeCaption, safeYoutubeTitle].filter(Boolean).join(' · ')
          : '',
        photos: photosToCheck,
        videoUrl: videoToCheck,
      });
      if (!moderation.allowed) {
        if (moderation.detectedInText) {
          verifiedTextSigRef.current = '';
        }
        setDetectedSources({
          photo: moderation.detectedInPhoto,
          video: moderation.detectedInVideo,
          text: moderation.detectedInText,
        });
        setErrorMsg(moderation.messageFr);
        return false;
      }

      if (needsTextCheck) {
        verifiedTextSigRef.current = textSig;
      }
      if (storyType === 'photo') {
        for (const url of photosToCheck) {
          verifiedMediaSignaturesRef.current.add(`${url}|`);
        }
      } else if (storyType === 'video' && videoToCheck) {
        verifiedMediaSignaturesRef.current.add(`|${videoToCheck}`);
      }
      setDetectedSources({ photo: false, video: false, text: false });
      return true;
    } finally {
      setAnalyzingMedia(false);
    }
  };

  // Step 1: User taps Publish -> verify story completely, then automatically open full-screen preview
  const handleVerifyThenOpenPreview = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setErrorMsg(null);
    const check = validateDraftBeforePreviewOrPublish();
    if (!check.ok) return;

    setVerifyingForPreview(true);
    setPublishProgressText('Vérification…');
    try {
      const ok = await verifyStoryDraftBeforeShowOrPublish(
        check.safeCaption,
        check.safeYoutubeTitle
      );
      if (!ok) return;
      setPreviewMuted(false);
      setShowTikTokPreview(true);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible de vérifier la story pour le moment.'
      );
    } finally {
      setVerifyingForPreview(false);
      setPublishProgressText('');
    }
  };

  // Step 2: Final confirmation from automatic preview — re-verify any newly edited media & publish
  const handleFinalPublish = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setErrorMsg(null);
    const check = validateDraftBeforePreviewOrPublish();
    if (!check.ok) return;
    const { safeCaption, safeYoutubeTitle } = check;

    setSubmitting(true);
    try {
      setPublishProgressText('Vérification…');
      const ok = await verifyStoryDraftBeforeShowOrPublish(
        safeCaption,
        safeYoutubeTitle
      );
      if (!ok) {
        setShowTikTokPreview(false);
        return;
      }

      const finalDurationSec =
        storyType === 'video'
          ? Math.max(0, Math.min(30, videoDurationSec || 15))
          : storyMusic.videoId
            ? Math.max(15, Math.min(30, storyMusic.durationSec || 20))
            : 0;

      const sharedPayload = {
        caption: safeCaption,
        bgStyle,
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
      };

      if (storyType === 'photo' && photoItems.length > 0) {
        const total = photoItems.length;
        for (let i = 0; i < total; i++) {
          setPublishProgressText(
            total > 1 ? `Publication ${i + 1}/${total}…` : 'Publication…'
          );
          await onPublishStory({
            ...sharedPayload,
            storyType: 'photo',
            mediaUrl: photoItems[i].dataUrl,
          });
        }
      } else {
        setPublishProgressText('Publication…');
        await onPublishStory({
          ...sharedPayload,
          storyType,
          mediaUrl: storyType === 'video' ? activeVideoUrl : '',
        });
      }

      resetAllDraft();
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Impossible de publier la story pour le moment.'
      );
      setShowTikTokPreview(false);
    } finally {
      setAnalyzingMedia(false);
      setSubmitting(false);
      setPublishProgressText('');
    }
  };

  const toggleDrawer = (drawer: OptionalDrawer) => {
    setActiveDrawer((prev) => (prev === drawer ? 'none' : drawer));
  };

  const editingPhotoItem = editingPhotoIdx !== null ? photoItems[editingPhotoIdx] ?? null : null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-0 sm:p-4 bg-[#14171A]/75 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Créer une story"
      onClick={(e) => {
        if (
          e.target === e.currentTarget &&
          !showTikTokPreview &&
          !submitting &&
          !processingMedia &&
          !verifyingForPreview &&
          editingPhotoIdx === null
        ) {
          onClose();
        }
      }}
    >
      {/* Hidden File Inputs (stop click bubbling so programmatic .click() never closes modal) */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          void handlePhotoFilesSelected(e.currentTarget, e.currentTarget.files);
        }}
      />
      <input
        ref={cameraPhotoInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          void handlePhotoFilesSelected(e.currentTarget, e.currentTarget.files);
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          const el = e.currentTarget;
          void handleVideoFileSelected(el.files?.[0]).finally(() => {
            el.value = '';
          });
        }}
      />
      <input
        ref={cameraVideoInputRef}
        type="file"
        accept="video/*"
        capture="environment"
        className="hidden"
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          const el = e.currentTarget;
          void handleVideoFileSelected(el.files?.[0]).finally(() => {
            el.value = '';
          });
        }}
      />

      {/* TikTok-Style Full-Screen Preview BEFORE Final Publication */}
      {showTikTokPreview ? (
        <div
          className="fixed inset-0 z-[62] bg-black flex items-center justify-center select-none"
          onClick={(e) => e.stopPropagation()}
        >
          <div
            className={`relative w-full h-full sm:h-[92vh] sm:max-w-[430px] sm:rounded-3xl overflow-hidden shadow-2xl ${currentBg.gradientClass} flex flex-col justify-between touch-pan-y`}
            {...swipeHandlers}
            onClick={(e) => {
              if (consumeDidSwipe()) return;
              if (storyType !== 'photo' || photoItems.length <= 1) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
              if (relX < 0.28) {
                setActivePhotoIdx((i) => Math.max(0, i - 1));
              } else if (relX > 0.72) {
                setActivePhotoIdx((i) => Math.min(photoItems.length - 1, i + 1));
              }
            }}
          >
            {/* Full-screen preview media */}
            {storyType === 'photo' && photoItems.length > 0 && (
              <div
                className={`absolute inset-0 flex will-change-transform ${
                  isDragging ? 'transition-none' : 'transition-transform duration-250 ease-out'
                }`}
                style={{
                  transform: `translate3d(calc(-${safeActiveIdx * 100}% + ${dragOffsetX}px), 0px, 0px)`,
                }}
              >
                {photoItems.map((item, idx) => (
                  <div key={item.id} className="w-full h-full shrink-0">
                    <img
                      src={item.dataUrl}
                      alt={`Aperçu photo ${idx + 1}`}
                      draggable={false}
                      className="w-full h-full object-cover select-none pointer-events-none"
                    />
                  </div>
                ))}
              </div>
            )}

            {storyType === 'video' && activeVideoUrl && (
              <video
                src={activeVideoUrl}
                className="absolute inset-0 w-full h-full object-cover"
                autoPlay
                loop
                playsInline
                muted={previewMuted}
              />
            )}

            {/* Background YouTube audio preview inside TikTok preview */}
            {previewYoutubeId && editingPhotoIdx === null && (
              <iframe
                key={`preview-yt-${previewYoutubeId}-${previewYoutubeStartSec}`}
                ref={previewYtIframeRef}
                title="Aperçu musique YouTube"
                src={buildYouTubeEmbedUrl(previewYoutubeId, {
                  autoplay: true,
                  muted: previewMuted,
                  loop: true,
                  controls: false,
                  startSec: previewYoutubeStartSec,
                })}
                onLoad={() => {
                  const sendListen = () => {
                    try {
                      previewYtIframeRef.current?.contentWindow?.postMessage(
                        JSON.stringify({ event: 'listening', id: 'story-preview-yt' }),
                        '*'
                      );
                    } catch {
                      // Ignore
                    }
                  };
                  sendListen();
                  window.setTimeout(sendListen, 350);
                }}
                allow="autoplay; encrypted-media; picture-in-picture"
                className="pointer-events-none absolute -left-[9999px] -top-[9999px] w-[200px] h-[200px] opacity-0 border-0"
                aria-hidden="true"
              />
            )}

            {/* Readability Scrims */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/75 via-black/30 to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-60 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

            {/* Left/Right Navigation Arrows when multiple photos are queued */}
            {storyType === 'photo' && photoItems.length > 1 && (
              <>
                {safeActiveIdx > 0 && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setActivePhotoIdx((i) => Math.max(0, i - 1))}
                    aria-label="Photo précédente"
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                )}
                {safeActiveIdx < photoItems.length - 1 && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() =>
                      setActivePhotoIdx((i) => Math.min(photoItems.length - 1, i + 1))
                    }
                    aria-label="Photo suivante"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                )}
              </>
            )}

            {/* Top Bar: Progress Segments + Back / Retoucher / Mute */}
            <div
              className="relative z-20 px-3.5 pt-3.5 space-y-2.5"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {storyType === 'photo' && photoItems.length > 1 ? (
                <div className="flex items-center gap-1">
                  {photoItems.map((item, idx) => (
                    <button
                      key={`pseg-${item.id}`}
                      type="button"
                      onClick={() => setActivePhotoIdx(idx)}
                      aria-label={`Voir photo ${idx + 1}`}
                      className="flex-1 py-1 -my-1 cursor-pointer"
                    >
                      <div className="h-[3.5px] rounded-full bg-white/30 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            idx === safeActiveIdx ? 'w-full bg-white' : idx < safeActiveIdx ? 'w-full bg-white/75' : 'w-0'
                          }`}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="h-[3.5px] rounded-full bg-white/30 overflow-hidden">
                  <div className="h-full w-full bg-white/80 rounded-full" />
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowTikTokPreview(false)}
                  aria-label="Revenir à l’éditeur"
                  title="Revenir à l’éditeur"
                  className="w-9 h-9 rounded-full flex items-center justify-center bg-black/50 hover:bg-black/75 text-white backdrop-blur-sm cursor-pointer disabled:opacity-50"
                >
                  <ArrowLeft className="w-4.5 h-4.5" aria-hidden="true" />
                </button>

                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0F4C3A]/85 border border-[#25D366]/50 backdrop-blur-sm text-white text-[11px] font-semibold tabular-nums">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#86EFAC] shrink-0" aria-hidden="true" />
                  <span>
                    Vérifiée
                    {storyType === 'photo' && photoItems.length > 1
                      ? ` · ${safeActiveIdx + 1}/${photoItems.length}`
                      : ' · Aperçu'}
                  </span>
                </span>

                <div className="flex items-center gap-1.5">
                  {storyType === 'photo' && activePhotoItem && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setEditingPhotoIdx(safeActiveIdx)}
                      aria-label="Retoucher cette photo"
                      title="Retoucher cette photo"
                      className="w-9 h-9 rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center backdrop-blur-sm cursor-pointer disabled:opacity-50"
                    >
                      <Pencil className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                  {(storyType === 'video' || Boolean(previewYoutubeId)) && (
                    <button
                      type="button"
                      onClick={() => setPreviewMuted((m) => !m)}
                      aria-label={previewMuted ? 'Activer le son' : 'Couper le son'}
                      className="w-9 h-9 rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center backdrop-blur-sm cursor-pointer"
                    >
                      {previewMuted ? (
                        <VolumeX className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Center Text Story Body */}
            {storyType === 'text' && (
              <div className="pointer-events-none relative z-10 px-6 flex-1 flex items-center justify-center text-center">
                <p className="font-display text-2xl sm:text-3xl font-bold text-white leading-snug break-words drop-shadow-lg">
                  {caption.trim()}
                </p>
              </div>
            )}

            {/* Bottom Overlay + Queued Strip + Confirm / Edit Actions */}
            <div
              className="relative z-20 px-3.5 pb-5 pt-2 space-y-3"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {/* Caption / Music / Linked Room preview */}
              <div className="space-y-2">
                {storyType !== 'text' && caption.trim() && (
                  <p className="text-sm text-white font-medium leading-snug drop-shadow break-words">
                    {caption.trim()}
                  </p>
                )}

                {previewYoutubeId && (
                  <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-full bg-black/60 backdrop-blur-sm text-white text-xs max-w-full border border-white/15">
                    <img
                      src={getYouTubeThumbnailUrl(previewYoutubeId)}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-5 h-5 rounded-full object-cover shrink-0 border border-white/30"
                    />
                    <Music2
                      className={`w-3.5 h-3.5 text-[#FDE68A] shrink-0 ${
                        !previewMuted ? 'animate-pulse' : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate font-medium">
                      {storyMusic.title || 'Musique YouTube'}
                    </span>
                    <span className="text-[10px] text-[#FDE68A] shrink-0 tabular-nums">
                      {previewYoutubeStartSec > 0
                        ? `· ${formatSecondsMmSs(previewYoutubeStartSec)}–${formatSecondsMmSs(
                            previewYoutubeStartSec + (storyMusic.durationSec || 20)
                          )}`
                        : `· ${storyMusic.durationSec || 20}s`}
                    </span>
                  </div>
                )}

                {selectedRoom && (
                  <div className="w-full max-w-[270px] p-2 rounded-2xl bg-lk-surface/95 border border-lk-border text-lk-ink shadow-xl flex items-center gap-2.5">
                    {selectedRoom.imageUrl ? (
                      <img
                        src={selectedRoom.imageUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-xl object-cover shrink-0"
                      />
                    ) : (
                      <span className="w-10 h-10 rounded-xl bg-lk-accent-tint/12 text-lk-accent flex items-center justify-center shrink-0">
                        <Building2 className="w-4 h-4" aria-hidden="true" />
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{selectedRoom.title}</p>
                      <p className="text-[10.5px] font-mono text-lk-accent">
                        {formatFcfa(selectedRoom.priceMonthFcfa)} / mois
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Queued Photo Strip inside Preview */}
              {storyType === 'photo' && photoItems.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                  {photoItems.map((item, idx) => {
                    const isSelected = idx === safeActiveIdx;
                    return (
                      <div key={`pthumb-${item.id}`} className="relative shrink-0">
                        <button
                          type="button"
                          onClick={() => setActivePhotoIdx(idx)}
                          className={`w-11 h-14 rounded-lg overflow-hidden border-2 transition cursor-pointer ${
                            isSelected
                              ? 'border-[#25D366] scale-105'
                              : 'border-white/35 opacity-75 hover:opacity-100'
                          }`}
                          aria-label={`Photo ${idx + 1}`}
                        >
                          <img
                            src={item.dataUrl}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        </button>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleRemovePhotoAt(idx)}
                          aria-label={`Retirer la photo ${idx + 1}`}
                          className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-black/80 text-white flex items-center justify-center border border-white/40 cursor-pointer"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    );
                  })}
                  {photoItems.length < MAX_STORY_PHOTOS_BATCH && (
                    <button
                      type="button"
                      disabled={submitting || processingMedia}
                      onClick={() => photoInputRef.current?.click()}
                      aria-label="Ajouter une autre photo"
                      className="w-11 h-14 rounded-lg border-2 border-dashed border-white/50 hover:border-white bg-white/10 text-white flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}

              {/* Verification confirmation prompt */}
              <div className="px-3 py-2 rounded-2xl bg-black/60 border border-[#25D366]/40 backdrop-blur-sm flex items-center gap-2 text-white">
                <ShieldCheck className="w-4 h-4 text-[#86EFAC] shrink-0" aria-hidden="true" />
                <p className="text-[11.5px] font-medium leading-snug">
                  Vérification réussie ! Confirmez pour publier ou modifiez encore votre story.
                </p>
              </div>

              {/* TikTok Action Row: Back to Edit + Final Confirm Publish */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowTikTokPreview(false)}
                  className="min-h-[46px] px-4 rounded-2xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 backdrop-blur-sm cursor-pointer disabled:opacity-50"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Modifier encore</span>
                </button>
                <button
                  type="button"
                  disabled={submitting || processingMedia || analyzingMedia}
                  onClick={() => void handleFinalPublish()}
                  className="flex-1 min-h-[46px] px-5 rounded-2xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#052311] text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer disabled:opacity-60"
                >
                  {submitting || analyzingMedia ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>{publishProgressText || 'Publication…'}</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" strokeWidth={2.75} aria-hidden="true" />
                      <span>
                        Confirmer et publier
                        {storyType === 'photo' && photoItems.length > 1
                          ? ` (${photoItems.length})`
                          : ''}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div
          className="bg-lk-surface w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-2xl sm:rounded-2xl border border-lk-border shadow-2xl overflow-hidden flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Compact Header */}
          <div className="px-4 py-3 border-b border-lk-border flex items-center justify-between gap-3 bg-lk-canvas-alt shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-gradient-to-tr from-[#0F4C3A] via-[#15803D] to-[#D97706] text-white flex items-center justify-center shrink-0">
                <Film className="w-4 h-4" aria-hidden="true" />
              </span>
              <h2 className="text-sm sm:text-base font-bold text-lk-ink truncate">
                Nouvelle story · 24 h
              </h2>
              {storyType === 'photo' && photoItems.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-lk-accent-tint/15 border border-lk-accent-line/30 text-lk-accent text-[11px] font-semibold tabular-nums shrink-0">
                  {photoItems.length} photo{photoItems.length > 1 ? 's' : ''}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 flex items-center justify-center rounded-lg text-lk-ink-muted hover:text-lk-ink hover:bg-lk-track transition-colors cursor-pointer shrink-0"
              aria-label="Fermer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {/* Streamlined Content */}
          <form onSubmit={(e) => void handleVerifyThenOpenPreview(e)} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {/* Format Tabs (Compact) */}
            <div className="grid grid-cols-3 gap-1 p-1 bg-lk-track rounded-xl" role="tablist">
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
                      ? 'bg-lk-surface text-lk-accent shadow-sm'
                      : 'text-lk-ink-muted hover:text-lk-ink'
                  }`}
                >
                  <Icon className="w-4 h-4" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
              {/* Direct Interactive 9:16 Preview + Queued Photo Strip */}
              <div className="sm:col-span-5 flex flex-col items-center gap-2.5">
                <div
                  role={storyType !== 'text' ? 'button' : undefined}
                  tabIndex={storyType !== 'text' ? 0 : undefined}
                  aria-label={
                    storyType === 'photo'
                      ? 'Ajouter une ou plusieurs photos'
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
                  className={`relative w-full max-w-[215px] aspect-[9/16] rounded-3xl overflow-hidden shadow-lg border border-lk-border ${currentBg.gradientClass} flex flex-col justify-between ${
                    storyType !== 'text'
                      ? 'cursor-pointer hover:ring-2 hover:ring-lk-accent-line/60 active:scale-[0.99] transition-all'
                      : ''
                  }`}
                >
                  {storyType === 'photo' && activePhotoItem ? (
                    <img
                      src={activePhotoItem.dataUrl}
                      alt={`Aperçu photo ${safeActiveIdx + 1}`}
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
                    {storyType === 'photo' && photoItems.length > 1 ? (
                      <div className="flex items-center gap-1">
                        {photoItems.map((item, idx) => (
                          <div
                            key={`seg-${item.id}`}
                            className="flex-1 h-1 rounded-full bg-white/35 overflow-hidden"
                          >
                            <div
                              className={`h-full rounded-full ${
                                idx <= safeActiveIdx ? 'w-full bg-white' : 'w-0'
                              }`}
                            />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="h-1 w-full rounded-full bg-white/35 overflow-hidden">
                        <div className="h-full w-2/3 bg-white rounded-full" />
                      </div>
                    )}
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
                      {storyType === 'photo' && activePhotoItem && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingPhotoIdx(safeActiveIdx);
                          }}
                          aria-label="Retoucher cette photo et ajouter la musique"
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
                    ) : (storyType === 'photo' && photoItems.length === 0) ||
                      (storyType === 'video' && !activeVideoUrl) ? (
                      <div className="text-white/95 text-[11.5px] space-y-1.5 px-2">
                        {storyType === 'photo' ? (
                          <ImagePlus className="w-8 h-8 mx-auto text-[#FDE68A]" aria-hidden="true" />
                        ) : (
                          <Video className="w-8 h-8 mx-auto text-[#FDE68A]" aria-hidden="true" />
                        )}
                        <p className="font-semibold leading-snug">
                          {storyType === 'photo'
                            ? 'Touchez pour choisir une ou plusieurs photos'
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
                      <div className="px-2 py-1 rounded-lg bg-lk-surface/92 border border-lk-border text-lk-ink flex items-center gap-1.5 shadow">
                        <Building2 className="w-3 h-3 text-lk-accent shrink-0" aria-hidden="true" />
                        <p className="text-[9.5px] font-bold truncate flex-1">{selectedRoom.title}</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Queued Photos Strip (add/remove/select/edit BEFORE publishing) */}
                {storyType === 'photo' && photoItems.length > 0 && (
                  <div className="w-full max-w-[235px] flex items-center justify-center gap-1.5 overflow-x-auto py-1 px-0.5">
                    {photoItems.map((item, idx) => {
                      const active = idx === safeActiveIdx;
                      return (
                        <div key={item.id} className="relative shrink-0">
                          <button
                            type="button"
                            onClick={() => setActivePhotoIdx(idx)}
                              className={`w-11 h-14 rounded-lg overflow-hidden border-2 transition cursor-pointer ${
                                active
                                  ? 'border-lk-accent-line ring-2 ring-lk-accent-line/25'
                                  : 'border-lk-border opacity-80 hover:opacity-100'
                              }`}
                              aria-label={`Sélectionner la photo ${idx + 1}`}
                            >
                              <img
                                src={item.dataUrl}
                                alt={`Photo ${idx + 1}`}
                                className="w-full h-full object-cover"
                              />
                              <span className="absolute bottom-0.5 left-0.5 px-1 rounded bg-black/65 text-white text-[9px] font-bold tabular-nums">
                                {idx + 1}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemovePhotoAt(idx)}
                              aria-label={`Retirer la photo ${idx + 1}`}
                              className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-lk-track border border-lk-border text-white flex items-center justify-center shadow cursor-pointer hover:bg-[#991B1B]"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        );
                      })}
                      {photoItems.length < MAX_STORY_PHOTOS_BATCH && (
                        <button
                          type="button"
                          disabled={processingMedia}
                          onClick={() => photoInputRef.current?.click()}
                          title="Ajouter une autre photo sans publier"
                          aria-label="Ajouter une autre photo"
                          className="w-11 h-14 rounded-lg border-2 border-dashed border-lk-accent-line/45 hover:border-lk-accent-line bg-lk-accent-tint/10 text-lk-accent flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer"
                        >
                          <Plus className="w-4 h-4" aria-hidden="true" />
                          <span className="text-[8.5px] font-bold">Photo</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Quick Camera / Add / Retouch Row */}
                  {storyType === 'photo' && (
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      <button
                        type="button"
                        disabled={processingMedia}
                        onClick={() => cameraPhotoInputRef.current?.click()}
                        className="px-2.5 py-1.5 rounded-lg bg-lk-track hover:bg-lk-track-hover text-[11px] font-semibold text-lk-ink inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                        <span>Caméra</span>
                      </button>
                      <button
                        type="button"
                        disabled={processingMedia || photoItems.length >= MAX_STORY_PHOTOS_BATCH}
                        onClick={() => photoInputRef.current?.click()}
                        className="px-2.5 py-1.5 rounded-lg bg-lk-track hover:bg-lk-track-hover text-[11px] font-semibold text-lk-ink inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Plus className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                        <span>{photoItems.length > 0 ? 'Ajouter' : 'Choisir'}</span>
                      </button>
                      {activePhotoItem && (
                        <button
                          type="button"
                          onClick={() => setEditingPhotoIdx(safeActiveIdx)}
                          className="px-2.5 py-1.5 rounded-lg bg-lk-accent-tint/12 hover:bg-lk-accent-tint/20 border border-lk-accent-line/25 text-[11px] font-semibold text-lk-accent inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Retoucher</span>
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
                        className="px-2.5 py-1.5 rounded-lg bg-lk-track hover:bg-lk-track-hover text-[11px] font-semibold text-lk-ink inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                        <span>Filmer</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowVideoLinkInput((v) => !v)}
                        className="px-2.5 py-1.5 rounded-lg bg-lk-track hover:bg-lk-track-hover text-[11px] font-semibold text-lk-ink-muted cursor-pointer"
                      >
                        {showVideoLinkInput ? 'Masquer lien' : 'Lien HTTPS'}
                      </button>
                    </div>
                  )}
              </div>

              {/* Simplified Right Column */}
              <div className="sm:col-span-7 space-y-3">
                {storyType === 'photo' && photoItems.length > 1 && (
                  <p className="text-[11.5px] font-medium text-lk-accent">
                    {photoItems.length} photos prêtes · touchez une miniature pour la retoucher
                  </p>
                )}

                {storyType === 'video' && showVideoLinkInput && (
                  <input
                    type="url"
                    value={videoHttpsInput}
                    onChange={(e) => {
                      setVideoHttpsInput(e.target.value);
                      if (e.target.value.trim()) setVideoDataUrl('');
                    }}
                    placeholder="https://.../ma-video.mp4"
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-lk-border bg-lk-canvas-alt focus:bg-lk-surface text-xs text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                  />
                )}

                {storyType === 'video' && videoDataUrl && (
                  <div className="flex items-center justify-between text-[11px] text-lk-accent bg-lk-accent-tint/12 border border-lk-accent-line/25 px-3 py-1.5 rounded-xl">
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
                    className="w-full px-3 py-2.5 rounded-xl border border-lk-border bg-lk-canvas-alt focus:bg-lk-surface text-xs sm:text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line resize-none"
                  />
                  {storyType === 'text' && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {QUICK_TEXT_PROMPTS.map((sample) => (
                        <button
                          key={sample}
                          type="button"
                          onClick={() => handleCaptionInputChange(sample)}
                          className="px-2 py-1 rounded-lg bg-lk-surface-soft hover:bg-lk-track border border-lk-border text-[10.5px] text-lk-ink cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3 inline mr-1 text-lk-accent" aria-hidden="true" />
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
                            active ? 'border-lk-accent scale-110 shadow' : 'border-lk-border shadow-sm'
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
                        ? 'border-lk-accent-line bg-lk-accent-tint/15 text-lk-accent'
                        : 'border-lk-border bg-lk-surface-soft text-lk-ink hover:bg-lk-track'
                    }`}
                  >
                    <Music2 className="w-3.5 h-3.5 text-lk-danger-border shrink-0" aria-hidden="true" />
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
                          ? 'border-lk-accent-line bg-lk-accent-tint/15 text-lk-accent'
                          : 'border-lk-border bg-lk-surface-soft text-lk-ink hover:bg-lk-track'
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
                        ? 'border-lk-accent-line bg-lk-accent-tint/15 text-lk-accent'
                        : 'border-lk-border bg-lk-surface-soft text-lk-ink hover:bg-lk-track'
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
                  <div className="p-3 rounded-2xl border border-lk-border bg-lk-surface-soft space-y-2.5">
                    <StoryYouTubePicker
                      value={storyMusic}
                      onChange={setStoryMusic}
                      theme="light"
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
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-lk-border bg-lk-canvas-alt text-xs text-lk-ink focus:outline-none focus:border-lk-accent-line"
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
                  <div className="p-2.5 rounded-xl border border-lk-border bg-lk-surface-soft flex flex-wrap items-center gap-2">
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
                              ? 'border-lk-accent-line bg-lk-track text-lk-ink'
                              : 'border-lk-border bg-lk-surface text-lk-ink-muted'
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
                  <div className="p-2.5 rounded-xl border border-lk-border bg-lk-surface-soft">
                    <select
                      value={selectedRoomId}
                      onChange={(e) => setSelectedRoomId(e.target.value)}
                      aria-label="Associer une annonce"
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-lk-border bg-lk-canvas-alt text-xs text-lk-ink focus:outline-none focus:border-lk-accent-line"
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
                <div className="flex items-center gap-1.5 text-[10.5px] text-lk-ink-muted">
                  <ShieldCheck className="w-3.5 h-3.5 text-lk-accent shrink-0" aria-hidden="true" />
                  <span>
                    {analyzingMedia
                      ? 'Vérification en cours…'
                      : 'Sans numéro personnel sur la story.'}
                  </span>
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    className="px-3 py-2.5 rounded-xl bg-lk-danger-bg/80 border border-lk-danger-border/35 text-xs font-medium text-lk-danger-text space-y-1"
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
              </div>
            </div>

            {/* Action Bar: Add Another Photo (without publishing) + TikTok Preview Step */}
            <div className="pt-2 border-t border-lk-border flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-4 rounded-xl border border-lk-border bg-lk-track hover:bg-lk-track-hover text-xs font-semibold text-lk-ink cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={submitting || processingMedia || verifyingForPreview}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-5 rounded-xl bg-lk-primary hover:bg-lk-primary-hover border border-lk-accent-line/25 text-white text-xs font-semibold cursor-pointer disabled:opacity-60 shadow-sm"
              >
                {processingMedia || verifyingForPreview ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>{verifyingForPreview ? 'Vérification…' : 'Préparation…'}</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" aria-hidden="true" />
                    <span>
                      Publier
                      {storyType === 'photo' && photoItems.length > 1
                        ? ` (${photoItems.length})`
                        : ''}
                    </span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {editingPhotoItem && editingPhotoIdx !== null && (
        <PhotoEditorModal
          source={editingPhotoItem.rawSource}
          mode="story"
          title={
            photoItems.length > 1
              ? `Story ${editingPhotoIdx + 1}/${photoItems.length}`
              : 'Éditeur de story'
          }
          queueBadge={
            photoItems.length > 1 ? `${editingPhotoIdx + 1}/${photoItems.length}` : undefined
          }
          storyMusic={{
            value: storyMusic,
            onChange: setStoryMusic,
          }}
          onConfirm={(editedDataUrl) => {
            const targetIdx = editingPhotoIdx;
            setPhotoItems((prev) =>
              prev.map((item, i) =>
                i === targetIdx ? { ...item, dataUrl: editedDataUrl } : item
              )
            );
            setEditingPhotoIdx(null);
            setDetectedSources((prev) => ({ ...prev, photo: false }));
            void runBackgroundMediaPreScan({ photos: [editedDataUrl] });
          }}
          onCancel={() => {
            const currentUrl = editingPhotoItem.dataUrl;
            setEditingPhotoIdx(null);
            if (currentUrl && !verifiedMediaSignaturesRef.current.has(`${currentUrl}|`)) {
              void runBackgroundMediaPreScan({ photos: [currentUrl] });
            }
          }}
        />
      )}
    </div>
  );
}
