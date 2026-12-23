import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  fetchYouTubeSuggestions,
  lookupYouTubeTrackMeta,
  searchYouTubeTracks,
} from '../../lib/youtubeSearch.ts';

interface VercelLikeRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}

interface VercelLikeResponse extends ServerResponse {
  status?: (code: number) => VercelLikeResponse;
  json?: (payload: unknown) => void;
}

function sendJson(res: VercelLikeResponse, statusCode: number, payload: unknown) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    const withStatus = res.status(statusCode);
    if (withStatus && typeof withStatus.json === 'function') {
      withStatus.json(payload);
      return;
    }
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function readQueryParam(req: VercelLikeRequest, key: string): string {
  if (req.query && key in req.query) {
    const v = req.query[key];
    return Array.isArray(v) ? String(v[0] ?? '') : String(v ?? '');
  }
  const rawUrl = req.url || '';
  const qIndex = rawUrl.indexOf('?');
  if (qIndex === -1) return '';
  const params = new URLSearchParams(rawUrl.slice(qIndex + 1));
  return params.get(key) ?? '';
}

export default async function handler(req: VercelLikeRequest, res: VercelLikeResponse) {
  res.setHeader('Cache-Control', 'public, max-age=300');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Méthode non autorisée.' });
    return;
  }

  const videoId = readQueryParam(req, 'videoId').trim();
  if (videoId) {
    const meta = await lookupYouTubeTrackMeta(videoId);
    sendJson(res, 200, { track: meta });
    return;
  }

  const q = readQueryParam(req, 'q').trim();
  const suggestParam = readQueryParam(req, 'suggest').trim().toLowerCase();
  if (suggestParam === '1' || suggestParam === 'true') {
    if (!q || q.length < 2) {
      sendJson(res, 200, { suggestions: [] });
      return;
    }
    const suggestions = await fetchYouTubeSuggestions(q);
    sendJson(res, 200, { suggestions });
    return;
  }

  if (!q || q.length < 2) {
    sendJson(res, 200, { tracks: [], suggestions: [], limited: false });
    return;
  }

  const result = await searchYouTubeTracks(q);
  sendJson(res, 200, result);
}
