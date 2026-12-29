import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Loader2,
  Pause,
  Play,
  Scissors,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { probeVideoDataUrlPlayable } from '../utils/videoDataUrl';

interface VideoTrimmerModalProps {
  file: File;
  maxDurationSec?: number;
  recommendedDurationSec?: number;
  maxDataUrlChars?: number;
  showLongerVideoComingSoon?: boolean;
  onConfirm: (result: {
    dataUrl: string;
    durationSec: number;
    posterUrl?: string;
    muted?: boolean;
  }) => void;
  onCancel: () => void;
}

const RECOMMENDED_PRESETS_SEC = [15, 30, 45, 60] as const;

function formatMmSs(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function inferBaseVideoSubtype(mimeOrType: string | undefined): 'mp4' | 'webm' {
  const s = (mimeOrType || '').toLowerCase();
  if (s.includes('mp4') || s.includes('m4v') || s.includes('quicktime') || s.includes('3gp')) {
    return 'mp4';
  }
  return 'webm';
}

function readBlobAsNormalizedVideoDataUrl(
  blob: Blob,
  fallbackSubtype: 'mp4' | 'webm' = 'webm'
): Promise<string> {
  if (!blob || blob.size < 1024) {
    return Promise.reject(
      new Error('La vidéo découpée est vide ou corrompue sur cet appareil. Essayez une autre durée (ex. 15s) ou une vidéo MP4.')
    );
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Impossible de lire la vidéo découpée.'));
        return;
      }
      // Normalize mime parameters and strip whitespace so Firestore validation accepts it cleanly
      const commaIdx = reader.result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Format vidéo encodé invalide.'));
        return;
      }
      const header = reader.result.slice(0, commaIdx);
      const b64 = reader.result.slice(commaIdx + 1).replace(/\s+/g, '');
      if (b64.length < 1000) {
        reject(
          new Error('La vidéo découpée est vide ou trop courte. Essayez un autre extrait ou un fichier MP4.')
        );
        return;
      }
      const baseMimeMatch = header.match(/^data:video\/(mp4|webm|quicktime|3gpp|m4v|x-m4v)/i);
      const subtype = baseMimeMatch ? baseMimeMatch[1].toLowerCase() : fallbackSubtype;
      resolve(`data:video/${subtype};base64,${b64}`);
    };
    reader.onerror = () => reject(new Error('Erreur de conversion de la vidéo découpée.'));
    reader.readAsDataURL(blob);
  });
}

interface RecorderAttemptPlan {
  mimeType: string;
  withAudio: boolean;
  label: string;
}

function buildRecorderAttemptPlans(includeAudio: boolean): RecorderAttemptPlan[] {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return [];
  }
  const supports = (m: string) => {
    try {
      return MediaRecorder.isTypeSupported(m);
    } catch {
      return false;
    }
  };

  const plans: RecorderAttemptPlan[] = [];
  const seen = new Set<string>();
  const add = (mimeType: string, withAudio: boolean, label: string) => {
    const key = `${mimeType}|${withAudio ? 'a' : 'v'}`;
    if (seen.has(key)) return;
    if (mimeType && !supports(mimeType)) return;
    seen.add(key);
    plans.push({ mimeType, withAudio, label });
  };

  if (includeAudio) {
    const audioStart = plans.length;
    const addAudio = (mimeType: string, label: string) => {
      if (plans.length - audioStart >= 2) return;
      add(mimeType, true, label);
    };
    addAudio('video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'MP4 H.264');
    addAudio('video/mp4;codecs=avc1,mp4a.40.2', 'MP4 H.264');
    addAudio('video/mp4', 'MP4');
    addAudio('video/webm;codecs=vp8,opus', 'WebM VP8');
    addAudio('video/webm', 'WebM');
  }

  // Always preserve reliable video-only fallbacks (never let audio clock mismatches slice them off)
  const videoFallbackStart = plans.length;
  const addVideoOnly = (mimeType: string, label: string) => {
    if (plans.length - videoFallbackStart >= (includeAudio ? 2 : 3)) return;
    add(mimeType, false, label);
  };
  addVideoOnly('video/mp4;codecs=avc1.42E01E', 'MP4 vidéo');
  addVideoOnly('video/mp4', 'MP4 vidéo');
  addVideoOnly('video/webm;codecs=vp8', 'WebM VP8 vidéo');
  addVideoOnly('video/webm', 'WebM vidéo');
  addVideoOnly('', 'Format auto');

  return plans.slice(0, 4);
}

export function VideoTrimmerModal({
  file,
  maxDurationSec = 60,
  recommendedDurationSec = 30,
  maxDataUrlChars = 720000,
  showLongerVideoComingSoon = false,
  onConfirm,
  onCancel,
}: VideoTrimmerModalProps) {
  const [objectUrl, setObjectUrl] = useState('');
  const [sourceDurationSec, setSourceDurationSec] = useState(0);
  const [metadataLoaded, setMetadataLoaded] = useState(false);
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(recommendedDurationSec);
  const [previewPlaying, setPreviewPlaying] = useState(true);
  const [previewMuted, setPreviewMuted] = useState(false);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [encoding, setEncoding] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const abortEncodingRef = useRef(false);

  useEffect(() => {
    abortEncodingRef.current = false;
    const url = URL.createObjectURL(file);
    setObjectUrl(url);
    setMetadataLoaded(false);
    setEncoding(false);
    setProgressPct(0);
    setErrorMsg(null);
    return () => {
      abortEncodingRef.current = true;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  useEffect(() => {
    const cancelSafely = () => {
      abortEncodingRef.current = true;
      onCancel();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancelSafely();
      }
    };
    const onBackPress = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      cancelSafely();
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('lk-back-press', onBackPress, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('lk-back-press', onBackPress, true);
    };
  }, [onCancel]);

  const handleLoadedMetadata = () => {
    const vid = previewVideoRef.current;
    if (!vid) return;
    const rawDuration =
      Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 15;
    const safeTotal = Math.max(1, Math.round(rawDuration * 10) / 10);
    setSourceDurationSec(safeTotal);
    const defaultWindow = Math.min(
      safeTotal,
      safeTotal > maxDurationSec ? recommendedDurationSec : Math.min(maxDurationSec, safeTotal)
    );
    setStartSec(0);
    setEndSec(Math.max(1, Math.round(defaultWindow * 10) / 10));
    setCurrentTimeSec(0);
    setMetadataLoaded(true);
    vid.currentTime = 0;
    void vid.play().catch(() => {
      setPreviewPlaying(false);
    });
  };

  // Loop preview inside [startSec, endSec]
  const handlePreviewTimeUpdate = () => {
    if (encoding) return;
    const vid = previewVideoRef.current;
    if (!vid) return;
    const t = vid.currentTime;
    setCurrentTimeSec(t);
    if (t >= endSec - 0.08 || t < startSec - 0.2) {
      vid.currentTime = startSec;
      if (previewPlaying && vid.paused) {
        void vid.play().catch(() => {});
      }
    }
  };

  const selectedDurationSec = Math.max(
    1,
    Math.min(maxDurationSec, Math.round((endSec - startSec) * 10) / 10)
  );
  const roundedSelectedDurationSec = Math.max(
    1,
    Math.min(maxDurationSec, Math.round(selectedDurationSec))
  );

  const isLongSource = sourceDurationSec > maxDurationSec;
  const maxStepEnd = Math.max(1, sourceDurationSec || maxDurationSec);

  const applyStartSec = (nextStart: number) => {
    const minWindow = Math.min(2, maxStepEnd);
    const clampedStart = Math.max(
      0,
      Math.min(Math.max(0, maxStepEnd - minWindow), Math.round(nextStart * 10) / 10)
    );
    const prevSpan = Math.max(minWindow, endSec - startSec);
    const nextEnd = Math.min(
      maxStepEnd,
      Math.min(clampedStart + maxDurationSec, clampedStart + prevSpan)
    );
    setStartSec(clampedStart);
    setEndSec(Math.max(clampedStart + minWindow, Math.round(nextEnd * 10) / 10));
    setErrorMsg(null);
    if (previewVideoRef.current) {
      previewVideoRef.current.currentTime = clampedStart;
    }
  };

  const applyEndSec = (nextEnd: number) => {
    const minWindow = Math.min(2, maxStepEnd);
    const clampedEnd = Math.max(
      Math.min(maxStepEnd, startSec + minWindow),
      Math.min(maxStepEnd, Math.min(startSec + maxDurationSec, Math.round(nextEnd * 10) / 10))
    );
    setEndSec(clampedEnd);
    setErrorMsg(null);
  };

  const applyPresetDuration = (presetSec: number) => {
    const targetSpan = Math.min(maxDurationSec, Math.min(maxStepEnd, presetSec));
    let nextStart = startSec;
    if (nextStart + targetSpan > maxStepEnd) {
      nextStart = Math.max(0, Math.round((maxStepEnd - targetSpan) * 10) / 10);
    }
    const nextEnd = Math.min(maxStepEnd, Math.round((nextStart + targetSpan) * 10) / 10);
    setStartSec(nextStart);
    setEndSec(nextEnd);
    setErrorMsg(null);
    if (previewVideoRef.current) {
      previewVideoRef.current.currentTime = nextStart;
    }
  };

  const togglePreviewPlay = () => {
    const vid = previewVideoRef.current;
    if (!vid) return;
    if (vid.paused) {
      if (vid.currentTime < startSec || vid.currentTime >= endSec) {
        vid.currentTime = startSec;
      }
      void vid
        .play()
        .then(() => setPreviewPlaying(true))
        .catch(() => setPreviewPlaying(false));
    } else {
      vid.pause();
      setPreviewPlaying(false);
    }
  };

  const presetChips = useMemo(() => {
    const allowedPresets = RECOMMENDED_PRESETS_SEC.filter((sec) => sec <= maxDurationSec);
    if (!sourceDurationSec) {
      return allowedPresets.length > 0 ? allowedPresets : [15, 30, maxDurationSec];
    }
    const items = allowedPresets.filter((sec) => sec <= Math.ceil(sourceDurationSec));
    if (items.length === 0) {
      return [Math.max(1, Math.min(maxDurationSec, Math.round(sourceDurationSec)))];
    }
    return items;
  }, [sourceDurationSec, maxDurationSec]);

  const maxDurationShortLabel =
    maxDurationSec >= 60 && maxDurationSec % 60 === 0
      ? `${maxDurationSec / 60} min`
      : `${maxDurationSec}s`;
  const maxDurationDetailLabel =
    maxDurationSec >= 60 && maxDurationSec % 60 === 0
      ? `${maxDurationSec / 60} min (${maxDurationSec}s)`
      : `${maxDurationSec}s`;

  const isCanvasFrameNonBlack = (
    sourceCanvas: HTMLCanvasElement,
    w: number,
    h: number
  ): boolean => {
    try {
      if (w <= 0 || h <= 0) return false;
      const sampleSize = 16;
      const sampleCanvas = document.createElement('canvas');
      sampleCanvas.width = sampleSize;
      sampleCanvas.height = sampleSize;
      const sCtx = sampleCanvas.getContext('2d');
      if (!sCtx) return true;
      sCtx.drawImage(sourceCanvas, 0, 0, sampleSize, sampleSize);
      const data = sCtx.getImageData(0, 0, sampleSize, sampleSize).data;
      let litPixels = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > 10 || data[i + 1] > 10 || data[i + 2] > 10) {
          litPixels += 1;
          if (litPixels >= 3) return true;
        }
      }
      return false;
    } catch {
      return true;
    }
  };

  const capturePosterFromVideoElement = (
    vid: HTMLVideoElement | null
  ): string | undefined => {
    if (!vid || vid.readyState < 2 || vid.videoWidth <= 0 || vid.videoHeight <= 0) {
      return undefined;
    }
    try {
      const pCanvas = document.createElement('canvas');
      const pScale = Math.min(1, 480 / Math.max(vid.videoWidth, vid.videoHeight));
      pCanvas.width = Math.max(160, Math.round(vid.videoWidth * pScale));
      pCanvas.height = Math.max(160, Math.round(vid.videoHeight * pScale));
      const pCtx = pCanvas.getContext('2d');
      if (!pCtx) return undefined;
      pCtx.drawImage(vid, 0, 0, pCanvas.width, pCanvas.height);
      if (!isCanvasFrameNonBlack(pCanvas, pCanvas.width, pCanvas.height)) {
        return undefined;
      }
      const jpg = pCanvas.toDataURL('image/jpeg', 0.76);
      return jpg.startsWith('data:image/jpeg;base64,') ? jpg : undefined;
    } catch {
      return undefined;
    }
  };

  const runSingleTranscodeAttempt = async (
    plan: RecorderAttemptPlan,
    clipDur: number,
    previewPoster: string | undefined,
    bitrateScale: number
  ): Promise<
    | { ok: true; dataUrl: string; posterUrl?: string }
    | { ok: false; reason: 'too-large' | 'unplayable' | 'error'; detail: string; sizeKb?: number }
  > => {
    const workVideo = document.createElement('video');
    workVideo.muted = true;
    workVideo.playsInline = true;
    workVideo.preload = 'auto';
    workVideo.style.position = 'fixed';
    workVideo.style.left = '0';
    workVideo.style.top = '0';
    workVideo.style.width = '4px';
    workVideo.style.height = '4px';
    workVideo.style.opacity = '0.001';
    workVideo.style.pointerEvents = 'none';
    workVideo.style.zIndex = '-1';
    document.body.appendChild(workVideo);
    workVideo.src = objectUrl;

    let audioCtx: AudioContext | null = null;
    let rafId = 0;
    let pumpIntervalId = 0;
    let safetyStopTimer = 0;
    let combinedStream: MediaStream | null = null;

    try {
      await new Promise<void>((resolve, reject) => {
        if (workVideo.readyState >= 2 && workVideo.videoWidth > 0) {
          resolve();
          return;
        }
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(loadFallbackTimer);
          resolve();
        };
        const fail = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(loadFallbackTimer);
          reject(new Error('Impossible de décoder cette vidéo source.'));
        };
        workVideo.onloadeddata = done;
        workVideo.oncanplay = done;
        workVideo.onerror = fail;
        const loadFallbackTimer = window.setTimeout(done, 4000);
      });

      if (abortEncodingRef.current) {
        return { ok: false, reason: 'error', detail: 'Annulé' };
      }

      // Seek to startSec and wait for the decoded frame
      await new Promise<void>((resolve) => {
        if (startSec <= 0.05 && workVideo.readyState >= 2) {
          resolve();
          return;
        }
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(seekTimer);
          resolve();
        };
        workVideo.onseeked = finish;
        workVideo.currentTime = startSec;
        const seekTimer = window.setTimeout(finish, 2000);
      });

      if (abortEncodingRef.current) {
        return { ok: false, reason: 'error', detail: 'Annulé' };
      }

      const srcW = workVideo.videoWidth || previewVideoRef.current?.videoWidth || 720;
      const srcH = workVideo.videoHeight || previewVideoRef.current?.videoHeight || 1280;
      const isHighBudget = maxDataUrlChars >= 620000;
      const baseLongSide =
        clipDur <= 10
          ? isHighBudget
            ? 760
            : 680
          : clipDur <= 15
            ? isHighBudget
              ? 720
              : 620
            : clipDur <= 25
              ? isHighBudget
                ? 640
                : 540
              : clipDur <= 35
                ? isHighBudget
                  ? 540
                  : 460
                : clipDur <= 45
                  ? isHighBudget
                    ? 460
                    : 400
                  : isHighBudget
                    ? 400
                    : 360;
      const maxLongSide = Math.max(280, Math.round(baseLongSide * (bitrateScale < 1 ? 0.86 : 1)));
      const scale = Math.min(1, maxLongSide / Math.max(srcW, srcH));
      const outW = Math.max(160, Math.round((srcW * scale) / 2) * 2);
      const outH = Math.max(160, Math.round((srcH * scale) / 2) * 2);

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        return { ok: false, reason: 'error', detail: 'Canvas indisponible' };
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // Always warm up muted so Chrome/Android decodes real video frames reliably
      workVideo.muted = true;
      await workVideo.play().catch(() => {});

      let posterUrl: string | undefined = previewPoster;
      let nonBlackFrames = 0;
      let totalFramesDrawn = 0;

      const drawCurrentFrame = (): boolean => {
        if (workVideo.readyState < 2 || workVideo.videoWidth <= 0) return false;
        ctx.drawImage(workVideo, 0, 0, outW, outH);
        totalFramesDrawn += 1;
        const nonBlack = isCanvasFrameNonBlack(canvas, outW, outH);
        if (nonBlack) {
          nonBlackFrames += 1;
          if (!posterUrl) {
            try {
              const jpg = canvas.toDataURL('image/jpeg', 0.76);
              if (jpg.startsWith('data:image/jpeg;base64,')) {
                posterUrl = jpg;
              }
            } catch {
              // ignore poster failure
            }
          }
        }
        return nonBlack;
      };

      const waitStart = Date.now();
      while (!abortEncodingRef.current && Date.now() - waitStart < 1500) {
        if (drawCurrentFrame()) break;
        await new Promise((r) => window.setTimeout(r, 60));
      }

      if (abortEncodingRef.current) {
        return { ok: false, reason: 'error', detail: 'Annulé' };
      }

      const targetFps = clipDur <= 18 ? 24 : clipDur <= 32 ? 20 : clipDur <= 45 ? 18 : 15;
      const canvasStream = canvas.captureStream(targetFps);
      const canvasVideoTrack = canvasStream.getVideoTracks()[0] as
        | (MediaStreamTrack & { requestFrame?: () => void })
        | undefined;
      const outputTracks: MediaStreamTrack[] = canvasVideoTrack ? [canvasVideoTrack] : [];
      if (outputTracks.length === 0) {
        return { ok: false, reason: 'error', detail: 'Piste vidéo indisponible' };
      }

      if (plan.withAudio) {
        try {
          const capVideo = workVideo as HTMLVideoElement & {
            captureStream?: () => MediaStream;
            mozCaptureStream?: () => MediaStream;
          };
          const mediaStream =
            capVideo.captureStream?.() ?? capVideo.mozCaptureStream?.() ?? null;
          if (mediaStream) {
            const liveAudio = mediaStream
              .getAudioTracks()
              .find((t) => t.readyState === 'live' && t.enabled);
            if (liveAudio) {
              workVideo.muted = false;
              outputTracks.push(liveAudio);
            }
          } else if (typeof AudioContext !== 'undefined') {
            audioCtx = new AudioContext();
            const srcNode = audioCtx.createMediaElementSource(workVideo);
            const destNode = audioCtx.createMediaStreamDestination();
            srcNode.connect(destNode);
            const liveAudio = destNode.stream
              .getAudioTracks()
              .find((t) => t.readyState === 'live' && t.enabled);
            if (liveAudio) {
              workVideo.muted = false;
              outputTracks.push(liveAudio);
            }
          }
        } catch {
          workVideo.muted = true;
        }
      }

      combinedStream = new MediaStream(outputTracks);
      const rawMaxBinaryBytes = Math.floor((maxDataUrlChars - 80) * 0.75);
      const targetMaxBinaryBytes = Math.max(
        140 * 1024,
        Math.floor(rawMaxBinaryBytes * 0.94 * bitrateScale)
      );
      const targetTotalBitsPerSec = Math.floor((targetMaxBinaryBytes * 8) / Math.max(1, clipDur));
      const hasAudioTrack = outputTracks.length > 1;
      const audioBps = hasAudioTrack
        ? Math.min(16000, Math.floor(targetTotalBitsPerSec * 0.12))
        : 0;
      const videoBps = Math.min(
        900000,
        Math.max(48000, targetTotalBitsPerSec - audioBps)
      );

      const chunks: Blob[] = [];
      const recorderOptions: MediaRecorderOptions = {
        ...(plan.mimeType ? { mimeType: plan.mimeType } : {}),
        videoBitsPerSecond: videoBps,
        ...(audioBps > 0 ? { audioBitsPerSecond: audioBps } : {}),
      };
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(combinedStream, recorderOptions);
      } catch {
        recorder = plan.mimeType
          ? new MediaRecorder(combinedStream, { mimeType: plan.mimeType })
          : new MediaRecorder(combinedStream);
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };

      const detectedRecorderMime = plan.mimeType || recorder.mimeType || 'video/webm';
      const fallbackSubtype = inferBaseVideoSubtype(detectedRecorderMime);
      const cleanBlobMime = `video/${fallbackSubtype}`;

      const recordingDone = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: cleanBlobMime }));
        };
        recorder.onerror = () => {
          reject(new Error('Échec pendant la découpe vidéo.'));
        };
      });

      let stopped = false;
      let startedAtMs = 0;
      const stopRecordingCleanly = () => {
        if (stopped) return;
        stopped = true;
        window.clearTimeout(safetyStopTimer);
        window.clearInterval(pumpIntervalId);
        window.cancelAnimationFrame(rafId);
        workVideo.pause();
        if (recorder.state !== 'inactive') {
          try {
            recorder.requestData?.();
          } catch {
            // ignore
          }
          try {
            recorder.stop();
          } catch {
            // ignore already stopped
          }
        }
      };

      workVideo.onended = () => {
        stopRecordingCleanly();
      };

      safetyStopTimer = window.setTimeout(
        stopRecordingCleanly,
        Math.max(4500, Math.round((clipDur + 5) * 1000))
      );

      if (workVideo.currentTime > startSec + 1.0) {
        workVideo.currentTime = startSec;
      }

      // Draw one clean frame right as recording begins
      drawCurrentFrame();
      startedAtMs = Date.now();
      recorder.start(250);
      canvasVideoTrack?.requestFrame?.();

      if (workVideo.paused) {
        await workVideo.play().catch(() => {
          workVideo.muted = true;
          return workVideo.play();
        });
      }

      const validWorkDuration =
        Number.isFinite(workVideo.duration) && workVideo.duration > 0
          ? workVideo.duration
          : endSec;
      const targetStopSec = Math.min(endSec, Math.max(startSec + 0.5, validWorkDuration - 0.04));

      const pumpFrame = () => {
        if (stopped) return;
        if (abortEncodingRef.current) {
          stopRecordingCleanly();
          return;
        }
        drawCurrentFrame();
        canvasVideoTrack?.requestFrame?.();
        const elapsed = Math.max(0, workVideo.currentTime - startSec);
        const ratio = Math.max(0, Math.min(1, elapsed / clipDur));
        setProgressPct(Math.max(4, Math.min(92, Math.round(ratio * 92))));
        const recordedMs = Date.now() - startedAtMs;
        if ((workVideo.currentTime >= targetStopSec || workVideo.ended) && recordedMs >= 450) {
          stopRecordingCleanly();
        }
      };

      pumpIntervalId = window.setInterval(pumpFrame, Math.max(33, Math.round(1000 / targetFps)));
      const drawTick = () => {
        if (stopped) return;
        pumpFrame();
        if (!stopped) {
          rafId = window.requestAnimationFrame(drawTick);
        }
      };
      rafId = window.requestAnimationFrame(drawTick);

      const blob = await recordingDone;
      window.clearTimeout(safetyStopTimer);
      window.clearInterval(pumpIntervalId);
      window.cancelAnimationFrame(rafId);
      combinedStream.getTracks().forEach((t) => t.stop());

      if (abortEncodingRef.current) {
        return { ok: false, reason: 'error', detail: 'Annulé' };
      }

      if (totalFramesDrawn === 0 || nonBlackFrames === 0 || blob.size < 2048) {
        return {
          ok: false,
          reason: 'unplayable',
          detail: `${plan.label} (${totalFramesDrawn} img, ${Math.round(blob.size / 1024)} Ko)`,
        };
      }

      const dataUrl = await readBlobAsNormalizedVideoDataUrl(blob, fallbackSubtype);
      if (dataUrl.length > maxDataUrlChars) {
        return {
          ok: false,
          reason: 'too-large',
          detail: `Taille excessive`,
          sizeKb: Math.round(blob.size / 1024),
        };
      }

      setProgressPct(96);
      const probe = await probeVideoDataUrlPlayable(dataUrl, 3000);
      if (!probe.ok) {
        return {
          ok: false,
          reason: 'unplayable',
          detail: `${plan.label} · code ${probe.errorCode}`,
        };
      }

      return { ok: true, dataUrl, posterUrl };
    } catch (err) {
      return {
        ok: false,
        reason: 'error',
        detail: err instanceof Error ? err.message : 'Erreur d’encodage',
      };
    } finally {
      window.clearTimeout(safetyStopTimer);
      window.clearInterval(pumpIntervalId);
      window.cancelAnimationFrame(rafId);
      if (combinedStream) {
        combinedStream.getTracks().forEach((t) => t.stop());
      }
      workVideo.onended = null;
      workVideo.onseeked = null;
      workVideo.onloadeddata = null;
      workVideo.oncanplay = null;
      workVideo.onerror = null;
      workVideo.pause();
      workVideo.removeAttribute('src');
      try {
        workVideo.load();
      } catch {
        // ignore
      }
      if (workVideo.parentNode) {
        workVideo.parentNode.removeChild(workVideo);
      }
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
      }
    }
  };

  const handleConfirmTrim = async () => {
    setErrorMsg(null);
    abortEncodingRef.current = false;

    const previewPoster = capturePosterFromVideoElement(previewVideoRef.current);

    const clipDur = Math.max(1, endSec - startSec);
    const fullUntrimmed =
      includeAudio &&
      startSec <= 0.25 &&
      endSec >= sourceDurationSec - 0.25 &&
      clipDur <= maxDurationSec &&
      file.size <= 510 * 1024;

    if (fullUntrimmed) {
      setEncoding(true);
      setProgressPct(60);
      try {
        const directUrl = await readBlobAsNormalizedVideoDataUrl(
          file,
          inferBaseVideoSubtype(file.type || file.name)
        );
        if (directUrl.length <= maxDataUrlChars) {
          const directProbe = await probeVideoDataUrlPlayable(directUrl, 3000);
          if (directProbe.ok) {
            setProgressPct(100);
            onConfirm({
              dataUrl: directUrl,
              durationSec: Math.max(1, Math.min(maxDurationSec, Math.round(clipDur))),
              posterUrl: previewPoster,
              muted: !includeAudio,
            });
            return;
          }
        }
      } catch {
        // Fall back to verified canvas transcode below
      }
    }

    if (typeof MediaRecorder === 'undefined') {
      setEncoding(false);
      setErrorMsg(
        'Votre navigateur ne prend pas en charge la découpe vidéo directe. Choisissez un extrait plus léger.'
      );
      return;
    }

    const plans = buildRecorderAttemptPlans(includeAudio);
    if (plans.length === 0) {
      setEncoding(false);
      setErrorMsg('Format vidéo non compatible avec la découpe sur ce navigateur.');
      return;
    }

    setEncoding(true);
    setProgressPct(2);

    if (previewVideoRef.current) {
      previewVideoRef.current.pause();
      setPreviewPlaying(false);
    }

    let lastDetail = '';
    for (let i = 0; i < plans.length; i += 1) {
      if (abortEncodingRef.current) return;
      const plan = plans[i];
      setProgressPct(i === 0 ? 4 : 10);
      let result = await runSingleTranscodeAttempt(plan, clipDur, previewPoster, 1);
      if (abortEncodingRef.current) return;

      if (!result.ok && result.reason === 'too-large') {
        setProgressPct(12);
        result = await runSingleTranscodeAttempt(plan, clipDur, previewPoster, 0.78);
        if (abortEncodingRef.current) return;
      }

      if (result.ok) {
        setProgressPct(100);
        onConfirm({
          dataUrl: result.dataUrl,
          durationSec: roundedSelectedDurationSec,
          posterUrl: result.posterUrl,
          muted: !plan.withAudio,
        });
        return;
      }

      if (result.reason === 'too-large') {
        const estimatedKb = result.sizeKb ?? 0;
        setErrorMsg(
          `Cet extrait fait encore ~${estimatedKb} Ko. Sélectionnez une durée recommandée plus courte (ex. 15s ou 30s) puis réessayez.`
        );
        setEncoding(false);
        setProgressPct(0);
        return;
      }

      lastDetail = result.detail;
    }

    setErrorMsg(
      `Impossible de préparer une vidéo lisible sur cet appareil${lastDetail ? ` (${lastDetail})` : ''}. Essayez un extrait MP4 plus court (15s).`
    );
    setEncoding(false);
    setProgressPct(0);
  };

  const progressInWindowPct =
    endSec > startSec
      ? Math.max(0, Math.min(100, ((currentTimeSec - startSec) / (endSec - startSec)) * 100))
      : 0;

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/95 flex items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Découper la vidéo"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="w-full h-[100dvh] sm:h-auto sm:max-h-[92dvh] sm:max-w-lg bg-[#111316] text-white sm:rounded-3xl border border-white/15 shadow-2xl overflow-hidden flex flex-col">
        {/* Top Header */}
        <div className="px-4 py-2.5 sm:py-3 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              abortEncodingRef.current = true;
              onCancel();
            }}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Annuler la découpe"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>

          <div className="text-center min-w-0">
            <h3 className="text-sm font-bold text-white flex items-center justify-center gap-1.5">
              <Scissors className="w-4 h-4 text-[#25D366]" aria-hidden="true" />
              <span>Découper la vidéo</span>
            </h3>
            <p className="text-[11px] text-white/65 truncate">
              {metadataLoaded
                ? isLongSource
                  ? `Vidéo de ${formatMmSs(sourceDurationSec)} · Max ${maxDurationDetailLabel}`
                  : `Durée totale ${formatMmSs(sourceDurationSec)} · Max ${maxDurationDetailLabel}`
                : 'Chargement de la vidéo…'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setPreviewMuted((m) => !m)}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer shrink-0"
            aria-label={previewMuted ? 'Activer le son' : 'Couper le son'}
          >
            {previewMuted ? (
              <VolumeX className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Video Preview Stage (bounded height so controls + confirm footer never clip) */}
        <div className="relative bg-black shrink-0 h-[27dvh] min-h-[150px] max-h-[260px] flex items-center justify-center overflow-hidden">
          {objectUrl && (
            <video
              ref={previewVideoRef}
              src={objectUrl}
              onLoadedMetadata={handleLoadedMetadata}
              onTimeUpdate={handlePreviewTimeUpdate}
              muted={previewMuted}
              playsInline
              className="w-full h-full object-contain"
              onClick={togglePreviewPlay}
            />
          )}

          {/* Play/Pause Overlay Button */}
          <button
            type="button"
            onClick={togglePreviewPlay}
            disabled={encoding}
            aria-label={previewPlaying ? 'Mettre en pause' : 'Lire l’extrait'}
            className="absolute bottom-3 left-3 w-10 h-10 rounded-full bg-black/65 hover:bg-black/85 border border-white/25 text-white flex items-center justify-center cursor-pointer disabled:opacity-40"
          >
            {previewPlaying ? (
              <Pause className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Play className="w-4 h-4 ml-0.5" aria-hidden="true" />
            )}
          </button>

          {/* Live Selection Badge */}
          <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-black/70 border border-white/20 text-[11px] font-mono font-bold text-[#FDE68A] tabular-nums">
            {formatMmSs(startSec)} → {formatMmSs(endSec)} ({roundedSelectedDurationSec}s)
          </div>

          {/* Encoding Progress Overlay */}
          {encoding && (
            <div className="absolute inset-0 bg-black/80 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center gap-3">
              <Loader2 className="w-9 h-9 text-[#25D366] animate-spin" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-white">
                  Découpe et optimisation en cours… {progressPct}%
                </p>
                <p className="text-xs text-white/70">
                  Préparation de votre extrait ({roundedSelectedDurationSec} s).
                </p>
              </div>
              <div className="w-56 h-2 rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full bg-[#25D366] transition-all duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Scrollable Trimmer Controls */}
        <div className="flex-1 min-h-0 p-3.5 sm:p-4 space-y-3 bg-[#16191E] border-t border-white/10 overflow-y-auto">
          {/* Recommended Duration Presets */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-white/85 flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-[#FDE68A]" aria-hidden="true" />
                <span>Durées recommandées ({maxDurationShortLabel} max)</span>
              </span>
              <span className="text-white/60 tabular-nums">
                Extrait : {roundedSelectedDurationSec}s
              </span>
            </div>
            <div
              className={`grid gap-1.5 ${
                presetChips.length <= 2
                  ? 'grid-cols-2'
                  : presetChips.length === 3
                    ? 'grid-cols-3'
                    : 'grid-cols-4'
              }`}
            >
              {presetChips.map((preset) => {
                const isActive = Math.abs(roundedSelectedDurationSec - preset) <= 1;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={encoding || !metadataLoaded}
                    onClick={() => applyPresetDuration(preset)}
                    className={`min-h-[36px] px-2 py-1 rounded-xl text-xs font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                      isActive
                        ? 'bg-[#25D366] text-[#052311] border-[#25D366]'
                        : 'bg-white/10 hover:bg-white/15 text-white border-white/15'
                    }`}
                  >
                    {preset === 60 ? '1 min' : `${preset}s`}
                    {preset === 30 && !isActive ? ' ★' : ''}
                  </button>
                );
              })}
            </div>
            {showLongerVideoComingSoon && (
              <p className="text-[11px] text-white/65 leading-snug pt-0.5">
                Bientôt disponible : ajout de vidéos plus longues (&gt; {maxDurationShortLabel}).
              </p>
            )}
          </div>

          {/* Start & End Time Range Sliders */}
          {metadataLoaded && (
            <div className="space-y-2.5 p-3 rounded-2xl bg-black/40 border border-white/10">
              <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full bg-[#25D366]"
                  style={{ width: `${progressInWindowPct}%` }}
                />
              </div>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-[11px] text-white/80 tabular-nums">
                  <span>Début de l’extrait</span>
                  <span className="font-mono font-bold text-white">{formatMmSs(startSec)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, maxStepEnd - Math.min(2, maxStepEnd))}
                  step={0.5}
                  disabled={encoding}
                  value={startSec}
                  onChange={(e) => applyStartSec(Number(e.target.value))}
                  className="w-full accent-[#25D366] cursor-pointer"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-[11px] text-white/80 tabular-nums">
                  <span>Fin de l’extrait (max +{maxDurationShortLabel})</span>
                  <span className="font-mono font-bold text-white">{formatMmSs(endSec)}</span>
                </div>
                <input
                  type="range"
                  min={Math.min(maxStepEnd, startSec + Math.min(2, maxStepEnd))}
                  max={Math.min(maxStepEnd, startSec + maxDurationSec)}
                  step={0.5}
                  disabled={encoding}
                  value={endSec}
                  onChange={(e) => applyEndSec(Number(e.target.value))}
                  className="w-full accent-[#FDE68A] cursor-pointer"
                />
              </label>
            </div>
          )}

          {/* Include Audio Option */}
          <label className="flex items-start justify-between gap-2.5 px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs cursor-pointer">
            <span className="min-w-0 space-y-0.5">
              <span className="block text-white/95 font-medium">
                Conserver le son d’origine de la vidéo
              </span>
              <span className="block text-[10.5px] text-white/60 leading-snug">
                {includeAudio
                  ? 'Décochez pour couper le son d’origine et obtenir une image plus nette.'
                  : 'Son d’origine coupé — toute la qualité est dédiée à l’image.'}
              </span>
            </span>
            <input
              type="checkbox"
              disabled={encoding}
              checked={includeAudio}
              onChange={(e) => setIncludeAudio(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#25D366] shrink-0"
            />
          </label>

          {errorMsg && (
            <div
              role="alert"
              className="px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100"
            >
              {errorMsg}
            </div>
          )}
        </div>

        {/* Always-Visible Pinned Bottom Confirm Footer */}
        <div className="shrink-0 px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] bg-[#111316] border-t border-white/10 flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              abortEncodingRef.current = true;
              onCancel();
            }}
            className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white cursor-pointer"
          >
            {encoding ? 'Arrêter' : 'Annuler'}
          </button>
          <button
            type="button"
            disabled={encoding || !metadataLoaded}
            onClick={() => void handleConfirmTrim()}
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#052311] text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-lg cursor-pointer disabled:opacity-50"
          >
            {encoding ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Découpe en cours… {progressPct}%</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4" strokeWidth={2.75} aria-hidden="true" />
                <span>Confirmer cet extrait ({roundedSelectedDurationSec}s)</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
