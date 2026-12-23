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
  }
): string {
  if (!isValidYouTubeVideoId(videoId)) return '';
  const cleanId = videoId.trim();
  const autoplay = options?.autoplay !== false ? '1' : '0';
  const muted = options?.muted ? '1' : '0';
  const loop = options?.loop !== false ? '1' : '0';
  const controls = options?.controls ? '1' : '0';
  const params = new URLSearchParams({
    autoplay,
    mute: muted,
    loop,
    playlist: cleanId,
    controls,
    enablejsapi: '1',
    playsinline: '1',
    rel: '0',
    modestbranding: '1',
    iv_load_policy: '3',
  });
  return `https://www.youtube-nocookie.com/embed/${cleanId}?${params.toString()}`;
}
