import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { analyzeTextForSenegalPhoneNumbers } from '../src/utils/phoneDetector.ts';

let cachedProjectId: string | null = null;

function getFirebaseProjectId(): string {
  if (cachedProjectId) return cachedProjectId;
  let projectId = process.env.FIREBASE_PROJECT_ID || 'aqueous-bedrock-h1w5c';
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId) projectId = parsed.projectId;
    }
  } catch {
    // Keep default projectId if config cannot be read
  }
  cachedProjectId = projectId;
  return projectId;
}

let cachedCerts: Record<string, string> = {};
let cachedCertsExpiresAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCertsExpiresAt > now && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Impossible de vérifier le certificat de session Firebase.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  cachedCertsExpiresAt = now + Math.max(60, maxAgeSec) * 1000;
  return cachedCerts;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const json = Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
  return JSON.parse(json) as T;
}

export async function verifyFirebaseBearerToken(
  authHeader: string | undefined
): Promise<string | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const projectId = getFirebaseProjectId();

  try {
    const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(parts[0]);
    const payload = decodeBase64UrlJson<{
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
    }>(parts[1]);

    if (header.alg !== 'RS256' || !header.kid) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp <= nowSec) return null;
    if (payload.iat && payload.iat > nowSec + 300) return null;
    if (payload.aud !== projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (!payload.sub || typeof payload.sub !== 'string') return null;

    const certs = await getFirebasePublicCerts();
    const pem = certs[header.kid];
    if (!pem) return null;

    const signingInput = `${parts[0]}.${parts[1]}`;
    const sigBase64 = parts[2].replace(/-/g, '+').replace(/_/g, '/');
    const sigPad = (4 - (sigBase64.length % 4)) % 4;
    const signature = Buffer.from(sigBase64 + '='.repeat(sigPad), 'base64');

    const isValid = crypto.verify(
      'RSA-SHA256',
      Buffer.from(signingInput, 'utf8'),
      pem,
      signature
    );
    return isValid ? payload.sub : null;
  } catch {
    return null;
  }
}

export function parseImageDataUrl(uri: unknown): { mimeType: string; data: string } | null {
  if (typeof uri !== 'string') return null;
  const trimmed = uri.trim();
  if (!trimmed || trimmed.length > 1_800_000) return null;
  const match = trimmed.match(
    /^data:(image\/(?:jpeg|jpg|png|webp))(?:;[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/i
  );
  if (!match) return null;
  const normalizedMime =
    match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  return { mimeType: normalizedMime, data: match[2].replace(/\s+/g, '') };
}

export function parseVideoDataUrl(uri: unknown): { mimeType: string; data: string } | null {
  if (typeof uri !== 'string') return null;
  const trimmed = uri.trim();
  if (!trimmed || trimmed.length > 2_500_000) return null;
  const match = trimmed.match(
    /^data:(video\/(?:mp4|webm|quicktime|3gpp|m4v|x-m4v))(?:;[^;]+)*;base64,([A-Za-z0-9+/=\s]+)$/i
  );
  if (!match) return null;
  return { mimeType: match[1].toLowerCase(), data: match[2].replace(/\s+/g, '') };
}

export interface ModerationResult {
  hasPhoneNumber: boolean;
  detectedInPhoto: boolean;
  detectedInVideo: boolean;
  detectedInText: boolean;
  reasonFr: string;
}

const MODERATION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    hasPhoneNumber: {
      type: 'boolean',
      description:
        'true if ANY Senegalese phone number (77, 78, 71, 75, 76, or 70 + 7 digits = 9 digits) is detected in photo, video frames/audio, or text.',
    },
    detectedInPhoto: {
      type: 'boolean',
      description:
        'true if a Senegalese phone number is visible, written, drawn, or hidden in any photo.',
    },
    detectedInVideo: {
      type: 'boolean',
      description:
        'true if a Senegalese phone number is visible in any video frame or spoken aloud in video audio.',
    },
    detectedInText: {
      type: 'boolean',
      description:
        'true if a Senegalese phone number (digits, spaced, symbols, +221, or written in French/Wolof words) appears in the text.',
    },
    reasonFr: {
      type: 'string',
      description:
        'Short clear message in French explaining where the phone number was detected (la photo, la vidéo, ou le texte) without repeating the digits.',
    },
  },
  required: [
    'hasPhoneNumber',
    'detectedInPhoto',
    'detectedInVideo',
    'detectedInText',
    'reasonFr',
  ],
};

const MODERATION_SYSTEM_INSTRUCTION = `Tu es le contrôleur de sécurité strict de "Le Labyrinthe Kolda" (immobilier au Sénégal).
Ta mission unique : détecter tout numéro de téléphone sénégalais caché dans les photos, les vidéos (images + audio) et les textes AVANT publication.

RÈGLE ABSOLUE DES NUMÉROS SÉNÉGALAIS :
- Tout numéro commençant par 77, 78, 71, 75, 76 ou 70 suivi de 7 autres chiffres (total = 9 chiffres), avec ou sans +221 / 00221.
- Exemples de contournements à DÉTECTER impérativement :
  * Chiffres séparés par espaces, points, tirets, slashs, emojis : "77 123 45 67", "7 8 . 9 0 1 . 2 3 . 4 5"
  * Lettres remplaçant des chiffres : "77 O12 34 S6", "sept sept 123 45 67", "soixante-dix-sept..."
  * Numéros écrits à la main sur un mur, une pancarte, un panneau "À louer", un papier, un filigrane (watermark), une capture d'écran WhatsApp, ou un texte collé sur la photo.
  * Numéros affichés brièvement dans une image clé d'une vidéo, ou prononcés à voix haute dans l'audio d'une vidéo.
- ATTENTION AUX FAUX POSITIFS : les prix immobiliers comme "45 000 FCFA", "150 000 FCFA", "75 000 FCFA" (5 ou 6 chiffres, ou ne commençant pas par 77/78/71/75/76/70 + 7 chiffres = 9 chiffres) ou une surface "25 m²" NE SONT PAS des numéros de téléphone.

Réponds uniquement en JSON valide selon le schéma demandé. Si un numéro est détecté, ne réécris jamais le numéro complet dans reasonFr, précise simplement s'il se trouve dans la photo, la vidéo et/ou le texte.`;

function extractInteractionJsonText(interaction: {
  output_text?: string;
  steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
}): string {
  let raw = (interaction.output_text || '').trim();
  if (!raw && Array.isArray(interaction.steps)) {
    for (const step of interaction.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const c of step.content) {
          if (c?.type === 'text' && typeof c.text === 'string') {
            raw += c.text;
          }
        }
      }
    }
    raw = raw.trim();
  }
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch) {
    return fenceMatch[1].trim();
  }
  const objMatch = raw.match(/(\{[\s\S]*\})/);
  if (objMatch) {
    return objMatch[1].trim();
  }
  return raw || '{}';
}

const MODERATION_CACHE_TTL_MS = 30 * 60 * 1000;
const MODERATION_CACHE_MAX_ENTRIES = 200;
const moderationResultCache = new Map<string, { expiresAt: number; result: ModerationResult }>();
const modelCooldownUntil = new Map<string, number>();

const MODERATION_MODELS: ReadonlyArray<{ model: string; thinkingLevel: 'minimal' | 'low' }> = [
  { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal' },
  { model: 'gemini-helium', thinkingLevel: 'low' },
];

function computeModerationCacheKey(
  combinedText: string,
  parsedPhotos: Array<{ mimeType: string; data: string }>,
  parsedVideo: { mimeType: string; data: string } | null,
  parsedVideoFrames: Array<{ mimeType: string; data: string }>
): string {
  const hash = crypto.createHash('sha256');
  hash.update(combinedText);
  hash.update('\0P:');
  for (const p of parsedPhotos) {
    hash.update(p.mimeType);
    hash.update(':');
    hash.update(p.data);
    hash.update('|');
  }
  hash.update('\0V:');
  if (parsedVideo) {
    hash.update(parsedVideo.mimeType);
    hash.update(':');
    hash.update(parsedVideo.data);
  }
  hash.update('\0F:');
  for (const f of parsedVideoFrames) {
    hash.update(f.mimeType);
    hash.update(':');
    hash.update(f.data);
    hash.update('|');
  }
  return hash.digest('hex');
}

function getCachedModeration(key: string): ModerationResult | null {
  const entry = moderationResultCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    moderationResultCache.delete(key);
    return null;
  }
  return entry.result;
}

function setCachedModeration(key: string, result: ModerationResult): void {
  if (moderationResultCache.size >= MODERATION_CACHE_MAX_ENTRIES) {
    const oldestKey = moderationResultCache.keys().next().value;
    if (oldestKey) moderationResultCache.delete(oldestKey);
  }
  moderationResultCache.set(key, {
    expiresAt: Date.now() + MODERATION_CACHE_TTL_MS,
    result,
  });
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    const causeMsg =
      err.cause instanceof Error ? ` ${err.cause.message}` : '';
    return `${err.name}: ${err.message}${causeMsg}`;
  }
  return String(err || '');
}

function isRateLimitError(err: unknown): boolean {
  if (err && typeof err === 'object') {
    const status = (err as { status?: unknown; statusCode?: unknown }).status ??
      (err as { statusCode?: unknown }).statusCode;
    if (status === 429) return true;
    const name = String((err as { name?: unknown }).name || '');
    if (/RateLimit/i.test(name)) return true;
  }
  const msg = getErrorMessage(err);
  return /\b429\b|rate[_\s-]*limit|too_many_requests|resource_exhausted|quota exceeded/i.test(msg);
}

function parseRetryCooldownMs(err: unknown): number {
  const msg = getErrorMessage(err);
  const fullMatch = msg.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (fullMatch && (fullMatch[1] || fullMatch[2] || fullMatch[3])) {
    const hours = Number(fullMatch[1] || 0);
    const mins = Number(fullMatch[2] || 0);
    const secs = Number(fullMatch[3] || 0);
    const totalMs = (hours * 3600 + mins * 60 + secs) * 1000;
    if (totalMs > 0) {
      return Math.min(totalMs, 60 * 60 * 1000);
    }
  }
  return 60 * 1000;
}

export async function moderateStoryPhonePayload(
  rawBody: unknown,
  apiKey: string | undefined
): Promise<{ status: number; body: Record<string, unknown> }> {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as {
    caption?: unknown;
    extraText?: unknown;
    photos?: unknown;
    videoDataUrl?: unknown;
    videoFrames?: unknown;
  };

  const caption = typeof body.caption === 'string' ? body.caption.slice(0, 1000) : '';
  const extraText = typeof body.extraText === 'string' ? body.extraText.slice(0, 1500) : '';
  const combinedText = `${caption}\n${extraText}`.trim();

  const parsedPhotos = Array.isArray(body.photos)
    ? body.photos
        .slice(0, 10)
        .map((item) => parseImageDataUrl(item))
        .filter((item): item is { mimeType: string; data: string } => Boolean(item))
    : [];

  const parsedVideo = parseVideoDataUrl(body.videoDataUrl);
  const parsedVideoFrames = Array.isArray(body.videoFrames)
    ? body.videoFrames
        .slice(0, 6)
        .map((item) => parseImageDataUrl(item))
        .filter((item): item is { mimeType: string; data: string } => Boolean(item))
    : [];

  const textDeterministic = analyzeTextForSenegalPhoneNumbers(combinedText);

  const hasMediaToInspect =
    parsedPhotos.length > 0 || Boolean(parsedVideo) || parsedVideoFrames.length > 0;
  const hasTextToInspect = combinedText.length > 0;

  if (!hasMediaToInspect && !hasTextToInspect) {
    const emptyResult: ModerationResult = {
      hasPhoneNumber: false,
      detectedInPhoto: false,
      detectedInVideo: false,
      detectedInText: false,
      reasonFr: '',
    };
    return { status: 200, body: emptyResult as unknown as Record<string, unknown> };
  }

  if (!hasMediaToInspect && textDeterministic.hasPhoneNumber) {
    const result: ModerationResult = {
      hasPhoneNumber: true,
      detectedInPhoto: false,
      detectedInVideo: false,
      detectedInText: true,
      reasonFr: textDeterministic.reasonFr,
    };
    return { status: 200, body: result as unknown as Record<string, unknown> };
  }

  const cacheKey = computeModerationCacheKey(
    combinedText,
    parsedPhotos,
    parsedVideo,
    parsedVideoFrames
  );
  const cachedResult = getCachedModeration(cacheKey);
  if (cachedResult) {
    return { status: 200, body: cachedResult as unknown as Record<string, unknown> };
  }

  if (!apiKey) {
    return {
      status: 503,
      body: {
        error:
          'Service d’analyse IA indisponible (clé GEMINI_API_KEY non configurée sur ce serveur).',
      },
    };
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const buildContentBlocks = (includeRawVideo: boolean) => {
    const contentBlocks: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'video'; mime_type: string; data: string }
    > = [];

    if (parsedPhotos.length > 0) {
      contentBlocks.push({
        type: 'text',
        text: `Analyse attentivement ces ${parsedPhotos.length} PHOTO(S) pour détecter tout numéro sénégalais caché (77, 78, 71, 75, 76 ou 70 + 7 chiffres = 9 chiffres).`,
      });
      for (const photo of parsedPhotos) {
        contentBlocks.push({
          type: 'image',
          mime_type: photo.mimeType,
          data: photo.data,
        });
      }
    }

    if (includeRawVideo && parsedVideo) {
      contentBlocks.push({
        type: 'text',
        text: 'Analyse attentivement cette VIDÉO (images + audio parlé) pour détecter tout numéro sénégalais à 9 chiffres commençant par 77, 78, 71, 75, 76 ou 70.',
      });
      contentBlocks.push({
        type: 'video',
        mime_type: parsedVideo.mimeType,
        data: parsedVideo.data,
      });
    }

    if (parsedVideoFrames.length > 0) {
      contentBlocks.push({
        type: 'text',
        text: `Analyse également ces ${parsedVideoFrames.length} images extraites de la VIDÉO pour tout numéro écrit à l'écran ou sur un mur/pancarte.`,
      });
      for (const frame of parsedVideoFrames) {
        contentBlocks.push({
          type: 'image',
          mime_type: frame.mimeType,
          data: frame.data,
        });
      }
    }

    if (combinedText) {
      contentBlocks.push({
        type: 'text',
        text: `Analyse aussi ce TEXTE (même si les chiffres sont espacés, remplacés par des lettres ou écrits en toutes lettres) :\n"""\n${combinedText}\n"""`,
      });
    }

    return contentBlocks;
  };

  const runGeminiCheck = async (
    modelConfig: { model: string; thinkingLevel: 'minimal' | 'low' },
    includeRawVideo: boolean
  ) => {
    const interaction = await ai.interactions.create({
      model: modelConfig.model,
      input: buildContentBlocks(includeRawVideo),
      system_instruction: MODERATION_SYSTEM_INSTRUCTION,
      generation_config: { thinking_level: modelConfig.thinkingLevel },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: MODERATION_JSON_SCHEMA,
      },
    });
    const rawJson = extractInteractionJsonText(
      interaction as unknown as {
        output_text?: string;
        steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
      }
    );
    return JSON.parse(rawJson) as Partial<ModerationResult>;
  };

  try {
    let parsed: Partial<ModerationResult> | null = null;
    let lastErr: unknown = null;
    let sawRateLimit = false;
    const now = Date.now();

    for (const modelConfig of MODERATION_MODELS) {
      const cooldown = modelCooldownUntil.get(modelConfig.model) ?? 0;
      if (cooldown > now) {
        sawRateLimit = true;
        continue;
      }

      try {
        parsed = await runGeminiCheck(modelConfig, Boolean(parsedVideo));
        break;
      } catch (err) {
        lastErr = err;
        if (isRateLimitError(err)) {
          sawRateLimit = true;
          modelCooldownUntil.set(modelConfig.model, Date.now() + parseRetryCooldownMs(err));
          continue;
        }
        // If a raw mobile video codec (e.g. 3gpp/quicktime) failed AND we have sampled JPEG frames,
        // retry once with the same model using extracted frames only.
        if (parsedVideo && parsedVideoFrames.length > 0) {
          try {
            parsed = await runGeminiCheck(modelConfig, false);
            break;
          } catch (frameErr) {
            lastErr = frameErr;
            if (isRateLimitError(frameErr)) {
              sawRateLimit = true;
              modelCooldownUntil.set(modelConfig.model, Date.now() + parseRetryCooldownMs(frameErr));
            }
          }
        }
      }
    }

    if (!parsed) {
      if (sawRateLimit && (!lastErr || isRateLimitError(lastErr))) {
        console.warn('Quota anti-numéro Gemini temporairement atteint (429).');
        return {
          status: 429,
          body: {
            error:
              'La limite quotidienne d’analyse automatique des médias est temporairement atteinte. Réessayez plus tard ou passez votre clé Gemini sur un forfait supérieur.',
          },
        };
      }
      throw lastErr || new Error('Échec de l’analyse anti-numéro.');
    }

    const detectedInPhoto = parsedPhotos.length > 0 && Boolean(parsed.detectedInPhoto);
    const detectedInVideo =
      (Boolean(parsedVideo) || parsedVideoFrames.length > 0) &&
      Boolean(parsed.detectedInVideo);
    const detectedInText =
      textDeterministic.hasPhoneNumber ||
      (hasTextToInspect && Boolean(parsed.detectedInText));
    const hasPhoneNumber = detectedInPhoto || detectedInVideo || detectedInText;

    let reasonFr = typeof parsed.reasonFr === 'string' ? parsed.reasonFr.trim() : '';
    if (hasPhoneNumber && !reasonFr) {
      const sources: string[] = [];
      if (detectedInPhoto) sources.push('la photo');
      if (detectedInVideo) sources.push('la vidéo');
      if (detectedInText) sources.push('le texte');
      reasonFr = `Un numéro sénégalais (9 chiffres commençant par 77, 78, 71, 75, 76 ou 70) a été détecté dans ${sources.join(', ')}.`;
    }

    const finalResult: ModerationResult = {
      hasPhoneNumber,
      detectedInPhoto,
      detectedInVideo,
      detectedInText,
      reasonFr,
    };
    setCachedModeration(cacheKey, finalResult);
    return { status: 200, body: finalResult as unknown as Record<string, unknown> };
  } catch (err) {
    if (isRateLimitError(err)) {
      console.warn('Quota anti-numéro Gemini temporairement atteint (429).');
      return {
        status: 429,
        body: {
          error:
            'La limite quotidienne d’analyse automatique des médias est temporairement atteinte. Réessayez plus tard ou passez votre clé Gemini sur un forfait supérieur.',
        },
      };
    }
    console.error('Erreur analyse anti-numéro Gemini:', getErrorMessage(err));
    return {
      status: 502,
      body: {
        error:
          'L’analyse approfondie des médias a échoué momentanément. Veuillez réessayer dans un instant.',
      },
    };
  }
}
