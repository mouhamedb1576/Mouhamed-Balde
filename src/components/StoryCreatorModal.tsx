import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Building2,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Layers,
  LayoutGrid,
  Loader2,
  Music2,
  Palette,
  Pencil,
  Play,
  Plus,
  Scissors,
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
  type StoryMusicStyle,
  type StoryTextEffect,
  type StoryTextFont,
  type StoryType,
} from '../types';
import { compressImageFile } from '../utils/media';
import {
  COLLAGE_LAYOUT_OPTIONS,
  compileStoryCollageDataUrl,
  computeCollageCells,
  type StoryCollageLayout,
} from '../utils/storyCollage';
import { analyzeTextForSenegalPhoneNumbers } from '../utils/phoneDetector';
import { moderateMediaAgainstSenegalPhones } from '../utils/phoneModerationClient';
import { clampToMaxDigits, MAX_ALLOWED_DIGITS } from '../utils/textGuard';
import { formatFcfa } from '../utils/whatsapp';
import {
  buildYouTubeEmbedUrl,
  isValidYouTubeVideoId,
} from '../utils/youtube';
import { PhotoEditorModal } from './PhotoEditorModal';
import {
  cycleStoryMusicStyle,
  getStoryTextTypographyStyle,
  STORY_MUSIC_STYLE_OPTIONS,
  STORY_TEXT_COLORS,
  STORY_TEXT_EFFECT_OPTIONS,
  STORY_TEXT_FONT_OPTIONS,
  StoryStickerOverlay,
} from './StoryStickerOverlay';
import { StoryYouTubePicker, type StoryMusicValue } from './StoryYouTubePicker';
import {
  createBlobUrlFromDataUrl,
  getVideoMimeSubtype,
  probeVideoDataUrlPlayable,
} from '../utils/videoDataUrl';
import { VideoTrimmerModal } from './VideoTrimmerModal';

export interface StoryPublishPayload {
  storyType: StoryType;
  caption: string;
  bgStyle: StoryBgStyle;
  mediaUrl: string;
  mediaDurationSec: number;
  musicLabel: string;
  youtubeVideoId: string;
  youtubeTitle: string;
  youtubeStartSec: number;
  musicStyle?: StoryMusicStyle;
  musicPosX?: number;
  musicPosY?: number;
  textFont?: StoryTextFont;
  textEffect?: StoryTextEffect;
  textColor?: string;
  textScale?: number;
  textPosX?: number;
  textPosY?: number;
  roomId: string;
  roomTitle: string;
}

interface StoryCreatorModalProps {
  open: boolean;
  user: User | null;
  myRooms: Room[];
  allRooms: Room[];
  onClose: () => void;
  onSwitchToAd?: () => void;
  onPublishStory: (payload: StoryPublishPayload) => Promise<void>;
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
      if (typeof reader.result !== 'string') {
        reject(new Error('Impossible de lire le fichier vidéo.'));
        return;
      }
      const commaIdx = reader.result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Format vidéo encodé invalide.'));
        return;
      }
      const header = reader.result.slice(0, commaIdx);
      const b64 = reader.result.slice(commaIdx + 1).replace(/\s+/g, '');
      if (b64.length < 1000) {
        reject(new Error('Fichier vidéo vide ou corrompu.'));
        return;
      }
      const baseMimeMatch = header.match(/^data:video\/(mp4|webm|quicktime|3gpp|m4v|x-m4v)/i);
      const subtype = baseMimeMatch ? baseMimeMatch[1].toLowerCase() : 'mp4';
      resolve(`data:video/${subtype};base64,${b64}`);
    };
    reader.onerror = () => reject(new Error('Erreur de lecture du fichier vidéo.'));
    reader.readAsDataURL(file);
  });
}

function probeVideoDurationSec(fileOrSrc: File | string): Promise<number> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    const isFile = typeof fileOrSrc !== 'string';
    const src = isFile ? URL.createObjectURL(fileOrSrc) : fileOrSrc;
    const done = (sec: number) => {
      video.src = '';
      if (isFile) {
        URL.revokeObjectURL(src);
      }
      resolve(sec);
    };
    video.onloadedmetadata = () => {
      const d = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      done(Math.max(0, d));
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
  onSwitchToAd,
  onPublishStory,
  onRequireAuth,
}: StoryCreatorModalProps) {
  const [storyType, setStoryType] = useState<StoryType>('photo');
  const [caption, setCaption] = useState('');
  const [bgStyle, setBgStyle] = useState<StoryBgStyle>('emerald');

  // Multi-photo draft queue + automatic single-story Collage compilation when >= 2 photos
  const [photoItems, setPhotoItems] = useState<StoryPhotoDraft[]>([]);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [editingPhotoIdx, setEditingPhotoIdx] = useState<number | null>(null);
  const [collageEnabled, setCollageEnabled] = useState(true);
  const [collageLayout, setCollageLayout] = useState<StoryCollageLayout>('auto');
  const [compiledCollageUrl, setCompiledCollageUrl] = useState('');

  // Interactive 9:16 Stage Preview before final publication
  const [showTikTokPreview, setShowTikTokPreview] = useState(false);
  const [previewMuted, setPreviewMuted] = useState(false);
  const [previewVideoPaused, setPreviewVideoPaused] = useState(false);
  const [previewVideoError, setPreviewVideoError] = useState(false);
  const [previewVideoErrorDetail, setPreviewVideoErrorDetail] = useState('');
  const [previewForceRawVideo, setPreviewForceRawVideo] = useState(false);
  const [previewTool, setPreviewTool] = useState<'none' | 'text' | 'music' | 'layout'>('none');

  // Draggable & Customizable Music Sticker
  const [musicStyle, setMusicStyle] = useState<StoryMusicStyle>('card');
  const [musicPosX, setMusicPosX] = useState(0.5);
  const [musicPosY, setMusicPosY] = useState(0.72);

  // Draggable & Customizable Text Sticker (Fonts, Neon Glow, Color, Size)
  const [textFont, setTextFont] = useState<StoryTextFont>('modern');
  const [textEffect, setTextEffect] = useState<StoryTextEffect>('none');
  const [textColor, setTextColor] = useState('#FFFFFF');
  const [textScale, setTextScale] = useState(1);
  const [textPosX, setTextPosX] = useState(0.5);
  const [textPosY, setTextPosY] = useState(0.48);

  const [videoDataUrl, setVideoDataUrl] = useState('');
  const [videoBlobPreviewUrl, setVideoBlobPreviewUrl] = useState('');
  const [videoPosterUrl, setVideoPosterUrl] = useState('');
  const [videoHttpsInput, setVideoHttpsInput] = useState('');
  const [videoDurationSec, setVideoDurationSec] = useState(0);
  const [rawVideoFile, setRawVideoFile] = useState<File | null>(null);
  const [pendingVideoTrimFile, setPendingVideoTrimFile] = useState<File | null>(null);
  const [showVideoLinkInput, setShowVideoLinkInput] = useState(false);
  const [showInlineTextStyles, setShowInlineTextStyles] = useState(false);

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
  const previewVideoElRef = useRef<HTMLVideoElement | null>(null);
  const previewStageRef = useRef<HTMLDivElement | null>(null);
  const captionInputRef = useRef<HTMLTextAreaElement | null>(null);
  const verifiedMediaSignaturesRef = useRef<Set<string>>(new Set());
  const verifiedTextSigRef = useRef<string>('');
  const photoItemsCountRef = useRef(0);
  photoItemsCountRef.current = photoItems.length;

  const isCollageActive =
    storyType === 'photo' && photoItems.length >= 2 && collageEnabled;

  const safeActiveIdx =
    photoItems.length > 0 ? Math.min(activePhotoIdx, photoItems.length - 1) : 0;
  const activePhotoItem = photoItems[safeActiveIdx] ?? null;

  const { dragOffsetX, isDragging, consumeDidSwipe, swipeHandlers } = usePhotoSwipe({
    count: storyType === 'photo' && !isCollageActive ? photoItems.length : 0,
    activeIndex: safeActiveIdx,
    onChangeIndex: setActivePhotoIdx,
    resetKey: `${open}-${showTikTokPreview}-${isCollageActive}`,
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
    setPreviewTool('none');
    setEditingPhotoIdx(null);
    setPendingVideoTrimFile(null);
    setPublishProgressText('');
    setPreviewMuted(false);
    setDetectedSources({ photo: false, video: false, text: false });
  }, [open]);

  // Decode data:video/... URLs inside useEffect so React StrictMode never revokes a reused blob URL
  useEffect(() => {
    setPreviewVideoError(false);
    setPreviewVideoErrorDetail('');
    setPreviewVideoPaused(false);
    setPreviewForceRawVideo(false);
    if (!videoDataUrl) {
      setVideoBlobPreviewUrl('');
      return;
    }
    const blobUrl = createBlobUrlFromDataUrl(videoDataUrl);
    setVideoBlobPreviewUrl(blobUrl);
    return () => {
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
      }
    };
  }, [videoDataUrl]);

  // Compile 9:16 photo collage automatically whenever >= 2 photos & collageEnabled
  useEffect(() => {
    if (!open || !isCollageActive) {
      setCompiledCollageUrl('');
      return;
    }
    let cancelled = false;
    void compileStoryCollageDataUrl(
      photoItems.map((item) => item.dataUrl),
      {
        bgStyle,
        layout: collageLayout,
        maxBytes: MAX_STORY_IMAGE_DATA_URL_CHARS,
      }
    )
      .then((url) => {
        if (!cancelled) {
          setCompiledCollageUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCompiledCollageUrl('');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, isCollageActive, photoItems, bgStyle, collageLayout]);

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
        event.origin !== 'https://www.youtube.com' &&
        event.origin !== 'https://www.youtube-nocookie.com' &&
        event.origin !== 'https://youtube.com'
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
      if (editingPhotoIdx !== null || pendingVideoTrimFile !== null) return;
      e.preventDefault();
      if (showTikTokPreview) {
        setShowTikTokPreview(false);
        return;
      }
      onClose();
    };
    window.addEventListener('lk-back-press', handleBack);
    return () => window.removeEventListener('lk-back-press', handleBack);
  }, [open, editingPhotoIdx, pendingVideoTrimFile, showTikTokPreview, onClose]);

  if (!open) return null;

  const selectedRoom = selectableRooms.find((r) => r.id === selectedRoomId) ?? null;
  const activeVideoUrl = videoDataUrl || videoHttpsInput.trim();
  const effectiveVideoPreviewSrc = videoDataUrl
    ? previewForceRawVideo
      ? videoDataUrl
      : videoBlobPreviewUrl
    : activeVideoUrl;
  const currentBg = STORY_BG_STYLES[bgStyle];

  const focusFloatingTextInput = () => {
    setErrorMsg(null);
    setActiveDrawer('none');
    setShowInlineTextStyles(true);
    window.setTimeout(() => {
      captionInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      captionInputRef.current?.focus();
    }, 60);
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
    const hasVideoExt = /\.(mp4|webm|mov|m4v|3gp)$/i.test(file.name);
    if (!file.type.startsWith('video/') && !hasVideoExt) {
      setErrorMsg('Veuillez choisir un fichier vidéo valide (MP4, WebM, MOV).');
      return;
    }

    setProcessingMedia(true);
    try {
      setRawVideoFile(file);
      const duration = await probeVideoDurationSec(file);
      const needsTrimOrCompress =
        duration <= 0 || duration > 45 || file.size > MAX_STORY_VIDEO_FILE_BYTES;

      if (needsTrimOrCompress) {
        // Long or heavy video: never abort — open the interactive trimmer with recommended durations (up to 45s)
        setPendingVideoTrimFile(file);
        return;
      }

      const dataUrl = await readFileAsDataUrl(file);
      if (dataUrl.length > MAX_STORY_VIDEO_DATA_URL_CHARS) {
        setPendingVideoTrimFile(file);
        return;
      }

      const directProbe = await probeVideoDataUrlPlayable(dataUrl, 3000);
      if (!directProbe.ok) {
        setPendingVideoTrimFile(file);
        return;
      }

      setStoryType('video');
      setVideoDataUrl(dataUrl);
      setVideoPosterUrl('');
      setVideoHttpsInput('');
      setVideoDurationSec(duration || Math.round(directProbe.duration) || 15);
      setDetectedSources((prev) => ({ ...prev, video: false }));
    } catch {
      // Fall back to interactive trimmer instead of quitting
      setPendingVideoTrimFile(file);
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
    setCollageEnabled(true);
    setCollageLayout('auto');
    setCompiledCollageUrl('');
    setShowTikTokPreview(false);
    setPreviewTool('none');
    setVideoDataUrl('');
    setVideoPosterUrl('');
    setVideoHttpsInput('');
    setVideoDurationSec(0);
    setRawVideoFile(null);
    setPendingVideoTrimFile(null);
    setShowInlineTextStyles(false);
    setSelectedRoomId('');
    setStoryMusic(EMPTY_MUSIC);
    setMusicStyle('card');
    setMusicPosX(0.5);
    setMusicPosY(0.72);
    setTextFont('modern');
    setTextEffect('none');
    setTextColor('#FFFFFF');
    setTextScale(1);
    setTextPosX(0.5);
    setTextPosY(0.48);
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
      setErrorMsg('Appuyez sur la caméra ou la galerie pour choisir au moins une photo.');
      return { ok: false, safeCaption, safeYoutubeTitle };
    }
    if (storyType === 'video') {
      if (!activeVideoUrl) {
        setErrorMsg('Choisissez une vidéo avant de continuer.');
        return { ok: false, safeCaption, safeYoutubeTitle };
      }
      if (
        videoDataUrl &&
        (videoDataUrl.length < 100 ||
          videoDataUrl.length > 750000 ||
          !/^data:video\/(mp4|webm|quicktime|3gpp|m4v|x-m4v)(;[a-zA-Z0-9,._=\- ]+)?;base64,[A-Za-z0-9+/=]/.test(
            videoDataUrl
          ))
      ) {
        setErrorMsg(
          'La vidéo préparée semble invalide ou trop volumineuse. Découpez un extrait plus court (ex. 15s ou 30s) ou choisissez une vidéo MP4.'
        );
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

  // Builds/returns the ready collage URL if multi-photo collage is enabled
  const ensureCollageUrlReady = async (): Promise<string> => {
    if (!isCollageActive) return '';
    if (compiledCollageUrl && compiledCollageUrl.length <= 225000) {
      return compiledCollageUrl;
    }
    const compiled = await compileStoryCollageDataUrl(
      photoItems.map((p) => p.dataUrl),
      {
        bgStyle,
        layout: collageLayout,
        maxBytes: MAX_STORY_IMAGE_DATA_URL_CHARS,
      }
    );
    setCompiledCollageUrl(compiled);
    return compiled;
  };

  // Helper: verifies caption, song title, photos (or compiled collage) and video against Senegal phone numbers
  const verifyStoryDraftBeforeShowOrPublish = async (
    safeCaption: string,
    safeYoutubeTitle: string,
    overrideCollageUrl?: string
  ): Promise<boolean> => {
    if (!user) return false;
    const photosToCheck =
      storyType === 'photo'
        ? isCollageActive && overrideCollageUrl
          ? !verifiedMediaSignaturesRef.current.has(`${overrideCollageUrl}|`)
            ? [overrideCollageUrl]
            : []
          : photoItems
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

  // Step 1: User taps Suivant -> compile collage if >= 2 photos, verify cleanly, open 9:16 Interactive Composer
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
    setPublishProgressText(isCollageActive ? 'Assemblage du collage…' : 'Vérification…');
    try {
      const collageUrl = isCollageActive ? await ensureCollageUrlReady() : '';
      setPublishProgressText('Vérification…');
      const ok = await verifyStoryDraftBeforeShowOrPublish(
        check.safeCaption,
        check.safeYoutubeTitle,
        collageUrl
      );
      if (!ok) return;
      if (storyType !== 'text' && textPosY === 0.48 && !caption.trim()) {
        setTextPosY(0.56);
      }
      setPreviewVideoError(false);
      setPreviewVideoPaused(false);
      setPreviewTool('none');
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

  // Step 2: Final confirmation from 9:16 interactive preview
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
      setPublishProgressText(isCollageActive ? 'Finalisation du collage…' : 'Vérification…');
      const collageUrl = isCollageActive ? await ensureCollageUrlReady() : '';
      setPublishProgressText('Vérification…');
      const ok = await verifyStoryDraftBeforeShowOrPublish(
        safeCaption,
        safeYoutubeTitle,
        collageUrl
      );
      if (!ok) {
        setShowTikTokPreview(false);
        return;
      }

      const finalDurationSec =
        storyType === 'video'
          ? Math.max(0, Math.min(45, videoDurationSec || 15))
          : storyMusic.videoId
            ? Math.max(15, Math.min(60, storyMusic.durationSec || 20))
            : 0;

      const hasMusicSticker =
        Boolean(storyMusic.videoId.trim()) ||
        (musicLabel.trim() !== '' && musicLabel !== 'Aucune ambiance');
      const hasTextSticker = Boolean(safeCaption);

      const sharedPayload: Omit<StoryPublishPayload, 'storyType' | 'mediaUrl'> = {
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
        ...(hasMusicSticker
          ? {
              musicStyle,
              musicPosX,
              musicPosY,
            }
          : {}),
        ...(hasTextSticker
          ? {
              textFont,
              textEffect,
              textColor,
              textScale,
              textPosX,
              textPosY,
            }
          : {}),
        roomId: selectedRoom?.id ?? '',
        roomTitle: selectedRoom
          ? clampToMaxDigits(selectedRoom.title, MAX_ALLOWED_DIGITS).trim().slice(0, 120)
          : '',
      };

      if (storyType === 'photo' && photoItems.length > 0) {
        if (isCollageActive && collageUrl) {
          // Multi-photo collage compiled into ONE single story
          setPublishProgressText('Publication du collage…');
          await onPublishStory({
            ...sharedPayload,
            storyType: 'photo',
            mediaUrl: collageUrl,
          });
        } else {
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
      const rawMsg = err instanceof Error ? err.message : '';
      const vidKb = activeVideoUrl ? Math.round(activeVideoUrl.length / 1024) : 0;
      const vidHeader = activeVideoUrl ? activeVideoUrl.slice(0, 28) : '';
      const friendlyMsg =
        /missing or insufficient permissions|permission-denied/i.test(rawMsg)
          ? storyType === 'video'
            ? `Refus de publication vidéo (${vidHeader}…, ~${vidKb} Ko, ${videoDurationSec || 15}s). Essayez un extrait MP4 de 15s–30s ou rechargez l’application.`
            : 'Autorisation insuffisante pour publier cette story. Vérifiez votre connexion ou votre compte vérifié.'
          : rawMsg || 'Impossible de publier la story pour le moment.';
      setErrorMsg(friendlyMsg);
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

      {/* Interactive 9:16 Instagram Story Composer Preview BEFORE Final Publication */}
      {showTikTokPreview ? (
        <div
          className="fixed inset-0 z-[62] bg-black flex items-center justify-center select-none"
          onClick={(e) => e.stopPropagation()}
        >
          <div
            ref={previewStageRef}
            className={`relative w-full h-full sm:h-[92vh] sm:max-w-[430px] sm:rounded-3xl overflow-hidden shadow-2xl ${currentBg.gradientClass} flex flex-col justify-between touch-pan-y`}
            {...swipeHandlers}
            onClick={(e) => {
              if (consumeDidSwipe()) return;
              if (previewTool !== 'none') {
                setPreviewTool('none');
              }
              if (storyType !== 'photo' || photoItems.length <= 1 || isCollageActive) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
              if (relX < 0.25) {
                setActivePhotoIdx((i) => Math.max(0, i - 1));
              } else if (relX > 0.75) {
                setActivePhotoIdx((i) => Math.min(photoItems.length - 1, i + 1));
              }
            }}
          >
            {/* Full-screen preview media: Compiled Single Collage OR Single/Multi Slides */}
            {storyType === 'photo' && photoItems.length > 0 && (
              isCollageActive ? (
                compiledCollageUrl ? (
                  <img
                    src={compiledCollageUrl}
                    alt={`Collage de ${photoItems.length} photos`}
                    draggable={false}
                    className="absolute inset-0 w-full h-full object-cover select-none pointer-events-none"
                  />
                ) : (
                  <div className="absolute inset-0 p-3 grid grid-cols-2 gap-1.5 pointer-events-none">
                    {photoItems.map((item, idx) => (
                      <img
                        key={item.id}
                        src={item.dataUrl}
                        alt={`Photo ${idx + 1}`}
                        className="w-full h-full object-cover rounded-xl"
                      />
                    ))}
                  </div>
                )
              ) : (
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
              )
            )}

            {storyType === 'video' && activeVideoUrl && (
              <>
                {videoPosterUrl && (
                  <img
                    src={videoPosterUrl}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
                  />
                )}
                {effectiveVideoPreviewSrc && (
                <video
                  key={effectiveVideoPreviewSrc}
                  ref={previewVideoElRef}
                  src={effectiveVideoPreviewSrc}
                  poster={videoPosterUrl || undefined}
                  className="absolute inset-0 w-full h-full object-cover"
                  autoPlay
                  loop
                  playsInline
                  preload="auto"
                  muted={previewMuted}
                  onLoadedData={(e) => {
                    setPreviewVideoError(false);
                    const vid = e.currentTarget;
                    vid.play().then(() => {
                      setPreviewVideoPaused(false);
                    }).catch(() => {
                      vid.muted = true;
                      setPreviewMuted(true);
                      vid.play().then(() => {
                        setPreviewVideoPaused(false);
                      }).catch(() => {
                        setPreviewVideoPaused(true);
                      });
                    });
                  }}
                  onPlay={() => setPreviewVideoPaused(false)}
                  onPause={() => setPreviewVideoPaused(true)}
                  onError={(e) => {
                    if (!previewForceRawVideo && videoBlobPreviewUrl && activeVideoUrl) {
                      setPreviewForceRawVideo(true);
                      return;
                    }
                    const errCode = e.currentTarget.error?.code;
                    const subtype = getVideoMimeSubtype(activeVideoUrl) || 'vidéo';
                    setPreviewVideoErrorDetail(
                      errCode ? `${subtype} · code ${errCode}` : subtype
                    );
                    setPreviewVideoError(true);
                    setPreviewVideoPaused(true);
                  }}
                />
                )}
                {previewVideoPaused && !previewVideoError && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      const vid = previewVideoElRef.current;
                      if (!vid) return;
                      void vid.play().then(() => {
                        setPreviewVideoPaused(false);
                      }).catch(() => {
                        vid.muted = true;
                        setPreviewMuted(true);
                        void vid.play().catch(() => {});
                      });
                    }}
                    aria-label="Lire la vidéo"
                    className="absolute inset-0 m-auto z-25 w-14 h-14 rounded-full bg-black/65 hover:bg-black/85 border border-white/30 text-white flex items-center justify-center shadow-xl cursor-pointer"
                  >
                    <Play className="w-6 h-6 ml-0.5" aria-hidden="true" />
                  </button>
                )}
                {previewVideoError && (
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute inset-x-4 top-1/2 -translate-y-1/2 z-30 p-3.5 rounded-2xl bg-black/85 border border-white/20 text-center space-y-2.5 text-white"
                  >
                    <div className="space-y-1">
                      <p className="text-xs font-medium">
                        Aperçu vidéo illisible sur cet appareil.
                      </p>
                      {previewVideoErrorDetail && (
                        <p className="text-[10.5px] text-white/65">
                          Format détecté : {previewVideoErrorDetail}
                        </p>
                      )}
                    </div>
                    {rawVideoFile && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowTikTokPreview(false);
                          setPendingVideoTrimFile(rawVideoFile);
                        }}
                        className="min-h-[36px] px-4 rounded-xl bg-[#25D366] text-[#052311] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Redécouper la vidéo</span>
                      </button>
                    )}
                  </div>
                )}
              </>
            )}

            {/* Background YouTube audio preview */}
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

            {/* Interactive Draggable & Tappable Music & Text Stickers */}
            <StoryStickerOverlay
              stageRef={previewStageRef}
              stageKey={`preview-${storyType}-${showTikTokPreview ? '1' : '0'}`}
              editable={true}
              caption={caption}
              textFont={textFont}
              textEffect={textEffect}
              textColor={textColor}
              textScale={textScale}
              textPosX={textPosX}
              textPosY={textPosY}
              hasMusic={
                Boolean(previewYoutubeId) ||
                (musicLabel.trim() !== '' && musicLabel !== 'Aucune ambiance')
              }
              youtubeVideoId={previewYoutubeId}
              musicTitle={
                previewYoutubeId
                  ? storyMusic.title || 'Musique YouTube'
                  : musicLabel
              }
              musicDurationSec={storyMusic.durationSec || 20}
              musicStartSec={previewYoutubeStartSec}
              musicStyle={musicStyle}
              musicPosX={musicPosX}
              musicPosY={musicPosY}
              isPlaying={true}
              isMuted={previewMuted}
              selectedSticker={
                previewTool === 'text'
                  ? 'text'
                  : previewTool === 'music'
                    ? 'music'
                    : 'none'
              }
              onTextPosChange={(nx, ny) => {
                setTextPosX(nx);
                setTextPosY(ny);
              }}
              onTextTap={() => setPreviewTool((t) => (t === 'text' ? 'none' : 'text'))}
              onMusicPosChange={(nx, ny) => {
                setMusicPosX(nx);
                setMusicPosY(ny);
              }}
              onMusicTap={() => {
                setMusicStyle((s) => cycleStoryMusicStyle(s));
                setPreviewTool('music');
              }}
            />

            {/* Left/Right Navigation Arrows when publishing separately (not collage) */}
            {storyType === 'photo' && photoItems.length > 1 && !isCollageActive && (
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

            {/* Top Studio Bar: Progress + Back + Aa Text + Music Style + Collage Layout + Mute */}
            <div
              className="relative z-30 px-3.5 pt-3.5 space-y-2.5"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {storyType === 'photo' && photoItems.length > 1 && !isCollageActive ? (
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
                    {isCollageActive
                      ? `Collage (${photoItems.length} photos · 1 story)`
                      : storyType === 'photo' && photoItems.length > 1
                        ? `${safeActiveIdx + 1}/${photoItems.length}`
                        : 'Glisser les stickers'}
                  </span>
                </span>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setPreviewTool((t) => (t === 'text' ? 'none' : 'text'))}
                    aria-label="Style et police du texte"
                    title="Texte, police et néon"
                    className={`w-9 h-9 rounded-full flex items-center justify-center backdrop-blur-sm cursor-pointer disabled:opacity-50 ${
                      previewTool === 'text'
                        ? 'bg-white text-black font-bold'
                        : 'bg-black/50 hover:bg-black/75 text-white'
                    }`}
                  >
                    <Type className="w-4 h-4" aria-hidden="true" />
                  </button>

                  {(Boolean(previewYoutubeId) || (musicLabel.trim() !== '' && musicLabel !== 'Aucune ambiance')) && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setPreviewTool((t) => (t === 'music' ? 'none' : 'music'))}
                      aria-label="Style du sticker musical"
                      title="Forme du sticker musical"
                      className={`w-9 h-9 rounded-full flex items-center justify-center backdrop-blur-sm cursor-pointer disabled:opacity-50 ${
                        previewTool === 'music'
                          ? 'bg-white text-black'
                          : 'bg-black/50 hover:bg-black/75 text-white'
                      }`}
                    >
                      <Music2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}

                  {isCollageActive && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setPreviewTool((t) => (t === 'layout' ? 'none' : 'layout'))}
                      aria-label="Disposition du collage"
                      title="Disposition du collage"
                      className={`w-9 h-9 rounded-full flex items-center justify-center backdrop-blur-sm cursor-pointer disabled:opacity-50 ${
                        previewTool === 'layout'
                          ? 'bg-white text-black'
                          : 'bg-black/50 hover:bg-black/75 text-white'
                      }`}
                    >
                      <LayoutGrid className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}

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

            {/* Bottom Interactive Tool Controls + Queued Strip + Publish Confirmation */}
            <div
              className="relative z-30 px-3.5 pb-5 pt-2 space-y-2.5 mt-auto"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {/* Instagram Text Style Drawer (Font, Glow/Effect, Color, Scale & Live Text Edit) */}
              {previewTool === 'text' && (
                <div className="p-3 rounded-2xl bg-black/80 border border-white/20 backdrop-blur-md space-y-2.5 text-white">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={220}
                      value={caption}
                      onChange={(e) => handleCaptionInputChange(e.target.value)}
                      placeholder="Ajouter ou modifier le texte…"
                      className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-white/10 border border-white/20 text-xs text-white placeholder:text-white/50 focus:outline-none focus:border-white/60"
                    />
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setTextScale((s) => Math.max(0.75, Math.round((s - 0.15) * 100) / 100))}
                        aria-label="Réduire la taille du texte"
                        className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold cursor-pointer"
                      >
                        A-
                      </button>
                      <button
                        type="button"
                        onClick={() => setTextScale((s) => Math.min(1.65, Math.round((s + 0.15) * 100) / 100))}
                        aria-label="Agrandir la taille du texte"
                        className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold cursor-pointer"
                      >
                        A+
                      </button>
                    </div>
                  </div>

                  {/* Font Selector */}
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {STORY_TEXT_FONT_OPTIONS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTextFont(f.id)}
                        className={`px-2.5 py-1 rounded-full text-[11px] shrink-0 cursor-pointer border transition-colors ${f.className} ${
                          textFont === f.id
                            ? 'bg-white text-black border-white'
                            : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  {/* Glow & Backdrop Effects */}
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {STORY_TEXT_EFFECT_OPTIONS.map((ef) => (
                      <button
                        key={ef.id}
                        type="button"
                        onClick={() => setTextEffect(ef.id)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer border transition-colors ${
                          textEffect === ef.id
                            ? 'bg-[#25D366] text-[#052311] border-[#25D366]'
                            : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
                        }`}
                      >
                        {ef.label}
                      </button>
                    ))}
                  </div>

                  {/* Color Swatches */}
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
                    {STORY_TEXT_COLORS.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setTextColor(c.hex)}
                        aria-label={c.label}
                        className={`w-6 h-6 rounded-full shrink-0 border-2 cursor-pointer transition-transform ${
                          textColor === c.hex ? 'border-white scale-115 shadow' : 'border-white/35'
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Music Sticker Shape Drawer (Carte · Platine · Défilé · Minimal) */}
              {previewTool === 'music' && (
                <div className="p-2.5 rounded-2xl bg-black/80 border border-white/20 backdrop-blur-md space-y-2 text-white">
                  <div className="flex items-center justify-between text-[11px] text-white/75 px-1">
                    <span>Style du sticker musical</span>
                    <span>Glissez le sticker pour le placer</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {STORY_MUSIC_STYLE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setMusicStyle(opt.id)}
                        className={`min-h-[34px] px-2 py-1 rounded-xl text-[11px] font-bold cursor-pointer border transition-colors ${
                          musicStyle === opt.id
                            ? 'bg-white text-black border-white'
                            : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Collage Layout Picker inside 9:16 Preview */}
              {previewTool === 'layout' && isCollageActive && (
                <div className="p-2.5 rounded-2xl bg-black/80 border border-white/20 backdrop-blur-md space-y-2 text-white">
                  <div className="flex items-center justify-between text-[11px] text-white/75 px-1">
                    <span>Disposition du collage</span>
                    <span>1 story compilée</span>
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {COLLAGE_LAYOUT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCollageLayout(opt.id)}
                        className={`min-h-[32px] px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer border ${
                          collageLayout === opt.id
                            ? 'bg-white text-black border-white'
                            : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Linked Room preview card */}
              {selectedRoom && previewTool === 'none' && (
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

              {/* Queued Photo Strip inside Preview (tap a photo to edit/retouch or remove) */}
              {storyType === 'photo' && photoItems.length > 0 && previewTool === 'none' && (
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

              {/* Action Row: Back to Edit + Final Confirm Publish */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowTikTokPreview(false)}
                  className="min-h-[46px] px-4 rounded-2xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 backdrop-blur-sm cursor-pointer disabled:opacity-50"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Modifier</span>
                </button>
                <button
                  type="button"
                  disabled={
                    submitting ||
                    processingMedia ||
                    analyzingMedia ||
                    (storyType === 'video' && previewVideoError)
                  }
                  onClick={() => void handleFinalPublish()}
                  className="flex-1 min-h-[46px] px-5 rounded-2xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#052311] text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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
                        {isCollageActive
                          ? 'Publier le collage (1 story)'
                          : storyType === 'photo' && photoItems.length > 1
                            ? `Publier (${photoItems.length} stories)`
                            : 'Confirmer et publier'}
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
          className="bg-lk-surface w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-lg sm:rounded-3xl border border-lk-border shadow-2xl overflow-hidden flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Instagram-style Add-to-Story Top Bar */}
          <div className="px-3.5 py-2.5 border-b border-lk-border flex items-center justify-between gap-2 bg-lk-canvas shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="w-11 h-11 flex items-center justify-center rounded-full text-lk-ink hover:bg-lk-track transition-colors cursor-pointer shrink-0"
              aria-label="Fermer"
            >
              <X className="w-6 h-6" aria-hidden="true" />
            </button>

            <h2 className="text-base font-bold text-lk-ink tracking-tight truncate text-center">
              Ajouter une story
            </h2>

            <button
              type="button"
              onClick={() => toggleDrawer('color')}
              aria-label="Couleurs de fond"
              title="Couleurs de fond"
              className={`w-11 h-11 flex items-center justify-center rounded-full transition-colors cursor-pointer shrink-0 ${
                activeDrawer === 'color'
                  ? 'bg-lk-accent-tint/18 text-lk-accent'
                  : 'text-lk-ink hover:bg-lk-track'
              }`}
            >
              <Palette className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {/* Scrollable Instagram Story Studio Body */}
          <form
            id="story-creator-form"
            onSubmit={(e) => void handleVerifyThenOpenPreview(e)}
            className="flex-1 overflow-y-auto bg-lk-canvas flex flex-col"
          >
            {/* 4 Square Studio Shortcut Tiles (Modèles · Effets · Musique · Collage) */}
            <div className="px-3 pt-3 pb-2 grid grid-cols-4 gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (
                    (storyType === 'video' && activeVideoUrl) ||
                    (storyType === 'photo' && photoItems.length > 0)
                  ) {
                    focusFloatingTextInput();
                    return;
                  }
                  setStoryType('text');
                  setErrorMsg(null);
                  setActiveDrawer('none');
                }}
                className={`rounded-2xl border py-2.5 px-1.5 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  storyType === 'text' || showInlineTextStyles
                    ? 'bg-lk-accent-tint/15 border-lk-accent-line text-lk-accent'
                    : 'bg-lk-surface-soft border-lk-border text-lk-ink hover:bg-lk-track'
                }`}
              >
                <span className="w-8 h-8 rounded-xl bg-lk-track flex items-center justify-center">
                  <Type className="w-4 h-4 text-lk-accent" aria-hidden="true" />
                </span>
                <span className="text-[11px] font-semibold truncate max-w-full">
                  {(storyType === 'video' && activeVideoUrl) ||
                  (storyType === 'photo' && photoItems.length > 0)
                    ? 'Texte'
                    : 'Modèles'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (storyType === 'video' && activeVideoUrl) {
                    focusFloatingTextInput();
                    return;
                  }
                  if (storyType !== 'photo') {
                    setStoryType('photo');
                  }
                  if (activePhotoItem) {
                    setEditingPhotoIdx(safeActiveIdx);
                  } else {
                    photoInputRef.current?.click();
                  }
                }}
                className={`rounded-2xl border py-2.5 px-1.5 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  activePhotoItem
                    ? 'bg-lk-surface-soft border-lk-accent-line/50 text-lk-ink hover:bg-lk-track'
                    : 'bg-lk-surface-soft border-lk-border text-lk-ink hover:bg-lk-track'
                }`}
              >
                <span className="w-8 h-8 rounded-xl bg-lk-track flex items-center justify-center">
                  <Sparkles className="w-4 h-4 text-amber-400" aria-hidden="true" />
                </span>
                <span className="text-[11px] font-semibold truncate max-w-full">Effets</span>
              </button>

              <button
                type="button"
                onClick={() => toggleDrawer('music')}
                className={`rounded-2xl border py-2.5 px-1.5 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  activeDrawer === 'music' || storyMusic.videoId
                    ? 'bg-lk-accent-tint/15 border-lk-accent-line text-lk-accent'
                    : 'bg-lk-surface-soft border-lk-border text-lk-ink hover:bg-lk-track'
                }`}
              >
                <span className="relative w-8 h-8 rounded-xl bg-lk-track flex items-center justify-center">
                  <Music2 className="w-4 h-4 text-rose-400" aria-hidden="true" />
                </span>
                <span className="text-[11px] font-semibold truncate max-w-full">
                  {storyMusic.videoId ? 'Musique ✓' : 'Musique'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStoryType('photo');
                  setCollageEnabled(true);
                  if (photoItems.length < 2) {
                    photoInputRef.current?.click();
                  }
                }}
                className={`rounded-2xl border py-2.5 px-1.5 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  isCollageActive
                    ? 'bg-lk-accent-tint/15 border-lk-accent-line text-lk-accent'
                    : 'bg-lk-surface-soft border-lk-border text-lk-ink hover:bg-lk-track'
                }`}
              >
                <span className="w-8 h-8 rounded-xl bg-lk-track flex items-center justify-center">
                  <LayoutGrid className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                </span>
                <span className="text-[11px] font-semibold truncate max-w-full">Collage</span>
              </button>
            </div>

            {/* Expandable Drawers (Music + Style / Color / Linked Room) */}
            {activeDrawer === 'music' && (
              <div className="mx-3 mb-2 p-3 rounded-2xl border border-lk-border bg-lk-surface-soft space-y-2.5">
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

                {/* Instagram Music Shape Selector */}
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold text-lk-ink-muted">
                    Forme du sticker sur la story (déplaçable à l’étape suivante)
                  </p>
                  <div className="grid grid-cols-4 gap-1.5">
                    {STORY_MUSIC_STYLE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setMusicStyle(opt.id)}
                        className={`min-h-[32px] px-2 py-1 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                          musicStyle === opt.id
                            ? 'bg-lk-primary text-white border-lk-primary'
                            : 'bg-lk-surface text-lk-ink border-lk-border hover:bg-lk-track'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeDrawer === 'color' && (
              <div className="mx-3 mb-2 p-2.5 rounded-2xl border border-lk-border bg-lk-surface-soft flex flex-wrap items-center gap-2">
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
              <div className="mx-3 mb-2 p-2.5 rounded-2xl border border-lk-border bg-lk-surface-soft">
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

            {/* Collage Preview Strip when 2+ Photos Selected */}
            {storyType === 'photo' && photoItems.length >= 2 && (
              <div className="mx-3 mb-2 p-3 rounded-2xl border border-lk-border bg-lk-surface-soft space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-lk-ink">
                      {collageEnabled
                        ? `Collage de ${photoItems.length} photos (1 seule story)`
                        : `${photoItems.length} photos séparées`}
                    </p>
                    <p className="text-[11px] text-lk-ink-muted">
                      {collageEnabled
                        ? 'Toutes vos photos sont assemblées dans un seul cadre 9:16.'
                        : 'Chaque photo crée une story distincte.'}
                    </p>
                  </div>

                  <div className="inline-flex items-center p-0.5 rounded-lg bg-lk-track border border-lk-border shrink-0">
                    <button
                      type="button"
                      onClick={() => setCollageEnabled(true)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                        collageEnabled
                          ? 'bg-lk-primary text-white shadow-sm'
                          : 'text-lk-ink-muted hover:text-lk-ink'
                      }`}
                    >
                      Collage
                    </button>
                    <button
                      type="button"
                      onClick={() => setCollageEnabled(false)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                        !collageEnabled
                          ? 'bg-lk-surface text-lk-ink shadow-sm'
                          : 'text-lk-ink-muted hover:text-lk-ink'
                      }`}
                    >
                      Séparées
                    </button>
                  </div>
                </div>

                {collageEnabled && (
                  <div className="flex items-center gap-3">
                    {/* Live Mini 9:16 Collage Schematic Preview */}
                    <div
                      className={`relative w-16 aspect-[9/16] rounded-xl overflow-hidden shrink-0 border border-white/25 shadow ${currentBg.gradientClass}`}
                    >
                      {computeCollageCells(photoItems.length, collageLayout).map((cell, idx) => {
                        const photo = photoItems[idx];
                        if (!photo) return null;
                        return (
                          <img
                            key={photo.id}
                            src={photo.dataUrl}
                            alt=""
                            style={{
                              left: `${cell.x * 100}%`,
                              top: `${cell.y * 100}%`,
                              width: `${cell.w * 100}%`,
                              height: `${cell.h * 100}%`,
                            }}
                            className="absolute object-cover rounded-[3px] border border-white/20"
                          />
                        );
                      })}
                    </div>

                    {/* Collage Layout Chips */}
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <p className="text-[11px] font-semibold text-lk-ink-muted">
                        Disposition du collage
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {COLLAGE_LAYOUT_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setCollageLayout(opt.id)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                              collageLayout === opt.id
                                ? 'bg-lk-primary text-white border-lk-primary'
                                : 'bg-lk-surface text-lk-ink border-lk-border hover:bg-lk-track'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Clean Mobile-Safe Mode Tabs + Action Buttons */}
            <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'photo', label: photoItems.length > 0 ? `Photos (${photoItems.length})` : 'Photos' },
                    { id: 'video', label: 'Vidéo' },
                    { id: 'text', label: 'Texte' },
                  ] as const
                ).map(({ id, label }) => {
                  const active = storyType === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        if (
                          id === 'text' &&
                          ((storyType === 'video' && activeVideoUrl) ||
                            (storyType === 'photo' && photoItems.length > 0))
                        ) {
                          focusFloatingTextInput();
                          return;
                        }
                        setStoryType(id);
                        setErrorMsg(null);
                        if (id === 'text') setActiveDrawer('none');
                      }}
                      className={`min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[13px] font-bold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                        active
                          ? 'bg-lk-surface-soft text-lk-ink border border-lk-border'
                          : 'text-lk-ink-muted hover:text-lk-ink border border-transparent'
                      }`}
                    >
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                <button
                  type="button"
                  onClick={() => toggleDrawer('room')}
                  className={`min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    activeDrawer === 'room' || selectedRoom
                      ? 'border-lk-accent-line bg-lk-accent-tint/15 text-lk-accent'
                      : 'border-lk-border bg-lk-surface-soft hover:bg-lk-track text-lk-ink'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{selectedRoom ? 'Annonce ✓' : 'Annonce'}</span>
                </button>

                {storyType !== 'text' && (
                  <button
                    type="button"
                    disabled={processingMedia || (storyType === 'photo' && photoItems.length >= MAX_STORY_PHOTOS_BATCH)}
                    onClick={() => {
                      if (storyType === 'photo') photoInputRef.current?.click();
                      else videoInputRef.current?.click();
                    }}
                    className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-lk-border bg-lk-surface-soft hover:bg-lk-track text-[11px] font-semibold text-lk-ink transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{storyType === 'photo' ? 'Sélectionner' : 'Changer'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* 3-Column Instagram Gallery / Studio Grid */}
            {storyType === 'photo' && (
              <div className="px-0.5 grid grid-cols-3 gap-0.5 shrink-0">
                {/* Tile 1: Dark Camera Capture Tile */}
                <button
                  type="button"
                  disabled={processingMedia || photoItems.length >= MAX_STORY_PHOTOS_BATCH}
                  onClick={() => cameraPhotoInputRef.current?.click()}
                  aria-label="Prendre une photo avec la caméra"
                  className="aspect-[3/4] bg-[#202328] hover:bg-[#282C33] text-white flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Camera className="w-8 h-8" aria-hidden="true" />
                  <span className="text-[11px] font-medium text-white/80">Caméra</span>
                </button>

                {/* Selected Photos inside the 3-column grid */}
                {photoItems.map((item, idx) => {
                  const isSelected = idx === safeActiveIdx;
                  return (
                    <div
                      key={item.id}
                      className={`relative aspect-[3/4] bg-lk-track overflow-hidden group ${
                        isSelected ? 'ring-2 ring-inset ring-lk-accent-line' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActivePhotoIdx(idx)}
                        className="w-full h-full block cursor-pointer"
                        aria-label={`Sélectionner la photo ${idx + 1}`}
                      >
                        <img
                          src={item.dataUrl}
                          alt={`Photo ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                      </button>

                      {/* Instagram Multi-select Order Circle */}
                      <span
                        className={`pointer-events-none absolute top-1.5 left-1.5 w-6 h-6 rounded-full text-[11px] font-bold tabular-nums flex items-center justify-center shadow ${
                          isSelected
                            ? 'bg-lk-primary text-white border border-white/60'
                            : 'bg-black/60 text-white border border-white/40'
                        }`}
                      >
                        {idx + 1}
                      </span>

                      {/* Remove Photo X */}
                      <button
                        type="button"
                        onClick={() => handleRemovePhotoAt(idx)}
                        aria-label={`Retirer la photo ${idx + 1}`}
                        className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 hover:bg-[#991B1B] text-white flex items-center justify-center border border-white/25 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>

                      {/* Retouch Button */}
                      <button
                        type="button"
                        onClick={() => setEditingPhotoIdx(idx)}
                        aria-label={`Retoucher la photo ${idx + 1}`}
                        className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/70 hover:bg-black/90 text-white text-[10px] font-semibold border border-white/20 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" aria-hidden="true" />
                        <span>Retoucher</span>
                      </button>
                    </div>
                  );
                })}

                {/* Empty / Add More Tiles matching 3-column Instagram gallery */}
                {photoItems.length < MAX_STORY_PHOTOS_BATCH && (
                  <button
                    type="button"
                    disabled={processingMedia}
                    onClick={() => photoInputRef.current?.click()}
                    className="aspect-[3/4] bg-lk-surface-soft hover:bg-lk-track border border-dashed border-lk-border text-lk-ink flex flex-col items-center justify-center gap-1.5 p-2 text-center cursor-pointer disabled:opacity-50"
                  >
                    <ImagePlus className="w-7 h-7 text-lk-accent" aria-hidden="true" />
                    <span className="text-[11px] font-semibold leading-tight">
                      {photoItems.length === 0 ? 'Galerie' : 'Ajouter'}
                    </span>
                  </button>
                )}

                {photoItems.length === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setStoryType('text');
                      setActiveDrawer('none');
                    }}
                    className={`aspect-[3/4] ${currentBg.gradientClass} text-white flex flex-col items-center justify-center gap-1.5 p-2 text-center cursor-pointer`}
                  >
                    <Type className="w-7 h-7" aria-hidden="true" />
                    <span className="text-[11px] font-semibold leading-tight drop-shadow">
                      Story Texte
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Video Mode Stage */}
            {storyType === 'video' && (
              <div className="px-3 space-y-2.5">
                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    disabled={processingMedia}
                    onClick={() => cameraVideoInputRef.current?.click()}
                    className="aspect-[3/4] rounded-xl bg-[#202328] hover:bg-[#282C33] text-white flex flex-col items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-7 h-7" aria-hidden="true" />
                    <span className="text-[11px] font-semibold">Filmer</span>
                  </button>

                  {activeVideoUrl ? (
                    <div className="col-span-2 relative aspect-[3/2] rounded-xl overflow-hidden bg-black border border-lk-border">
                      {videoPosterUrl && (
                        <img
                          src={videoPosterUrl}
                          alt=""
                          aria-hidden="true"
                          className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
                        />
                      )}
                      {effectiveVideoPreviewSrc && (
                        <video
                          key={effectiveVideoPreviewSrc}
                          src={effectiveVideoPreviewSrc}
                          poster={videoPosterUrl || undefined}
                          className="relative w-full h-full object-cover"
                          autoPlay
                          muted
                          loop
                          playsInline
                          preload="auto"
                        />
                      )}
                      {caption.trim().length > 0 && (() => {
                        const styled = getStoryTextTypographyStyle(
                          textFont,
                          textEffect,
                          textColor,
                          Math.min(0.75, Math.max(0.55, textScale * 0.65))
                        );
                        return (
                          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-3 text-center">
                            <p
                              className={`leading-snug break-words line-clamp-3 ${styled.className}`}
                              style={styled.style}
                            >
                              {caption.trim()}
                            </p>
                          </div>
                        );
                      })()}
                      {rawVideoFile && (
                        <button
                          type="button"
                          onClick={() => setPendingVideoTrimFile(rawVideoFile)}
                          aria-label="Découper cette vidéo"
                          className="absolute top-2 left-2 h-7 px-2.5 rounded-full bg-black/75 hover:bg-black/90 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer border border-white/25"
                        >
                          <Scissors className="w-3 h-3 text-[#25D366]" aria-hidden="true" />
                          <span>Découper</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setVideoDataUrl('');
                          setVideoPosterUrl('');
                          setVideoHttpsInput('');
                          setVideoDurationSec(0);
                          setRawVideoFile(null);
                        }}
                        aria-label="Retirer la vidéo"
                        className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/75 text-white flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={processingMedia}
                      onClick={() => videoInputRef.current?.click()}
                      className="col-span-2 rounded-xl bg-lk-surface-soft hover:bg-lk-track border border-dashed border-lk-border text-lk-ink flex flex-col items-center justify-center gap-1.5 p-4 cursor-pointer"
                    >
                      <Video className="w-7 h-7 text-lk-accent" aria-hidden="true" />
                      <span className="text-xs font-semibold">
                        Importer une vidéo (45 s max)
                      </span>
                      <span className="text-[10.5px] text-lk-ink-muted">
                        Découpe proposée si la vidéo dépasse 45 s
                      </span>
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowVideoLinkInput((v) => !v)}
                    className="text-xs font-semibold text-lk-accent hover:underline cursor-pointer"
                  >
                    {showVideoLinkInput ? 'Masquer le lien HTTPS' : '+ Ou coller un lien vidéo HTTPS'}
                  </button>
                  <div className="flex items-center gap-2">
                    {rawVideoFile && videoDataUrl && (
                      <button
                        type="button"
                        onClick={() => setPendingVideoTrimFile(rawVideoFile)}
                        className="text-xs font-semibold text-lk-accent hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Scissors className="w-3 h-3" aria-hidden="true" />
                        <span>Redécouper</span>
                      </button>
                    )}
                    {videoDataUrl && (
                      <span className="text-[11px] font-medium text-lk-accent tabular-nums">
                        Prête ({videoDurationSec || 15} s)
                      </span>
                    )}
                  </div>
                </div>

                {showVideoLinkInput && (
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
              </div>
            )}

            {/* Text Mode Stage with Live Font & Neon Preview */}
            {storyType === 'text' && (
              <div className="px-3 space-y-2.5">
                <div
                  className={`relative rounded-2xl overflow-hidden ${currentBg.gradientClass} p-5 min-h-[160px] flex flex-col items-center justify-center text-center shadow-inner`}
                >
                  {(() => {
                    const styled = getStoryTextTypographyStyle(
                      textFont,
                      textEffect,
                      textColor,
                      textScale
                    );
                    return (
                      <p
                        className={`leading-snug break-words ${styled.className}`}
                        style={styled.style}
                      >
                        {caption.trim() || 'Votre message ici…'}
                      </p>
                    );
                  })()}
                  {selectedRoom && (
                    <div className="mt-3 px-2.5 py-1 rounded-lg bg-lk-surface/92 border border-lk-border text-lk-ink flex items-center gap-1.5 shadow">
                      <Building2 className="w-3 h-3 text-lk-accent shrink-0" aria-hidden="true" />
                      <span className="text-[10.5px] font-bold truncate">{selectedRoom.title}</span>
                    </div>
                  )}
                </div>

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
                        className={`w-8 h-8 rounded-full border-2 transition cursor-pointer ${
                          active ? 'border-lk-accent scale-110 shadow' : 'border-lk-border shadow-sm'
                        }`}
                        style={{ backgroundColor: preset.swatchHex }}
                        aria-label={preset.label}
                      />
                    );
                  })}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {QUICK_TEXT_PROMPTS.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => handleCaptionInputChange(sample)}
                      className="px-2.5 py-1 rounded-lg bg-lk-surface-soft hover:bg-lk-track border border-lk-border text-[11px] text-lk-ink cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3 inline mr-1 text-lk-accent" aria-hidden="true" />
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Caption + Compact Active Badges + Verification Note */}
            <div className="p-3 space-y-2.5 mt-auto">
              {(storyMusic.videoId || selectedRoom) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {storyMusic.videoId && (
                    <button
                      type="button"
                      onClick={() => toggleDrawer('music')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-lk-surface-soft border border-lk-border text-[11px] font-semibold text-lk-ink cursor-pointer max-w-full"
                    >
                      <Music2 className="w-3.5 h-3.5 text-rose-400 shrink-0" aria-hidden="true" />
                      <span className="truncate">{storyMusic.title || 'Musique'}</span>
                    </button>
                  )}
                  {selectedRoom && (
                    <button
                      type="button"
                      onClick={() => toggleDrawer('room')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-lk-surface-soft border border-lk-border text-[11px] font-semibold text-lk-ink cursor-pointer max-w-full"
                    >
                      <Building2 className="w-3.5 h-3.5 text-lk-accent shrink-0" aria-hidden="true" />
                      <span className="truncate">{selectedRoom.title}</span>
                    </button>
                  )}
                </div>
              )}

              <textarea
                ref={captionInputRef}
                id="story-caption-input"
                rows={storyType === 'text' ? 3 : 2}
                maxLength={220}
                value={caption}
                onChange={(e) => handleCaptionInputChange(e.target.value)}
                placeholder={
                  storyType === 'text'
                    ? 'Écrivez votre message…'
                    : 'Ajouter un texte déplaçable sur la story (facultatif)…'
                }
                className="w-full px-3 py-2 rounded-xl border border-lk-border bg-lk-surface-soft focus:bg-lk-surface text-xs sm:text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line resize-none"
              />

              {/* Quick Text Font & Glow Controls when Caption is present, Texte button pressed, or Text Story */}
              {(storyType === 'text' || showInlineTextStyles || caption.trim().length > 0) && (
                <div className="p-2.5 rounded-xl border border-lk-border bg-lk-surface-soft space-y-2">
                  {storyType !== 'text' && (
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-lk-accent">
                      <span>
                        {storyType === 'video'
                          ? 'Texte flottant sur la vidéo (déplaçable à l’étape suivante)'
                          : 'Texte flottant sur la photo (déplaçable à l’étape suivante)'}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {STORY_TEXT_FONT_OPTIONS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTextFont(f.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] shrink-0 border cursor-pointer transition-colors ${f.className} ${
                          textFont === f.id
                            ? 'bg-lk-primary text-white border-lk-primary'
                            : 'bg-lk-surface text-lk-ink border-lk-border'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                      {STORY_TEXT_EFFECT_OPTIONS.map((ef) => (
                        <button
                          key={ef.id}
                          type="button"
                          onClick={() => setTextEffect(ef.id)}
                          className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold shrink-0 border cursor-pointer ${
                            textEffect === ef.id
                              ? 'bg-lk-accent-tint/20 border-lk-accent-line text-lk-accent'
                              : 'bg-lk-surface border-lk-border text-lk-ink-muted'
                          }`}
                        >
                          {ef.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {STORY_TEXT_COLORS.slice(0, 5).map((c) => (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => setTextColor(c.hex)}
                          aria-label={c.label}
                          className={`w-5 h-5 rounded-full border cursor-pointer ${
                            textColor === c.hex ? 'border-lk-accent scale-115 shadow' : 'border-lk-border'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}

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
                  className="px-3 py-2 rounded-xl bg-lk-danger-bg/80 border border-lk-danger-border/35 text-xs font-medium text-lk-danger-text space-y-1"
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
          </form>

          {/* Instagram Floating-Style Bottom Bar: [ANNONCE | STORY] Mode Pill + Publish CTA */}
          <div className="px-3 py-2.5 border-t border-lk-border bg-lk-canvas/95 backdrop-blur-md flex items-center justify-between gap-2.5 shrink-0">
            {onSwitchToAd ? (
              <div
                className="inline-flex items-center p-1 rounded-full bg-[#1C1E22] border border-white/10 shadow-md"
                role="tablist"
                aria-label="Mode de publication"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={false}
                  onClick={() => {
                    onClose();
                    onSwitchToAd();
                  }}
                  className="min-h-[34px] px-3.5 rounded-full text-[11px] font-bold tracking-wider uppercase text-white/60 hover:text-white transition-colors cursor-pointer"
                >
                  Annonce
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={true}
                  className="min-h-[34px] px-3.5 rounded-full text-[11px] font-bold tracking-wider uppercase bg-white/15 text-white shadow-sm cursor-default"
                >
                  Story
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-3.5 rounded-full border border-lk-border bg-lk-track hover:bg-lk-track-hover text-xs font-semibold text-lk-ink cursor-pointer"
              >
                Annuler
              </button>
            )}

            <button
              type="submit"
              form="story-creator-form"
              disabled={submitting || processingMedia || verifyingForPreview}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-5 rounded-full bg-lk-primary hover:bg-lk-primary-hover border border-lk-accent-line/25 text-white text-xs font-bold cursor-pointer disabled:opacity-60 shadow-sm ml-auto whitespace-nowrap"
            >
              {processingMedia || verifyingForPreview ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>{verifyingForPreview ? 'Vérification…' : 'Préparation…'}</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    Suivant
                    {storyType === 'photo' && photoItems.length > 1
                      ? ` (${photoItems.length})`
                      : ''}
                  </span>
                </>
              )}
            </button>
          </div>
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
          }}
          onCancel={() => {
            setEditingPhotoIdx(null);
          }}
        />
      )}
      {pendingVideoTrimFile && (
        <VideoTrimmerModal
          file={pendingVideoTrimFile}
          maxDurationSec={45}
          recommendedDurationSec={30}
          maxDataUrlChars={MAX_STORY_VIDEO_DATA_URL_CHARS}
          onConfirm={({ dataUrl, durationSec, posterUrl }) => {
            setStoryType('video');
            setVideoDataUrl(dataUrl);
            setVideoPosterUrl(posterUrl || '');
            setVideoHttpsInput('');
            setVideoDurationSec(durationSec);
            setPendingVideoTrimFile(null);
            setDetectedSources((prev) => ({ ...prev, video: false }));
            setErrorMsg(null);
          }}
          onCancel={() => {
            setPendingVideoTrimFile(null);
          }}
        />
      )}
    </div>
  );
}
