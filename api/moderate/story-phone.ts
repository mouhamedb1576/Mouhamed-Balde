import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  moderateStoryPhonePayload,
  verifyFirebaseBearerToken,
} from '../../lib/storyPhoneModeration.ts';

interface VercelLikeRequest extends IncomingMessage {
  body?: unknown;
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

const MAX_BODY_BYTES = 12 * 1024 * 1024;

async function readJsonBody(req: VercelLikeRequest): Promise<unknown> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
        throw Object.assign(new Error('PAYLOAD_TOO_LARGE'), { statusCode: 413 });
      }
      return req.body.trim() ? JSON.parse(req.body) : {};
    }
    return req.body;
  }
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw Object.assign(new Error('PAYLOAD_TOO_LARGE'), { statusCode: 413 });
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

export default async function handler(req: VercelLikeRequest, res: VercelLikeResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Méthode non autorisée.' });
    return;
  }

  const uid = await verifyFirebaseBearerToken(req.headers.authorization);
  if (!uid) {
    sendJson(res, 401, { error: 'Authentification requise pour vérifier les médias.' });
    return;
  }

  let body: unknown;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    const status =
      err && typeof err === 'object' && (err as { statusCode?: number }).statusCode === 413
        ? 413
        : 400;
    sendJson(res, status, { error: 'Requête média invalide ou trop volumineuse.' });
    return;
  }

  const result = await moderateStoryPhonePayload(body, process.env.GEMINI_API_KEY);
  sendJson(res, result.status, result.body);
}
