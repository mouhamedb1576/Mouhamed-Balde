// Original synthesized Web Audio API call tones for Le Labyrinthe Kolda.
// Zero external or copyrighted audio files.

let sharedAudioCtx: AudioContext | null = null;
let ringIntervalId: number | null = null;
let vibrationIntervalId: number | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => undefined);
  }
  return sharedAudioCtx;
}

function playSoftNote(
  ctx: AudioContext,
  freqHz: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number
) {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const harmonic = ctx.createOscillator();
  const gain = ctx.createGain();

  // Warm marimba-like timbre unique to Le Labyrinthe Kolda
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freqHz, now);

  harmonic.type = 'triangle';
  harmonic.frequency.setValueAtTime(freqHz * 2, now);

  const harmGain = ctx.createGain();
  harmGain.gain.setValueAtTime(peakGain * 0.14, now);
  harmGain.gain.exponentialRampToValueAtTime(0.0008, now + durationSec * 0.6);

  gain.gain.setValueAtTime(0.0008, now);
  gain.gain.linearRampToValueAtTime(peakGain, now + 0.025);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + durationSec);

  osc.connect(gain);
  harmonic.connect(harmGain);
  harmGain.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  harmonic.start(now);
  osc.stop(now + durationSec + 0.03);
  harmonic.stop(now + durationSec + 0.03);
}

function playIncomingPattern() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    // Original 4-note ascending warm chime (G4 - B4 - D5 - G5)
    playSoftNote(ctx, 392.0, 0.0, 0.36, 0.16);
    playSoftNote(ctx, 493.88, 0.17, 0.36, 0.15);
    playSoftNote(ctx, 587.33, 0.34, 0.42, 0.17);
    playSoftNote(ctx, 783.99, 0.54, 0.72, 0.15);
  } catch {
    // Ignore autoplay restrictions before user interaction
  }
}

function playOutgoingPattern() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    // Subtle calm dual-tone pulse for outgoing call ringback
    playSoftNote(ctx, 440.0, 0.0, 0.52, 0.07);
    playSoftNote(ctx, 554.37, 0.04, 0.48, 0.045);
  } catch {
    // Ignore autoplay restrictions
  }
}

export function startIncomingRingtone() {
  stopCallTones();
  playIncomingPattern();
  ringIntervalId = window.setInterval(playIncomingPattern, 2400);

  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([320, 140, 320, 140, 420]);
      vibrationIntervalId = window.setInterval(() => {
        try {
          navigator.vibrate([320, 140, 320, 140, 420]);
        } catch {
          // Ignore vibration failure
        }
      }, 2400);
    } catch {
      // Ignore vibration permission error
    }
  }
}

export function startOutgoingRingtone() {
  stopCallTones();
  playOutgoingPattern();
  ringIntervalId = window.setInterval(playOutgoingPattern, 2900);
}

export function playCallConnectedChime() {
  stopCallTones();
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    playSoftNote(ctx, 523.25, 0.0, 0.18, 0.1);
    playSoftNote(ctx, 659.25, 0.1, 0.28, 0.11);
  } catch {
    // Ignore autoplay errors
  }
}

export function playCallEndedChime() {
  stopCallTones();
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    playSoftNote(ctx, 493.88, 0.0, 0.22, 0.09);
    playSoftNote(ctx, 329.63, 0.14, 0.32, 0.09);
  } catch {
    // Ignore autoplay errors
  }
}

export function stopCallTones() {
  if (ringIntervalId !== null) {
    window.clearInterval(ringIntervalId);
    ringIntervalId = null;
  }
  if (vibrationIntervalId !== null) {
    window.clearInterval(vibrationIntervalId);
    vibrationIntervalId = null;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(0);
    } catch {
      // Ignore
    }
  }
}
