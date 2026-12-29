export const MAX_ROOM_PHOTOS = 10;

// Keep each compressed photo <= 82KB base64 so 10 photos stay safely under Firestore's 1MB doc limit
const DEFAULT_MAX_DATA_URL_LENGTH = 82000;

export interface PhotoStroke {
  color: string;
  /** Stroke thickness as a fraction of min(fullW, fullH), e.g. 0.012 */
  sizeFrac: number;
  /** Normalized 0..1 coordinates on the oriented canvas */
  points: { x: number; y: number }[];
}

export interface PhotoTextOverlay {
  id: string;
  text: string;
  color: string;
  withBackdrop: boolean;
  /** Normalized 0..1 coordinates on the oriented canvas */
  x: number;
  y: number;
}

export interface PhotoEditParams {
  /** Normalized crop rectangle (0..1) in the rotated/flipped image coordinate space */
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
  /** Clockwise rotation in degrees: 0 | 90 | 180 | 270 */
  rotationDeg: 0 | 90 | 180 | 270;
  flipX: boolean;
  /** Percentage values: 100 = normal */
  brightness: number;
  contrast: number;
  saturate: number;
  strokes?: PhotoStroke[];
  textOverlays?: PhotoTextOverlay[];
}

export function encodeSourceUnderLimit(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxDimension: number,
  maxBytes = DEFAULT_MAX_DATA_URL_LENGTH
): string {
  const safeW = Math.max(1, srcWidth);
  const safeH = Math.max(1, srcHeight);
  const baseScale = Math.min(1, maxDimension / Math.max(safeW, safeH));
  const scaleFactors = [1, 0.82, 0.68, 0.54, 0.42, 0.32, 0.24];
  const qualities = [0.76, 0.64, 0.52, 0.4, 0.3, 0.22];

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

  // Final safety clamp for ultra-complex images
  let safetyW = canvas.width;
  let safetyH = canvas.height;
  for (let pass = 0; pass < 4 && result.length > maxBytes; pass += 1) {
    safetyW = Math.max(32, Math.round(safetyW * 0.72));
    safetyH = Math.max(32, Math.round(safetyH * 0.72));
    canvas.width = safetyW;
    canvas.height = safetyH;
    ctx.clearRect(0, 0, safetyW, safetyH);
    ctx.drawImage(source, 0, 0, safetyW, safetyH);
    result = canvas.toDataURL('image/jpeg', 0.2);
  }
  return result;
}

/**
 * Fallback pixel adjustment when ctx.filter is unsupported (older WebKit/Safari).
 */
function applyPixelAdjustments(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  brightness: number,
  contrast: number,
  saturate: number
): void {
  if (brightness === 100 && contrast === 100 && saturate === 100) return;
  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;
  const bFactor = brightness / 100;
  const cFactor = contrast / 100;
  const sFactor = saturate / 100;

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] * bFactor;
    let g = d[i + 1] * bFactor;
    let b = d[i + 2] * bFactor;

    r = (r - 128) * cFactor + 128;
    g = (g - 128) * cFactor + 128;
    b = (b - 128) * cFactor + 128;

    if (sFactor !== 1) {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = lum + (r - lum) * sFactor;
      g = lum + (g - lum) * sFactor;
      b = lum + (b - lum) * sFactor;
    }

    d[i] = Math.max(0, Math.min(255, r));
    d[i + 1] = Math.max(0, Math.min(255, g));
    d[i + 2] = Math.max(0, Math.min(255, b));
  }
  ctx.putImageData(imgData, 0, 0);
}

export function drawStrokesAndTextOnContext(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  strokes: PhotoStroke[] = [],
  textOverlays: PhotoTextOverlay[] = []
): void {
  const minSide = Math.max(1, Math.min(width, height));

  // 1. Freehand strokes
  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    ctx.save();
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = Math.max(2, stroke.sizeFrac * minSide);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (stroke.points.length === 1) {
      const pt = stroke.points[0];
      ctx.beginPath();
      ctx.arc(pt.x * width, pt.y * height, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x * width, stroke.points[0].y * height);
      for (let i = 1; i < stroke.points.length; i += 1) {
        ctx.lineTo(stroke.points[i].x * width, stroke.points[i].y * height);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // 2. Text overlays
  const fontSize = Math.max(14, Math.round(minSide * 0.055));
  for (const item of textOverlays) {
    const trimmed = item.text.trim();
    if (!trimmed) continue;
    ctx.save();
    ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const cx = item.x * width;
    const cy = item.y * height;
    const metrics = ctx.measureText(trimmed);
    const padX = fontSize * 0.55;
    const padY = fontSize * 0.35;
    const boxW = Math.min(width * 0.92, metrics.width + padX * 2);
    const boxH = fontSize + padY * 2;

    if (item.withBackdrop) {
      const rx = cx - boxW / 2;
      const ry = cy - boxH / 2;
      const radius = Math.min(12, boxH * 0.35);
      ctx.fillStyle = 'rgba(6, 24, 18, 0.78)';
      ctx.beginPath();
      ctx.moveTo(rx + radius, ry);
      ctx.lineTo(rx + boxW - radius, ry);
      ctx.quadraticCurveTo(rx + boxW, ry, rx + boxW, ry + radius);
      ctx.lineTo(rx + boxW, ry + boxH - radius);
      ctx.quadraticCurveTo(rx + boxW, ry + boxH, rx + boxW - radius, ry + boxH);
      ctx.lineTo(rx + radius, ry + boxH);
      ctx.quadraticCurveTo(rx, ry + boxH, rx, ry + boxH - radius);
      ctx.lineTo(rx, ry + radius);
      ctx.quadraticCurveTo(rx, ry, rx + radius, ry);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = Math.max(3, fontSize * 0.2);
      ctx.shadowOffsetY = 1;
    }

    ctx.fillStyle = item.color;
    ctx.fillText(trimmed, cx, cy, width * 0.9);
    ctx.restore();
  }
}

/**
 * Renders the rotated, flipped, adjusted, drawn/annotated, and cropped image
 * into a compressed JPEG Data URL strictly under maxBytes.
 */
export function renderEditedPhotoDataUrl(
  img: HTMLImageElement,
  params: PhotoEditParams,
  maxDimension = 760,
  maxBytes = DEFAULT_MAX_DATA_URL_LENGTH
): string {
  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);
  const rotated90 = params.rotationDeg === 90 || params.rotationDeg === 270;
  const fullW = rotated90 ? natH : natW;
  const fullH = rotated90 ? natW : natH;

  // 1. Render full rotated + flipped + adjusted image onto an intermediate canvas
  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = fullW;
  fullCanvas.height = fullH;
  const fullCtx = fullCanvas.getContext('2d');
  if (!fullCtx) {
    throw new Error('Traitement image indisponible sur ce navigateur.');
  }

  const supportsFilter = typeof fullCtx.filter === 'string';
  if (supportsFilter) {
    fullCtx.filter = `brightness(${params.brightness}%) contrast(${params.contrast}%) saturate(${params.saturate}%)`;
  }

  fullCtx.save();
  fullCtx.translate(fullW / 2, fullH / 2);
  fullCtx.rotate((params.rotationDeg * Math.PI) / 180);
  if (params.flipX) {
    fullCtx.scale(-1, 1);
  }
  fullCtx.drawImage(img, -natW / 2, -natH / 2, natW, natH);
  fullCtx.restore();

  fullCtx.filter = 'none';
  if (!supportsFilter) {
    applyPixelAdjustments(
      fullCtx,
      fullW,
      fullH,
      params.brightness,
      params.contrast,
      params.saturate
    );
  }

  // 2. Burn drawings and text overlays before slicing crop
  drawStrokesAndTextOnContext(
    fullCtx,
    fullW,
    fullH,
    params.strokes,
    params.textOverlays
  );

  // 3. Slice the cropped region
  const sx = Math.max(0, Math.min(fullW - 1, Math.round(params.cropX * fullW)));
  const sy = Math.max(0, Math.min(fullH - 1, Math.round(params.cropY * fullH)));
  const sw = Math.max(1, Math.min(fullW - sx, Math.round(params.cropW * fullW)));
  const sh = Math.max(1, Math.min(fullH - sy, Math.round(params.cropH * fullH)));

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = sw;
  cropCanvas.height = sh;
  const cropCtx = cropCanvas.getContext('2d');
  if (!cropCtx) {
    throw new Error('Traitement image indisponible sur ce navigateur.');
  }
  cropCtx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  return encodeSourceUnderLimit(cropCanvas, sw, sh, maxDimension, maxBytes);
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
