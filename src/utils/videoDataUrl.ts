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
    const fullMimeMatch = header.match(
      /^data:(video\/[a-z0-9.+-]+(?:;\s*[a-z0-9._-]+=[a-z0-9.,_-]+)*);base64$/i
    );
    const baseMimeMatch = header.match(/^data:(video\/[a-z0-9.+-]+)/i);
    const mime = (fullMimeMatch?.[1] || baseMimeMatch?.[1] || 'video/webm').toLowerCase();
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

export function getVideoMimeSubtype(url: string | undefined | null): string {
  if (typeof url !== 'string') return '';
  const m = url.match(/^data:video\/([a-z0-9.+-]+)/i);
  return m ? m[1].toLowerCase() : '';
}

export interface VideoPlayabilityProbe {
  ok: boolean;
  errorCode: number;
  errorMessage: string;
  width: number;
  height: number;
  duration: number;
}

/**
 * Verifies that a video URL (typically a `blob:` URL) can actually be decoded
 * into real visual frames (`videoWidth > 0 && videoHeight > 0`) by the browser.
 */
export function probeVideoPlayable(
  src: string,
  timeoutMs = 3500
): Promise<VideoPlayabilityProbe> {
  if (!src || typeof document === 'undefined') {
    return Promise.resolve({
      ok: false,
      errorCode: 4,
      errorMessage: 'Source vidéo vide.',
      width: 0,
      height: 0,
      duration: 0,
    });
  }

  return new Promise((resolve) => {
    const vid = document.createElement('video');
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = 'auto';
    vid.style.position = 'fixed';
    vid.style.left = '0';
    vid.style.top = '0';
    vid.style.width = '2px';
    vid.style.height = '2px';
    vid.style.opacity = '0.001';
    vid.style.pointerEvents = 'none';
    vid.style.zIndex = '-1';

    let settled = false;
    let timer = 0;

    const cleanup = () => {
      window.clearTimeout(timer);
      vid.onloadeddata = null;
      vid.oncanplay = null;
      vid.onerror = null;
      vid.pause();
      vid.removeAttribute('src');
      try {
        vid.load();
      } catch {
        // ignore
      }
      if (vid.parentNode) {
        vid.parentNode.removeChild(vid);
      }
    };

    const finish = (result: VideoPlayabilityProbe) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const handleReady = () => {
      const w = vid.videoWidth || 0;
      const h = vid.videoHeight || 0;
      const d = Number.isFinite(vid.duration) ? vid.duration : 0;
      if (w > 0 && h > 0) {
        finish({ ok: true, errorCode: 0, errorMessage: '', width: w, height: h, duration: d });
      }
    };

    vid.onloadeddata = handleReady;
    vid.oncanplay = handleReady;
    vid.onerror = () => {
      const err = vid.error;
      finish({
        ok: false,
        errorCode: err?.code ?? 4,
        errorMessage: err?.message || 'Format vidéo non lisible.',
        width: 0,
        height: 0,
        duration: 0,
      });
    };

    timer = window.setTimeout(() => {
      const w = vid.videoWidth || 0;
      const h = vid.videoHeight || 0;
      const d = Number.isFinite(vid.duration) ? vid.duration : 0;
      if (w > 0 && h > 0 && !vid.error) {
        finish({ ok: true, errorCode: 0, errorMessage: '', width: w, height: h, duration: d });
      } else {
        finish({
          ok: false,
          errorCode: vid.error?.code ?? 0,
          errorMessage: 'Délai de décodage vidéo dépassé.',
          width: w,
          height: h,
          duration: d,
        });
      }
    }, timeoutMs);

    document.body.appendChild(vid);
    vid.src = src;
    try {
      vid.load();
    } catch {
      // ignore
    }
  });
}

export async function probeVideoDataUrlPlayable(
  dataUrl: string,
  timeoutMs = 3500
): Promise<VideoPlayabilityProbe> {
  const blobUrl = createBlobUrlFromDataUrl(dataUrl);
  if (!blobUrl) {
    return probeVideoPlayable(dataUrl, timeoutMs);
  }
  try {
    return await probeVideoPlayable(blobUrl, timeoutMs);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}
