export const MAX_ROOM_PHOTOS = 5;
export const MAX_ROOM_VIDEO_DURATION_SEC = 300; // 5 minutes
export const MAX_ROOM_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB upload cap

// Keep each compressed photo <= 150KB base64 so 5 photos stay safely under Firestore's 1MB doc limit
const DEFAULT_MAX_DATA_URL_LENGTH = 150000;

function encodeCanvasUnderLimit(
  canvas: HTMLCanvasElement,
  maxBytes = DEFAULT_MAX_DATA_URL_LENGTH,
  initialQuality = 0.72
): string {
  const qualities = [initialQuality, 0.6, 0.48, 0.36, 0.26];
  let result = canvas.toDataURL('image/jpeg', qualities[0]);
  for (let i = 1; i < qualities.length && result.length > maxBytes; i++) {
    result = canvas.toDataURL('image/jpeg', qualities[i]);
  }
  return result;
}

export async function compressImageFile(
  file: File,
  maxDimension = 820,
  maxBytes = DEFAULT_MAX_DATA_URL_LENGTH
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Impossible de lire l'image sélectionnée."));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Traitement image indisponible sur ce navigateur.');
    }
    ctx.drawImage(img, 0, 0, width, height);
    return encodeCanvasUnderLimit(canvas, maxBytes);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function captureVideoFrame(
  video: HTMLVideoElement,
  maxDimension = 820,
  maxBytes = DEFAULT_MAX_DATA_URL_LENGTH
): string {
  const vw = video.videoWidth || 800;
  const vh = video.videoHeight || 600;
  const scale = Math.min(1, maxDimension / Math.max(vw, vh));
  const width = Math.max(1, Math.round(vw * scale));
  const height = Math.max(1, Math.round(vh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Capture photo impossible sur ce navigateur.');
  }
  ctx.drawImage(video, 0, 0, width, height);
  return encodeCanvasUnderLimit(canvas, maxBytes);
}

export function triggerPhotoDownload(dataUrl: string, filename = 'photo-logement-kolda.jpg'): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function triggerVideoDownload(blobOrUrl: Blob | string, filename = 'video-logement-kolda.mp4'): void {
  const isBlob = typeof blobOrUrl !== 'string';
  const href = isBlob ? URL.createObjectURL(blobOrUrl) : blobOrUrl;
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (isBlob) {
    setTimeout(() => URL.revokeObjectURL(href), 2000);
  }
}

export function formatVideoDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '00:00';
  const total = Math.max(0, Math.round(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function pickSupportedVideoMimeType(): { mimeType: string; ext: string } | null {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) {
    return null;
  }
  const candidates: Array<{ mimeType: string; ext: string }> = [
    { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate.mimeType)) {
      return candidate;
    }
  }
  return null;
}

export async function probeVideoFileDuration(file: Blob): Promise<number> {
  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<number>((resolve, reject) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;

      const timer = window.setTimeout(() => {
        reject(new Error('Impossible de vérifier la durée de la vidéo.'));
      }, 8000);

      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        if (Number.isFinite(video.duration) && video.duration > 0) {
          resolve(video.duration);
        } else {
          // Some WebM recordings report Infinity until seeked
          resolve(0);
        }
      };

      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Format vidéo non reconnu par ce navigateur.'));
      };

      video.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function isValidVideoHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > 500) return false;
  if (/\s/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export type ParsedRoomVideo =
  | { kind: 'none' }
  | { kind: 'direct'; src: string }
  | { kind: 'youtube'; embedUrl: string; watchUrl: string }
  | { kind: 'gdrive'; embedUrl: string; watchUrl: string }
  | { kind: 'external'; watchUrl: string; label: string };

export function parseRoomVideo(rawUrl?: string): ParsedRoomVideo {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed || !isValidVideoHttpsUrl(trimmed)) {
    return { kind: 'none' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { kind: 'none' };
  }

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname;

  // Firebase Storage or direct video files
  const isStorageHost =
    host === 'firebasestorage.googleapis.com' ||
    host.endsWith('.firebasestorage.app');
  if (isStorageHost || /\.(mp4|webm|mov|m4v|ogg)$/i.test(path)) {
    return { kind: 'direct', src: trimmed };
  }

  // YouTube / Shorts / youtu.be
  let ytId = '';
  if (host === 'youtu.be') {
    ytId = path.replace(/^\/+/, '').split('/')[0] || '';
  } else if (host.endsWith('youtube.com')) {
    if (path === '/watch') {
      ytId = parsed.searchParams.get('v') || '';
    } else if (path.startsWith('/shorts/')) {
      ytId = path.slice('/shorts/'.length).split('/')[0] || '';
    } else if (path.startsWith('/embed/')) {
      ytId = path.slice('/embed/'.length).split('/')[0] || '';
    }
  }
  if (/^[a-zA-Z0-9_-]{11}$/.test(ytId)) {
    return {
      kind: 'youtube',
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}`,
      watchUrl: `https://www.youtube.com/watch?v=${ytId}`,
    };
  }

  // Google Drive shared video
  if (host === 'drive.google.com') {
    const fileMatch = path.match(/\/file\/d\/([a-zA-Z0-9_-]{10,80})/);
    const driveId = fileMatch?.[1] || parsed.searchParams.get('id') || '';
    if (/^[a-zA-Z0-9_-]{10,80}$/.test(driveId)) {
      return {
        kind: 'gdrive',
        embedUrl: `https://drive.google.com/file/d/${driveId}/preview`,
        watchUrl: trimmed,
      };
    }
  }

  if (host.includes('tiktok.com')) {
    return { kind: 'external', watchUrl: trimmed, label: 'Voir la vidéo sur TikTok' };
  }
  if (host.includes('instagram.com')) {
    return { kind: 'external', watchUrl: trimmed, label: 'Voir la vidéo sur Instagram' };
  }
  if (host.includes('facebook.com') || host.includes('fb.watch')) {
    return { kind: 'external', watchUrl: trimmed, label: 'Voir la vidéo sur Facebook' };
  }

  return { kind: 'external', watchUrl: trimmed, label: 'Ouvrir la vidéo du logement' };
}
