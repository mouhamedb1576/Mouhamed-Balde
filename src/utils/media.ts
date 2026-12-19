export const MAX_ROOM_PHOTOS = 10;

// Keep each compressed photo <= 82KB base64 so 10 photos stay safely under Firestore's 1MB doc limit
const DEFAULT_MAX_DATA_URL_LENGTH = 82000;

function encodeSourceUnderLimit(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxDimension: number,
  maxBytes = DEFAULT_MAX_DATA_URL_LENGTH
): string {
  const safeW = Math.max(1, srcWidth);
  const safeH = Math.max(1, srcHeight);
  const baseScale = Math.min(1, maxDimension / Math.max(safeW, safeH));
  const scaleFactors = [1, 0.82, 0.68, 0.54, 0.42];
  const qualities = [0.72, 0.6, 0.48, 0.36, 0.28, 0.22];

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Traitement image indisponible sur ce navigateur.');
  }

  let result = '';
  for (const factor of scaleFactors) {
    const scale = baseScale * factor;
    canvas.width = Math.max(1, Math.round(safeW * scale));
    canvas.height = Math.max(1, Math.round(safeH * scale));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

    for (const q of qualities) {
      result = canvas.toDataURL('image/jpeg', q);
      if (result.length <= maxBytes) {
        return result;
      }
    }
  }
  return result;
}

export async function compressImageFile(
  file: File,
  maxDimension = 760,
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

    return encodeSourceUnderLimit(img, img.width, img.height, maxDimension, maxBytes);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function captureVideoFrame(
  video: HTMLVideoElement,
  maxDimension = 760,
  maxBytes = DEFAULT_MAX_DATA_URL_LENGTH
): string {
  const vw = video.videoWidth || 800;
  const vh = video.videoHeight || 600;
  return encodeSourceUnderLimit(video, vw, vh, maxDimension, maxBytes);
}

export function triggerPhotoDownload(dataUrl: string, filename = 'photo-logement-kolda.jpg'): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
