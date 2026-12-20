import { COORDINATOR_WHATSAPP_DISPLAY } from '../types';

export interface GeneratedPoster {
  file: File;
  dataUrl: string;
}

function loadLocalImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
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

export async function generateSocialSharePoster(
  availableCount: number,
  shareUrl: string
): Promise<GeneratedPoster | null> {
  if (typeof document === 'undefined') return null;

  const size = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Deep emerald background gradient
  const bg = ctx.createLinearGradient(0, 0, size, size);
  bg.addColorStop(0, '#062118');
  bg.addColorStop(0.55, '#0F4C3A');
  bg.addColorStop(1, '#082B20');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Subtle decorative gold glow circles
  const glow1 = ctx.createRadialGradient(880, 180, 40, 880, 180, 420);
  glow1.addColorStop(0, 'rgba(253, 230, 138, 0.16)');
  glow1.addColorStop(1, 'rgba(253, 230, 138, 0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, size, size);

  const glow2 = ctx.createRadialGradient(180, 920, 40, 180, 920, 380);
  glow2.addColorStop(0, 'rgba(21, 128, 61, 0.28)');
  glow2.addColorStop(1, 'rgba(21, 128, 61, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, size, size);

  // Elegant gold border frame
  drawRoundedRect(ctx, 44, 44, size - 88, size - 88, 42);
  ctx.strokeStyle = 'rgba(253, 230, 138, 0.42)';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Logo circle
  const logo = await loadLocalImage('/logo-labyrinthe-kolda.png');
  const cx = size / 2;
  const logoY = 230;
  const logoR = 112;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, logoY, logoR + 10, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(253, 230, 138, 0.28)';
  ctx.fill();
  ctx.closePath();

  ctx.beginPath();
  ctx.arc(cx, logoY, logoR, 0, Math.PI * 2);
  ctx.fillStyle = '#F4EED6';
  ctx.fill();
  ctx.clip();
  if (logo) {
    ctx.drawImage(logo, cx - logoR, logoY - logoR, logoR * 2, logoR * 2);
  }
  ctx.restore();

  // Brand headline
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FDE68A';
  ctx.font = '600 28px system-ui, -apple-system, sans-serif';
  ctx.fillText('KOLDA · SÉNÉGAL', cx, 405);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 68px Georgia, serif';
  ctx.fillText('Le Labyrinthe Kolda', cx, 490);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.font = '500 34px system-ui, -apple-system, sans-serif';
  ctx.fillText('Chambres, studios & maisons vérifiées à louer', cx, 558);

  // Highlighted count pill
  const countLabel = `${availableCount} logement${availableCount > 1 ? 's' : ''} disponible${availableCount > 1 ? 's' : ''}`;
  drawRoundedRect(ctx, cx - 260, 608, 520, 82, 41);
  ctx.fillStyle = 'rgba(253, 230, 138, 0.16)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(253, 230, 138, 0.6)';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = '#FDE68A';
  ctx.font = '700 36px system-ui, -apple-system, sans-serif';
  ctx.fillText(countLabel, cx, 662);

  // Contact box
  drawRoundedRect(ctx, 130, 742, size - 260, 180, 28);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.font = '500 26px system-ui, -apple-system, sans-serif';
  ctx.fillText('Visites rapides & liaison officielle WhatsApp', cx, 804);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 54px system-ui, -apple-system, monospace';
  ctx.fillText(`+221 ${COORDINATOR_WHATSAPP_DISPLAY}`, cx, 876);

  // Footer URL
  const displayHost = shareUrl.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  ctx.fillStyle = '#FDE68A';
  ctx.font = '600 30px system-ui, -apple-system, sans-serif';
  ctx.fillText(displayHost, cx, 986);

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) return null;

  const file = new File([blob], 'le-labyrinthe-kolda.png', { type: 'image/png' });
  return { file, dataUrl };
}

export function triggerPosterDownload(dataUrl: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = 'affiche-le-labyrinthe-kolda.png';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
