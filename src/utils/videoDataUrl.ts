/**
 * Decodes a `data:video/...;base64,...` URL into a lightweight `blob:` URL
 * so Android Chrome / WebView and desktop browsers render and seek videos reliably.
 * Returns an empty string if the input is not a valid base64 video data URL.
 */
export function createBlobUrlFromDataUrl(dataUrl: string): string {
  if (!dataUrl || !dataUrl.startsWith('data:')) return '';
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return '';
    const header = dataUrl.slice(0, commaIdx).trim();
    if (!/;base64$/i.test(header)) return '';
    const b64 = dataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
    if (b64.length < 100) return '';
    const mimeMatch = header.match(/^data:(video\/[a-z0-9.+-]+)/i);
    const mime = mimeMatch ? mimeMatch[1].toLowerCase() : 'video/webm';
    const binary = window.atob(b64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  } catch {
    return '';
  }
}

export function isDataVideoUrl(url: string | undefined | null): boolean {
  return typeof url === 'string' && /^data:video\//i.test(url.trim());
}
