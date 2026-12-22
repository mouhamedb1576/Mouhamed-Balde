import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { analyzeTextForSenegalPhoneNumbers } from './src/utils/phoneDetector.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Load Firebase projectId from local config for cryptographic ID token verification
let firebaseProjectId = 'aqueous-bedrock-h1w5c';
try {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
    if (parsed.projectId) firebaseProjectId = parsed.projectId;
  }
} catch {
  // Keep default projectId if config cannot be read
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

async function verifyFirebaseBearerToken(authHeader: string | undefined): Promise<string | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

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
    if (payload.aud !== firebaseProjectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${firebaseProjectId}`) return null;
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

function parseImageDataUrl(uri: unknown): { mimeType: string; data: string } | null {
  if (typeof uri !== 'string') return null;
  const trimmed = uri.trim();
  if (!trimmed || trimmed.length > 750000) return null;
  const match = trimmed.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

function parseVideoDataUrl(uri: unknown): { mimeType: string; data: string } | null {
  if (typeof uri !== 'string') return null;
  const trimmed = uri.trim();
  if (!trimmed || trimmed.length > 850000) return null;
  const match = trimmed.match(
    /^data:(video\/(?:mp4|webm|quicktime|3gpp))(?:;codecs=[a-zA-Z0-9,._-]+)?;base64,([A-Za-z0-9+/=]+)$/
  );
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

interface ModerationResult {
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
      description: 'true if ANY Senegalese phone number (77, 78, 71, 75, 76, or 70 + 7 digits = 9 digits) is detected in photo, video frames/audio, or text.',
    },
    detectedInPhoto: {
      type: 'boolean',
      description: 'true if a Senegalese phone number is visible, written, drawn, or hidden in any photo.',
    },
    detectedInVideo: {
      type: 'boolean',
      description: 'true if a Senegalese phone number is visible in any video frame or spoken aloud in video audio.',
    },
    detectedInText: {
      type: 'boolean',
      description: 'true if a Senegalese phone number (digits, spaced, symbols, +221, or written in French/Wolof words) appears in the text.',
    },
    reasonFr: {
      type: 'string',
      description: 'Short clear message in French explaining where the phone number was detected (la photo, la vidéo, ou le texte) without repeating the digits.',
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

async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  app.post('/api/moderate/story-phone', async (req: Request, res: Response) => {
    const uid = await verifyFirebaseBearerToken(req.headers.authorization);
    if (!uid) {
      res.status(401).json({ error: 'Authentification requise pour vérifier les médias.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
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

    // Instant deterministic check on text before calling Gemini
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
      res.json(emptyResult);
      return;
    }

    // If ONLY text is submitted and deterministic regex already caught a 9-digit SN number
    if (!hasMediaToInspect && textDeterministic.hasPhoneNumber) {
      const result: ModerationResult = {
        hasPhoneNumber: true,
        detectedInPhoto: false,
        detectedInVideo: false,
        detectedInText: true,
        reasonFr: textDeterministic.reasonFr,
      };
      res.json(result);
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error:
          'Service d’analyse IA indisponible (clé GEMINI_API_KEY non configurée sur le serveur).',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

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

      if (parsedVideo) {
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

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: contentBlocks,
        system_instruction: MODERATION_SYSTEM_INSTRUCTION,
        generation_config: { thinking_level: 'medium' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: MODERATION_JSON_SCHEMA,
        },
      });

      const rawJson = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawJson) as Partial<ModerationResult>;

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
      res.json(finalResult);
    } catch (err) {
      console.error('Erreur analyse anti-numéro Gemini:', err);
      res.status(502).json({
        error:
          'L’analyse approfondie des médias a échoué momentanément. Veuillez réessayer dans un instant.',
      });
    }
  });

  const httpServer = http.createServer(app);

  if (IS_PROD) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        allowedHosts: ['.run.app', 'localhost', '127.0.0.1'],
        ws: { server: httpServer },
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void createApp();
