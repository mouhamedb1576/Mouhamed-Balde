import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Link2,
  Loader2,
  Music2,
  Play,
  Scissors,
  Search,
  Square,
  X,
} from 'lucide-react';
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

export const STORY_MUSIC_DURATION_OPTIONS = [15, 20, 30] as const;
const DEFAULT_TRACK_DURATION_SEC = 240;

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
    // Subtle rhythmic wave envelope
    const wave = Math.sin((i / count) * Math.PI * 5) * 14;
    bars.push(Math.max(20, Math.min(98, Math.round(base + wave))));
  }
  return bars;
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
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<YouTubeTrackSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [previewAudio, setPreviewAudio] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [previewTimeSec, setPreviewTimeSec] = useState<number | null>(null);
  const [detectedDurationSec, setDetectedDurationSec] = useState(0);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const dragStateRef = useRef<{ startX: number; initialStartSec: number } | null>(null);
  const latestValueRef = useRef(value);
  latestValueRef.current = value;

  const isDark = theme === 'dark';

  const clipDurationSec = Math.max(
    10,
    Math.min(30, Math.round(value.durationSec >= 10 ? value.durationSec : 20))
  );
  const effectiveTrackDurationSec = useMemo(() => {
    const known = Math.max(value.trackDurationSec || 0, detectedDurationSec || 0);
    if (known >= clipDurationSec) return Math.min(1800, Math.round(known));
    return Math.max(clipDurationSec + 15, DEFAULT_TRACK_DURATION_SEC);
  }, [value.trackDurationSec, detectedDurationSec, clipDurationSec]);

  const maxStartSec = Math.max(0, effectiveTrackDurationSec - clipDurationSec);
  const safeStartSec = Math.max(0, Math.min(maxStartSec, Math.round(value.startSec || 0)));
  const endSec = Math.min(effectiveTrackDurationSec, safeStartSec + clipDurationSec);

  const waveformBars = useMemo(
    () => buildWaveformBars(value.videoId || 'default', compact ? 38 : 48),
    [value.videoId, compact]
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
        !event.origin.includes('youtube-nocookie.com') &&
        !event.origin.includes('youtube.com')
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
    setPreviewAudio(false);
    setResults([]);
    onPhoneError?.(null);
  };

  const handleLinkChange = async (rawValue: string) => {
    onChange({ ...value, linkInput: rawValue });
    setNotice(null);
    const trimmed = rawValue.trim();
    if (!trimmed) return;

    const extracted = extractYouTubeVideoId(trimmed);
    if (!extracted) {
      if (trimmed.length >= 12) {
        setNotice(
          'Lien non reconnu. Collez un lien youtu.be, youtube.com/watch?v=... ou music.youtube.com.'
        );
      }
      return;
    }

    const baseDuration = value.durationSec >= 10 ? value.durationSec : 20;
    onChange({
      videoId: extracted,
      title: value.title || 'Musique YouTube',
      linkInput: rawValue,
      durationSec: baseDuration,
      startSec: 0,
      trackDurationSec: DEFAULT_TRACK_DURATION_SEC,
    });
    setPreviewAudio(false);

    try {
      const resp = await fetch(`/api/youtube/search?videoId=${encodeURIComponent(extracted)}`);
      if (resp.ok) {
        const data = (await resp.json()) as { track?: YouTubeTrackSuggestion | null };
        if (data.track?.title) {
          const formatted = sanitizeSongTitle(
            data.track.author
              ? `${data.track.title} · ${data.track.author}`
              : data.track.title
          );
          const parsedDuration = parseDurationTextToSec(data.track.durationText);
          if (formatted) {
            onChange({
              videoId: extracted,
              title: formatted,
              linkInput: rawValue,
              durationSec: baseDuration,
              startSec: 0,
              trackDurationSec:
                parsedDuration >= 15 ? parsedDuration : DEFAULT_TRACK_DURATION_SEC,
            });
          }
        }
      }
    } catch {
      // User can still edit title manually
    }
  };

  const handleSearch = async () => {
    const q = query.trim();
    if (q.length < 2) {
      setNotice('Tapez au moins 2 caractères pour rechercher un morceau.');
      return;
    }
    setSearching(true);
    setNotice(null);
    try {
      const resp = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}`);
      if (!resp.ok) {
        throw new Error('Recherche indisponible');
      }
      const data = (await resp.json()) as { tracks?: YouTubeTrackSuggestion[] };
      const list = Array.isArray(data.tracks) ? data.tracks : [];
      setResults(list.slice(0, compact ? 4 : 6));
      if (list.length === 0) {
        setNotice('Aucun résultat direct. Collez un lien YouTube ci-dessous.');
      }
    } catch {
      setNotice('Recherche indisponible — collez directement un lien YouTube ci-dessous.');
    } finally {
      setSearching(false);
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

  const handleWaveformPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (maxStartSec <= 0) return;
    const container = trackRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const clickRatio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const clickedSec = clickRatio * effectiveTrackDurationSec;

    // If user tapped outside the current clip window, center the window on their tap
    let initialStart = safeStartSec;
    if (clickedSec < safeStartSec || clickedSec > endSec) {
      initialStart = Math.max(
        0,
        Math.min(maxStartSec, Math.round(clickedSec - clipDurationSec / 2))
      );
      commitStartSec(initialStart, false);
    }

    dragStateRef.current = { startX: e.clientX, initialStartSec: initialStart };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleWaveformPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const container = trackRef.current;
    if (!drag || !container || maxStartSec <= 0) return;
    const rect = container.getBoundingClientRect();
    const deltaX = e.clientX - drag.startX;
    const deltaSec = (deltaX / Math.max(1, rect.width)) * effectiveTrackDurationSec;
    const nextStart = Math.max(0, Math.min(maxStartSec, Math.round(drag.initialStartSec + deltaSec)));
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

  const inputClass = isDark
    ? 'w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-full border border-white/15 bg-[#1F2C34] text-xs text-white placeholder-white/55 focus:outline-none focus:ring-2 focus:ring-[#25D366]'
    : 'w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border border-[#E4E7E5] bg-white text-xs text-[#14171A] placeholder-[#525C58]/70 focus:outline-none focus:border-[#0F4C3A]';

  const searchBtnClass = isDark
    ? 'min-h-[38px] px-3 py-1.5 rounded-full bg-[#25D366] hover:bg-[#1EBE5D] text-[#052311] text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 shrink-0'
    : 'min-h-[38px] px-3 py-1.5 rounded-xl bg-[#14171A] hover:bg-[#0F4C3A] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 shrink-0';

  return (
    <div className="space-y-2">
      {/* Search Bar */}
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1 min-w-0">
          <Search
            className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
              isDark ? 'text-white/55' : 'text-[#525C58]'
            }`}
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSearch();
              }
            }}
            placeholder="Chercher une chanson sur YouTube…"
            className={inputClass}
          />
        </div>
        <button
          type="button"
          disabled={searching}
          onClick={() => void handleSearch()}
          className={searchBtnClass}
        >
          {searching ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span className={compact ? 'hidden sm:inline' : ''}>Chercher</span>
        </button>
      </div>

      {/* Results List */}
      {results.length > 0 && (
        <div className={`${compact ? 'max-h-32' : 'max-h-44'} overflow-y-auto space-y-1.5 pr-0.5`}>
          {results.map((track) => {
            const isSelected = value.videoId === track.videoId;
            return (
              <button
                key={track.videoId}
                type="button"
                onClick={() => handleSelectTrack(track)}
                className={`w-full flex items-center gap-2 p-1.5 rounded-xl border text-left transition cursor-pointer ${
                  isDark
                    ? isSelected
                      ? 'border-[#25D366] bg-[#25D366]/15 text-white'
                      : 'border-white/10 bg-white/10 hover:bg-white/20 text-white'
                    : isSelected
                      ? 'border-[#0F4C3A] bg-[#0F4C3A]/[0.08] text-[#14171A]'
                      : 'border-[#E4E7E5] bg-white hover:bg-[#EEF2F0] text-[#14171A]'
                }`}
              >
                <img
                  src={track.thumbnailUrl}
                  alt={track.title}
                  referrerPolicy="no-referrer"
                  className="w-11 h-8 rounded-lg object-cover shrink-0 bg-black/20"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold truncate">{track.title}</p>
                  <p className={`text-[10px] truncate ${isDark ? 'text-white/65' : 'text-[#525C58]'}`}>
                    {track.author}
                    {track.durationText ? ` · ${track.durationText}` : ''}
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold shrink-0 ${
                    isDark
                      ? isSelected
                        ? 'bg-[#25D366] text-[#052311]'
                        : 'bg-white/15 text-white'
                      : isSelected
                        ? 'bg-[#0F4C3A] text-white'
                        : 'bg-[#F1F3F2] text-[#14171A]'
                  }`}
                >
                  {isSelected ? 'Choisi' : 'Ajouter'}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Direct YouTube / YouTube Music Link */}
      <div className="relative">
        <Link2
          className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
            isDark ? 'text-white/55' : 'text-[#525C58]'
          }`}
          aria-hidden="true"
        />
        <input
          type="url"
          value={value.linkInput}
          onChange={(e) => void handleLinkChange(e.target.value)}
          placeholder="Ou coller un lien YouTube / YouTube Music"
          className={inputClass}
        />
      </div>

      {notice && (
        <p className={`text-[11px] leading-snug ${isDark ? 'text-[#FCA5A5]' : 'text-[#8C3B2B]'}`}>
          {notice}
        </p>
      )}

      {/* Selected Song Card + Instagram-style Audio Trimmer */}
      {value.videoId && (
        <div
          className={`p-2.5 rounded-xl border space-y-2.5 ${
            isDark
              ? 'bg-white/10 border-[#25D366]/50 text-white'
              : 'bg-white border-[#0F4C3A]/30 text-[#14171A]'
          }`}
        >
          <div className="flex items-center gap-2">
            <img
              src={getYouTubeThumbnailUrl(value.videoId)}
              alt={value.title || 'Son YouTube'}
              referrerPolicy="no-referrer"
              className="w-10 h-8 rounded-lg object-cover shrink-0 bg-black"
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
                    : 'bg-white border-[#E4E7E5] text-[#14171A] focus:border-[#0F4C3A]'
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
                  : 'bg-[#0F4C3A]/10 hover:bg-[#0F4C3A]/20 text-[#0F4C3A]'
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
                isDark ? 'hover:bg-white/15 text-white/75' : 'hover:bg-[#F1F3F2] text-[#8C3B2B]'
              }`}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Duration Selector (sets the trimmer window width) */}
          {allowTrim && showDurationSelector && (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className={`inline-flex items-center gap-1 ${isDark ? 'text-white/75' : 'text-[#525C58]'}`}>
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
                            ? 'bg-[#0F4C3A] text-white'
                            : 'bg-[#F1F3F2] text-[#525C58] hover:text-[#14171A]'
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
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className={`inline-flex items-center gap-1 font-semibold ${isDark ? 'text-white/90' : 'text-[#14171A]'}`}>
                  <Scissors
                    className={`w-3 h-3 shrink-0 ${isDark ? 'text-[#25D366]' : 'text-[#0F4C3A]'}`}
                    aria-hidden="true"
                  />
                  <span>Rogner l’extrait</span>
                </span>
                <span className={`font-semibold tabular-nums ${isDark ? 'text-[#FDE68A]' : 'text-[#0F4C3A]'}`}>
                  {formatSecondsMmSs(safeStartSec)} → {formatSecondsMmSs(endSec)}
                  <span className={`font-normal ${isDark ? 'text-white/60' : 'text-[#525C58]'}`}>
                    {' '}
                    / {formatSecondsMmSs(effectiveTrackDurationSec)}
                  </span>
                </span>
              </div>

              {/* Waveform + sliding clip window */}
              <div
                ref={trackRef}
                onPointerDown={handleWaveformPointerDown}
                onPointerMove={handleWaveformPointerMove}
                onPointerUp={handleWaveformPointerUp}
                onPointerCancel={handleWaveformPointerUp}
                className={`relative h-12 rounded-xl overflow-hidden select-none touch-none cursor-grab active:cursor-grabbing ${
                  isDark ? 'bg-black/45 border border-white/10' : 'bg-[#F1F3F2] border border-[#E4E7E5]'
                }`}
                role="group"
                aria-label="Glissez pour choisir la partie de la chanson"
              >
                {/* Waveform bars */}
                <div className="absolute inset-0 flex items-center justify-between px-1.5 gap-[2px] pointer-events-none">
                  {waveformBars.map((heightPct, idx) => {
                    const barPct = ((idx + 0.5) / waveformBars.length) * 100;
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
                              : 'bg-[#0F4C3A]'
                            : isDark
                              ? 'bg-white/25'
                              : 'bg-[#C4CEC8]'
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    );
                  })}
                </div>

                {/* Active Highlighted Clip Frame */}
                <div
                  className={`absolute inset-y-0 rounded-lg border-2 pointer-events-none ${
                    isDark
                      ? 'border-[#FDE68A] bg-[#25D366]/15'
                      : 'border-[#0F4C3A] bg-[#0F4C3A]/10'
                  }`}
                  style={{
                    left: `${clampedWindowLeftPct}%`,
                    width: `${windowWidthPct}%`,
                  }}
                >
                  <span
                    className={`absolute left-0 top-1/2 -translate-y-1/2 w-1.5 h-5 rounded-r-full ${
                      isDark ? 'bg-[#FDE68A]' : 'bg-[#0F4C3A]'
                    }`}
                  />
                  <span
                    className={`absolute right-0 top-1/2 -translate-y-1/2 w-1.5 h-5 rounded-l-full ${
                      isDark ? 'bg-[#FDE68A]' : 'bg-[#0F4C3A]'
                    }`}
                  />
                  {playheadPct !== null && (
                    <span
                      className={`absolute inset-y-0 w-[2px] ${
                        isDark ? 'bg-white' : 'bg-[#D97706]'
                      }`}
                      style={{ left: `${playheadPct}%` }}
                    />
                  )}
                </div>
              </div>

              {/* Precision accessible slider */}
              <div className="flex items-center gap-2">
                <span className={`text-[10px] tabular-nums shrink-0 ${isDark ? 'text-white/60' : 'text-[#525C58]'}`}>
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
                    isDark ? 'accent-[#25D366]' : 'accent-[#0F4C3A]'
                  }`}
                />
                <span className={`text-[10px] tabular-nums shrink-0 ${isDark ? 'text-white/60' : 'text-[#525C58]'}`}>
                  {formatSecondsMmSs(effectiveTrackDurationSec)}
                </span>
              </div>
            </div>
          ) : (
            <p className={`text-[10.5px] inline-flex items-center gap-1 ${isDark ? 'text-white/70' : 'text-[#525C58]'}`}>
              <Music2 className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>La chanson entière sera lue sur l’annonce (sans rognage).</span>
            </p>
          )}

          {previewAudio && (
            <div className="space-y-1">
              {!previewReady && (
                <p className={`text-[10px] ${isDark ? 'text-white/65' : 'text-[#525C58]'}`}>
                  Chargement du son YouTube…
                </p>
              )}
              <div className={`rounded-lg overflow-hidden border border-white/15 bg-black ${allowTrim ? 'h-[56px]' : 'h-[80px]'}`}>
                <iframe
                  ref={previewIframeRef}
                  key={`preview-${value.videoId}-${allowTrim ? clipDurationSec : 'full'}`}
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
          )}
        </div>
      )}
    </div>
  );
}
