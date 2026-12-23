const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

export interface YouTubeTrackSuggestion {
  videoId: string;
  title: string;
  author: string;
  durationText?: string;
  thumbnailUrl: string;
}

export function isValidYouTubeVideoId(videoId: string | undefined | null): boolean {
  return typeof videoId === 'string' && YOUTUBE_ID_REGEX.test(videoId.trim());
}

export function extractYouTubeVideoId(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  if (YOUTUBE_ID_REGEX.test(trimmed)) return trimmed;

  const candidateUrl =
    /^https?:\/\//i.test(trimmed) || trimmed.startsWith('//')
      ? trimmed.startsWith('//')
        ? `https:${trimmed}`
        : trimmed
      : `https://${trimmed}`;

  try {
    const parsed = new URL(candidateUrl);
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_YOUTUBE_HOSTS.has(host)) return '';

    if (host === 'youtu.be' || host === 'www.youtu.be') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
      return YOUTUBE_ID_REGEX.test(seg) ? seg : '';
    }

    const vParam = parsed.searchParams.get('v')?.trim() ?? '';
    if (YOUTUBE_ID_REGEX.test(vParam)) return vParam;

    const segments = parsed.pathname.split('/').filter(Boolean);
    if (
      segments.length >= 2 &&
      (segments[0] === 'shorts' ||
        segments[0] === 'embed' ||
        segments[0] === 'live' ||
        segments[0] === 'v')
    ) {
      const idSeg = segments[1] ?? '';
      return YOUTUBE_ID_REGEX.test(idSeg) ? idSeg : '';
    }
  } catch {
    return '';
  }

  return '';
}

export function parseDurationTextToSec(rawText: string | undefined | null): number {
  if (!rawText || typeof rawText !== 'string') return 0;
  const parts = rawText
    .trim()
    .split(':')
    .map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  let total = 0;
  if (parts.length === 2) {
    total = parts[0] * 60 + parts[1];
  } else if (parts.length === 3) {
    total = parts[0] * 3600 + parts[1] * 60 + parts[2];
  } else if (parts.length === 1) {
    total = parts[0];
  }
  return Math.max(0, Math.min(1800, Math.round(total)));
}

export function formatSecondsMmSs(rawSec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(rawSec) ? rawSec : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function getYouTubeThumbnailUrl(videoId: string): string {
  if (!isValidYouTubeVideoId(videoId)) return '';
  return `https://i.ytimg.com/vi/${videoId.trim()}/hqdefault.jpg`;
}

export function buildYouTubeEmbedUrl(
  videoId: string,
  options?: {
    autoplay?: boolean;
    muted?: boolean;
    loop?: boolean;
    controls?: boolean;
    startSec?: number;
    endSec?: number;
  }
): string {
  if (!isValidYouTubeVideoId(videoId)) return '';
  const cleanId = videoId.trim();
  const autoplay = options?.autoplay !== false ? '1' : '0';
  const muted = options?.muted ? '1' : '0';
  const shouldLoop = options?.loop === true;
  const controls = options?.controls ? '1' : '0';
  const params = new URLSearchParams({
    autoplay,
    mute: muted,
    controls,
    enablejsapi: '1',
    playsinline: '1',
    rel: '0',
    iv_load_policy: '3',
  });
  if (shouldLoop) {
    params.set('loop', '1');
    params.set('playlist', cleanId);
  }
  if (typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.origin)) {
    params.set('origin', window.location.origin);
    params.set('widget_referrer', window.location.origin);
  }
  const startSec =
    typeof options?.startSec === 'number' && Number.isFinite(options.startSec)
      ? Math.max(0, Math.min(1800, Math.floor(options.startSec)))
      : 0;
  if (startSec > 0) {
    params.set('start', String(startSec));
  }
  const endSec =
    typeof options?.endSec === 'number' && Number.isFinite(options.endSec)
      ? Math.max(0, Math.min(1830, Math.floor(options.endSec)))
      : 0;
  if (endSec > startSec) {
    params.set('end', String(endSec));
  }
  return `https://www.youtube-nocookie.com/embed/${cleanId}?${params.toString()}`;
}
