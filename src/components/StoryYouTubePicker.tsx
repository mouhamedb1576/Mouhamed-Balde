import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowUpLeft,
  Check,
  Link2,
  Loader2,
  Music2,
  Play,
  Scissors,
  Search,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import {
  buildSpellingSuggestions,
  getPopularStarterQueries,
  normalizeMusicText,
} from '../utils/musicSuggest';
import { analyzeTextForSenegalPhoneNumbers } from '../utils/phoneDetector';
import { clampToMaxDigits, MAX_ALLOWED_DIGITS } from '../utils/textGuard';
import {
  buildYouTubeEmbedUrl,
  extractYouTubeVideoId,
  formatSecondsMmSs,
  getYouTubeThumbnailUrl,
  parseDurationTextToSec,
  type YouTubeTrackSuggestion,
} from '../utils/youtube';

export const STORY_MUSIC_DURATION_OPTIONS = [15, 20, 30, 60] as const;
const DEFAULT_TRACK_DURATION_SEC = 240;

const MAX_CACHE_ENTRIES = 60;
const suggestCache = new Map<string, string[]>();
const searchCache = new Map<
  string,
  { tracks: YouTubeTrackSuggestion[]; suggestions: string[] }
>();

function setBoundedCache<T>(map: Map<string, T>, key: string, value: T) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  if (map.size > MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

export interface StoryMusicValue {
  videoId: string;
  title: string;
  linkInput: string;
  durationSec: number;
  startSec: number;
  trackDurationSec?: number;
}

interface StoryYouTubePickerProps {
  value: StoryMusicValue;
  onChange: (next: StoryMusicValue) => void;
  onPhoneError?: (message: string | null) => void;
  theme?: 'light' | 'dark';
  compact?: boolean;
  showDurationSelector?: boolean;
  allowTrim?: boolean;
}

function sanitizeSongTitle(rawTitle: string): string {
  return clampToMaxDigits(rawTitle, MAX_ALLOWED_DIGITS)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 96);
}

/** Deterministic bar heights per YouTube ID so the waveform feels unique without flickering. */
function buildWaveformBars(videoId: string, count: number): number[] {
  let seed = 0;
  for (let i = 0; i < videoId.length; i++) {
    seed = (seed * 31 + videoId.charCodeAt(i)) >>> 0;
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const base = 24 + ((seed >>> 16) % 68);
    const wave = Math.sin((i / count) * Math.PI * 5) * 14;
    bars.push(Math.max(20, Math.min(98, Math.round(base + wave))));
  }
  return bars;
}

/** Softly emphasizes typed characters inside autocomplete suggestion rows. */
function renderHighlightedSuggestion(suggestion: string, query: string, isDark: boolean) {
  const normQ = normalizeMusicText(query);
  const normS = normalizeMusicText(suggestion);
  if (!normQ || normQ.length < 2) return suggestion;
  const idx = normS.indexOf(normQ);
  if (idx === -1 || suggestion.length !== normS.length) {
    return suggestion;
  }
  const before = suggestion.slice(0, idx);
  const match = suggestion.slice(idx, idx + normQ.length);
  const after = suggestion.slice(idx + normQ.length);
  return (
    <>
      <span className={isDark ? 'text-white/65' : 'text-lk-ink-muted'}>{before}</span>
      <span className={`font-bold ${isDark ? 'text-white' : 'text-lk-accent'}`}>{match}</span>
      <span className={isDark ? 'text-white/85' : 'text-lk-ink'}>{after}</span>
    </>
  );
}

export function StoryYouTubePicker({
  value,
  onChange,
  onPhoneError,
  theme = 'light',
  compact = false,
  showDurationSelector = true,
  allowTrim = true,
}: StoryYouTubePickerProps) {
  // Enlarged Instagram-style modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<'search' | 'link'>('search');
  const [modalView, setModalView] = useState<'search' | 'trim'>('search');

  // Search & live spelling-aware suggestion state
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<YouTubeTrackSuggestion[]>([]);
  const [remoteSuggestions, setRemoteSuggestions] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [linkLoading, setLinkLoading] = useState(false);

  // Selected song preview audio state (inline card OR modal trim view)
  const [previewAudio, setPreviewAudio] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [previewTimeSec, setPreviewTimeSec] = useState<number | null>(null);
  const [detectedDurationSec, setDetectedDurationSec] = useState(0);

  // List sample preview audio inside enlarged modal
  const [listPreviewTrack, setListPreviewTrack] = useState<YouTubeTrackSuggestion | null>(null);

  const inlineTrackRef = useRef<HTMLDivElement | null>(null);
  const modalTrackRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const dragStateRef = useRef<{
    startX: number;
    initialStartSec: number;
    surface: 'inline' | 'modal';
  } | null>(null);
  const latestValueRef = useRef(value);
  latestValueRef.current = value;
  const searchSeqRef = useRef(0);
  const suggestSeqRef = useRef(0);
  const linkFetchSeqRef = useRef(0);
  const skipNextDebounceRef = useRef(false);

  const isDark = theme === 'dark';
  const popularQueries = useMemo(() => getPopularStarterQueries(), []);

  const clipDurationSec = Math.max(
    10,
    Math.min(60, Math.round(value.durationSec >= 10 ? value.durationSec : 20))
  );
  const effectiveTrackDurationSec = useMemo(() => {
    const known = Math.max(value.trackDurationSec || 0, detectedDurationSec || 0);
    if (known >= clipDurationSec) return Math.min(1800, Math.round(known));
    return Math.max(clipDurationSec + 15, DEFAULT_TRACK_DURATION_SEC);
  }, [value.trackDurationSec, detectedDurationSec, clipDurationSec]);

  const maxStartSec = Math.max(0, effectiveTrackDurationSec - clipDurationSec);
  const safeStartSec = Math.max(0, Math.min(maxStartSec, Math.round(value.startSec || 0)));
  const endSec = Math.min(effectiveTrackDurationSec, safeStartSec + clipDurationSec);

  const inlineWaveformBars = useMemo(
    () => buildWaveformBars(value.videoId || 'default', compact ? 38 : 48),
    [value.videoId, compact]
  );
  const modalWaveformBars = useMemo(
    () => buildWaveformBars(value.videoId || 'default', 58),
    [value.videoId]
  );

  const windowLeftPct =
    effectiveTrackDurationSec > 0 ? (safeStartSec / effectiveTrackDurationSec) * 100 : 0;
  const windowWidthPct =
    effectiveTrackDurationSec > 0
      ? Math.max(8, (clipDurationSec / effectiveTrackDurationSec) * 100)
      : 100;
  const clampedWindowLeftPct = Math.min(100 - windowWidthPct, Math.max(0, windowLeftPct));

  const playheadPct = useMemo(() => {
    if (!previewAudio || previewTimeSec === null) return null;
    const rel = (previewTimeSec - safeStartSec) / Math.max(1, clipDurationSec);
    if (rel < 0 || rel > 1) return null;
    return rel * 100;
  }, [previewAudio, previewTimeSec, safeStartSec, clipDurationSec]);

  const spelling = useMemo(
    () => buildSpellingSuggestions(query, remoteSuggestions, results),
    [query, remoteSuggestions, results]
  );

  const postPreviewCommand = useCallback((func: string, args: unknown[] = []) => {
    const win = previewIframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
    } catch {
      // Ignore cross-origin frame messaging errors before load
    }
  }, []);

  const seekPreviewTo = useCallback(
    (sec: number) => {
      postPreviewCommand('seekTo', [Math.max(0, Math.floor(sec)), true]);
      postPreviewCommand('playVideo');
    },
    [postPreviewCommand]
  );

  const closeModal = useCallback(() => {
    setModalOpen(false);
    setModalView('search');
    setListPreviewTrack(null);
    setPreviewAudio(false);
  }, []);

  const openModal = useCallback((tab: 'search' | 'link' = 'search', view: 'search' | 'trim' = 'search') => {
    setPreviewAudio(false);
    setListPreviewTrack(null);
    setNotice(null);
    setModalTab(tab);
    setModalView(view);
    setModalOpen(true);
  }, []);

  // Auto-focus search input when opening modal search view
  useEffect(() => {
    if (!modalOpen || modalView !== 'search' || modalTab !== 'search') return;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [modalOpen, modalView, modalTab]);

  // Intercept Escape and Android back press in capture phase so parent modals stay open
  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeModal();
      }
    };
    const onBackPress = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeModal();
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('lk-back-press', onBackPress, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('lk-back-press', onBackPress, true);
    };
  }, [modalOpen, closeModal]);

  // Reset local preview state whenever video changes
  useEffect(() => {
    setDetectedDurationSec(0);
    setPreviewTimeSec(null);
    setPreviewReady(false);
  }, [value.videoId, previewAudio]);

  // Listen for YouTube IFrame player duration + live currentTime updates while previewing
  useEffect(() => {
    if (!previewAudio || !value.videoId) return;
    const handleMessage = (event: MessageEvent) => {
      if (
        event.origin !== 'https://www.youtube.com' &&
        event.origin !== 'https://www.youtube-nocookie.com' &&
        event.origin !== 'https://youtube.com'
      ) {
        return;
      }
      if (event.source !== previewIframeRef.current?.contentWindow) return;
      if (typeof event.data !== 'string') return;
      try {
        const parsed = JSON.parse(event.data) as {
          event?: string;
          info?: { duration?: number; currentTime?: number; playerState?: number };
        };

        if (parsed.event === 'onReady') {
          setPreviewReady(true);
          if (allowTrim && safeStartSec > 0) {
            postPreviewCommand('seekTo', [safeStartSec, true]);
          }
          postPreviewCommand('playVideo');
          return;
        }

        if (parsed.event !== 'infoDelivery' || !parsed.info) return;

        if (parsed.info.playerState === 1) {
          setPreviewReady(true);
        }

        if (
          allowTrim &&
          typeof parsed.info.duration === 'number' &&
          Number.isFinite(parsed.info.duration) &&
          parsed.info.duration >= 15
        ) {
          const roundedDur = Math.min(1800, Math.round(parsed.info.duration));
          setDetectedDurationSec((prev) => (Math.abs(prev - roundedDur) > 2 ? roundedDur : prev));
          const cur = latestValueRef.current;
          if (!cur.trackDurationSec || Math.abs(cur.trackDurationSec - roundedDur) > 3) {
            const clampedStart = Math.max(
              0,
              Math.min(Math.max(0, roundedDur - clipDurationSec), Math.round(cur.startSec || 0))
            );
            onChange({
              ...cur,
              trackDurationSec: roundedDur,
              startSec: clampedStart,
            });
          }
        }

        if (
          allowTrim &&
          typeof parsed.info.currentTime === 'number' &&
          Number.isFinite(parsed.info.currentTime)
        ) {
          const t = parsed.info.currentTime;
          setPreviewTimeSec(t);
          if (t >= safeStartSec + clipDurationSec + 0.35) {
            seekPreviewTo(safeStartSec);
          }
        }
      } catch {
        // Ignore unrelated postMessage payloads
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [
    previewAudio,
    value.videoId,
    allowTrim,
    clipDurationSec,
    safeStartSec,
    onChange,
    postPreviewCommand,
    seekPreviewTo,
  ]);

  const executeSuggestions = useCallback(async (rawQuery: string) => {
    const q = rawQuery.trim();
    if (q.length < 2) {
      setRemoteSuggestions([]);
      setSuggesting(false);
      return;
    }
    const cacheKey = q.toLowerCase();
    const cached = suggestCache.get(cacheKey);
    if (cached) {
      setRemoteSuggestions(cached);
      setSuggesting(false);
      return;
    }
    const seq = ++suggestSeqRef.current;
    setSuggesting(true);
    try {
      const resp = await fetch(
        `/api/youtube/search?suggest=1&q=${encodeURIComponent(q)}`
      );
      if (!resp.ok || seq !== suggestSeqRef.current) return;
      const data = (await resp.json()) as { suggestions?: string[] };
      if (seq !== suggestSeqRef.current) return;
      const list = Array.isArray(data.suggestions) ? data.suggestions : [];
      setBoundedCache(suggestCache, cacheKey, list);
      setRemoteSuggestions(list);
    } catch {
      if (seq === suggestSeqRef.current) {
        setRemoteSuggestions([]);
      }
    } finally {
      if (seq === suggestSeqRef.current) {
        setSuggesting(false);
      }
    }
  }, []);

  const executeSearch = useCallback(async (rawQuery: string) => {
    const q = rawQuery.trim();
    if (q.length < 2) {
      setResults([]);
      setHasSearched(false);
      setSearching(false);
      return;
    }
    const cacheKey = q.toLowerCase();
    const cached = searchCache.get(cacheKey);
    if (cached) {
      setResults(cached.tracks);
      if (cached.suggestions.length > 0) {
        setRemoteSuggestions(cached.suggestions);
      }
      setHasSearched(true);
      setSearching(false);
      setNotice(
        cached.tracks.length === 0
          ? 'Aucun résultat direct. Essayez une suggestion ou collez un lien YouTube.'
          : null
      );
      return;
    }
    const seq = ++searchSeqRef.current;
    setSearching(true);
    setNotice(null);
    setListPreviewTrack(null);
    try {
      const resp = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}`);
      if (!resp.ok) {
        throw new Error('Recherche indisponible');
      }
      const data = (await resp.json()) as {
        tracks?: YouTubeTrackSuggestion[];
        suggestions?: string[];
      };
      if (seq !== searchSeqRef.current) return;
      const list = Array.isArray(data.tracks) ? data.tracks.slice(0, 16) : [];
      const sugList = Array.isArray(data.suggestions) ? data.suggestions : [];
      setBoundedCache(searchCache, cacheKey, { tracks: list, suggestions: sugList });
      if (sugList.length > 0) {
        setBoundedCache(suggestCache, cacheKey, sugList);
        setRemoteSuggestions(sugList);
      }
      setResults(list);
      setHasSearched(true);
      if (list.length === 0) {
        setNotice(
          'Aucun résultat direct. Essayez une suggestion ci-dessus ou collez un lien YouTube.'
        );
      }
    } catch {
      if (seq === searchSeqRef.current) {
        setHasSearched(true);
        setNotice(
          'Recherche momentanément indisponible — utilisez l’onglet « Lien direct ».'
        );
      }
    } finally {
      if (seq === searchSeqRef.current) {
        setSearching(false);
      }
    }
  }, []);

  // Live debounced autocomplete suggestions + auto-search while typing inside the enlarged modal
  useEffect(() => {
    if (!modalOpen || modalTab !== 'search' || modalView !== 'search') return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setRemoteSuggestions([]);
      setResults([]);
      setHasSearched(false);
      setSearching(false);
      setSuggesting(false);
      setNotice(null);
      return;
    }
    if (skipNextDebounceRef.current) {
      skipNextDebounceRef.current = false;
      return;
    }

    const suggestTimer = window.setTimeout(() => {
      void executeSuggestions(trimmed);
    }, 160);

    const searchTimer = window.setTimeout(() => {
      void executeSearch(trimmed);
    }, 360);

    return () => {
      window.clearTimeout(suggestTimer);
      window.clearTimeout(searchTimer);
    };
  }, [query, modalOpen, modalTab, modalView, executeSuggestions, executeSearch]);

  const applySuggestion = (nextQuery: string) => {
    skipNextDebounceRef.current = true;
    setQuery(nextQuery);
    setNotice(null);
    // /api/youtube/search?q=... already returns suggestions alongside tracks
    void executeSearch(nextQuery);
  };

  const handleSelectTrack = (track: YouTubeTrackSuggestion) => {
    const cleanTitle = sanitizeSongTitle(
      track.author && !track.title.toLowerCase().includes(track.author.toLowerCase())
        ? `${track.title} · ${track.author}`
        : track.title
    );
    const parsedDuration = parseDurationTextToSec(track.durationText);
    onChange({
      ...value,
      videoId: track.videoId,
      title: cleanTitle || 'Son YouTube',
      linkInput: `https://youtu.be/${track.videoId}`,
      durationSec: allowTrim ? (value.durationSec >= 10 ? value.durationSec : 20) : 0,
      startSec: 0,
      trackDurationSec: parsedDuration >= 15 ? parsedDuration : DEFAULT_TRACK_DURATION_SEC,
    });
    setDetectedDurationSec(parsedDuration);
    setNotice(null);
    setListPreviewTrack(null);
    onPhoneError?.(null);

    if (allowTrim && modalOpen) {
      setModalView('trim');
      setPreviewAudio(true);
    } else {
      setPreviewAudio(false);
      closeModal();
    }
  };

  const handleLinkChange = async (rawValue: string) => {
    const seq = ++linkFetchSeqRef.current;
    onChange({ ...value, linkInput: rawValue });
    setNotice(null);
    const trimmed = rawValue.trim();
    if (!trimmed) {
      setLinkLoading(false);
      return;
    }

    const extracted = extractYouTubeVideoId(trimmed);
    if (!extracted) {
      setLinkLoading(false);
      if (trimmed.length >= 12) {
        setNotice(
          'Lien non reconnu. Collez un lien youtu.be, youtube.com/watch?v=... ou music.youtube.com.'
        );
      }
      return;
    }

    const baseDuration = allowTrim ? (value.durationSec >= 10 ? value.durationSec : 20) : 0;
    onChange({
      videoId: extracted,
      title: value.title || 'Musique YouTube',
      linkInput: rawValue,
      durationSec: baseDuration,
      startSec: 0,
      trackDurationSec: DEFAULT_TRACK_DURATION_SEC,
    });
    setPreviewAudio(false);
    setListPreviewTrack(null);
    setLinkLoading(true);

    try {
      const resp = await fetch(`/api/youtube/search?videoId=${encodeURIComponent(extracted)}`);
      if (seq !== linkFetchSeqRef.current) return;
      if (resp.ok) {
        const data = (await resp.json()) as { track?: YouTubeTrackSuggestion | null };
        if (seq !== linkFetchSeqRef.current) return;
        const latest = latestValueRef.current;
        if (latest.videoId !== extracted) return;
        if (data.track?.title) {
          const formatted = sanitizeSongTitle(
            data.track.author
              ? `${data.track.title} · ${data.track.author}`
              : data.track.title
          );
          const parsedDuration = parseDurationTextToSec(data.track.durationText);
          if (formatted) {
            onChange({
              ...latest,
              videoId: extracted,
              title: formatted,
              linkInput: latest.linkInput || rawValue,
              durationSec: allowTrim
                ? latest.durationSec >= 10
                  ? latest.durationSec
                  : baseDuration
                : 0,
              trackDurationSec:
                parsedDuration >= 15 ? parsedDuration : DEFAULT_TRACK_DURATION_SEC,
            });
          }
        }
      }
    } catch {
      // User can still edit title manually
    } finally {
      if (seq === linkFetchSeqRef.current) {
        setLinkLoading(false);
      }
    }
  };

  const handleTitleChange = (rawTitle: string) => {
    const rawCheck = analyzeTextForSenegalPhoneNumbers(rawTitle);
    const clamped = clampToMaxDigits(rawTitle, MAX_ALLOWED_DIGITS).slice(0, 96);
    onChange({ ...value, title: clamped });
    if (rawCheck.hasPhoneNumber || analyzeTextForSenegalPhoneNumbers(clamped).hasPhoneNumber) {
      const msg = 'Le titre du son contient un numéro sénégalais. Retirez-le avant de publier.';
      setNotice(msg);
      onPhoneError?.(msg);
    } else {
      setNotice(null);
      onPhoneError?.(null);
    }
  };

  const handleDurationChange = (nextSec: number) => {
    const nextMaxStart = Math.max(0, effectiveTrackDurationSec - nextSec);
    const clampedStart = Math.max(0, Math.min(nextMaxStart, safeStartSec));
    onChange({
      ...value,
      durationSec: nextSec,
      startSec: clampedStart,
    });
    if (previewAudio) {
      seekPreviewTo(clampedStart);
    }
  };

  const handleClear = () => {
    onChange({
      ...value,
      videoId: '',
      title: '',
      linkInput: '',
      startSec: 0,
      trackDurationSec: 0,
    });
    setPreviewAudio(false);
    setListPreviewTrack(null);
    setDetectedDurationSec(0);
    setPreviewTimeSec(null);
    setNotice(null);
    onPhoneError?.(null);
  };

  const commitStartSec = (nextStart: number, seekNow = false) => {
    const clamped = Math.max(0, Math.min(maxStartSec, Math.round(nextStart)));
    onChange({
      ...value,
      startSec: clamped,
      trackDurationSec: effectiveTrackDurationSec,
    });
    if (seekNow && previewAudio) {
      seekPreviewTo(clamped);
    }
  };

  const handleWaveformPointerDown =
    (surface: 'inline' | 'modal') => (e: ReactPointerEvent<HTMLDivElement>) => {
      if (maxStartSec <= 0) return;
      const container = surface === 'modal' ? modalTrackRef.current : inlineTrackRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const clickRatio = Math.max(
        0,
        Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))
      );
      const clickedSec = clickRatio * effectiveTrackDurationSec;

      let initialStart = safeStartSec;
      if (clickedSec < safeStartSec || clickedSec > endSec) {
        initialStart = Math.max(
          0,
          Math.min(maxStartSec, Math.round(clickedSec - clipDurationSec / 2))
        );
        commitStartSec(initialStart, false);
      }

      dragStateRef.current = { startX: e.clientX, initialStartSec: initialStart, surface };
      e.currentTarget.setPointerCapture(e.pointerId);
    };

  const handleWaveformPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || maxStartSec <= 0) return;
    const container =
      drag.surface === 'modal' ? modalTrackRef.current : inlineTrackRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const deltaX = e.clientX - drag.startX;
    const deltaSec = (deltaX / Math.max(1, rect.width)) * effectiveTrackDurationSec;
    const nextStart = Math.max(
      0,
      Math.min(maxStartSec, Math.round(drag.initialStartSec + deltaSec))
    );
    onChange({
      ...value,
      startSec: nextStart,
      trackDurationSec: effectiveTrackDurationSec,
    });
  };

  const handleWaveformPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current) return;
    dragStateRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (previewAudio) {
      seekPreviewTo(latestValueRef.current.startSec || 0);
    }
  };

  const renderTrimmer = (surface: 'inline' | 'modal') => {
    const bars = surface === 'modal' ? modalWaveformBars : inlineWaveformBars;
    const isModalSurface = surface === 'modal';
    return (
      <div className={isModalSurface ? 'space-y-3' : 'space-y-1.5'}>
        <div
          className={`flex items-center justify-between ${
            isModalSurface ? 'text-xs' : 'text-[10.5px]'
          }`}
        >
          <span
            className={`inline-flex items-center gap-1.5 font-semibold ${
              isDark ? 'text-white/90' : 'text-lk-ink'
            }`}
          >
            <Scissors
              className={`${isModalSurface ? 'w-3.5 h-3.5' : 'w-3 h-3'} shrink-0 ${
                isDark ? 'text-[#25D366]' : 'text-lk-accent'
              }`}
              aria-hidden="true"
            />
            <span>Rogner l’extrait</span>
          </span>
          <span
            className={`font-semibold tabular-nums ${
              isDark ? 'text-[#FDE68A]' : 'text-lk-accent'
            }`}
          >
            {formatSecondsMmSs(safeStartSec)} → {formatSecondsMmSs(endSec)}
            <span
              className={`font-normal ${isDark ? 'text-white/60' : 'text-lk-ink-muted'}`}
            >
              {' '}
              / {formatSecondsMmSs(effectiveTrackDurationSec)}
            </span>
          </span>
        </div>

        <div
          ref={isModalSurface ? modalTrackRef : inlineTrackRef}
          onPointerDown={handleWaveformPointerDown(surface)}
          onPointerMove={handleWaveformPointerMove}
          onPointerUp={handleWaveformPointerUp}
          onPointerCancel={handleWaveformPointerUp}
          className={`relative rounded-xl overflow-hidden select-none touch-none cursor-grab active:cursor-grabbing ${
            isModalSurface ? 'h-20' : 'h-12'
          } ${
            isDark
              ? 'bg-black/45 border border-white/15'
              : 'bg-lk-canvas-alt border border-lk-border'
          }`}
          role="group"
          aria-label="Glissez pour choisir la partie de la chanson"
        >
          <div className="absolute inset-0 flex items-center justify-between px-2 gap-[2px] pointer-events-none">
            {bars.map((heightPct, idx) => {
              const barPct = ((idx + 0.5) / bars.length) * 100;
              const inside =
                barPct >= clampedWindowLeftPct &&
                barPct <= clampedWindowLeftPct + windowWidthPct;
              return (
                <span
                  key={idx}
                  className={`flex-1 rounded-full transition-colors ${
                    inside
                      ? isDark
                        ? 'bg-[#25D366]'
                        : 'bg-lk-accent-line'
                      : isDark
                        ? 'bg-white/25'
                        : 'bg-lk-border-strong'
                  }`}
                  style={{ height: `${heightPct}%` }}
                />
              );
            })}
          </div>

          <div
            className={`absolute inset-y-0 rounded-lg border-2 pointer-events-none ${
              isDark
                ? 'border-[#FDE68A] bg-[#25D366]/15'
                : 'border-lk-accent-line bg-lk-accent-tint/15'
            }`}
            style={{
              left: `${clampedWindowLeftPct}%`,
              width: `${windowWidthPct}%`,
            }}
          >
            <span
              className={`absolute left-0 top-1/2 -translate-y-1/2 w-1.5 h-6 rounded-r-full ${
                isDark ? 'bg-[#FDE68A]' : 'bg-lk-primary'
              }`}
            />
            <span
              className={`absolute right-0 top-1/2 -translate-y-1/2 w-1.5 h-6 rounded-l-full ${
                isDark ? 'bg-[#FDE68A]' : 'bg-lk-primary'
              }`}
            />
            {playheadPct !== null && (
              <span
                className={`absolute inset-y-0 w-[2px] ${
                  isDark ? 'bg-white' : 'bg-lk-ink'
                }`}
                style={{ left: `${playheadPct}%` }}
              />
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span
            className={`text-[10.5px] tabular-nums shrink-0 ${
              isDark ? 'text-white/60' : 'text-lk-ink-muted'
            }`}
          >
            0:00
          </span>
          <input
            type="range"
            min={0}
            max={maxStartSec}
            step={1}
            value={safeStartSec}
            disabled={maxStartSec <= 0}
            onChange={(e) => commitStartSec(Number(e.target.value), false)}
            onPointerUp={(e) => commitStartSec(Number(e.currentTarget.value), true)}
            onKeyUp={(e) => commitStartSec(Number(e.currentTarget.value), true)}
            aria-label="Choisir la seconde de départ de la chanson"
            className={`flex-1 h-1.5 rounded-full cursor-pointer disabled:opacity-40 ${
              isDark ? 'accent-[#25D366]' : 'accent-lk-accent-line'
            }`}
          />
          <span
            className={`text-[10.5px] tabular-nums shrink-0 ${
              isDark ? 'text-white/60' : 'text-lk-ink-muted'
            }`}
          >
            {formatSecondsMmSs(effectiveTrackDurationSec)}
          </span>
        </div>
      </div>
    );
  };

  const renderPreviewPlayer = (heightClass: string) => (
    <div className="space-y-1.5">
      {!previewReady && (
        <p className={`text-[11px] ${isDark ? 'text-white/65' : 'text-lk-ink-muted'}`}>
          Chargement du son YouTube…
        </p>
      )}
      <div className={`rounded-xl overflow-hidden border border-white/15 bg-black ${heightClass}`}>
        <iframe
          ref={previewIframeRef}
          key={`preview-${value.videoId}-${allowTrim ? clipDurationSec : 'full'}-${modalOpen ? 'm' : 'i'}`}
          title="Aperçu musique YouTube"
          src={buildYouTubeEmbedUrl(value.videoId, {
            autoplay: true,
            muted: false,
            controls: !allowTrim,
            loop: !allowTrim,
            startSec: allowTrim ? safeStartSec : 0,
          })}
          onLoad={() => {
            const sendListening = () => {
              try {
                previewIframeRef.current?.contentWindow?.postMessage(
                  JSON.stringify({ event: 'listening', id: 'story-trimmer' }),
                  '*'
                );
              } catch {
                // Ignore cross-origin frame messaging errors before load
              }
            };
            sendListening();
            window.setTimeout(sendListening, 350);
          }}
          allow="autoplay; encrypted-media; picture-in-picture"
          className="w-full h-full border-0"
        />
      </div>
    </div>
  );

  // Enlarged Instagram-style full-screen music search modal
  const enlargedModal =
    modalOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Recherche de musique YouTube"
            className="fixed inset-0 z-[180] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm sm:p-5"
            onClick={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) closeModal();
            }}
          >
            <div
              className={`w-full h-[100dvh] sm:h-[86vh] sm:max-w-2xl sm:rounded-3xl flex flex-col overflow-hidden shadow-2xl ${
                isDark
                  ? 'bg-[#121619] text-white sm:border sm:border-white/15'
                  : 'bg-lk-surface text-lk-ink sm:border sm:border-lk-border'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div
                className={`px-4 sm:px-6 pt-4 pb-3 border-b shrink-0 ${
                  isDark
                    ? 'bg-[#161B20] border-white/10'
                    : 'bg-[#0B3A2C] border-[#FDE68A]/30 text-white'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {modalView === 'trim' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewAudio(false);
                          setModalView('search');
                        }}
                        aria-label="Retour à la recherche"
                        className="w-9 h-9 rounded-full flex items-center justify-center bg-white/12 hover:bg-white/22 text-white transition cursor-pointer shrink-0"
                      >
                        <ArrowLeft className="w-4.5 h-4.5" aria-hidden="true" />
                      </button>
                    ) : (
                      <span
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                          isDark
                            ? 'bg-[#25D366]/20 text-[#25D366]'
                            : 'bg-[#FDE68A]/20 text-[#FDE68A]'
                        }`}
                      >
                        <Music2 className="w-4.5 h-4.5" aria-hidden="true" />
                      </span>
                    )}
                    <div className="min-w-0">
                      <h3 className="text-base sm:text-lg font-bold leading-tight truncate text-white">
                        {modalView === 'trim' ? 'Ajuster l’extrait' : 'Musique YouTube'}
                      </h3>
                      <p className="text-[11.5px] text-white/75 truncate">
                        {modalView === 'trim'
                          ? 'Glissez la barre pour choisir la meilleure partie'
                          : allowTrim
                            ? 'Recherche avec suggestions selon l’orthographe'
                            : 'La chanson entière sera ajoutée à votre annonce'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={closeModal}
                    aria-label="Fermer la recherche musicale"
                    className="w-9 h-9 rounded-full flex items-center justify-center bg-white/12 hover:bg-white/22 text-white transition cursor-pointer shrink-0"
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>

                {/* Search vs Link tabs */}
                {modalView === 'search' && (
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setModalTab('search');
                        setNotice(null);
                      }}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                        modalTab === 'search'
                          ? isDark
                            ? 'bg-[#25D366] text-[#052311]'
                            : 'bg-[#FDE68A] text-[#0B3A2C]'
                          : 'bg-white/12 text-white/85 hover:bg-white/20'
                      }`}
                    >
                      <Search className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Rechercher</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setModalTab('link');
                        setNotice(null);
                      }}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                        modalTab === 'link'
                          ? isDark
                            ? 'bg-[#25D366] text-[#052311]'
                            : 'bg-[#FDE68A] text-[#0B3A2C]'
                          : 'bg-white/12 text-white/85 hover:bg-white/20'
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Lien direct</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Modal Body */}
              {modalView === 'search' && modalTab === 'search' && (
                <>
                  {/* Large Instagram-style search bar */}
                  <div
                    className={`px-4 sm:px-6 py-3.5 border-b shrink-0 ${
                      isDark
                        ? 'bg-[#161B20] border-white/10'
                        : 'bg-lk-canvas-alt border-lk-border'
                    }`}
                  >
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (query.trim().length < 2) {
                          setNotice('Tapez au moins 2 caractères pour rechercher.');
                          return;
                        }
                        skipNextDebounceRef.current = true;
                        void executeSuggestions(query);
                        void executeSearch(query);
                      }}
                      className="flex items-center gap-2"
                    >
                      <div className="relative flex-1 min-w-0">
                        <Search
                          className={`w-4.5 h-4.5 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none ${
                            isDark ? 'text-white/55' : 'text-lk-ink-muted'
                          }`}
                          aria-hidden="true"
                        />
                        <input
                          ref={searchInputRef}
                          type="text"
                          value={query}
                          onChange={(e) => {
                            setQuery(e.target.value);
                            setNotice(null);
                          }}
                          placeholder="Titre, artiste, paroles (ex: Wally Seck, Burna Boy…)"
                          autoComplete="off"
                          autoCorrect="off"
                          spellCheck={false}
                          className={`w-full min-h-[48px] pl-11 pr-11 rounded-full border text-sm font-medium focus:outline-none transition ${
                            isDark
                              ? 'bg-[#20272E] border-white/15 text-white placeholder-white/50 focus:border-[#25D366] focus:ring-2 focus:ring-[#25D366]/30'
                              : 'bg-lk-surface-soft border-lk-border text-lk-ink placeholder-lk-ink-subtle focus:bg-lk-surface focus:border-lk-accent-line focus:ring-2 focus:ring-lk-accent-line/20'
                          }`}
                        />
                        {query && (
                          <button
                            type="button"
                            onClick={() => {
                              setQuery('');
                              setResults([]);
                              setRemoteSuggestions([]);
                              setHasSearched(false);
                              setNotice(null);
                              searchInputRef.current?.focus();
                            }}
                            aria-label="Effacer la recherche"
                            className={`w-7 h-7 rounded-full flex items-center justify-center absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer ${
                              isDark
                                ? 'bg-white/12 hover:bg-white/25 text-white'
                                : 'bg-lk-track hover:bg-lk-track-hover text-lk-ink'
                            }`}
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      <button
                        type="submit"
                        disabled={searching}
                        className={`min-h-[48px] px-4 sm:px-5 rounded-full text-sm font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60 shrink-0 ${
                          isDark
                            ? 'bg-[#25D366] hover:bg-[#1EBE5D] text-[#052311]'
                            : 'bg-lk-primary hover:bg-lk-primary-hover border border-lk-accent-line/25 text-white'
                        }`}
                      >
                        {searching ? (
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Search className="w-4 h-4" aria-hidden="true" />
                        )}
                        <span className="hidden sm:inline">Chercher</span>
                      </button>
                    </form>

                    {/* Spelling Correction ("Vouliez-vous dire") */}
                    {spelling.correction && query.trim().length >= 2 && (
                      <button
                        type="button"
                        onClick={() => applySuggestion(spelling.correction!)}
                        className={`mt-2.5 w-full flex items-center gap-2 px-3.5 py-2 rounded-2xl text-left text-xs transition cursor-pointer ${
                          isDark
                            ? 'bg-[#25D366]/14 hover:bg-[#25D366]/22 text-white border border-[#25D366]/35'
                            : 'bg-lk-accent-tint/12 hover:bg-lk-accent-tint/20 text-lk-ink border border-lk-accent-line/25'
                        }`}
                      >
                        <Sparkles
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isDark ? 'text-[#25D366]' : 'text-lk-accent'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          Vouliez-vous dire :{' '}
                          <strong
                            className={`underline underline-offset-2 ${
                              isDark ? 'text-[#FDE68A]' : 'text-lk-accent'
                            }`}
                          >
                            {spelling.correction}
                          </strong>
                        </span>
                      </button>
                    )}

                    {/* Live spelling-aware suggestion pills */}
                    {query.trim().length >= 2 &&
                      (spelling.suggestions.length > 0 || suggesting) && (
                        <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                          {suggesting && spelling.suggestions.length === 0 && (
                            <span
                              className={`text-[11px] inline-flex items-center gap-1.5 px-2.5 py-1 ${
                                isDark ? 'text-white/60' : 'text-lk-ink-muted'
                              }`}
                            >
                              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                              Suggestions…
                            </span>
                          )}
                          {spelling.suggestions.map((sug) => (
                            <button
                              key={sug}
                              type="button"
                              onClick={() => applySuggestion(sug)}
                              className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap inline-flex items-center gap-1.5 transition cursor-pointer shrink-0 border ${
                                isDark
                                  ? 'bg-white/8 hover:bg-white/16 border-white/12 text-white/90'
                                  : 'bg-lk-surface-soft hover:bg-lk-track border-lk-border text-lk-ink'
                              }`}
                            >
                              <Search className="w-3 h-3 opacity-60" aria-hidden="true" />
                              <span>{renderHighlightedSuggestion(sug, query, isDark)}</span>
                            </button>
                          ))}
                        </div>
                      )}
                  </div>

                  {/* Spacious scrollable list: suggestions + results */}
                  <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-5">
                    {notice && (
                      <div
                        className={`px-3.5 py-2.5 rounded-2xl text-xs font-medium ${
                          isDark
                            ? 'bg-lk-danger-text/15 text-lk-danger-text border border-lk-danger-text/30'
                            : 'bg-lk-danger-bg/80 text-lk-danger-text border border-lk-danger-border/35'
                        }`}
                      >
                        {notice}
                      </div>
                    )}

                    {/* Empty state: Popular starter suggestions like Instagram */}
                    {query.trim().length < 2 && (
                      <div className="space-y-3">
                        <div className="flex items-center gap-2">
                          <Sparkles
                            className={`w-4 h-4 ${
                              isDark ? 'text-[#25D366]' : 'text-lk-accent'
                            }`}
                            aria-hidden="true"
                          />
                          <h4 className="text-xs font-bold uppercase tracking-wide opacity-75">
                            Suggestions populaires
                          </h4>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          {popularQueries.map((item) => (
                            <button
                              key={item}
                              type="button"
                              onClick={() => applySuggestion(item)}
                              className={`flex items-center gap-2.5 px-3.5 py-3 rounded-2xl border text-left transition cursor-pointer ${
                                isDark
                                  ? 'bg-[#1A2026] hover:bg-[#232B33] border-white/10 text-white'
                                  : 'bg-lk-surface-soft hover:bg-lk-track border-lk-border text-lk-ink'
                              }`}
                            >
                              <span
                                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                                  isDark
                                    ? 'bg-[#25D366]/18 text-[#25D366]'
                                    : 'bg-lk-accent-tint/15 text-lk-accent'
                                }`}
                              >
                                <Music2 className="w-4 h-4" aria-hidden="true" />
                              </span>
                              <span className="text-xs sm:text-[13px] font-semibold truncate">
                                {item}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Vertical autocomplete rows when typing before results load */}
                    {query.trim().length >= 2 &&
                      results.length === 0 &&
                      spelling.suggestions.length > 0 &&
                      !hasSearched && (
                        <div className="space-y-1">
                          {spelling.suggestions.slice(0, 6).map((sug) => (
                            <button
                              key={`row-${sug}`}
                              type="button"
                              onClick={() => applySuggestion(sug)}
                              className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left text-sm transition cursor-pointer ${
                                isDark ? 'hover:bg-white/8 text-white' : 'hover:bg-lk-track text-lk-ink'
                              }`}
                            >
                              <span className="inline-flex items-center gap-3 min-w-0">
                                <Search className="w-4 h-4 opacity-50 shrink-0" aria-hidden="true" />
                                <span className="truncate">
                                  {renderHighlightedSuggestion(sug, query, isDark)}
                                </span>
                              </span>
                              <ArrowUpLeft className="w-4 h-4 opacity-45 shrink-0" aria-hidden="true" />
                            </button>
                          ))}
                        </div>
                      )}

                    {/* Loading skeleton */}
                    {searching && results.length === 0 && (
                      <div className="space-y-2.5">
                        {Array.from({ length: 6 }).map((_, idx) => (
                          <div
                            key={idx}
                            className={`flex items-center gap-3.5 p-2.5 rounded-2xl animate-pulse ${
                              isDark ? 'bg-white/6' : 'bg-lk-surface-soft'
                            }`}
                          >
                            <div
                              className={`w-14 h-14 rounded-xl shrink-0 ${
                                isDark ? 'bg-white/10' : 'bg-lk-track'
                              }`}
                            />
                            <div className="flex-1 space-y-2">
                              <div
                                className={`h-3.5 w-3/4 rounded ${
                                  isDark ? 'bg-white/12' : 'bg-lk-border'
                                }`}
                              />
                              <div
                                className={`h-3 w-1/2 rounded ${
                                  isDark ? 'bg-white/10' : 'bg-lk-track'
                                }`}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Enlarged Track Results List */}
                    {results.length > 0 && (
                      <div className="space-y-2">
                        <p
                          className={`text-[11px] font-bold uppercase tracking-wide ${
                            isDark ? 'text-white/55' : 'text-lk-ink-muted'
                          }`}
                        >
                          {results.length} résultat{results.length > 1 ? 's' : ''} YouTube
                        </p>
                        <div className="space-y-2">
                          {results.map((track) => {
                            const isSelected = value.videoId === track.videoId;
                            const isPreviewing = listPreviewTrack?.videoId === track.videoId;
                            return (
                              <div
                                key={track.videoId}
                                className={`flex items-center gap-3 p-2.5 rounded-2xl border transition ${
                                  isDark
                                    ? isSelected
                                      ? 'border-[#25D366] bg-[#25D366]/14'
                                      : isPreviewing
                                        ? 'border-white/25 bg-white/12'
                                        : 'border-white/8 bg-[#1A2026] hover:bg-[#232B33]'
                                    : isSelected
                                      ? 'border-lk-accent-line bg-lk-accent-tint/12'
                                      : isPreviewing
                                        ? 'border-lk-accent-line/50 bg-lk-track'
                                        : 'border-lk-border bg-lk-surface-soft hover:bg-lk-track'
                                }`}
                              >
                                {/* Thumbnail with inline preview toggle */}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setListPreviewTrack((prev) =>
                                      prev?.videoId === track.videoId ? null : track
                                    )
                                  }
                                  aria-label={
                                    isPreviewing
                                      ? `Arrêter l’aperçu de ${track.title}`
                                      : `Écouter un aperçu de ${track.title}`
                                  }
                                  className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-xl overflow-hidden shrink-0 bg-black cursor-pointer group"
                                >
                                  <img
                                    src={track.thumbnailUrl}
                                    alt={track.title}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                  <span
                                    className={`absolute inset-0 flex items-center justify-center transition ${
                                      isPreviewing
                                        ? 'bg-black/55 opacity-100'
                                        : 'bg-black/30 opacity-85 group-hover:opacity-100'
                                    }`}
                                  >
                                    {isPreviewing ? (
                                      <Square className="w-5 h-5 text-[#FDE68A] fill-current" />
                                    ) : (
                                      <Play className="w-5 h-5 text-white fill-current translate-x-[1px]" />
                                    )}
                                  </span>
                                </button>

                                {/* Track metadata — tap to select */}
                                <button
                                  type="button"
                                  onClick={() => handleSelectTrack(track)}
                                  className="flex-1 min-w-0 text-left cursor-pointer"
                                >
                                  <p className="text-sm font-semibold leading-snug line-clamp-2">
                                    {track.title}
                                  </p>
                                  <p
                                    className={`text-xs mt-0.5 truncate ${
                                      isDark ? 'text-white/65' : 'text-lk-ink-muted'
                                    }`}
                                  >
                                    {track.author}
                                    {track.durationText ? ` · ${track.durationText}` : ''}
                                  </p>
                                </button>

                                {/* Choose CTA */}
                                <button
                                  type="button"
                                  onClick={() => handleSelectTrack(track)}
                                  className={`px-3.5 py-2 rounded-full text-xs font-semibold shrink-0 cursor-pointer transition inline-flex items-center gap-1 ${
                                    isDark
                                      ? isSelected
                                        ? 'bg-[#25D366] text-[#052311]'
                                        : 'bg-white/14 hover:bg-[#25D366] hover:text-[#052311] text-white'
                                      : isSelected
                                        ? 'bg-lk-primary text-white'
                                        : 'bg-lk-accent-tint/15 hover:bg-lk-primary text-lk-accent hover:text-white'
                                  }`}
                                >
                                  {isSelected && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                                  <span>{isSelected ? 'Choisi' : 'Choisir'}</span>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Sticky Mini Preview Bar inside Search Modal */}
                  {listPreviewTrack && (
                    <div
                      className={`px-4 sm:px-6 py-3 border-t shrink-0 space-y-2 ${
                        isDark
                          ? 'bg-[#161B20] border-white/15'
                          : 'bg-[#0B3A2C] border-[#FDE68A]/30 text-white'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <img
                          src={listPreviewTrack.thumbnailUrl}
                          alt={listPreviewTrack.title}
                          referrerPolicy="no-referrer"
                          className="w-11 h-11 rounded-xl object-cover shrink-0 bg-black"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold truncate text-white">
                            {listPreviewTrack.title}
                          </p>
                          <p className="text-[11px] text-white/70 truncate">
                            Aperçu en cours · {listPreviewTrack.author}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setListPreviewTrack(null)}
                          aria-label="Arrêter l’aperçu"
                          className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectTrack(listPreviewTrack)}
                          className={`px-3.5 py-2 rounded-full text-xs font-bold cursor-pointer shrink-0 ${
                            isDark
                              ? 'bg-[#25D366] text-[#052311]'
                              : 'bg-[#FDE68A] text-[#0B3A2C]'
                          }`}
                        >
                          Utiliser
                        </button>
                      </div>
                      <div className="h-[52px] rounded-xl overflow-hidden bg-black border border-white/15">
                        <iframe
                          key={`list-preview-${listPreviewTrack.videoId}`}
                          title="Écoute de l’aperçu"
                          src={buildYouTubeEmbedUrl(listPreviewTrack.videoId, {
                            autoplay: true,
                            muted: false,
                            controls: true,
                            loop: false,
                            startSec: 0,
                          })}
                          allow="autoplay; encrypted-media; picture-in-picture"
                          className="w-full h-full border-0"
                        />
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Direct YouTube Link Tab */}
              {modalView === 'search' && modalTab === 'link' && (
                <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-6 space-y-5">
                  <div className="space-y-2">
                    <label
                      htmlFor="yt-direct-link-input"
                      className="text-sm font-bold block"
                    >
                      Coller un lien YouTube ou YouTube Music
                    </label>
                    <p
                      className={`text-xs leading-relaxed ${
                        isDark ? 'text-white/65' : 'text-lk-ink-muted'
                      }`}
                    >
                      Supporte les liens youtu.be/..., youtube.com/watch?v=..., Shorts et music.youtube.com.
                    </p>
                    <div className="relative pt-1">
                      <Link2
                        className={`w-4.5 h-4.5 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none ${
                          isDark ? 'text-white/55' : 'text-lk-ink-muted'
                        }`}
                        aria-hidden="true"
                      />
                      <input
                        id="yt-direct-link-input"
                        type="url"
                        value={value.linkInput}
                        onChange={(e) => void handleLinkChange(e.target.value)}
                        placeholder="https://youtu.be/... ou https://music.youtube.com/watch?v=..."
                        className={`w-full min-h-[48px] pl-11 pr-4 rounded-2xl border text-sm focus:outline-none ${
                          isDark
                            ? 'bg-[#20272E] border-white/15 text-white placeholder-white/50 focus:border-[#25D366]'
                            : 'bg-lk-surface-soft border-lk-border text-lk-ink placeholder-lk-ink-subtle focus:bg-lk-surface focus:border-lk-accent-line'
                        }`}
                      />
                    </div>
                  </div>

                  {linkLoading && (
                    <div
                      className={`flex items-center gap-2 text-xs ${
                        isDark ? 'text-white/75' : 'text-lk-ink-muted'
                      }`}
                    >
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      Récupération du titre de la chanson…
                    </div>
                  )}

                  {notice && (
                    <p
                      className={`text-xs leading-snug ${
                        isDark ? 'text-lk-danger-text' : 'text-lk-danger-text'
                      }`}
                    >
                      {notice}
                    </p>
                  )}

                  {value.videoId && (
                    <div
                      className={`p-4 rounded-2xl border space-y-4 ${
                        isDark
                          ? 'bg-[#1A2026] border-[#25D366]/45'
                          : 'bg-lk-surface-soft border-lk-accent-line/35'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <img
                          src={getYouTubeThumbnailUrl(value.videoId)}
                          alt={value.title || 'Son YouTube'}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-xl object-cover shrink-0 bg-black"
                        />
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <label className="text-[11px] font-semibold opacity-70 block">
                            Titre affiché
                          </label>
                          <input
                            type="text"
                            maxLength={96}
                            value={value.title}
                            onChange={(e) => handleTitleChange(e.target.value)}
                            placeholder="Nom du morceau…"
                            className={`w-full px-3 py-2 rounded-xl border text-sm font-medium focus:outline-none ${
                              isDark
                                ? 'bg-black/35 border-white/15 text-white focus:border-[#25D366]'
                                : 'bg-lk-canvas-alt border-lk-border text-lk-ink focus:bg-lk-surface focus:border-lk-accent-line'
                            }`}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={handleClear}
                          className={`px-4 py-2 rounded-full text-xs font-semibold cursor-pointer ${
                            isDark
                              ? 'bg-white/10 hover:bg-white/18 text-white'
                              : 'bg-lk-track hover:bg-lk-track-hover text-lk-ink'
                          }`}
                        >
                          Retirer
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (allowTrim) {
                              setModalView('trim');
                              setPreviewAudio(true);
                            } else {
                              closeModal();
                            }
                          }}
                          className={`px-5 py-2.5 rounded-full text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 ${
                            isDark
                              ? 'bg-[#25D366] text-[#052311]'
                              : 'bg-lk-primary border border-lk-accent-line/25 text-white'
                          }`}
                        >
                          <Check className="w-4 h-4" aria-hidden="true" />
                          <span>{allowTrim ? 'Rogner cet extrait' : 'Utiliser cette chanson'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Instagram-style Enlarged Audio Trimmer View (Stories only) */}
              {modalView === 'trim' && value.videoId && (
                <>
                  <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-6 space-y-6">
                    <div className="flex flex-col items-center text-center gap-3">
                      <img
                        src={getYouTubeThumbnailUrl(value.videoId)}
                        alt={value.title || 'Son YouTube'}
                        referrerPolicy="no-referrer"
                        className="w-28 h-28 sm:w-32 sm:h-32 rounded-3xl object-cover shadow-xl bg-black border border-white/15"
                      />
                      <div className="w-full max-w-md space-y-2">
                        <input
                          type="text"
                          maxLength={96}
                          value={value.title}
                          onChange={(e) => handleTitleChange(e.target.value)}
                          aria-label="Titre affiché de la chanson"
                          placeholder="Nom du morceau…"
                          className={`w-full px-3.5 py-2 rounded-xl border text-center text-sm font-bold focus:outline-none ${
                            isDark
                              ? 'bg-white/10 border-white/15 text-white focus:border-[#25D366]'
                              : 'bg-lk-surface-soft border-lk-border text-lk-ink focus:bg-lk-surface focus:border-lk-accent-line'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewAudio(false);
                            setModalView('search');
                          }}
                          className={`text-xs font-semibold underline underline-offset-2 cursor-pointer ${
                            isDark ? 'text-[#25D366]' : 'text-lk-accent'
                          }`}
                        >
                          Changer de chanson
                        </button>
                      </div>
                    </div>

                    {showDurationSelector && (
                      <div className="flex items-center justify-center gap-2">
                        <span
                          className={`text-xs mr-1 ${
                            isDark ? 'text-white/70' : 'text-lk-ink-muted'
                          }`}
                        >
                          Durée :
                        </span>
                        {STORY_MUSIC_DURATION_OPTIONS.map((sec) => {
                          const active = clipDurationSec === sec;
                          return (
                            <button
                              key={sec}
                              type="button"
                              onClick={() => handleDurationChange(sec)}
                              className={`px-4 py-1.5 rounded-full text-xs font-bold tabular-nums transition cursor-pointer ${
                                isDark
                                  ? active
                                    ? 'bg-[#25D366] text-[#052311]'
                                    : 'bg-white/12 text-white/85 hover:bg-white/20'
                                  : active
                                    ? 'bg-lk-primary text-white'
                                    : 'bg-lk-track text-lk-ink-muted hover:text-lk-ink'
                              }`}
                            >
                              {sec} s
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div
                      className={`p-4 rounded-2xl border ${
                        isDark
                          ? 'bg-[#1A2026] border-white/12'
                          : 'bg-lk-surface-soft border-lk-border'
                      }`}
                    >
                      {renderTrimmer('modal')}
                    </div>

                    <div className="flex items-center justify-center">
                      <button
                        type="button"
                        onClick={() => setPreviewAudio((p) => !p)}
                        className={`px-5 py-2.5 rounded-full text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition ${
                          isDark
                            ? 'bg-white/12 hover:bg-white/20 text-white'
                            : 'bg-lk-accent-tint/15 hover:bg-lk-accent-tint/25 text-lk-accent'
                        }`}
                      >
                        {previewAudio ? (
                          <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        ) : (
                          <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        )}
                        <span>{previewAudio ? 'Arrêter l’écoute' : 'Écouter l’extrait'}</span>
                      </button>
                    </div>

                    {previewAudio && renderPreviewPlayer('h-[64px]')}
                  </div>

                  {/* Sticky Confirm Footer */}
                  <div
                    className={`px-4 sm:px-6 py-3.5 border-t shrink-0 flex items-center justify-between gap-3 ${
                      isDark
                        ? 'bg-[#161B20] border-white/12'
                        : 'bg-lk-canvas-alt border-lk-border'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        handleClear();
                        setModalView('search');
                      }}
                      className={`px-4 py-2.5 rounded-full text-xs font-semibold cursor-pointer ${
                        isDark
                          ? 'bg-white/10 hover:bg-white/18 text-white/85'
                          : 'bg-lk-danger-bg/80 hover:bg-lk-danger-hover text-lk-danger-text'
                      }`}
                    >
                      Retirer
                    </button>
                    <button
                      type="button"
                      onClick={closeModal}
                      className={`flex-1 max-w-xs py-2.5 px-6 rounded-full text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition ${
                        isDark
                          ? 'bg-[#25D366] hover:bg-[#1EBE5D] text-[#052311]'
                          : 'bg-lk-primary hover:bg-lk-primary-hover border border-lk-accent-line/25 text-white'
                      }`}
                    >
                      <Check className="w-4 h-4" aria-hidden="true" />
                      <span>Terminé</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="space-y-2">
      {/* Compact Inline Search Trigger -> opens enlarged Instagram-style music search page */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => openModal('search', 'search')}
          className={`flex-1 min-w-0 min-h-[42px] px-3.5 py-2 border text-left flex items-center gap-2.5 transition cursor-pointer ${
            isDark
              ? 'rounded-full border-white/15 bg-[#1F2C34] hover:bg-[#26353F] text-white/80'
              : 'rounded-xl border-lk-border bg-lk-canvas-alt hover:bg-lk-track text-lk-ink-muted'
          }`}
        >
          <Search
            className={`w-4 h-4 shrink-0 ${isDark ? 'text-[#25D366]' : 'text-lk-accent'}`}
            aria-hidden="true"
          />
          <span className="text-xs font-medium truncate">
            {value.videoId
              ? 'Rechercher une autre chanson sur YouTube…'
              : 'Chercher une chanson sur YouTube…'}
          </span>
        </button>
        <button
          type="button"
          onClick={() => openModal('link', 'search')}
          aria-label="Coller un lien YouTube"
          className={`min-h-[42px] px-3 py-2 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer shrink-0 border ${
            isDark
              ? 'rounded-full bg-white/10 hover:bg-white/18 border-white/15 text-white'
              : 'rounded-xl bg-lk-track hover:bg-lk-track-hover border-lk-border text-lk-ink'
          }`}
        >
          <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span className={compact ? 'hidden sm:inline' : ''}>Lien</span>
        </button>
      </div>

      {notice && !modalOpen && (
        <p className={`text-[11px] leading-snug ${isDark ? 'text-lk-danger-text' : 'text-lk-danger-text'}`}>
          {notice}
        </p>
      )}

      {/* Selected Song Card + Inline Trimmer / Full-song info */}
      {value.videoId && (
        <div
          className={`p-2.5 rounded-xl border space-y-2.5 ${
            isDark
              ? 'bg-white/10 border-[#25D366]/50 text-white'
              : 'bg-lk-surface border-lk-accent-line/35 text-lk-ink'
          }`}
        >
          <div className="flex items-center gap-2">
            <img
              src={getYouTubeThumbnailUrl(value.videoId)}
              alt={value.title || 'Son YouTube'}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-lg object-cover shrink-0 bg-black"
            />
            <div className="min-w-0 flex-1">
              <input
                type="text"
                maxLength={96}
                value={value.title}
                onChange={(e) => handleTitleChange(e.target.value)}
                aria-label="Titre affiché de la chanson"
                placeholder="Nom du morceau…"
                className={`w-full px-2 py-1 rounded-lg border text-xs font-medium focus:outline-none ${
                  isDark
                    ? 'bg-black/35 border-white/15 text-white focus:border-[#25D366]'
                    : 'bg-lk-canvas-alt border-lk-border text-lk-ink focus:bg-lk-surface focus:border-lk-accent-line'
                }`}
              />
            </div>
            <button
              type="button"
              onClick={() => setPreviewAudio((p) => !p)}
              aria-label={previewAudio ? 'Arrêter la musique' : 'Écouter l’extrait'}
              className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 ${
                isDark
                  ? 'bg-[#25D366]/20 hover:bg-[#25D366]/30 text-[#25D366]'
                  : 'bg-lk-accent-tint/15 hover:bg-lk-accent-tint/25 text-lk-accent'
              }`}
            >
              {previewAudio ? (
                <Square className="w-3 h-3 fill-current" aria-hidden="true" />
              ) : (
                <Play className="w-3 h-3 fill-current" aria-hidden="true" />
              )}
              <span className={compact ? 'hidden sm:inline' : ''}>
                {previewAudio ? 'Stop' : 'Écouter'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleClear}
              aria-label="Retirer le son"
              className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer shrink-0 ${
                isDark ? 'hover:bg-white/15 text-white/75' : 'hover:bg-lk-track text-lk-danger-text'
              }`}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Duration Selector */}
          {allowTrim && showDurationSelector && (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span
                className={`inline-flex items-center gap-1 ${
                  isDark ? 'text-white/75' : 'text-lk-ink-muted'
                }`}
              >
                <Music2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Durée d’écoute :</span>
              </span>
              <div className="flex items-center gap-1">
                {STORY_MUSIC_DURATION_OPTIONS.map((sec) => {
                  const active = clipDurationSec === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => handleDurationChange(sec)}
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold tabular-nums transition cursor-pointer ${
                        isDark
                          ? active
                            ? 'bg-[#25D366] text-[#052311]'
                            : 'bg-white/12 text-white/80 hover:bg-white/20'
                          : active
                            ? 'bg-lk-primary text-white'
                            : 'bg-lk-track text-lk-ink-muted hover:text-lk-ink'
                      }`}
                    >
                      {sec} s
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Instagram-style Draggable Song Trimmer (Stories only) */}
          {allowTrim ? (
            <>
              {renderTrimmer('inline')}
              <button
                type="button"
                onClick={() => openModal('search', 'trim')}
                className={`w-full py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  isDark
                    ? 'bg-white/8 hover:bg-white/15 text-[#FDE68A]'
                    : 'bg-lk-track hover:bg-lk-track-hover text-lk-accent'
                }`}
              >
                <Scissors className="w-3 h-3" aria-hidden="true" />
                <span>Agrandir l’éditeur audio</span>
              </button>
            </>
          ) : (
            <p
              className={`text-[10.5px] inline-flex items-center gap-1 ${
                isDark ? 'text-white/70' : 'text-lk-ink-muted'
              }`}
            >
              <Music2 className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Chanson complète sur l’annonce.</span>
            </p>
          )}

          {previewAudio && !modalOpen && renderPreviewPlayer(allowTrim ? 'h-[56px]' : 'h-[80px]')}
        </div>
      )}

      {enlargedModal}
    </div>
  );
}
