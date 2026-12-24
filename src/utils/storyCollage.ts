import type { StoryBgStyle } from '../types';
import { encodeSourceUnderLimit } from './media';

export type StoryCollageLayout = 'auto' | 'grid' | 'split-h' | 'split-v' | 'hero-top';

export interface CollageCell {
  x: number;
  y: number;
  w: number;
  h: number;
}

const COLLAGE_BG_GRADIENTS: Record<StoryBgStyle, [string, string, string]> = {
  emerald: ['#06241B', '#0F4C3A', '#1E6B53'],
  gold: ['#78350F', '#B45309', '#D97706'],
  sunset: ['#581C87', '#9D174D', '#EA580C'],
  midnight: ['#0F172A', '#1E293B', '#0369A1'],
  crimson: ['#450A0A', '#8C3B2B', '#B91C1C'],
};

export const COLLAGE_LAYOUT_OPTIONS: { id: StoryCollageLayout; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'grid', label: 'Grille' },
  { id: 'hero-top', label: 'À la une' },
  { id: 'split-h', label: 'Empilé' },
  { id: 'split-v', label: 'Côte à côte' },
];

/**
 * Computes normalized (0..1) 9:16 photo cells for 1..10 images with Instagram-like padding & gutter.
 */
export function computeCollageCells(
  count: number,
  layout: StoryCollageLayout = 'auto'
): CollageCell[] {
  const n = Math.max(1, Math.min(10, count));
  const padX = 0.036;
  const padY = 0.032;
  const gapX = 0.02;
  const gapY = 0.014;
  const areaX = padX;
  const areaY = padY;
  const areaW = 1 - padX * 2;
  const areaH = 1 - padY * 2;

  if (n === 1) {
    return [{ x: areaX, y: areaY, w: areaW, h: areaH }];
  }

  const effectiveLayout: Exclude<StoryCollageLayout, 'auto'> =
    layout === 'auto'
      ? n === 2
        ? 'split-h'
        : n === 3
          ? 'hero-top'
          : 'grid'
      : layout;

  if (effectiveLayout === 'split-h') {
    const rows = n;
    const cellH = (areaH - gapY * (rows - 1)) / rows;
    return Array.from({ length: n }, (_, i) => ({
      x: areaX,
      y: areaY + i * (cellH + gapY),
      w: areaW,
      h: cellH,
    }));
  }

  if (effectiveLayout === 'split-v') {
    if (n <= 3) {
      const cols = n;
      const cellW = (areaW - gapX * (cols - 1)) / cols;
      return Array.from({ length: n }, (_, i) => ({
        x: areaX + i * (cellW + gapX),
        y: areaY,
        w: cellW,
        h: areaH,
      }));
    }
    const leftW = (areaW - gapX) * 0.52;
    const rightW = areaW - gapX - leftW;
    const rightCount = n - 1;
    const rightCellH = (areaH - gapY * (rightCount - 1)) / rightCount;
    return [
      { x: areaX, y: areaY, w: leftW, h: areaH },
      ...Array.from({ length: rightCount }, (_, i) => ({
        x: areaX + leftW + gapX,
        y: areaY + i * (rightCellH + gapY),
        w: rightW,
        h: rightCellH,
      })),
    ];
  }

  if (effectiveLayout === 'hero-top') {
    const heroRatio = n === 2 ? 0.62 : n === 3 ? 0.54 : 0.44;
    const heroH = (areaH - gapY) * heroRatio;
    const restH = areaH - gapY - heroH;
    const restCount = n - 1;
    const cells: CollageCell[] = [{ x: areaX, y: areaY, w: areaW, h: heroH }];
    if (restCount <= 3) {
      const cellW = (areaW - gapX * (restCount - 1)) / restCount;
      for (let i = 0; i < restCount; i += 1) {
        cells.push({
          x: areaX + i * (cellW + gapX),
          y: areaY + heroH + gapY,
          w: cellW,
          h: restH,
        });
      }
    } else {
      const subCols = restCount <= 4 ? 2 : 3;
      const subRows = Math.ceil(restCount / subCols);
      const subRowH = (restH - gapY * (subRows - 1)) / subRows;
      for (let r = 0; r < subRows; r += 1) {
        const startIdx = r * subCols;
        const rowItems = Math.min(subCols, restCount - startIdx);
        const subColW = (areaW - gapX * (rowItems - 1)) / rowItems;
        for (let c = 0; c < rowItems; c += 1) {
          cells.push({
            x: areaX + c * (subColW + gapX),
            y: areaY + heroH + gapY + r * (subRowH + gapY),
            w: subColW,
            h: subRowH,
          });
        }
      }
    }
    return cells;
  }

  // 'grid': balanced 2-column or 3-column rows where partial trailing row spans full width
  const cols = n <= 6 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  const rowH = (areaH - gapY * (rows - 1)) / rows;
  const cells: CollageCell[] = [];
  for (let r = 0; r < rows; r += 1) {
    const startIdx = r * cols;
    const rowCount = Math.min(cols, n - startIdx);
    const cellW = (areaW - gapX * (rowCount - 1)) / rowCount;
    for (let c = 0; c < rowCount; c += 1) {
      cells.push({
        x: areaX + c * (cellW + gapX),
        y: areaY + r * (rowH + gapY),
        w: cellW,
        h: rowH,
      });
    }
  }
  return cells;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Impossible de charger une photo pour le collage.'));
    img.src = src;
  });
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Compiles 2..10 selected story photos into a single 9:16 JPEG Data URL strictly under maxBytes.
 */
export async function compileStoryCollageDataUrl(
  imageSources: string[],
  options: {
    bgStyle: StoryBgStyle;
    layout: StoryCollageLayout;
    maxBytes?: number;
  }
): Promise<string> {
  const sources = imageSources.slice(0, 10).filter(Boolean);
  if (sources.length === 0) {
    throw new Error('Aucune photo à assembler.');
  }
  if (sources.length === 1) {
    return sources[0];
  }

  const width = 720;
  const height = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Rendu collage indisponible sur ce navigateur.');
  }

  // Paint matching theme gradient backdrop
  const [c1, c2, c3] = COLLAGE_BG_GRADIENTS[options.bgStyle] ?? COLLAGE_BG_GRADIENTS.emerald;
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, c1);
  bgGrad.addColorStop(0.5, c2);
  bgGrad.addColorStop(1, c3);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  const loadedImages = await Promise.all(sources.map(loadImageElement));
  const cells = computeCollageCells(loadedImages.length, options.layout);
  const cornerRadius = loadedImages.length >= 7 ? 14 : 20;

  loadedImages.forEach((img, idx) => {
    const cell = cells[idx];
    if (!cell) return;
    const dx = Math.round(cell.x * width);
    const dy = Math.round(cell.y * height);
    const dw = Math.round(cell.w * width);
    const dh = Math.round(cell.h * height);

    ctx.save();
    traceRoundedRect(ctx, dx, dy, dw, dh, cornerRadius);
    ctx.clip();

    // Object-cover math inside tile
    const imgW = Math.max(1, img.naturalWidth || img.width);
    const imgH = Math.max(1, img.naturalHeight || img.height);
    const imgRatio = imgW / imgH;
    const cellRatio = dw / dh;

    let sx = 0;
    let sy = 0;
    let sw = imgW;
    let sh = imgH;

    if (imgRatio > cellRatio) {
      sw = imgH * cellRatio;
      sx = (imgW - sw) / 2;
    } else {
      sh = imgW / cellRatio;
      sy = (imgH - sh) / 2;
    }

    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
    ctx.restore();

    // Crisp subtle glass border on tile
    ctx.save();
    traceRoundedRect(ctx, dx + 0.5, dy + 0.5, dw - 1, dh - 1, cornerRadius);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  });

  return encodeSourceUnderLimit(
    canvas,
    width,
    height,
    1280,
    options.maxBytes ?? 212000
  );
}
