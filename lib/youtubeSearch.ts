export interface YouTubeTrackResult {
  videoId: string;
  title: string;
  author: string;
  durationText: string;
  thumbnailUrl: string;
}

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

function extractRunsText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const record = node as Record<string, unknown>;
  if (typeof record.simpleText === 'string') return record.simpleText;
  if (Array.isArray(record.runs)) {
    return record.runs
      .map((r) =>
        r && typeof r === 'object' && typeof (r as Record<string, unknown>).text === 'string'
          ? String((r as Record<string, unknown>).text)
          : ''
      )
      .join('');
  }
  return '';
}

function collectVideoRenderers(
  node: unknown,
  results: YouTubeTrackResult[],
  seenIds: Set<string>,
  depth = 0
) {
  if (!node || typeof node !== 'object' || depth > 14 || results.length >= 10) return;

  if (Array.isArray(node)) {
    for (const item of node) {
      collectVideoRenderers(item, results, seenIds, depth + 1);
      if (results.length >= 10) break;
    }
    return;
  }

  const obj = node as Record<string, unknown>;
  if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
    const vr = obj.videoRenderer as Record<string, unknown>;
    const videoId = typeof vr.videoId === 'string' ? vr.videoId.trim() : '';
    if (YOUTUBE_ID_REGEX.test(videoId) && !seenIds.has(videoId)) {
      const title = extractRunsText(vr.title).trim();
      const author =
        extractRunsText(vr.ownerText).trim() ||
        extractRunsText(vr.longBylineText).trim() ||
        'YouTube';
      const durationText = extractRunsText(vr.lengthText).trim();
      if (title) {
        seenIds.add(videoId);
        results.push({
          videoId,
          title: title.slice(0, 100),
          author: author.slice(0, 60),
          durationText: durationText.slice(0, 20),
          thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        });
      }
    }
  }

  for (const key of Object.keys(obj)) {
    collectVideoRenderers(obj[key], results, seenIds, depth + 1);
    if (results.length >= 10) break;
  }
}

export async function lookupYouTubeTrackMeta(
  videoId: string
): Promise<YouTubeTrackResult | null> {
  const cleanId = videoId.trim();
  if (!YOUTUBE_ID_REGEX.test(cleanId)) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${cleanId}`
    )}&format=json`;
    const response = await fetch(oembedUrl, { signal: controller.signal });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      title?: unknown;
      author_name?: unknown;
    };
    const title = typeof data.title === 'string' ? data.title.trim() : '';
    const author = typeof data.author_name === 'string' ? data.author_name.trim() : 'YouTube';
    if (!title) return null;
    return {
      videoId: cleanId,
      title: title.slice(0, 100),
      author: author.slice(0, 60),
      durationText: '',
      thumbnailUrl: `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function searchYouTubeTracks(
  rawQuery: string
): Promise<{ tracks: YouTubeTrackResult[]; limited: boolean }> {
  const queryText = rawQuery.trim().slice(0, 80);
  if (!queryText) return { tracks: [], limited: false };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(queryText)}&hl=fr`;
    const response = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8',
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      return { tracks: [], limited: true };
    }
    const html = await response.text();
    const match = html.match(/var ytInitialData = (\{.+?\});<\/script>/);
    if (!match || !match[1]) {
      return { tracks: [], limited: true };
    }
    const parsed = JSON.parse(match[1]) as unknown;
    const tracks: YouTubeTrackResult[] = [];
    collectVideoRenderers(parsed, tracks, new Set<string>());
    return { tracks, limited: tracks.length === 0 };
  } catch {
    return { tracks: [], limited: true };
  } finally {
    clearTimeout(timeout);
  }
}
