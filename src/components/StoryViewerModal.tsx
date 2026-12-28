import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  BadgeCheck,
  Building2,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  Heart,
  Music2,
  Pause,
  Play,
  Plus,
  Share2,
  Trash2,
  UserCheck,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  STORY_BG_STYLES,
  type Room,
  type Story,
  type StoryMusicStyle,
  type StoryTextEffect,
  type StoryTextFont,
  type StoryView,
} from '../types';
import { handleVerifiedAnchorShare } from '../utils/shareVerification';
import { formatFcfa } from '../utils/whatsapp';
import {
  buildYouTubeEmbedUrl,
  getYouTubeThumbnailUrl,
  isValidYouTubeVideoId,
} from '../utils/youtube';
import { PublisherAvatar } from './PublisherAvatar';
import { StoryStickerOverlay } from './StoryStickerOverlay';
import {
  createBlobUrlFromDataUrl,
  getVideoMimeSubtype,
  isDataVideoUrl,
} from '../utils/videoDataUrl';

export interface StoryAuthorGroup {
  authorUid: string;
  authorName: string;
  authorPhotoUrl: string;
  isOfficialManager: boolean;
  stories: Story[];
  hasUnseen: boolean;
  latestCreatedAtMs: number;
}

interface StoryViewerModalProps {
  open: boolean;
  groups: StoryAuthorGroup[];
  initialAuthorUid: string | null;
  currentUserUid?: string | null;
  isAdmin: boolean;
  rooms: Room[];
  followedOwnerSet: Set<string>;
  storyViewsByStoryId: Record<string, StoryView[]>;
  storyLikeCountById: Record<string, number>;
  storyShareCountById?: Record<string, number>;
  storyLikedByMeSet: Set<string>;
  storyViewedByMeSet: Set<string>;
  appUrl?: string;
  onClose: () => void;
  onRecordView: (story: Story) => void;
  onToggleLike: (story: Story) => void;
  onShareStory?: (story: Story) => void;
  onDeleteStory: (story: Story) => Promise<void>;
  onToggleFollow: (ownerUid: string, ownerName?: string) => void;
  onOpenAuthorProfile: (
    authorUid: string,
    authorName: string,
    isOfficialManager?: boolean
  ) => void;
  onOpenRoom: (room: Room) => void;
  onOpenCreateStory?: () => void;
}

const PHOTO_TEXT_DURATION_MS = 6000;
const PHOTO_TEXT_WITH_MUSIC_DURATION_MS = 22000;
const FALLBACK_VIDEO_DURATION_MS = 12000;

function formatRelativeTime(createdAtMs: number): string {
  const diffSec = Math.max(1, Math.floor((Date.now() - createdAtMs) / 1000));
  if (diffSec < 60) return 'À l’instant';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Il y a ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Il y a ${diffHours} h`;
  return 'Il y a 1 j';
}

export function StoryViewerModal({
  open,
  groups,
  initialAuthorUid,
  currentUserUid,
  isAdmin,
  rooms,
  followedOwnerSet,
  storyViewsByStoryId,
  storyLikeCountById,
  storyShareCountById,
  storyLikedByMeSet,
  storyViewedByMeSet,
  appUrl,
  onClose,
  onRecordView,
  onToggleLike,
  onShareStory,
  onDeleteStory,
  onToggleFollow,
  onOpenAuthorProfile,
  onOpenRoom,
  onOpenCreateStory,
}: StoryViewerModalProps) {
  const [groupIndex, setGroupIndex] = useState(0);
  const [storyIndex, setStoryIndex] = useState(0);
  const [manualPaused, setManualPaused] = useState(false);
  const [holdPaused, setHoldPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [showViewersSheet, setShowViewersSheet] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [heartBurst, setHeartBurst] = useState(false);
  const [slideAnim, setSlideAnim] = useState<'none' | 'next' | 'prev'>('none');
  const [pendingNextGroupIdx, setPendingNextGroupIdx] = useState<number | null>(null);
  const [ytAudioState, setYtAudioState] = useState<
    'idle' | 'loading' | 'playing' | 'buffering' | 'paused' | 'blocked'
  >('idle');
  const [ytGraceExpired, setYtGraceExpired] = useState(false);
  const [ytAutoplayBlocked, setYtAutoplayBlocked] = useState(false);
  const [videoForceRawUrl, setVideoForceRawUrl] = useState(false);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [videoErrorDetail, setVideoErrorDetail] = useState('');
  const [videoTapToPlay, setVideoTapToPlay] = useState(false);

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const activeBarFillRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const youtubeIframeRef = useRef<HTMLIFrameElement | null>(null);

  const progressValueRef = useRef(0);
  const holdTimerRef = useRef<number | null>(null);
  const ytListenRetryRef = useRef<number | null>(null);
  const ytReadyRef = useRef(false);
  const ytAudioStateRef = useRef<'idle' | 'loading' | 'playing' | 'buffering' | 'paused' | 'blocked'>('idle');
  const ytLastSyncRef = useRef<{ ratio: number; atMs: number } | null>(null);
  const didHoldRef = useRef(false);

  // Unified high-precision pointer drag state (zero React re-renders during drag)
  const gestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    mode: 'idle' | 'drag-x' | 'drag-y';
    lastDx: number;
    lastDy: number;
  } | null>(null);

  const resetStageTransform = useCallback((animate = true) => {
    const stage = stageRef.current;
    const backdrop = backdropRef.current;
    if (stage) {
      stage.style.transition = animate
        ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
        : 'none';
      stage.style.transform = 'translate3d(0px, 0px, 0px) scale(1)';
    }
    if (backdrop) {
      backdrop.style.transition = animate ? 'background-color 220ms ease-out' : 'none';
      backdrop.style.backgroundColor = 'rgba(0, 0, 0, 1)';
    }
  }, []);

  const syncBarTransform = useCallback((ratio: number) => {
    const clamped = Math.max(0, Math.min(1, ratio));
    progressValueRef.current = clamped;
    if (activeBarFillRef.current) {
      activeBarFillRef.current.style.transform = `scaleX(${clamped})`;
    }
  }, []);

  // Lock page scroll while WhatsApp story viewer is open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Initialize starting creator + first unseen story whenever viewer opens
  useEffect(() => {
    if (!open || groups.length === 0) return;
    const foundGroupIdx = initialAuthorUid
      ? groups.findIndex((g) => g.authorUid === initialAuthorUid)
      : 0;
    const targetGIdx = foundGroupIdx >= 0 ? foundGroupIdx : 0;
    const targetGroup = groups[targetGIdx];
    const firstUnseenIdx = targetGroup
      ? targetGroup.stories.findIndex((s) => !storyViewedByMeSet.has(s.id))
      : -1;
    setGroupIndex(targetGIdx);
    setStoryIndex(firstUnseenIdx >= 0 ? firstUnseenIdx : 0);
    setManualPaused(false);
    setHoldPaused(false);
    setShowViewersSheet(false);
    setConfirmDeleteId(null);
    setPendingNextGroupIdx(null);
    setSlideAnim('none');
    didHoldRef.current = false;
    syncBarTransform(0);
    resetStageTransform(false);
  }, [open, initialAuthorUid, resetStageTransform, syncBarTransform]);

  // Clamp indices if groups/stories update dynamically (e.g. deletion)
  const activeGroup = groups[groupIndex] ?? groups[0] ?? null;
  const activeStory =
    activeGroup?.stories[storyIndex] ?? activeGroup?.stories[0] ?? null;
  const isVideoStoryWithMedia = Boolean(
    activeStory && activeStory.storyType === 'video' && activeStory.mediaUrl
  );
  const videoIsDataUrl =
    isVideoStoryWithMedia && isDataVideoUrl(activeStory?.mediaUrl);
  const [videoBlobUrl, setVideoBlobUrl] = useState('');

  useEffect(() => {
    if (!open || !videoIsDataUrl || !activeStory?.mediaUrl) {
      setVideoBlobUrl('');
      return;
    }
    const url = createBlobUrlFromDataUrl(activeStory.mediaUrl);
    setVideoBlobUrl(url);
    return () => {
      if (url) {
        URL.revokeObjectURL(url);
      }
    };
  }, [open, videoIsDataUrl, activeStory?.mediaUrl]);

  useEffect(() => {
    setVideoForceRawUrl(false);
    setVideoError(false);
    setVideoErrorDetail('');
    setVideoTapToPlay(false);
    setVideoLoading(isVideoStoryWithMedia);
  }, [open, activeStory?.id, isVideoStoryWithMedia]);

  const effectiveVideoSrc = videoIsDataUrl
    ? videoForceRawUrl
      ? activeStory?.mediaUrl || ''
      : videoBlobUrl
    : activeStory?.mediaUrl || '';

  const isOwnGroup = Boolean(
    currentUserUid && activeGroup && activeGroup.authorUid === currentUserUid
  );

  useEffect(() => {
    if (!open) return;
    if (groups.length === 0) {
      onClose();
      return;
    }
    if (groupIndex >= groups.length) {
      setGroupIndex(groups.length - 1);
      setStoryIndex(0);
      setPendingNextGroupIdx(null);
      return;
    }
    if (activeGroup && storyIndex >= activeGroup.stories.length) {
      setStoryIndex(Math.max(0, activeGroup.stories.length - 1));
    }
  }, [open, groups.length, groupIndex, activeGroup, storyIndex, onClose]);

  const isPaused =
    manualPaused || holdPaused || showViewersSheet || pendingNextGroupIdx !== null;

  // Seamless WhatsApp-style transitions within and across creators
  const switchToGroup = useCallback(
    (targetGroupIdx: number, direction: 'next' | 'prev') => {
      setPendingNextGroupIdx(null);
      if (targetGroupIdx < 0 || targetGroupIdx >= groups.length) {
        if (direction === 'next') {
          onClose();
        } else {
          syncBarTransform(0);
        }
        return;
      }
      const targetGroup = groups[targetGroupIdx];
      const nextIdx =
        direction === 'next'
          ? (() => {
              const firstUnseen = targetGroup.stories.findIndex(
                (s) => !storyViewedByMeSet.has(s.id)
              );
              return firstUnseen >= 0 ? firstUnseen : 0;
            })()
          : Math.max(0, targetGroup.stories.length - 1);

      setConfirmDeleteId(null);
      setShowViewersSheet(false);
      setHoldPaused(false);
      setManualPaused(false);
      setSlideAnim(direction);
      setGroupIndex(targetGroupIdx);
      setStoryIndex(nextIdx);
      syncBarTransform(0);
      resetStageTransform(false);
    },
    [groups, onClose, resetStageTransform, storyViewedByMeSet, syncBarTransform]
  );

  const goNextStory = useCallback(() => {
    if (!activeGroup) {
      onClose();
      return;
    }
    setConfirmDeleteId(null);
    // Within a user's own or another user's story sequence: advance automatically to the next slide
    if (storyIndex + 1 < activeGroup.stories.length) {
      setPendingNextGroupIdx(null);
      setSlideAnim('none');
      setStoryIndex((prev) => prev + 1);
      syncBarTransform(0);
      return;
    }

    // Own story finished: close viewer without jumping to another user's story
    if (isOwnGroup) {
      onClose();
      return;
    }

    // Another user's story group finished: ask permission before jumping to the next user's story
    const nextOtherIdx = groups.findIndex(
      (g, idx) => idx > groupIndex && g.authorUid !== currentUserUid
    );
    if (nextOtherIdx >= 0) {
      setPendingNextGroupIdx(nextOtherIdx);
    } else {
      onClose();
    }
  }, [activeGroup, storyIndex, isOwnGroup, groups, groupIndex, currentUserUid, onClose, syncBarTransform]);

  const prevOtherGroupIdx = useMemo(() => {
    for (let i = groupIndex - 1; i >= 0; i -= 1) {
      if (groups[i]?.authorUid !== currentUserUid) return i;
    }
    return -1;
  }, [groups, groupIndex, currentUserUid]);

  const nextOtherGroupIdx = useMemo(
    () => groups.findIndex((g, idx) => idx > groupIndex && g.authorUid !== currentUserUid),
    [groups, groupIndex, currentUserUid]
  );

  const goPrevStory = useCallback(() => {
    setConfirmDeleteId(null);
    setPendingNextGroupIdx(null);
    if (storyIndex > 0) {
      setSlideAnim('none');
      setStoryIndex((prev) => prev - 1);
      syncBarTransform(0);
    } else if (!isOwnGroup && prevOtherGroupIdx >= 0) {
      switchToGroup(prevOtherGroupIdx, 'prev');
    } else {
      syncBarTransform(0);
      if (videoRef.current) {
        try {
          videoRef.current.currentTime = 0;
        } catch {
          // Ignore seek errors before metadata loads
        }
      }
    }
  }, [storyIndex, isOwnGroup, prevOtherGroupIdx, switchToGroup, syncBarTransform]);

  // Preload upcoming story photos for instant 0ms switching
  useEffect(() => {
    if (!open || !activeGroup) return;
    const urls: string[] = [];
    const nextInSame = activeGroup.stories[storyIndex + 1];
    if (nextInSame?.storyType === 'photo' && nextInSame.mediaUrl) {
      urls.push(nextInSame.mediaUrl);
    }
    const nextNextInSame = activeGroup.stories[storyIndex + 2];
    if (nextNextInSame?.storyType === 'photo' && nextNextInSame.mediaUrl) {
      urls.push(nextNextInSame.mediaUrl);
    }
    const nextGroup = groups[groupIndex + 1];
    if (nextGroup) {
      const nextGroupFirst =
        nextGroup.stories.find((s) => !storyViewedByMeSet.has(s.id)) ?? nextGroup.stories[0];
      if (nextGroupFirst?.storyType === 'photo' && nextGroupFirst.mediaUrl) {
        urls.push(nextGroupFirst.mediaUrl);
      }
    }
    for (const url of urls) {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = url;
    }
  }, [open, activeGroup, storyIndex, groupIndex, groups, storyViewedByMeSet]);

  // Record view whenever activeStory changes
  useEffect(() => {
    if (!open || !activeStory) return;
    onRecordView(activeStory);
  }, [open, activeStory?.id, onRecordView]);

  // Reset confirm delete & progress on story change
  useEffect(() => {
    setConfirmDeleteId(null);
    syncBarTransform(0);
  }, [open, groupIndex, storyIndex, activeStory?.id, syncBarTransform]);

  // APK Back button & keyboard navigation
  useEffect(() => {
    if (!open) return;
    const handleBack = (e: Event) => {
      e.preventDefault();
      if (showViewersSheet) {
        setShowViewersSheet(false);
        return;
      }
      onClose();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showViewersSheet) {
          setShowViewersSheet(false);
        } else {
          onClose();
        }
        return;
      }
      if (e.key === 'ArrowRight') {
        goNextStory();
      } else if (e.key === 'ArrowLeft') {
        goPrevStory();
      } else if (e.key === ' ') {
        e.preventDefault();
        setManualPaused((p) => !p);
      }
    };
    window.addEventListener('lk-back-press', handleBack);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('lk-back-press', handleBack);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, showViewersSheet, onClose, goNextStory, goPrevStory]);

  // Helper to send commands to embedded YouTube player iframe
  const postYouTubeCommand = useCallback(
    (
      func: 'playVideo' | 'pauseVideo' | 'mute' | 'unMute' | 'seekTo',
      args: unknown[] | string = ''
    ) => {
      const win = youtubeIframeRef.current?.contentWindow;
      if (!win) return;
      try {
        win.postMessage(
          JSON.stringify({ event: 'command', func, args }),
          '*'
        );
      } catch {
        // Ignore cross-origin frame messaging errors before load
      }
    },
    []
  );

  const sendYouTubeListening = useCallback(() => {
    const win = youtubeIframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(
        JSON.stringify({ event: 'listening', id: 'story-audio' }),
        '*'
      );
    } catch {
      // Ignore cross-origin frame messaging errors before load
    }
  }, []);

  // Sync <video> play/pause & mute state
  useEffect(() => {
    const vid = videoRef.current;
    if (!open || !vid || !activeStory || activeStory.storyType !== 'video') return;
    vid.muted = muted;
    if (isPaused) {
      vid.pause();
    } else {
      void vid
        .play()
        .then(() => {
          setVideoTapToPlay(false);
        })
        .catch(() => {
          vid.muted = true;
          setMuted(true);
          void vid
            .play()
            .then(() => {
              setVideoTapToPlay(false);
            })
            .catch(() => {
              setVideoTapToPlay(true);
            });
        });
    }
  }, [open, activeStory?.id, activeStory?.storyType, effectiveVideoSrc, isPaused, muted]);

  // Sync YouTube music iframe play/pause, mute & audio-to-story progress lock
  const activeYoutubeId = isValidYouTubeVideoId(activeStory?.youtubeVideoId)
    ? activeStory!.youtubeVideoId!.trim()
    : '';
  const activeYoutubeStartSec = Math.max(
    0,
    Math.min(1800, Math.floor(activeStory?.youtubeStartSec || 0))
  );
  const activeYoutubeClipDurationSec =
    activeStory?.storyType === 'video'
      ? Math.max(6, Math.min(45, activeStory.mediaDurationSec > 0 ? activeStory.mediaDurationSec : 12))
      : activeStory?.mediaDurationSec && activeStory.mediaDurationSec >= 10
        ? Math.min(60, activeStory.mediaDurationSec)
        : Math.round(PHOTO_TEXT_WITH_MUSIC_DURATION_MS / 1000);

  const isPausedRef = useRef(isPaused);
  const mutedRef = useRef(muted);
  const startSecRef = useRef(activeYoutubeStartSec);
  const clipDurationRef = useRef(activeYoutubeClipDurationSec);
  const isVideoStoryRef = useRef(activeStory?.storyType === 'video');
  const goNextStoryRef = useRef(goNextStory);

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);
  useEffect(() => {
    startSecRef.current = activeYoutubeStartSec;
    clipDurationRef.current = activeYoutubeClipDurationSec;
    isVideoStoryRef.current = activeStory?.storyType === 'video';
  }, [activeYoutubeStartSec, activeYoutubeClipDurationSec, activeStory?.storyType]);
  useEffect(() => {
    goNextStoryRef.current = goNextStory;
  }, [goNextStory]);
  useEffect(() => {
    ytAudioStateRef.current = ytAudioState;
  }, [ytAudioState]);

  // Reset YouTube audio state when switching stories
  useEffect(() => {
    if (ytListenRetryRef.current !== null) {
      window.clearTimeout(ytListenRetryRef.current);
      ytListenRetryRef.current = null;
    }
    ytReadyRef.current = false;
    ytLastSyncRef.current = null;
    if (!open || !activeYoutubeId) {
      setYtAudioState('idle');
      setYtGraceExpired(false);
      setYtAutoplayBlocked(false);
      return;
    }
    setYtAudioState('loading');
    setYtGraceExpired(false);
    setYtAutoplayBlocked(false);
  }, [open, activeStory?.id, activeYoutubeId, activeYoutubeStartSec]);

  useEffect(() => {
    return () => {
      if (ytListenRetryRef.current !== null) {
        window.clearTimeout(ytListenRetryRef.current);
      }
    };
  }, []);

  // Listen to YouTube IFrame API events (onReady & infoDelivery)
  useEffect(() => {
    if (!open || !activeYoutubeId) return;

    const handleMessage = (event: MessageEvent) => {
      if (event.source !== youtubeIframeRef.current?.contentWindow) return;
      if (
        typeof event.origin === 'string' &&
        !event.origin.includes('youtube-nocookie.com') &&
        !event.origin.includes('youtube.com')
      ) {
        return;
      }
      let data: {
        event?: string;
        info?: {
          playerState?: number;
          currentTime?: number;
        };
      } | null = null;
      try {
        data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      if (!data || typeof data !== 'object') return;

      if (data.event === 'onReady') {
        ytReadyRef.current = true;
        postYouTubeCommand(mutedRef.current ? 'mute' : 'unMute');
        if (startSecRef.current > 0) {
          postYouTubeCommand('seekTo', [startSecRef.current, true]);
        }
        postYouTubeCommand(isPausedRef.current ? 'pauseVideo' : 'playVideo');
        return;
      }

      if (data.event === 'infoDelivery' && data.info) {
        ytReadyRef.current = true;
        const { playerState, currentTime } = data.info;

        if (playerState === 1) {
          ytAudioStateRef.current = 'playing';
          setYtAudioState('playing');
          setYtAutoplayBlocked(false);
        } else if (playerState === 3) {
          ytAudioStateRef.current = 'buffering';
          setYtAudioState('buffering');
        } else if (playerState === 2) {
          ytAudioStateRef.current = 'paused';
          setYtAudioState('paused');
        } else if (playerState === 0) {
          if (!isVideoStoryRef.current && !isPausedRef.current) {
            syncBarTransform(0);
            goNextStoryRef.current();
          }
          return;
        }

        if (
          !isVideoStoryRef.current &&
          !isPausedRef.current &&
          typeof currentTime === 'number' &&
          Number.isFinite(currentTime) &&
          (playerState === 1 || ytAudioStateRef.current === 'playing')
        ) {
          const clipStart = startSecRef.current;
          const clipDur = Math.max(1, clipDurationRef.current);
          if (currentTime >= clipStart + clipDur) {
            syncBarTransform(0);
            goNextStoryRef.current();
            return;
          }
          if (currentTime >= clipStart - 1 && currentTime <= clipStart + clipDur + 2) {
            const ratio = Math.max(0, Math.min(1, (currentTime - clipStart) / clipDur));
            ytLastSyncRef.current = { ratio, atMs: performance.now() };
            syncBarTransform(ratio);
          }
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [open, activeStory?.id, activeYoutubeId, postYouTubeCommand, syncBarTransform]);

  // Safety grace timer (4.5s) & autoplay-blocked detection (2.0s)
  useEffect(() => {
    if (!open || !activeYoutubeId || isPaused) return;
    const blockedTimer = window.setTimeout(() => {
      if (!mutedRef.current && ytAudioStateRef.current !== 'playing') {
        setYtAutoplayBlocked(true);
      }
    }, 2000);
    const graceTimer = window.setTimeout(() => {
      if (ytAudioStateRef.current !== 'playing') {
        setYtGraceExpired(true);
      }
    }, 4500);
    return () => {
      window.clearTimeout(blockedTimer);
      window.clearTimeout(graceTimer);
    };
  }, [open, activeStory?.id, activeYoutubeId, isPaused]);

  // Apply play/pause & mute changes once the YouTube iframe is ready
  useEffect(() => {
    if (!open || !activeYoutubeId || !ytReadyRef.current) return;
    postYouTubeCommand(muted ? 'mute' : 'unMute');
    postYouTubeCommand(isPaused ? 'pauseVideo' : 'playVideo');
  }, [open, activeStory?.id, activeYoutubeId, isPaused, muted, postYouTubeCommand]);

  // 60fps requestAnimationFrame progress bar (zero React re-renders during playback!)
  useEffect(() => {
    if (!open || !activeStory || isPaused) return;
    const isVideoStory = activeStory.storyType === 'video';
    const hasYouTubeSong = Boolean(activeYoutubeId);
    const durationMs = isVideoStory
      ? Math.max(
          6000,
          Math.min(
            45000,
            (activeStory.mediaDurationSec > 0
              ? activeStory.mediaDurationSec
              : FALLBACK_VIDEO_DURATION_MS / 1000) * 1000
          )
        )
      : hasYouTubeSong
        ? activeStory.mediaDurationSec >= 10
          ? Math.min(60, activeStory.mediaDurationSec) * 1000
          : PHOTO_TEXT_WITH_MUSIC_DURATION_MS
        : PHOTO_TEXT_DURATION_MS;

    let rafId = 0;
    let lastFrameMs = performance.now();

    const tick = (nowMs: number) => {
      const dt = Math.min(120, Math.max(0, nowMs - lastFrameMs));
      lastFrameMs = nowMs;

      if (isVideoStory) {
        const vid = videoRef.current;
        if (vid && Number.isFinite(vid.duration) && vid.duration > 0) {
          syncBarTransform(vid.currentTime / vid.duration);
          rafId = window.requestAnimationFrame(tick);
          return;
        }
      }

      if (!isVideoStory && hasYouTubeSong) {
        const audioState = ytAudioStateRef.current;
        if ((audioState === 'loading' || audioState === 'buffering') && !ytGraceExpired) {
          rafId = window.requestAnimationFrame(tick);
          return;
        }
        const sync = ytLastSyncRef.current;
        if (audioState === 'playing' && sync && nowMs - sync.atMs < 450) {
          const interpolated = sync.ratio + (nowMs - sync.atMs) / durationMs;
          if (interpolated >= 1) {
            syncBarTransform(0);
            goNextStoryRef.current();
            return;
          }
          syncBarTransform(interpolated);
          rafId = window.requestAnimationFrame(tick);
          return;
        }
      }

      const next = progressValueRef.current + dt / durationMs;
      if (next >= 1) {
        syncBarTransform(0);
        goNextStoryRef.current();
        return;
      }
      syncBarTransform(next);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    open,
    activeStory?.id,
    activeStory?.storyType,
    activeStory?.mediaDurationSec,
    activeYoutubeId,
    ytGraceExpired,
    isPaused,
    syncBarTransform,
  ]);

  const linkedRoom = useMemo(() => {
    if (!activeStory?.roomId) return null;
    return rooms.find((r) => r.id === activeStory.roomId) ?? null;
  }, [activeStory?.roomId, rooms]);

  if (!open || !activeGroup || !activeStory) return null;

  const isOwnStory = Boolean(currentUserUid && activeStory.authorUid === currentUserUid);
  const canDelete = Boolean(isOwnStory || isAdmin);
  const canViewViewersList = Boolean(isOwnStory || isAdmin);
  const isFollowing = followedOwnerSet.has(activeStory.authorUid);
  const isLiked = storyLikedByMeSet.has(activeStory.id);
  const likeCount = storyLikeCountById[activeStory.id] ?? 0;
  const shareCount = storyShareCountById?.[activeStory.id] ?? 0;
  const viewers = storyViewsByStoryId[activeStory.id] ?? [];
  const bgPreset = STORY_BG_STYLES[activeStory.bgStyle] ?? STORY_BG_STYLES.emerald;

  const triggerLikeBurst = () => {
    onToggleLike(activeStory);
    if (!isLiked) {
      setHeartBurst(true);
      window.setTimeout(() => setHeartBurst(false), 620);
    }
  };

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    didHoldRef.current = false;
    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      mode: 'idle',
      lastDx: 0,
      lastDy: 0,
    };
    clearHoldTimer();
    holdTimerRef.current = window.setTimeout(() => {
      if (gestureRef.current?.mode === 'idle') {
        didHoldRef.current = true;
        setHoldPaused(true);
      }
    }, 160);
  };

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);

    if (g.mode === 'idle') {
      if (absDx < 10 && absDy < 10) return;
      clearHoldTimer();
      if (didHoldRef.current) {
        setHoldPaused(false);
        didHoldRef.current = false;
      }
      if (absDx > absDy * 1.15) {
        g.mode = 'drag-x';
      } else {
        g.mode = 'drag-y';
      }
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore pointer capture errors
      }
    }

    g.lastDx = dx;
    g.lastDy = dy;

    const stage = stageRef.current;
    const backdrop = backdropRef.current;
    if (!stage) return;

    if (g.mode === 'drag-x') {
      const atStartEdge = (prevOtherGroupIdx < 0 || isOwnGroup) && dx > 0;
      const atEndEdge = (nextOtherGroupIdx < 0 || isOwnGroup) && dx < 0;
      const effectiveDx = atStartEdge || atEndEdge ? dx * 0.25 : dx * 0.85;
      stage.style.transition = 'none';
      stage.style.transform = `translate3d(${effectiveDx}px, 0px, 0px)`;
    } else if (g.mode === 'drag-y') {
      if (dy > 0) {
        const dampedY = Math.min(240, dy);
        const scale = Math.max(0.9, 1 - dampedY / 1400);
        const bgAlpha = Math.max(0.25, 1 - dampedY / 360);
        stage.style.transition = 'none';
        stage.style.transform = `translate3d(0px, ${dampedY}px, 0px) scale(${scale})`;
        if (backdrop) {
          backdrop.style.transition = 'none';
          backdrop.style.backgroundColor = `rgba(0, 0, 0, ${bgAlpha})`;
        }
      }
    }
  };

  const handleStagePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    clearHoldTimer();
    const g = gestureRef.current;
    gestureRef.current = null;

    if (g && g.pointerId === e.pointerId) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors
      }
    }

    if (didHoldRef.current) {
      setHoldPaused(false);
      didHoldRef.current = false;
      resetStageTransform(true);
      return;
    }

    if (g && g.mode === 'drag-y') {
      if (g.lastDy > 95) {
        onClose();
        return;
      }
      if (g.lastDy < -65 && canViewViewersList) {
        resetStageTransform(true);
        setShowViewersSheet(true);
        return;
      }
      resetStageTransform(true);
      return;
    }

    if (g && g.mode === 'drag-x') {
      if (g.lastDx < -65) {
        if (isOwnGroup) {
          onClose();
        } else if (nextOtherGroupIdx >= 0) {
          setPendingNextGroupIdx(nextOtherGroupIdx);
          resetStageTransform(true);
        } else {
          onClose();
        }
        return;
      }
      if (g.lastDx > 65 && !isOwnGroup && prevOtherGroupIdx >= 0) {
        switchToGroup(prevOtherGroupIdx, 'prev');
        return;
      }
      resetStageTransform(true);
      return;
    }

    // Pure tap: WhatsApp-accurate zones (left 28% = previous, right 72% = next, zero double-tap delay)
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    if (relX < 0.28) {
      goPrevStory();
    } else {
      goNextStory();
    }
  };

  const handleStagePointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    clearHoldTimer();
    const g = gestureRef.current;
    gestureRef.current = null;
    if (g && g.pointerId === e.pointerId) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    }
    setHoldPaused(false);
    didHoldRef.current = false;
    resetStageTransform(true);
  };

  const handleConfirmDelete = async () => {
    if (confirmDeleteId !== activeStory.id) {
      setConfirmDeleteId(activeStory.id);
      return;
    }
    setDeleting(true);
    try {
      await onDeleteStory(activeStory);
      setConfirmDeleteId(null);
    } finally {
      setDeleting(false);
    }
  };

  const stageSlideClass =
    slideAnim === 'next'
      ? 'animate-story-slide-right'
      : slideAnim === 'prev'
        ? 'animate-story-slide-left'
        : '';

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-[65] bg-black flex items-center justify-center select-none"
      role="dialog"
      aria-modal="true"
      aria-label={`Story de ${activeGroup.authorName}`}
    >
      {/* Desktop Creator Previous Button */}
      {!isOwnGroup && prevOtherGroupIdx >= 0 && (
        <button
          type="button"
          onClick={() => switchToGroup(prevOtherGroupIdx, 'prev')}
          className="hidden md:inline-flex items-center justify-center w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white mr-4 transition-colors cursor-pointer"
          aria-label="Créateur précédent"
        >
          <ChevronLeft className="w-6 h-6" aria-hidden="true" />
        </button>
      )}

      {/* 9:16 WhatsApp Status Stage */}
      <div
        key={`stage-${activeGroup.authorUid}`}
        ref={stageRef}
        className={`relative w-full h-full sm:h-[92vh] sm:max-w-[430px] sm:rounded-3xl overflow-hidden shadow-2xl ${
          isVideoStoryWithMedia ? 'bg-black' : bgPreset.gradientClass
        } flex flex-col justify-between will-change-transform ${stageSlideClass}`}
      >
        {/* Media Content */}
        {activeStory.storyType === 'photo' && activeStory.mediaUrl && (
          <img
            key={`img-${activeStory.id}`}
            src={activeStory.mediaUrl}
            alt={activeStory.caption || `Story de ${activeGroup.authorName}`}
            referrerPolicy="no-referrer"
            draggable={false}
            className="absolute inset-0 w-full h-full object-cover select-none animate-story-media-fade"
          />
        )}

        {activeStory.storyType === 'video' && activeStory.mediaUrl && (
          <>
            {effectiveVideoSrc && (
            <video
              key={`vid-${activeStory.id}-${videoForceRawUrl ? 'raw' : 'blob'}`}
              ref={videoRef}
              src={effectiveVideoSrc}
              playsInline
              autoPlay
              preload="auto"
              muted={muted}
              onLoadStart={() => {
                setVideoLoading(true);
                setVideoError(false);
              }}
              onLoadedData={(e) => {
                setVideoLoading(false);
                setVideoError(false);
                const vid = e.currentTarget;
                if (!isPaused) {
                  void vid
                    .play()
                    .then(() => {
                      setVideoTapToPlay(false);
                    })
                    .catch(() => {
                      vid.muted = true;
                      setMuted(true);
                      void vid
                        .play()
                        .then(() => {
                          setVideoTapToPlay(false);
                        })
                        .catch(() => {
                          setVideoTapToPlay(true);
                        });
                    });
                }
              }}
              onCanPlay={() => {
                setVideoLoading(false);
                setVideoError(false);
              }}
              onPlaying={() => {
                setVideoLoading(false);
                setVideoTapToPlay(false);
                setVideoError(false);
              }}
              onError={(e) => {
                if (!videoForceRawUrl && videoBlobUrl && activeStory.mediaUrl) {
                  setVideoForceRawUrl(true);
                  setVideoError(false);
                  setVideoLoading(true);
                  return;
                }
                const errCode = e.currentTarget.error?.code;
                const subtype = getVideoMimeSubtype(activeStory.mediaUrl) || 'vidéo';
                setVideoErrorDetail(errCode ? `${subtype} · code ${errCode}` : subtype);
                setVideoLoading(false);
                setVideoError(true);
              }}
              onEnded={goNextStory}
              className="absolute inset-0 w-full h-full object-cover bg-black"
            />
            )}
            {videoLoading && !videoError && (
              <div className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center">
                <div className="w-9 h-9 rounded-full border-2 border-white/30 border-t-white animate-spin" />
              </div>
            )}
            {videoTapToPlay && !videoError && !isPaused && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  const vid = videoRef.current;
                  if (!vid) return;
                  void vid
                    .play()
                    .then(() => setVideoTapToPlay(false))
                    .catch(() => {
                      vid.muted = true;
                      setMuted(true);
                      void vid
                        .play()
                        .then(() => setVideoTapToPlay(false))
                        .catch(() => {});
                    });
                }}
                aria-label="Lire la vidéo"
                className="absolute inset-0 m-auto z-25 w-14 h-14 rounded-full bg-black/65 hover:bg-black/85 border border-white/30 text-white flex items-center justify-center shadow-xl cursor-pointer"
              >
                <Play className="w-6 h-6 ml-0.5" aria-hidden="true" />
              </button>
            )}
            {videoError && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-x-6 top-1/2 -translate-y-1/2 z-25 p-4 rounded-2xl bg-black/80 border border-white/20 text-center space-y-2.5 text-white"
              >
                <div className="space-y-1">
                  <p className="text-xs font-medium text-white/90">
                    Cette vidéo ne peut pas être lue sur cet appareil.
                  </p>
                  {videoErrorDetail && (
                    <p className="text-[10.5px] text-white/60">
                      Format : {videoErrorDetail}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setVideoError(false);
                    setVideoErrorDetail('');
                    setVideoLoading(true);
                    setVideoForceRawUrl((prev) => !prev);
                  }}
                  className="min-h-[36px] px-4 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer"
                >
                  Réessayer
                </button>
              </div>
            )}
          </>
        )}

        {/* Background YouTube Music Audio Player */}
        {activeYoutubeId && (
          <iframe
            key={`yt-${activeStory.id}-${activeYoutubeId}-${activeYoutubeStartSec}`}
            ref={youtubeIframeRef}
            title={`Musique YouTube · ${activeStory.youtubeTitle || activeStory.musicLabel || 'Story'}`}
            src={buildYouTubeEmbedUrl(activeYoutubeId, {
              autoplay: true,
              muted,
              loop: false,
              controls: false,
              startSec: activeYoutubeStartSec,
            })}
            allow="autoplay; encrypted-media; picture-in-picture"
            onLoad={() => {
              sendYouTubeListening();
              if (ytListenRetryRef.current !== null) {
                window.clearTimeout(ytListenRetryRef.current);
              }
              ytListenRetryRef.current = window.setTimeout(() => {
                sendYouTubeListening();
              }, 350);
            }}
            className="pointer-events-none absolute -left-[9999px] -top-[9999px] w-[200px] h-[200px] opacity-0 border-0"
            aria-hidden="true"
          />
        )}

        {/* Readability Scrims */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/75 via-black/30 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />

        {/* Interactive WhatsApp Gesture Overlay (Tap left/right, hold pause, swipe X/Y) */}
        <div
          className="absolute inset-0 z-10 cursor-pointer touch-none select-none"
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerCancel}
          onContextMenu={(e) => e.preventDefault()}
          aria-hidden="true"
        />

        {/* Subtle Pause Badge while holding */}
        {holdPaused && (
          <div className="pointer-events-none absolute inset-x-0 top-5 z-20 flex justify-center">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/55 backdrop-blur-sm text-white text-xs font-medium">
              <Pause className="w-3.5 h-3.5" aria-hidden="true" />
              En pause
            </span>
          </div>
        )}

        {/* Heart Burst Feedback */}
        {heartBurst && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <Heart className="w-24 h-24 text-rose-500 fill-rose-500 animate-ping drop-shadow-2xl" />
          </div>
        )}

        {/* Custom-Positioned Instagram Music & Font/Neon Text Stickers */}
        {(() => {
          const hasCustomMusic =
            Boolean(activeStory.musicStyle) ||
            (typeof activeStory.musicPosX === 'number' && typeof activeStory.musicPosY === 'number');
          const hasCustomText =
            Boolean(activeStory.textFont) ||
            Boolean(activeStory.textEffect) ||
            (typeof activeStory.textPosX === 'number' && typeof activeStory.textPosY === 'number');
          const musicAvailable = Boolean(activeYoutubeId || activeStory.musicLabel);

          if (!hasCustomMusic && !hasCustomText) return null;

          const musicStatusText = !activeYoutubeId
            ? undefined
            : muted
              ? 'Muet · Appuyer'
              : ytAutoplayBlocked
                ? 'Activer le son'
                : (ytAudioState === 'loading' || ytAudioState === 'buffering') && !ytGraceExpired
                  ? 'Chargement…'
                  : 'Son actif';

          return (
            <StoryStickerOverlay
              stageRef={stageRef}
              editable={false}
              caption={hasCustomText ? activeStory.caption : ''}
              textFont={(activeStory.textFont as StoryTextFont) || 'modern'}
              textEffect={(activeStory.textEffect as StoryTextEffect) || 'none'}
              textColor={activeStory.textColor || '#FFFFFF'}
              textScale={activeStory.textScale ?? 1}
              textPosX={typeof activeStory.textPosX === 'number' ? activeStory.textPosX : 0.5}
              textPosY={
                typeof activeStory.textPosY === 'number'
                  ? activeStory.textPosY
                  : activeStory.storyType === 'text'
                    ? 0.48
                    : 0.6
              }
              hasMusic={hasCustomMusic && musicAvailable}
              youtubeVideoId={activeYoutubeId}
              musicTitle={
                activeYoutubeId
                  ? activeStory.youtubeTitle || activeStory.musicLabel || 'Musique YouTube'
                  : activeStory.musicLabel
              }
              musicDurationSec={activeStory.mediaDurationSec || 20}
              musicStartSec={activeYoutubeStartSec}
              musicStyle={(activeStory.musicStyle as StoryMusicStyle) || 'card'}
              musicPosX={typeof activeStory.musicPosX === 'number' ? activeStory.musicPosX : 0.5}
              musicPosY={typeof activeStory.musicPosY === 'number' ? activeStory.musicPosY : 0.72}
              isPlaying={!isPaused && (!activeYoutubeId || ytAudioState === 'playing')}
              isMuted={muted}
              ytAutoplayBlocked={ytAutoplayBlocked}
              musicStatusHint={musicStatusText}
              onMusicTap={
                activeYoutubeId
                  ? () => {
                      if (ytAutoplayBlocked && !muted) {
                        setYtAutoplayBlocked(false);
                        postYouTubeCommand('unMute');
                        if (progressValueRef.current < 0.05 && activeYoutubeStartSec > 0) {
                          postYouTubeCommand('seekTo', [activeYoutubeStartSec, true]);
                        }
                        postYouTubeCommand('playVideo');
                        return;
                      }
                      const nextMuted = !muted;
                      setMuted(nextMuted);
                      setYtAutoplayBlocked(false);
                      postYouTubeCommand(nextMuted ? 'mute' : 'unMute');
                      if (!nextMuted && !isPaused) {
                        postYouTubeCommand('playVideo');
                      }
                    }
                  : undefined
              }
            />
          );
        })()}

        {/* Top Chrome: Progress Bars + Author Header */}
        <div
          className={`relative z-20 px-3 pt-3 pb-2 space-y-2.5 transition-opacity duration-150 ${
            holdPaused ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          {/* 60fps GPU-Accelerated WhatsApp Segmented Progress Bars */}
          <div className="flex items-center gap-1">
            {activeGroup.stories.map((st, idx) => {
              const isDone = idx < storyIndex;
              const isCurrent = idx === storyIndex;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSlideAnim('none');
                    setStoryIndex(idx);
                    syncBarTransform(0);
                  }}
                  aria-label={`Aller à la story ${idx + 1} sur ${activeGroup.stories.length}`}
                  className="flex-1 py-1.5 -my-1.5 cursor-pointer group"
                >
                  <div className="h-[3px] rounded-full bg-white/30 overflow-hidden group-hover:bg-white/45 transition-colors">
                    {isCurrent ? (
                      <div
                        ref={activeBarFillRef}
                        className="h-full w-full bg-white rounded-full origin-left will-change-transform"
                        style={{ transform: 'scaleX(0)' }}
                      />
                    ) : (
                      <div
                        className={`h-full w-full rounded-full ${
                          isDone ? 'bg-white' : 'bg-transparent'
                        }`}
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Author & Controls Row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                  onOpenAuthorProfile(
                    activeGroup.authorUid,
                    activeGroup.authorName,
                    activeGroup.isOfficialManager
                  );
                }}
                className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
              >
                <PublisherAvatar
                  name={activeGroup.authorName}
                  size="sm"
                  photoUrl={activeGroup.authorPhotoUrl}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="text-xs sm:text-sm font-bold text-white truncate drop-shadow">
                      {isOwnStory ? 'Mon statut' : activeGroup.authorName}
                    </span>
                    {activeGroup.isOfficialManager && (
                      <BadgeCheck
                        className="w-3.5 h-3.5 text-[#38BDF8] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <p className="text-[10.5px] text-white/80 tabular-nums">
                    {formatRelativeTime(activeStory.createdAtMs)}
                    {activeGroup.stories.length > 1
                      ? ` · ${storyIndex + 1}/${activeGroup.stories.length}`
                      : ''}
                  </p>
                </div>
              </button>

              {!isOwnStory && currentUserUid && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleFollow(activeStory.authorUid, activeGroup.authorName);
                  }}
                  className={`min-h-[30px] inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
                    isFollowing
                      ? 'bg-white/20 text-white'
                      : 'bg-[#0F4C3A] hover:bg-[#15803D] text-white'
                  }`}
                >
                  {isFollowing ? (
                    <>
                      <UserCheck className="w-3 h-3" aria-hidden="true" />
                      <span>Suivi</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-3 h-3" aria-hidden="true" />
                      <span>Suivre</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Right Top Utility Buttons */}
            <div className="flex items-center gap-1 shrink-0">
              {(activeStory.storyType === 'video' || Boolean(activeYoutubeId)) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const nextMuted = !muted;
                    setMuted(nextMuted);
                    if (!nextMuted) {
                      setYtAutoplayBlocked(false);
                    }
                    if (activeYoutubeId) {
                      postYouTubeCommand(nextMuted ? 'mute' : 'unMute');
                      if (!nextMuted && !isPaused) {
                        postYouTubeCommand('playVideo');
                      }
                    }
                  }}
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full bg-black/35 hover:bg-black/55 text-white cursor-pointer"
                  aria-label={muted ? 'Activer le son' : 'Couper le son'}
                >
                  {muted ? (
                    <VolumeX className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setManualPaused((p) => !p);
                }}
                className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full bg-black/35 hover:bg-black/55 text-white cursor-pointer"
                aria-label={manualPaused ? 'Reprendre' : 'Mettre en pause'}
              >
                {manualPaused ? (
                  <Play className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Pause className="w-4 h-4" aria-hidden="true" />
                )}
              </button>

              {canDelete && (
                <button
                  type="button"
                  disabled={deleting}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleConfirmDelete();
                  }}
                  className={`min-h-[38px] px-2.5 flex items-center justify-center gap-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    confirmDeleteId === activeStory.id
                      ? 'bg-rose-600 text-white'
                      : 'bg-black/35 hover:bg-rose-600/80 text-white'
                  }`}
                  aria-label="Supprimer cette story"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                  {confirmDeleteId === activeStory.id && <span>Suppr. ?</span>}
                </button>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                }}
                className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full bg-black/35 hover:bg-black/60 text-white cursor-pointer"
                aria-label="Fermer la story"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Center Text Story Body (Legacy stories without custom text coordinates/style) */}
        {activeStory.storyType === 'text' &&
          !activeStory.textFont &&
          !activeStory.textEffect &&
          typeof activeStory.textPosX !== 'number' && (
            <div className="pointer-events-none relative z-10 px-6 flex-1 flex items-center justify-center text-center">
              <p className="font-display text-2xl sm:text-3xl font-bold text-white leading-snug break-words drop-shadow-lg">
                {activeStory.caption}
              </p>
            </div>
          )}

        {/* Bottom WhatsApp Overlay: Legacy Caption/Music + Linked Room + Reply/Viewers Bar */}
        <div
          className={`relative z-20 px-3.5 pb-4 pt-2 space-y-2.5 transition-opacity duration-150 ${
            holdPaused ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          {/* Caption, Music Tag & Linked Room Card */}
          <div className="space-y-2">
            {activeStory.storyType !== 'text' &&
              activeStory.caption &&
              !activeStory.textFont &&
              !activeStory.textEffect &&
              typeof activeStory.textPosX !== 'number' && (
                <p className="text-sm text-white font-medium leading-snug drop-shadow break-words text-center sm:text-left">
                  {activeStory.caption}
                </p>
              )}

            {!activeStory.musicStyle &&
              typeof activeStory.musicPosX !== 'number' && (
                <div className="flex flex-wrap items-center gap-2">
                  {activeYoutubeId ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (ytAutoplayBlocked && !muted) {
                          setYtAutoplayBlocked(false);
                          postYouTubeCommand('unMute');
                          if (progressValueRef.current < 0.05 && activeYoutubeStartSec > 0) {
                            postYouTubeCommand('seekTo', [activeYoutubeStartSec, true]);
                          }
                          postYouTubeCommand('playVideo');
                          return;
                        }
                        const nextMuted = !muted;
                        setMuted(nextMuted);
                        setYtAutoplayBlocked(false);
                        postYouTubeCommand(nextMuted ? 'mute' : 'unMute');
                        if (!nextMuted && !isPaused) {
                          postYouTubeCommand('playVideo');
                        }
                      }}
                      className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-full backdrop-blur-sm text-white text-xs max-w-full cursor-pointer border transition-colors ${
                        ytAutoplayBlocked && !muted
                          ? 'bg-amber-600/80 hover:bg-amber-600 border-amber-300/60'
                          : 'bg-black/55 hover:bg-black/75 border-white/15'
                      }`}
                    >
                      <img
                        src={getYouTubeThumbnailUrl(activeYoutubeId)}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-5 h-5 rounded-full object-cover shrink-0 border border-white/30"
                      />
                      <Music2
                        className={`w-3.5 h-3.5 text-[#FDE68A] shrink-0 ${
                          !muted && !isPaused && ytAudioState === 'playing' ? 'animate-pulse' : ''
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate font-medium">
                        {activeStory.youtubeTitle || activeStory.musicLabel || 'Musique YouTube'}
                      </span>
                      <span className="text-[10px] text-white/85 shrink-0">
                        {muted
                          ? '· Muet'
                          : ytAutoplayBlocked
                            ? '· Activer le son'
                            : (ytAudioState === 'loading' || ytAudioState === 'buffering') && !ytGraceExpired
                              ? '· Chargement…'
                              : '· Son actif'}
                      </span>
                    </button>
                  ) : activeStory.musicLabel ? (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/45 backdrop-blur-sm text-white text-xs max-w-full">
                      <Music2 className="w-3.5 h-3.5 text-[#FDE68A] shrink-0" aria-hidden="true" />
                      <span className="truncate">{activeStory.musicLabel}</span>
                    </div>
                  ) : null}
                </div>
              )}

            {(linkedRoom || activeStory.roomTitle) && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (linkedRoom) {
                    onClose();
                    onOpenRoom(linkedRoom);
                  }
                }}
                disabled={!linkedRoom}
                className="w-full max-w-[290px] p-2.5 rounded-2xl bg-lk-surface/95 hover:bg-lk-surface-soft border border-lk-border text-lk-ink shadow-xl flex items-center gap-2.5 text-left transition-transform active:scale-[0.98] cursor-pointer disabled:opacity-80 disabled:cursor-default"
              >
                {linkedRoom?.imageUrl ? (
                  <img
                    src={linkedRoom.imageUrl}
                    alt={linkedRoom.title}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-xl object-cover shrink-0"
                  />
                ) : (
                  <span className="w-11 h-11 rounded-xl bg-lk-accent-tint/12 text-lk-accent flex items-center justify-center shrink-0">
                    <Building2 className="w-5 h-5" aria-hidden="true" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-lk-ink truncate">
                    {linkedRoom?.title || activeStory.roomTitle}
                  </p>
                  <p className="text-[11px] font-semibold text-lk-accent tabular-nums truncate">
                    {linkedRoom
                      ? `${formatFcfa(linkedRoom.priceMonthFcfa)}/mois · Voir l’annonce`
                      : 'Annonce liée'}
                  </p>
                </div>
              </button>
            )}
          </div>

          {/* WhatsApp Bottom Action Row */}
          {isOwnStory ? (
            <div className="flex items-center justify-between gap-2 pt-1">
              {onOpenCreateStory ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onClose();
                    onOpenCreateStory();
                  }}
                  className="h-10 px-3 rounded-full bg-black/45 hover:bg-black/65 border border-white/15 backdrop-blur-sm text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  aria-label="Ajouter une nouvelle story"
                >
                  <Plus className="w-4 h-4 text-[#FDE68A]" aria-hidden="true" />
                  <span>Ajouter</span>
                </button>
              ) : (
                <span />
              )}

              {/* WhatsApp-style centered "Vu par" trigger */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowViewersSheet(true);
                }}
                className="min-h-[40px] px-4 rounded-full bg-black/55 hover:bg-black/75 border border-white/20 backdrop-blur-sm text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-lg tabular-nums"
                aria-label={`Voir les spectateurs (${viewers.length})`}
              >
                <ChevronUp className="w-3.5 h-3.5 text-white/80" aria-hidden="true" />
                <Eye className="w-4 h-4" aria-hidden="true" />
                <span>
                  {viewers.length} vue{viewers.length > 1 ? 's' : ''}
                </span>
                {likeCount > 0 && (
                  <span className="inline-flex items-center gap-0.5 pl-1.5 ml-1 border-l border-white/25 text-rose-300">
                    <Heart className="w-3.5 h-3.5 fill-rose-400 text-rose-400" aria-hidden="true" />
                    {likeCount}
                  </span>
                )}
              </button>

              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `Story de ${activeStory.authorName} sur Le Labyrinthe Kolda${
                    activeStory.caption ? ` : "${activeStory.caption}"` : ''
                  } — ${appUrl || (typeof window !== 'undefined' ? window.location.origin : '')}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  e.stopPropagation();
                  const targetUrl =
                    appUrl || (typeof window !== 'undefined' ? window.location.origin : '');
                  const text = `Story de ${activeStory.authorName} sur Le Labyrinthe Kolda${
                    activeStory.caption ? ` : "${activeStory.caption}"` : ''
                  } — ${targetUrl}`;
                  void handleVerifiedAnchorShare(
                    e,
                    {
                      title: `Story · ${activeStory.authorName}`,
                      text,
                      url: targetUrl,
                    },
                    () => {
                      onShareStory?.(activeStory);
                    }
                  );
                }}
                className="h-10 px-3 rounded-full bg-black/45 hover:bg-black/65 border border-white/15 backdrop-blur-sm text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer tabular-nums"
                aria-label={`Partager cette story (${shareCount})`}
              >
                <Share2 className="w-4 h-4" aria-hidden="true" />
                {shareCount > 0 && <span>{shareCount}</span>}
              </a>
            </div>
          ) : (
            <div className="flex items-center justify-end gap-2 pt-1">

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  triggerLikeBurst();
                }}
                className={`min-h-[42px] px-3 rounded-full border backdrop-blur-sm inline-flex items-center gap-1.5 text-xs font-bold tabular-nums transition-transform active:scale-90 cursor-pointer ${
                  isLiked
                    ? 'bg-rose-500/25 border-rose-400/50 text-white'
                    : 'bg-black/50 hover:bg-black/70 border-white/20 text-white'
                }`}
                aria-label={isLiked ? 'Retirer J’aime' : 'Aimer cette story'}
              >
                <Heart
                  className={`w-4.5 h-4.5 transition-colors ${
                    isLiked ? 'fill-rose-500 text-rose-500' : 'text-white'
                  }`}
                  aria-hidden="true"
                />
                {likeCount > 0 && <span>{likeCount}</span>}
              </button>

              {canViewViewersList && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowViewersSheet(true);
                  }}
                  className="min-h-[42px] px-3 rounded-full bg-black/50 hover:bg-black/70 border border-white/20 backdrop-blur-sm text-white text-xs font-bold inline-flex items-center gap-1.5 tabular-nums cursor-pointer"
                  aria-label={`Voir les spectateurs (${viewers.length})`}
                >
                  <Eye className="w-4 h-4" aria-hidden="true" />
                  <span>{viewers.length}</span>
                </button>
              )}

              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `Story de ${activeStory.authorName} sur Le Labyrinthe Kolda${
                    activeStory.caption ? ` : "${activeStory.caption}"` : ''
                  } — ${appUrl || (typeof window !== 'undefined' ? window.location.origin : '')}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  e.stopPropagation();
                  const targetUrl =
                    appUrl || (typeof window !== 'undefined' ? window.location.origin : '');
                  const text = `Story de ${activeStory.authorName} sur Le Labyrinthe Kolda${
                    activeStory.caption ? ` : "${activeStory.caption}"` : ''
                  } — ${targetUrl}`;
                  void handleVerifiedAnchorShare(
                    e,
                    {
                      title: `Story · ${activeStory.authorName}`,
                      text,
                      url: targetUrl,
                    },
                    () => {
                      onShareStory?.(activeStory);
                    }
                  );
                }}
                className="min-h-[42px] px-3 rounded-full bg-black/50 hover:bg-black/70 border border-white/20 backdrop-blur-sm text-white text-xs font-bold inline-flex items-center gap-1.5 tabular-nums cursor-pointer"
                aria-label={`Partager cette story (${shareCount})`}
              >
                <Share2 className="w-4 h-4" aria-hidden="true" />
                {shareCount > 0 && <span>{shareCount}</span>}
              </a>
            </div>
          )}
        </div>

        {/* Viewers Bottom Sheet Drawer (Owner / Admin) */}
        {showViewersSheet && canViewViewersList && (
          <div
            className="absolute inset-0 z-30 bg-black/65 flex items-end"
            onClick={(e) => {
              e.stopPropagation();
              setShowViewersSheet(false);
            }}
          >
            <div
              className="w-full max-h-[65%] bg-lk-surface rounded-t-3xl border-t border-lk-border flex flex-col overflow-hidden animate-story-sheet-up"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-lk-border flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Eye className="w-4 h-4 text-lk-accent" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-lk-ink tabular-nums">
                    Vu par ({viewers.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowViewersSheet(false)}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-lk-track text-lk-ink-muted cursor-pointer"
                  aria-label="Fermer la liste des spectateurs"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {viewers.length === 0 ? (
                  <p className="text-xs text-lk-ink-muted text-center py-6">
                    Aucune vue enregistrée pour l’instant.
                  </p>
                ) : (
                  viewers.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        setShowViewersSheet(false);
                        onClose();
                        onOpenAuthorProfile(v.viewerUid, v.viewerName);
                      }}
                      className="w-full flex items-center justify-between gap-2.5 p-2 rounded-xl hover:bg-lk-surface-soft transition-colors text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <PublisherAvatar
                          name={v.viewerName}
                          size="sm"
                          photoUrl={v.viewerPhotoUrl}
                        />
                        <span className="text-xs font-semibold text-lk-ink truncate">
                          {v.viewerName}
                        </span>
                      </div>
                      <span className="text-[11px] text-lk-ink-muted shrink-0 tabular-nums">
                        {formatRelativeTime(v.createdAtMs)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
        {/* Confirmation Prompt Before Jumping to Next User's Story */}
        {pendingNextGroupIdx !== null && groups[pendingNextGroupIdx] && (
          <div
            className="absolute inset-0 z-40 bg-black/80 backdrop-blur-md flex items-center justify-center p-5"
            onClick={(e) => e.stopPropagation()}
          >
            {(() => {
              const nextGroup = groups[pendingNextGroupIdx];
              return (
                <div className="w-full max-w-[320px] rounded-3xl bg-[#111916] border border-white/15 p-5 text-center shadow-2xl space-y-4">
                  <div className="flex flex-col items-center gap-2.5">
                    <div className="p-1 rounded-full bg-gradient-to-tr from-[#25D366] via-[#34D399] to-[#FDE68A]">
                      <div className="p-0.5 rounded-full bg-[#111916]">
                        <PublisherAvatar
                          name={nextGroup.authorName}
                          size="lg"
                          photoUrl={nextGroup.authorPhotoUrl}
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <p className="text-[11px] font-medium text-white/65">
                        Story de {activeGroup.authorName} terminée
                      </p>
                      <div className="flex items-center justify-center gap-1">
                        <h3 className="text-base font-bold text-white leading-snug">
                          Passer à la story de {nextGroup.authorName} ?
                        </h3>
                        {nextGroup.isOfficialManager && (
                          <BadgeCheck
                            className="w-4 h-4 text-[#38BDF8] shrink-0"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      <p className="text-xs text-white/70 tabular-nums">
                        {nextGroup.stories.length} story{nextGroup.stories.length > 1 ? 's' : ''} à voir
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={() => switchToGroup(pendingNextGroupIdx, 'next')}
                      className="w-full min-h-[46px] px-4 rounded-2xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#052311] text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer"
                    >
                      <span>Voir la story suivante</span>
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </button>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPendingNextGroupIdx(null);
                          setStoryIndex(0);
                          syncBarTransform(0);
                        }}
                        className="min-h-[42px] px-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer"
                      >
                        Revoir
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingNextGroupIdx(null);
                          onClose();
                        }}
                        className="min-h-[42px] px-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer"
                      >
                        Fermer
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* Desktop Creator Next Button (only for other users' stories) */}
      {!isOwnGroup && nextOtherGroupIdx >= 0 && (
        <button
          type="button"
          onClick={() => setPendingNextGroupIdx(nextOtherGroupIdx)}
          className="hidden md:inline-flex items-center justify-center w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white ml-4 transition-colors cursor-pointer"
          aria-label="Créateur suivant"
        >
          <ChevronRight className="w-6 h-6" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
