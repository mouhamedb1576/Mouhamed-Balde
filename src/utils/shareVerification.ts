import type { MouseEvent } from 'react';
import type { RoomShareChannel } from '../types';

const MIN_EXTERNAL_SHARE_AWAY_MS = 1800;
const EXTERNAL_SHARE_WATCH_TIMEOUT_MS = 180000;

/**
 * Tracks when a user genuinely leaves the current tab/app (e.g. for WhatsApp)
 * and returns after at least MIN_EXTERNAL_SHARE_AWAY_MS, avoiding counting
 * clicks that were immediately cancelled or blocked.
 */
export function watchExternalShareCompletion(onConfirmed: () => void): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  let leftPageAt: number | null = null;
  let completed = false;
  const startedAt = Date.now();

  const cleanup = () => {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('blur', handleBlur);
    window.removeEventListener('focus', handleFocus);
    window.clearTimeout(expireTimer);
  };

  const confirmIfValidReturn = () => {
    if (completed || leftPageAt === null) return;
    const awayDuration = Date.now() - leftPageAt;
    if (awayDuration >= MIN_EXTERNAL_SHARE_AWAY_MS) {
      completed = true;
      cleanup();
      onConfirmed();
    } else {
      leftPageAt = null;
    }
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      if (leftPageAt === null) {
        leftPageAt = Date.now();
      }
    } else if (document.visibilityState === 'visible') {
      confirmIfValidReturn();
    }
  };

  const handleBlur = () => {
    // Only record blur within the first 5s after click (browser opening WhatsApp/new tab)
    if (leftPageAt === null && Date.now() - startedAt < 5000) {
      leftPageAt = Date.now();
    }
  };

  const handleFocus = () => {
    if (document.visibilityState === 'visible') {
      confirmIfValidReturn();
    }
  };

  const expireTimer = window.setTimeout(cleanup, EXTERNAL_SHARE_WATCH_TIMEOUT_MS);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('blur', handleBlur);
  window.addEventListener('focus', handleFocus);
}

/**
 * Handles clicking a Share anchor:
 * - Uses navigator.share() when available and ONLY invokes onConfirmed('native')
 *   if the share promise resolves (rejects/AbortError = cancelled, 0 increment).
 * - Otherwise lets the native <a href="https://wa.me/..."> navigation run and
 *   ONLY invokes onConfirmed('whatsapp') after verified app-switch & return.
 */
export async function handleVerifiedAnchorShare(
  e: MouseEvent<HTMLAnchorElement>,
  payload: {
    title: string;
    text: string;
    url: string;
  },
  onConfirmed: (channel: RoomShareChannel) => void
): Promise<void> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    e.preventDefault();
    try {
      await navigator.share({
        title: payload.title,
        text: payload.text,
        url: payload.url,
      });
      onConfirmed('native');
    } catch {
      // User cancelled native share sheet or share failed -> do NOT increment share counter
    }
    return;
  }

  // Fallback to external wa.me link on browsers without Web Share API:
  // only count after the user genuinely leaves to WhatsApp and returns.
  watchExternalShareCompletion(() => onConfirmed('whatsapp'));
}
