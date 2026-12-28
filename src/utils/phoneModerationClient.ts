import type { User } from 'firebase/auth';
import { analyzeTextForSenegalPhoneNumbers } from './phoneDetector';

export interface MediaPhoneModerationReport {
  allowed: boolean;
  detectedInPhoto: boolean;
  detectedInVideo: boolean;
  detectedInText: boolean;
  messageFr: string;
}

/**
 * Extracts up to `frameCount` JPEG frames from a local data URL video (or CORS-enabled video)
 * so both the video file and key visual frames can be deeply inspected for hidden phone numbers.
 */
export async function extractVideoSampleFrames(
  videoSrc: string,
  frameCount = 4
): Promise<string[]> {
  if (!videoSrc || typeof document === 'undefined') return [];

  return new Promise<string[]>((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    if (!videoSrc.startsWith('data:') && !videoSrc.startsWith('blob:')) {
      video.crossOrigin = 'anonymous';
    }

    let settled = false;
    const frames: string[] = [];
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // Ignore cleanup errors
      }
      resolve(frames);
    };

    const timeoutId = window.setTimeout(finish, 7000);
    video.onerror = finish;

    video.onloadeddata = async () => {
      try {
        const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
        const ratios =
          frameCount <= 1
            ? [0.25]
            : Array.from({ length: frameCount }, (_, idx) => 0.08 + (idx / (frameCount - 1)) * 0.82);

        const vw = video.videoWidth || 640;
        const vh = video.videoHeight || 360;
        const maxSide = 640;
        const scale = Math.min(1, maxSide / Math.max(vw, vh));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(vw * scale));
        canvas.height = Math.max(1, Math.round(vh * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish();
          return;
        }

        for (const r of ratios) {
          const targetSec = Math.min(Math.max(0, duration * r), Math.max(0, duration - 0.05));
          await new Promise<void>((seekResolve) => {
            const onSeeked = () => {
              video.removeEventListener('seeked', onSeeked);
              seekResolve();
            };
            video.addEventListener('seeked', onSeeked);
            try {
              video.currentTime = targetSec;
            } catch {
              video.removeEventListener('seeked', onSeeked);
              seekResolve();
            }
          });
          try {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
            if (dataUrl.startsWith('data:image/jpeg;base64,') && dataUrl.length <= 170000) {
              frames.push(dataUrl);
            }
          } catch {
            // Tainted canvas (e.g., cross-origin external HTTPS video without CORS) -> stop sampling
            break;
          }
        }
      } finally {
        finish();
      }
    };

    video.src = videoSrc;
  });
}

export function buildSenegalPhoneAlertMessage(flags: {
  detectedInPhoto: boolean;
  detectedInVideo: boolean;
  detectedInText: boolean;
  serverReason?: string;
}): string {
  const parts: string[] = [];
  if (flags.detectedInPhoto) {
    parts.push(
      'La photo comporte un numéro de téléphone sénégalais (77, 78, 71, 75, 76 ou 70 à 9 chiffres).'
    );
  }
  if (flags.detectedInVideo) {
    parts.push(
      'La vidéo comporte un numéro de téléphone sénégalais (visible à l’image ou prononcé dans l’audio).'
    );
  }
  if (flags.detectedInText) {
    parts.push(
      'Le texte comporte un numéro de téléphone sénégalais (même espacé ou écrit en lettres).'
    );
  }
  if (parts.length === 0 && flags.serverReason) {
    return flags.serverReason;
  }
  return `${parts.join(' ')} Retirez ou masquez tout numéro avant de confirmer la publication.`;
}

/**
 * Performs strict Senegalese phone number inspection across text, photos, and video
 * before allowing Story or Listing publication.
 */
export async function moderateMediaAgainstSenegalPhones(params: {
  user: User;
  caption?: string;
  extraText?: string;
  photos?: string[];
  videoUrl?: string;
}): Promise<MediaPhoneModerationReport> {
  const caption = (params.caption || '').trim();
  const extraText = (params.extraText || '').trim();
  const combinedText = `${caption}\n${extraText}`.trim();

  const textPreCheck = analyzeTextForSenegalPhoneNumbers(combinedText);

  // Only send embedded data:image/... photos (built-in /src/assets/... stock photos are safe)
  const inspectablePhotos = (params.photos || []).filter((url) =>
    /^data:image\/(?:jpeg|jpg|png|webp);base64,/i.test((url || '').trim())
  );

  const rawVideoUrl = (params.videoUrl || '').trim();
  const isHttpsVideoUrl = /^https:\/\//i.test(rawVideoUrl);
  const videoUrlTextCheck = isHttpsVideoUrl
    ? analyzeTextForSenegalPhoneNumbers(rawVideoUrl)
    : { hasPhoneNumber: false };
  const inspectableVideoDataUrl = /^data:video\/.+;base64,/i.test(rawVideoUrl)
    ? rawVideoUrl
    : '';
  const videoFrames = rawVideoUrl ? await extractVideoSampleFrames(rawVideoUrl, 4) : [];

  if (videoUrlTextCheck.hasPhoneNumber) {
    return {
      allowed: false,
      detectedInPhoto: false,
      detectedInVideo: true,
      detectedInText: textPreCheck.hasPhoneNumber,
      messageFr: buildSenegalPhoneAlertMessage({
        detectedInPhoto: false,
        detectedInVideo: true,
        detectedInText: textPreCheck.hasPhoneNumber,
      }),
    };
  }

  if (isHttpsVideoUrl && videoFrames.length === 0) {
    return {
      allowed: false,
      detectedInPhoto: false,
      detectedInVideo: true,
      detectedInText: textPreCheck.hasPhoneNumber,
      messageFr:
        'Ce lien vidéo externe bloque l’analyse approfondie des images. Importez directement la vidéo depuis votre appareil pour vérifier qu’elle ne comporte aucun numéro.',
    };
  }

  const hasMedia =
    inspectablePhotos.length > 0 ||
    Boolean(inspectableVideoDataUrl) ||
    videoFrames.length > 0;

  if (!hasMedia && textPreCheck.hasPhoneNumber) {
    return {
      allowed: false,
      detectedInPhoto: false,
      detectedInVideo: false,
      detectedInText: true,
      messageFr: buildSenegalPhoneAlertMessage({
        detectedInPhoto: false,
        detectedInVideo: false,
        detectedInText: true,
      }),
    };
  }

  if (!hasMedia && !combinedText) {
    return {
      allowed: true,
      detectedInPhoto: false,
      detectedInVideo: false,
      detectedInText: false,
      messageFr: '',
    };
  }

  const requestBody = JSON.stringify({
    caption,
    extraText,
    photos: inspectablePhotos,
    videoDataUrl: inspectableVideoDataUrl || undefined,
    videoFrames,
  });

  const callModerationApi = async (forceRefreshToken: boolean) => {
    const idToken = await params.user.getIdToken(forceRefreshToken);
    return fetch('/api/moderate/story-phone', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: requestBody,
    });
  };

  let resp: Response;
  try {
    resp = await callModerationApi(false);
    if (resp.status === 401) {
      resp = await callModerationApi(true);
    } else if (resp.status === 502 || resp.status === 504) {
      await new Promise((r) => setTimeout(r, 600));
      resp = await callModerationApi(false);
    }
  } catch {
    await new Promise((r) => setTimeout(r, 600));
    try {
      resp = await callModerationApi(false);
    } catch {
      throw new Error(
        'Connexion instable lors de la vérification des fichiers. Vérifiez votre réseau et réessayez.'
      );
    }
  }

  const contentType = (resp.headers.get('content-type') || '').toLowerCase();
  const payload = contentType.includes('application/json')
    ? ((await resp.json().catch(() => ({}))) as {
        error?: string;
        hasPhoneNumber?: boolean;
        detectedInPhoto?: boolean;
        detectedInVideo?: boolean;
        detectedInText?: boolean;
        reasonFr?: string;
      })
    : {};

  if (!resp.ok || !contentType.includes('application/json')) {
    if (payload.error) {
      throw new Error(payload.error);
    }
    if (resp.status === 404 || resp.status === 405 || (resp.ok && !contentType.includes('application/json'))) {
      throw new Error(
        'Le service serveur de vérification des médias n’est pas encore activé sur cet hébergement (redéployez avec /api/moderate/story-phone et GEMINI_API_KEY).'
      );
    }
    if (resp.status === 429) {
      throw new Error(
        'La limite quotidienne d’analyse automatique des médias est temporairement atteinte. Réessayez plus tard.'
      );
    }
    if (resp.status === 413) {
      throw new Error(
        'Les fichiers sélectionnés sont trop volumineux pour la vérification. Choisissez une image ou vidéo plus légère.'
      );
    }
    if (resp.status === 504) {
      throw new Error(
        'Délai d’attente dépassé sur le réseau lors de l’analyse. Réessayez dans un instant.'
      );
    }
    throw new Error(
      'Impossible de vérifier les fichiers pour le moment. Veuillez réessayer.'
    );
  }

  const detectedInPhoto = Boolean(payload.detectedInPhoto);
  const detectedInVideo = Boolean(payload.detectedInVideo);
  const detectedInText = textPreCheck.hasPhoneNumber || Boolean(payload.detectedInText);
  const blocked =
    Boolean(payload.hasPhoneNumber) || detectedInPhoto || detectedInVideo || detectedInText;

  return {
    allowed: !blocked,
    detectedInPhoto,
    detectedInVideo,
    detectedInText,
    messageFr: blocked
      ? buildSenegalPhoneAlertMessage({
          detectedInPhoto,
          detectedInVideo,
          detectedInText,
          serverReason: payload.reasonFr,
        })
      : '',
  };
}
