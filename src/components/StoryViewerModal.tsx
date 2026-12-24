import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import {
  BadgeCheck,
  Building2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Heart,
  MessageSquare,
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
  onReplyAuthor?: (story: Story) => void;
}

const PHOTO_TEXT_DURATION_MS = 6500;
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
  onReplyAuthor,
}: StoryViewerModalProps) {
  const [groupIndex, setGroupIndex] = useState(0);
  const [storyIndex, setStoryIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [manualPaused, setManualPaused] = useState(false);
  const [holdPaused, setHoldPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [showViewersSheet, setShowViewersSheet] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [heartBurst, setHeartBurst] = useState(false);
  const [ytAudioState, setYtAudioState] = useState<
    'idle' | 'loading' | 'playing' | 'buffering' | 'paused' | 'blocked'
  >('idle');
  const [ytGraceExpired, setYtGraceExpired] = useState(false);
  const [ytAutoplayBlocked, setYtAutoplayBlocked] = useState(false);
  const [pendingTransition, setPendingTransition] = useState<{
    direction: 'next' | 'prev';
    targetGroupIndex: number;
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const youtubeIframeRef = useRef<HTMLIFrameElement | null>(null);
  const progressValueRef = useRef(0);
  const holdTimerRef = useRef<number | null>(null);
  const ytListenRetryRef = useRef<number | null>(null);
  const ytReadyRef = useRef(false);
  const ytAudioStateRef = useRef<'idle' | 'loading' | 'playing' | 'buffering' | 'paused' | 'blocked'>('idle');
  const ytLastSyncAtRef = useRef(0);
  const didHoldRef = useRef(false);
  const didSwipeRef = useRef(false);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastTapTimeRef = useRef<number>(0);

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
    setProgress(0);
    setManualPaused(false);
    setHoldPaused(false);
    setShowViewersSheet(false);
    setConfirmDeleteId(null);
    setPendingTransition(null);
    didHoldRef.current = false;
    didSwipeRef.current = false;
  }, [open, initialAuthorUid]);

  // Clamp indices if groups/stories update dynamically (e.g. deletion)
  const activeGroup = groups[groupIndex] ?? groups[0] ?? null;
  const activeStory =
    activeGroup?.stories[storyIndex] ?? activeGroup?.stories[0] ?? null;

  useEffect(() => {
    if (!open) return;
    if (groups.length === 0) {
      onClose();
      return;
    }
    if (groupIndex >= groups.length) {
      setGroupIndex(groups.length - 1);
      setStoryIndex(0);
      return;
    }
    if (activeGroup && storyIndex >= activeGroup.stories.length) {
      setStoryIndex(Math.max(0, activeGroup.stories.length - 1));
    }
  }, [open, groups.length, groupIndex, activeGroup, storyIndex, onClose]);

  const pendingTargetGroup = pendingTransition
    ? groups[pendingTransition.targetGroupIndex] ?? null
    : null;

  useEffect(() => {
    if (!open || !pendingTransition) return;
    if (!pendingTargetGroup) {
      setPendingTransition(null);
      onClose();
    }
  }, [open, pendingTransition, pendingTargetGroup, onClose]);

  const isPaused =
    manualPaused || holdPaused || showViewersSheet || Boolean(pendingTransition);

  const requestAuthorTransition = useCallback(
    (direction: 'next' | 'prev', targetGroupIndex: number) => {
      if (targetGroupIndex < 0 || targetGroupIndex >= groups.length) {
        if (direction === 'next') {
          onClose();
        } else {
          progressValueRef.current = 0;
          setProgress(0);
        }
        return;
      }
      setHoldPaused(false);
      setShowViewersSheet(false);
      setConfirmDeleteId(null);
      setPendingTransition({ direction, targetGroupIndex });
    },
    [groups.length, onClose]
  );

  const confirmPendingTransition = useCallback(() => {
    if (!pendingTransition) return;
    const targetGroup = groups[pendingTransition.targetGroupIndex];
    if (!targetGroup) {
      setPendingTransition(null);
      onClose();
      return;
    }
    const nextIdx =
      pendingTransition.direction === 'next'
        ? (() => {
            const firstUnseen = targetGroup.stories.findIndex(
              (s) => !storyViewedByMeSet.has(s.id)
            );
            return firstUnseen >= 0 ? firstUnseen : 0;
          })()
        : Math.max(0, targetGroup.stories.length - 1);

    setGroupIndex(pendingTransition.targetGroupIndex);
    setStoryIndex(nextIdx);
    progressValueRef.current = 0;
    setProgress(0);
    setManualPaused(false);
    setHoldPaused(false);
    setConfirmDeleteId(null);
    setPendingTransition(null);
  }, [pendingTransition, groups, storyViewedByMeSet, onClose]);

  const goNextStory = useCallback(() => {
    if (!activeGroup) {
      onClose();
      return;
    }
    setConfirmDeleteId(null);
    if (storyIndex + 1 < activeGroup.stories.length) {
      setStoryIndex((prev) => prev + 1);
      setProgress(0);
    } else if (groupIndex + 1 < groups.length) {
      // Stop and ask before jumping to another user's story
      requestAuthorTransition('next', groupIndex + 1);
    } else {
      onClose();
    }
  }, [activeGroup, storyIndex, groupIndex, groups.length, onClose, requestAuthorTransition]);

  const goPrevStory = useCallback(() => {
    setConfirmDeleteId(null);
    if (storyIndex > 0) {
      setStoryIndex((prev) => prev - 1);
      setProgress(0);
    } else if (groupIndex > 0) {
      // Stop and ask before going back to another user's story
      requestAuthorTransition('prev', groupIndex - 1);
    } else {
      progressValueRef.current = 0;
      setProgress(0);
    }
  }, [storyIndex, groupIndex, requestAuthorTransition]);

  // Record view whenever activeStory changes (not while transition prompt is shown)
  useEffect(() => {
    if (!open || !activeStory || pendingTransition) return;
    onRecordView(activeStory);
  }, [open, activeStory?.id, pendingTransition, onRecordView]);

  // Reset confirm delete on story change
  useEffect(() => {
    setConfirmDeleteId(null);
  }, [activeStory?.id]);

  // APK Back button & keyboard navigation
  useEffect(() => {
    if (!open) return;
    const handleBack = (e: Event) => {
      e.preventDefault();
      if (pendingTransition) {
        setPendingTransition(null);
        onClose();
        return;
      }
      if (showViewersSheet) {
        setShowViewersSheet(false);
        return;
      }
      onClose();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingTransition) {
          setPendingTransition(null);
          onClose();
        } else if (showViewersSheet) {
          setShowViewersSheet(false);
        } else {
          onClose();
        }
        return;
      }
      if (pendingTransition) return;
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
  }, [open, showViewersSheet, pendingTransition, onClose, goNextStory, goPrevStory]);

  // Keep progress ref synchronized with state resets
  useEffect(() => {
    progressValueRef.current = 0;
    setProgress(0);
  }, [open, groupIndex, storyIndex, activeStory?.id]);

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
      void vid.play().catch(() => {
        // Autoplay with audio might be blocked on some webviews -> fallback mute & play
        vid.muted = true;
        setMuted(true);
        void vid.play().catch(() => {});
      });
    }
  }, [open, activeStory?.id, activeStory?.storyType, isPaused, muted]);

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
      ? Math.max(6, Math.min(30, activeStory.mediaDurationSec > 0 ? activeStory.mediaDurationSec : 12))
      : activeStory?.mediaDurationSec && activeStory.mediaDurationSec >= 10
        ? Math.min(30, activeStory.mediaDurationSec)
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

  // Reset YouTube audio state when switching stories or entering/exiting transition card
  useEffect(() => {
    if (ytListenRetryRef.current !== null) {
      window.clearTimeout(ytListenRetryRef.current);
      ytListenRetryRef.current = null;
    }
    ytReadyRef.current = false;
    ytLastSyncAtRef.current = 0;
    if (!open || !activeYoutubeId || pendingTransition) {
      setYtAudioState('idle');
      setYtGraceExpired(false);
      setYtAutoplayBlocked(false);
      return;
    }
    setYtAudioState('loading');
    setYtGraceExpired(false);
    setYtAutoplayBlocked(false);
  }, [open, activeStory?.id, activeYoutubeId, activeYoutubeStartSec, pendingTransition]);

  useEffect(() => {
    return () => {
      if (ytListenRetryRef.current !== null) {
        window.clearTimeout(ytListenRetryRef.current);
      }
    };
  }, []);

  // Listen to YouTube IFrame API events (onReady & infoDelivery) to keep audio locked to progress
  useEffect(() => {
    if (!open || !activeYoutubeId || pendingTransition) return;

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
            progressValueRef.current = 0;
            setProgress(0);
            goNextStoryRef.current();
          }
          return;
        }

        // Sync photo/text story progress directly to actual YouTube audio timestamp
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
            progressValueRef.current = 0;
            setProgress(0);
            goNextStoryRef.current();
            return;
          }
          if (currentTime >= clipStart - 1 && currentTime <= clipStart + clipDur + 2) {
            const ratio = Math.max(0, Math.min(1, (currentTime - clipStart) / clipDur));
            ytLastSyncAtRef.current = Date.now();
            progressValueRef.current = ratio;
            setProgress(ratio);
          }
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [open, activeStory?.id, activeYoutubeId, pendingTransition, postYouTubeCommand]);

  // Safety grace timer (4.5s) & autoplay-blocked detection (2.0s)
  useEffect(() => {
    if (!open || !activeYoutubeId || pendingTransition || isPaused) return;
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
  }, [open, activeStory?.id, activeYoutubeId, pendingTransition, isPaused]);

  // Apply play/pause & mute changes once the YouTube iframe is ready
  useEffect(() => {
    if (!open || !activeYoutubeId || pendingTransition || !ytReadyRef.current) return;
    postYouTubeCommand(muted ? 'mute' : 'unMute');
    postYouTubeCommand(isPaused ? 'pauseVideo' : 'playVideo');
  }, [open, activeStory?.id, activeYoutubeId, pendingTransition, isPaused, muted, postYouTubeCommand]);

  // Progress timer for photo / text stories (videos use onTimeUpdate / onEnded with fallback).
  // Stories with a YouTube song wait briefly for audio buffering before advancing and stay synced to currentTime.
  useEffect(() => {
    if (!open || !activeStory || isPaused) return;
    const isVideoStory = activeStory.storyType === 'video';
    const hasYouTubeSong = Boolean(activeYoutubeId);
    const durationMs = isVideoStory
      ? Math.max(
          6000,
          (activeStory.mediaDurationSec > 0 ? activeStory.mediaDurationSec : 12) * 1000
        )
      : hasYouTubeSong
        ? activeStory.mediaDurationSec >= 10
          ? Math.min(30, activeStory.mediaDurationSec) * 1000
          : PHOTO_TEXT_WITH_MUSIC_DURATION_MS
        : PHOTO_TEXT_DURATION_MS;

    const timer = window.setInterval(() => {
      if (isVideoStory) {
        const vid = videoRef.current;
        if (vid && Number.isFinite(vid.duration) && vid.duration > 0) {
          return;
        }
      }
      if (!isVideoStory && hasYouTubeSong) {
        const audioState = ytAudioStateRef.current;
        if ((audioState === 'loading' || audioState === 'buffering') && !ytGraceExpired) {
          return;
        }
        // Let infoDelivery drive progress when it has recently reported audio position
        if (audioState === 'playing' && Date.now() - ytLastSyncAtRef.current < 350) {
          return;
        }
      }
      const next = progressValueRef.current + 50 / durationMs;
      if (next >= 1) {
        progressValueRef.current = 0;
        setProgress(0);
        goNextStory();
        return;
      }
      progressValueRef.current = next;
      setProgress(next);
    }, 50);

    return () => window.clearInterval(timer);
  }, [
    open,
    activeStory?.id,
    activeStory?.storyType,
    activeStory?.mediaDurationSec,
    activeYoutubeId,
    ytGraceExpired,
    isPaused,
    goNextStory,
  ]);

  const linkedRoom = useMemo(() => {
    if (!activeStory?.roomId) return null;
    return rooms.find((r) => r.id === activeStory.roomId) ?? null;
  }, [activeStory?.roomId, rooms]);

  if (!open || !activeGroup || !activeStory) return null;

  const isOwnStory = Boolean(currentUserUid && activeStory.authorUid === currentUserUid);
  const canDelete = Boolean(isOwnStory || isAdmin);
  const isFollowing = followedOwnerSet.has(activeStory.authorUid);
  const isLiked = storyLikedByMeSet.has(activeStory.id);
  const likeCount = storyLikeCountById[activeStory.id] ?? 0;
  const shareCount = storyShareCountById?.[activeStory.id] ?? 0;
  const viewers = storyViewsByStoryId[activeStory.id] ?? [];
  const bgPreset = STORY_BG_STYLES[activeStory.bgStyle] ?? STORY_BG_STYLES.emerald;

  const triggerLikeBurst = () => {
    if (!isLiked) {
      onToggleLike(activeStory);
    }
    setHeartBurst(true);
    window.setTimeout(() => setHeartBurst(false), 650);
  };

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (pendingTransition) return;
    didHoldRef.current = false;
    didSwipeRef.current = false;
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    clearHoldTimer();
    holdTimerRef.current = window.setTimeout(() => {
      didHoldRef.current = true;
      setHoldPaused(true);
    }, 180);
  };

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerStartRef.current;
    if (!start) return;
    const dx = Math.abs(e.clientX - start.x);
    const dy = Math.abs(e.clientY - start.y);
    if (dx > 14 || dy > 14) {
      clearHoldTimer();
    }
  };

  const handleStagePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    clearHoldTimer();
    pointerStartRef.current = null;

    if (pendingTransition) return;

    if (didHoldRef.current) {
      setHoldPaused(false);
      didHoldRef.current = false;
      return;
    }

    if (didSwipeRef.current) {
      didSwipeRef.current = false;
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);

    // WhatsApp-style zones: left = previous, right = next, middle = long-press pause (double-tap = like)
    if (relX < 0.35) {
      lastTapTimeRef.current = 0;
      goPrevStory();
      return;
    }
    if (relX > 0.65) {
      lastTapTimeRef.current = 0;
      goNextStory();
      return;
    }

    const now = Date.now();
    if (now - lastTapTimeRef.current < 280) {
      lastTapTimeRef.current = 0;
      triggerLikeBurst();
      return;
    }
    lastTapTimeRef.current = now;
  };

  const handleStagePointerCancel = () => {
    clearHoldTimer();
    pointerStartRef.current = null;
    setHoldPaused(false);
    didHoldRef.current = false;
  };

  const handleTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1 || pendingTransition) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };

  const handleTouchEnd = (e: ReactTouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || e.changedTouches.length === 0 || pendingTransition) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;

    // Swipe down to close
    if (dy > 90 && Math.abs(dy) > Math.abs(dx) * 1.4) {
      didSwipeRef.current = true;
      onClose();
      return;
    }
    // Horizontal swipe asks before jumping to another user's stories
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      didSwipeRef.current = true;
      clearHoldTimer();
      setHoldPaused(false);
      if (dx < 0) {
        if (groupIndex + 1 < groups.length) {
          requestAuthorTransition('next', groupIndex + 1);
        } else {
          onClose();
        }
      } else if (groupIndex > 0) {
        requestAuthorTransition('prev', groupIndex - 1);
      }
    }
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

  return (
    <div
      className="fixed inset-0 z-[65] bg-black flex items-center justify-center select-none"
      role="dialog"
      aria-modal="true"
      aria-label={`Story de ${activeGroup.authorName}`}
    >
      {/* Desktop Creator Previous Button */}
      {groupIndex > 0 && !pendingTransition && (
        <button
          type="button"
          onClick={() => requestAuthorTransition('prev', groupIndex - 1)}
          className="hidden md:inline-flex items-center justify-center w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white mr-4 transition-colors cursor-pointer"
          aria-label="Créateur précédent"
        >
          <ChevronLeft className="w-6 h-6" aria-hidden="true" />
        </button>
      )}

      {/* 9:16 Story Stage (or Closed Cross-User Transition Card) */}
      {pendingTransition && pendingTargetGroup ? (
        <div
          className="relative w-full h-full sm:h-auto sm:min-h-[420px] sm:max-w-[390px] sm:rounded-3xl bg-[#0C1512] border border-white/10 shadow-2xl px-6 py-8 flex flex-col items-center justify-center text-center"
          role="alertdialog"
          aria-modal="true"
          aria-label={`Continuer vers la story de ${pendingTargetGroup.authorName}`}
        >
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            aria-label="Fermer les stories"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>

          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/60 mb-5">
            {pendingTransition.direction === 'next'
              ? `Stories de ${activeGroup.authorName} terminées`
              : `Début des stories de ${activeGroup.authorName}`}
          </p>

          <div className="mb-3.5">
            <PublisherAvatar
              name={pendingTargetGroup.authorName}
              size="lg"
              photoUrl={pendingTargetGroup.authorPhotoUrl}
            />
          </div>

          <div className="flex items-center justify-center gap-1.5 mb-1">
            <h2 className="text-lg font-bold text-white truncate max-w-[260px]">
              {pendingTargetGroup.authorName}
            </h2>
            {pendingTargetGroup.isOfficialManager && (
              <BadgeCheck
                className="w-4 h-4 text-[#38BDF8] shrink-0"
                aria-hidden="true"
              />
            )}
          </div>

          <p className="text-xs text-white/70 mb-7">
            {pendingTransition.direction === 'next'
              ? `Voulez-vous continuer vers ${
                  pendingTargetGroup.stories.length > 1
                    ? `ses ${pendingTargetGroup.stories.length} stories`
                    : 'sa story'
                } ?`
              : `Voulez-vous voir ${
                  pendingTargetGroup.stories.length > 1
                    ? `ses ${pendingTargetGroup.stories.length} stories`
                    : 'sa story'
                } ?`}
          </p>

          <div className="w-full max-w-[260px] flex flex-col gap-2.5">
            <button
              type="button"
              onClick={confirmPendingTransition}
              className="w-full min-h-[44px] rounded-xl bg-[#0F4C3A] hover:bg-[#15803D] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              Continuer
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium transition-colors cursor-pointer"
            >
              Fermer
            </button>
          </div>
        </div>
      ) : (
      <div
        className={`relative w-full h-full sm:h-[92vh] sm:max-w-[430px] sm:rounded-3xl overflow-hidden shadow-2xl ${bgPreset.gradientClass} flex flex-col justify-between`}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* Media Content */}
        {activeStory.storyType === 'photo' && activeStory.mediaUrl && (
          <img
            src={activeStory.mediaUrl}
            alt={activeStory.caption || `Story de ${activeGroup.authorName}`}
            referrerPolicy="no-referrer"
            draggable={false}
            className="absolute inset-0 w-full h-full object-cover select-none"
          />
        )}

        {activeStory.storyType === 'video' && activeStory.mediaUrl && (
          <video
            key={activeStory.id}
            ref={videoRef}
            src={activeStory.mediaUrl}
            playsInline
            autoPlay
            muted={muted}
            onTimeUpdate={(e) => {
              const vid = e.currentTarget;
              if (Number.isFinite(vid.duration) && vid.duration > 0) {
                const ratio = Math.min(1, vid.currentTime / vid.duration);
                progressValueRef.current = ratio;
                setProgress(ratio);
              }
            }}
            onEnded={goNextStory}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}

        {/* Background YouTube Music Audio Player (controlled via YouTube IFrame API) */}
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

        {/* Interactive Tap (left/right) & Long-Press Pause (middle) Overlay */}
        <div
          className="absolute inset-0 z-10 cursor-pointer touch-pan-y select-none"
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerCancel}
          onPointerLeave={handleStagePointerCancel}
          onContextMenu={(e) => e.preventDefault()}
          aria-hidden="true"
        />

        {/* Subtle Pause Badge while holding the middle */}
        {holdPaused && (
          <div className="pointer-events-none absolute inset-x-0 top-5 z-20 flex justify-center">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/55 backdrop-blur-sm text-white text-xs font-medium">
              <Pause className="w-3.5 h-3.5" aria-hidden="true" />
              En pause
            </span>
          </div>
        )}

        {/* Double-Tap Heart Animation */}
        {heartBurst && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <Heart className="w-24 h-24 text-rose-500 fill-rose-500 animate-ping drop-shadow-2xl" />
          </div>
        )}

        {/* Top Chrome: Progress Bars + Author Header */}
        <div
          className={`relative z-20 px-3 pt-3 pb-2 space-y-2.5 transition-opacity duration-150 ${
            holdPaused ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          {/* Segmented Progress Bars (WhatsApp Style — Clickable per story) */}
          <div className="flex items-center gap-1">
            {activeGroup.stories.map((st, idx) => {
              const fillPct =
                idx < storyIndex ? 100 : idx === storyIndex ? Math.min(100, progress * 100) : 0;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    progressValueRef.current = 0;
                    setStoryIndex(idx);
                    setProgress(0);
                  }}
                  aria-label={`Aller à la story ${idx + 1} sur ${activeGroup.stories.length}`}
                  className="flex-1 py-1.5 -my-1.5 cursor-pointer group"
                >
                  <div className="h-[3.5px] rounded-full bg-white/30 overflow-hidden group-hover:bg-white/45 transition-colors">
                    <div
                      className="h-full bg-white rounded-full transition-[width] duration-75 ease-linear"
                      style={{ width: `${fillPct}%` }}
                    />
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
                      {activeGroup.authorName}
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
                  className={`min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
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
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full bg-black/35 hover:bg-black/55 text-white cursor-pointer"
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
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full bg-black/35 hover:bg-black/55 text-white cursor-pointer"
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
                  className={`min-h-[40px] px-2.5 flex items-center justify-center gap-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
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
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full bg-black/35 hover:bg-black/60 text-white cursor-pointer"
                aria-label="Fermer la story"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Center Text Story Body */}
        {activeStory.storyType === 'text' && (
          <div className="pointer-events-none relative z-10 px-6 flex-1 flex items-center justify-center text-center">
            <p className="font-display text-2xl sm:text-3xl font-bold text-white leading-snug break-words drop-shadow-lg">
              {activeStory.caption}
            </p>
          </div>
        )}

        {/* Bottom Overlay + TikTok Action Rail */}
        <div
          className={`relative z-20 px-3.5 pb-4 pt-2 flex items-end justify-between gap-3 transition-opacity duration-150 ${
            holdPaused ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          {/* Left Side: Caption, Music Tag, Linked Room Card */}
          <div className="flex-1 min-w-0 space-y-2.5">
            {activeStory.storyType !== 'text' && activeStory.caption && (
              <p className="text-sm text-white font-medium leading-snug drop-shadow break-words">
                {activeStory.caption}
              </p>
            )}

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
                      ? '· Appuyer pour activer le son'
                      : (ytAudioState === 'loading' || ytAudioState === 'buffering') && !ytGraceExpired
                        ? '· Chargement du son…'
                        : '· Son actif'}
                </span>
              </button>
            ) : activeStory.musicLabel ? (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/45 backdrop-blur-sm text-white text-xs max-w-full">
                <Music2 className="w-3.5 h-3.5 text-[#FDE68A] shrink-0" aria-hidden="true" />
                <span className="truncate">{activeStory.musicLabel}</span>
              </div>
            ) : null}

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
                className="w-full max-w-[280px] p-2.5 rounded-2xl bg-lk-surface/95 hover:bg-lk-surface-soft border border-lk-border text-lk-ink shadow-xl flex items-center gap-2.5 text-left transition-transform active:scale-[0.98] cursor-pointer disabled:opacity-80 disabled:cursor-default"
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

          {/* Right Vertical TikTok Rail */}
          <div className="flex flex-col items-center gap-3 shrink-0 pb-1">
            {/* Heart / Like */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleLike(activeStory);
              }}
              className="flex flex-col items-center gap-1 min-w-[44px] min-h-[44px] cursor-pointer group"
              aria-label={isLiked ? 'Retirer J’aime' : 'Aimer cette story'}
            >
              <span
                className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-sm transition-transform group-active:scale-90 ${
                  isLiked ? 'bg-rose-500/25' : 'bg-black/45 hover:bg-black/60'
                }`}
              >
                <Heart
                  className={`w-6 h-6 transition-colors ${
                    isLiked ? 'fill-rose-500 text-rose-500' : 'text-white'
                  }`}
                  aria-hidden="true"
                />
              </span>
              <span className="text-[11px] font-bold text-white tabular-nums drop-shadow">
                {likeCount}
              </span>
            </button>

            {/* Viewers / Count */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowViewersSheet(true);
              }}
              className="flex flex-col items-center gap-1 min-w-[44px] min-h-[44px] cursor-pointer group"
              aria-label={`Voir les spectateurs (${viewers.length})`}
            >
              <span className="w-11 h-11 rounded-full bg-black/45 hover:bg-black/60 backdrop-blur-sm flex items-center justify-center transition-transform group-active:scale-90">
                <Eye className="w-5 h-5 text-white" aria-hidden="true" />
              </span>
              <span className="text-[11px] font-bold text-white tabular-nums drop-shadow">
                {viewers.length}
              </span>
            </button>

            {/* Message / Reply Author */}
            {onReplyAuthor && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                  onReplyAuthor(activeStory);
                }}
                className="flex flex-col items-center gap-1 min-w-[44px] min-h-[44px] cursor-pointer group"
                aria-label="Contacter l'auteur"
              >
                <span className="w-11 h-11 rounded-full bg-black/45 hover:bg-black/60 backdrop-blur-sm flex items-center justify-center transition-transform group-active:scale-90">
                  <MessageSquare className="w-5 h-5 text-white" aria-hidden="true" />
                </span>
                <span className="text-[10.5px] font-semibold text-white drop-shadow">
                  Message
                </span>
              </button>
            )}

            {/* Share Story + Exact Share Count */}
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
              className="flex flex-col items-center gap-1 min-w-[44px] min-h-[44px] cursor-pointer group"
              aria-label={`Partager cette story (${shareCount})`}
            >
              <span className="w-11 h-11 rounded-full bg-black/45 hover:bg-black/60 backdrop-blur-sm flex items-center justify-center transition-transform group-active:scale-90">
                <Share2 className="w-5 h-5 text-white" aria-hidden="true" />
              </span>
              <span className="text-[11px] font-bold text-white tabular-nums drop-shadow">
                {shareCount}
              </span>
            </a>

            {/* Add Story Shortcut on Own Story */}
            {isOwnStory && onOpenCreateStory && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                  onOpenCreateStory();
                }}
                className="flex flex-col items-center gap-1 min-w-[44px] min-h-[44px] cursor-pointer group"
                aria-label="Ajouter une nouvelle story"
              >
                <span className="w-11 h-11 rounded-full bg-[#0F4C3A] hover:bg-[#15803D] border border-white/30 flex items-center justify-center transition-transform group-active:scale-90">
                  <Plus className="w-5 h-5 text-[#FDE68A]" aria-hidden="true" />
                </span>
                <span className="text-[10.5px] font-semibold text-white drop-shadow">
                  Créer
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Viewers Bottom Sheet Drawer */}
        {showViewersSheet && (
          <div
            className="absolute inset-0 z-30 bg-black/70 flex items-end"
            onClick={(e) => {
              e.stopPropagation();
              setShowViewersSheet(false);
            }}
          >
            <div
              className="w-full max-h-[65%] bg-lk-surface rounded-t-3xl border-t border-lk-border flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-lk-border flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Eye className="w-4 h-4 text-lk-accent" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-lk-ink tabular-nums">
                    Spectateurs ({viewers.length})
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
      </div>
      )}

      {/* Desktop Creator Next Button */}
      {groupIndex + 1 < groups.length && !pendingTransition && (
        <button
          type="button"
          onClick={() => requestAuthorTransition('next', groupIndex + 1)}
          className="hidden md:inline-flex items-center justify-center w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white ml-4 transition-colors cursor-pointer"
          aria-label="Créateur suivant"
        >
          <ChevronRight className="w-6 h-6" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
