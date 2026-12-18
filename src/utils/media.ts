const DEFAULT_MAX_DATA_URL_LENGTH = 185000;

function encodeCanvasUnderLimit(
  canvas: HTMLCanvasElement,
  maxBytes = DEFAULT_MAX_DATA_URL_LENGTH,
  initialQuality = 0.74
): string {
  const qualities = [initialQuality, 0.62, 0.5, 0.38, 0.28];
  let result = canvas.toDataURL('image/jpeg', qualities[0]);
  for (let i = 1; i < qualities.length && result.length > maxBytes; i++) {
    result = canvas.toDataURL('image/jpeg', qualities[i]);
  }
  return result;
}

export async function compressImageFile(
  file: File,
  maxDimension = 900,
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
  maxDimension = 900,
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
