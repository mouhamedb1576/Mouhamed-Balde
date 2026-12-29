export interface ChatStickerItem {
  id: string;
  emoji: string;
  label: string;
  accentClass: string;
}

export const CHAT_STICKERS: ChatStickerItem[] = [
  { id: 'bonjour', emoji: '👋', label: 'Salut !', accentClass: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]' },
  { id: 'interesse', emoji: '🏠', label: 'Intéressé(e)', accentClass: 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]' },
  { id: 'dispo', emoji: '❓', label: 'Disponible ?', accentClass: 'bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]' },
  { id: 'visite', emoji: '📅', label: 'Visite aujourd’hui', accentClass: 'bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]' },
  { id: 'prix', emoji: '💰', label: 'Prix exact ?', accentClass: 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]' },
  { id: 'lieu', emoji: '📍', label: 'Localisation ?', accentClass: 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]' },
  { id: 'top', emoji: '🔥', label: 'C’est top !', accentClass: 'bg-[#FFF7ED] text-[#9A3412] border-[#FED7AA]' },
  { id: 'ok', emoji: '👍', label: 'D’accord !', accentClass: 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]' },
  { id: 'merci', emoji: '🙏', label: 'Merci beaucoup', accentClass: 'bg-[#FAF5FF] text-[#6B21A8] border-[#E9D5FF]' },
  { id: 'appel', emoji: '📞', label: 'Appelle-moi', accentClass: 'bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]' },
  { id: 'propre', emoji: '✨', label: 'Très propre', accentClass: 'bg-[#FEFCE8] text-[#854D0E] border-[#FEF08A]' },
  { id: 'a_bientot', emoji: '🤝', label: 'À bientôt', accentClass: 'bg-[#F0FDFA] text-[#115E59] border-[#99F6E4]' },
];

export const MAX_VOICE_SECONDS = 45;
export const MAX_CAMERA_VIDEO_SECONDS = 15;
export const MAX_CAMERA_VIDEO_BYTES = 490 * 1024;
export const MAX_CHAT_RAW_FILE_BYTES = 520 * 1024;
export const MAX_CHAT_MEDIA_DATA_URL_LENGTH = 740000;

export function getStickerById(id?: string): ChatStickerItem | undefined {
  if (!id) return undefined;
  return CHAT_STICKERS.find((s) => s.id === id);
}

export function formatDurationSec(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

export function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // Skip unsupported probe
    }
  }
  return '';
}

export function dataUrlToBlobUrl(dataUrl: string): { url: string; mime: string } | null {
  if (!dataUrl || !dataUrl.startsWith('data:')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(5, commaIdx);
  const b64 = dataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
  if (!b64) return null;
  const rawMime = header.split(';')[0].trim().toLowerCase() || 'audio/webm';
  const isBase64 = header.includes(';base64');
  if (!isBase64) return null;
  try {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: rawMime });
    return { url: URL.createObjectURL(blob), mime: rawMime };
  } catch {
    return null;
  }
}

export function pickSupportedVideoMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // Skip unsupported probe
    }
  }
  return '';
}

function normalizeMimeForStorage(rawMime: string, fallbackMime: string): string {
  const base = (rawMime || fallbackMime || '').split(';')[0].trim().toLowerCase();
  if (base === 'audio/mp4' || base === 'audio/x-m4a' || base === 'audio/aac') return 'audio/mp4';
  if (base === 'audio/ogg') return 'audio/ogg';
  if (base === 'audio/mpeg' || base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/wav') return 'audio/wav';
  if (base === 'audio/webm') return 'audio/webm';
  if (base === 'video/mp4' || base === 'video/m4v' || base === 'video/x-m4v') return 'video/mp4';
  if (base === 'video/webm') return 'video/webm';
  if (base === 'video/quicktime') return 'video/quicktime';
  if (base === 'video/3gpp') return 'video/3gpp';
  if (base === 'image/jpg') return 'image/jpeg';
  return base || fallbackMime.split(';')[0].trim().toLowerCase();
}

export function blobToNormalizedDataUrl(blob: Blob, fallbackMime: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = raw.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Impossible de lire le fichier.'));
        return;
      }
      const b64 = raw.slice(commaIdx + 1);
      const mime = normalizeMimeForStorage(blob.type, fallbackMime);
      resolve(`data:${mime};base64,${b64}`);
    };
    reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
    reader.readAsDataURL(blob);
  });
}

const ALLOWED_DOCUMENT_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
]);

const EXTENSION_MIME_MAP: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  '3gp': 'video/3gpp',
};

export function resolveSafeFileMime(file: File, kind: 'document' | 'video'): string | null {
  const raw = (file.type || '').split(';')[0].trim().toLowerCase();
  const ext = file.name.includes('.') ? file.name.split('.').pop()?.toLowerCase() || '' : '';
  const candidate = raw || EXTENSION_MIME_MAP[ext] || '';

  if (kind === 'document') {
    return ALLOWED_DOCUMENT_MIMES.has(candidate) ? candidate : null;
  }
  if (candidate === 'video/m4v' || candidate === 'video/x-m4v') {
    return 'video/mp4';
  }
  if (candidate === 'video/mp4' || candidate === 'video/webm' || candidate === 'video/quicktime' || candidate === 'video/3gpp') {
    return candidate;
  }
  return null;
}

export function triggerChatMediaDownload(dataUrl: string, filename: string): void {
  const safeName = (filename || 'fichier-labyrinthe').replace(/[^\w.\-() ]+/g, '_').slice(0, 100);
  const converted = dataUrl.startsWith('data:') ? dataUrlToBlobUrl(dataUrl) : null;
  const href = converted ? converted.url : dataUrl;
  const a = document.createElement('a');
  a.href = href;
  a.download = safeName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (converted) {
    window.setTimeout(() => {
      URL.revokeObjectURL(converted.url);
    }, 10000);
  }
}
