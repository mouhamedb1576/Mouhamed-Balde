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

interface VideoTrimmerModalProps {
  file: File;
  maxDurationSec?: number;
  recommendedDurationSec?: number;
  maxDataUrlChars?: number;
  showLongerVideoComingSoon?: boolean;
  onConfirm: (result: { dataUrl: string; durationSec: number; posterUrl?: string }) => void;
  onCancel: () => void;
}

const RECOMMENDED_PRESETS_SEC = [15, 30, 45, 60] as const;

function formatMmSs(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function readBlobAsNormalizedVideoDataUrl(blob: Blob): Promise<string> {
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
      const subtype = baseMimeMatch ? baseMimeMatch[1].toLowerCase() : 'webm';
      resolve(`data:video/${subtype};base64,${b64}`);
    };
    reader.onerror = () => reject(new Error('Erreur de conversion de la vidéo découpée.'));
    reader.readAsDataURL(blob);
  });
}

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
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

  const handleConfirmTrim = async () => {
    setErrorMsg(null);
    abortEncodingRef.current = false;

    const clipDur = Math.max(1, endSec - startSec);
    const fullUntrimmed =
      startSec <= 0.25 &&
      endSec >= sourceDurationSec - 0.25 &&
      clipDur <= maxDurationSec &&
      file.size <= 510 * 1024;

    if (fullUntrimmed) {
      setEncoding(true);
      setProgressPct(60);
      try {
        const directUrl = await readBlobAsNormalizedVideoDataUrl(file);
        if (directUrl.length <= maxDataUrlChars) {
          let posterUrl: string | undefined;
          const pv = previewVideoRef.current;
          if (pv && pv.videoWidth > 0 && pv.videoHeight > 0) {
            try {
              const pCanvas = document.createElement('canvas');
              const pScale = Math.min(1, 480 / Math.max(pv.videoWidth, pv.videoHeight));
              pCanvas.width = Math.max(160, Math.round(pv.videoWidth * pScale));
              pCanvas.height = Math.max(160, Math.round(pv.videoHeight * pScale));
              const pCtx = pCanvas.getContext('2d');
              if (pCtx) {
                pCtx.drawImage(pv, 0, 0, pCanvas.width, pCanvas.height);
                const jpg = pCanvas.toDataURL('image/jpeg', 0.72);
                if (jpg.startsWith('data:image/jpeg;base64,')) posterUrl = jpg;
              }
            } catch {
              // ignore poster error
            }
          }
          setProgressPct(100);
          onConfirm({
            dataUrl: directUrl,
            durationSec: Math.max(1, Math.min(maxDurationSec, Math.round(clipDur))),
            posterUrl,
          });
          return;
        }
      } catch {
        // Fall back to canvas transcode below
      }
    }

    if (typeof MediaRecorder === 'undefined') {
      setEncoding(false);
      setErrorMsg(
        'Votre navigateur ne prend pas en charge la découpe vidéo directe. Choisissez un extrait plus léger.'
      );
      return;
    }

    const mimeType = pickSupportedRecorderMime();
    if (!mimeType) {
      setEncoding(false);
      setErrorMsg(
        'Format vidéo non compatible avec la découpe sur ce navigateur.'
      );
      return;
    }

    setEncoding(true);
    setProgressPct(2);

    // Pause background preview video during transcode
    if (previewVideoRef.current) {
      previewVideoRef.current.pause();
      setPreviewPlaying(false);
    }

    const workVideo = document.createElement('video');
    workVideo.muted = !includeAudio;
    workVideo.playsInline = true;
    workVideo.preload = 'auto';
    workVideo.src = objectUrl;

    let audioCtx: AudioContext | null = null;
    let rafId = 0;
    let safetyStopTimer = 0;

    try {
      await new Promise<void>((resolve, reject) => {
        if (workVideo.readyState >= 2) {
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
          reject(new Error('Impossible de décoder cette vidéo.'));
        };
        workVideo.onloadeddata = done;
        workVideo.oncanplay = done;
        workVideo.onerror = fail;
        const loadFallbackTimer = window.setTimeout(done, 2500);
      });

      if (abortEncodingRef.current) return;

      // Seek to startSec before starting recording
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        workVideo.onseeked = finish;
        workVideo.currentTime = startSec;
        window.setTimeout(finish, 600);
      });

      if (abortEncodingRef.current) return;

      const srcW = workVideo.videoWidth || 720;
      const srcH = workVideo.videoHeight || 1280;
      const maxLongSide =
        clipDur <= 15 ? 480 : clipDur <= 30 ? 400 : clipDur <= 45 ? 340 : 300;
      const scale = Math.min(1, maxLongSide / Math.max(srcW, srcH));
      const outW = Math.max(160, Math.round((srcW * scale) / 2) * 2);
      const outH = Math.max(160, Math.round((srcH * scale) / 2) * 2);

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Impossible d’initialiser le moteur vidéo.');
      }
      ctx.drawImage(workVideo, 0, 0, outW, outH);
      let posterUrl: string | undefined;
      try {
        const jpg = canvas.toDataURL('image/jpeg', 0.72);
        if (jpg.startsWith('data:image/jpeg;base64,')) {
          posterUrl = jpg;
        }
      } catch {
        // Ignore poster failure
      }

      const targetFps = clipDur <= 20 ? 22 : clipDur <= 40 ? 18 : 14;
      const canvasStream = canvas.captureStream(targetFps);
      const outputTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

      // Try capturing audio from the playing video element
      if (includeAudio) {
        try {
          const capVideo = workVideo as HTMLVideoElement & {
            captureStream?: () => MediaStream;
            mozCaptureStream?: () => MediaStream;
          };
          const mediaStream =
            capVideo.captureStream?.() ?? capVideo.mozCaptureStream?.() ?? null;
          if (mediaStream) {
            const audioTracks = mediaStream.getAudioTracks();
            if (audioTracks.length > 0) {
              outputTracks.push(audioTracks[0]);
            }
          } else if (typeof AudioContext !== 'undefined') {
            audioCtx = new AudioContext();
            const srcNode = audioCtx.createMediaElementSource(workVideo);
            const destNode = audioCtx.createMediaStreamDestination();
            srcNode.connect(destNode);
            const tracks = destNode.stream.getAudioTracks();
            if (tracks.length > 0) {
              outputTracks.push(tracks[0]);
            }
          }
        } catch {
          // Proceed cleanly with video only if audio capture is restricted
        }
      }

      const combinedStream = new MediaStream(outputTracks);
      // Compute target binary byte budget strictly from maxDataUrlChars (accounting for 4/3 Base64 overhead + container framing margin)
      const targetMaxBinaryBytes = Math.max(
        140 * 1024,
        Math.min(475 * 1024, Math.floor(maxDataUrlChars * 0.72 * 0.9))
      );
      const targetTotalBitsPerSec = Math.floor((targetMaxBinaryBytes * 8) / Math.max(1, clipDur));
      const audioBps =
        outputTracks.length > 1
          ? Math.min(20000, Math.floor(targetTotalBitsPerSec * 0.2))
          : 0;
      const videoBps = Math.max(24000, Math.min(340000, targetTotalBitsPerSec - audioBps));

      const chunks: Blob[] = [];
      const recorderOptions: MediaRecorderOptions = {
        mimeType,
        videoBitsPerSecond: videoBps,
        ...(audioBps > 0 ? { audioBitsPerSecond: audioBps } : {}),
      };
      const recorder = new MediaRecorder(combinedStream, recorderOptions);
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };

      const recordingDone = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: mimeType }));
        };
        recorder.onerror = () => {
          reject(new Error('Échec pendant la découpe vidéo.'));
        };
      });

      const stopRecordingCleanly = () => {
        window.clearTimeout(safetyStopTimer);
        window.cancelAnimationFrame(rafId);
        workVideo.pause();
        if (recorder.state !== 'inactive') {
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
        Math.max(4000, Math.round((clipDur + 5) * 1000))
      );

      recorder.start(250);
      await workVideo.play().catch(() => {
        workVideo.muted = true;
        return workVideo.play();
      });

      const validWorkDuration =
        Number.isFinite(workVideo.duration) && workVideo.duration > 0
          ? workVideo.duration
          : endSec;
      const targetStopSec = Math.min(endSec, Math.max(startSec + 0.4, validWorkDuration - 0.04));

      const drawTick = () => {
        if (abortEncodingRef.current) {
          stopRecordingCleanly();
          return;
        }
        ctx.drawImage(workVideo, 0, 0, outW, outH);
        const elapsed = Math.max(0, workVideo.currentTime - startSec);
        const ratio = Math.max(0, Math.min(1, elapsed / clipDur));
        setProgressPct(Math.max(4, Math.min(96, Math.round(ratio * 96))));
        if (workVideo.currentTime >= targetStopSec || workVideo.ended) {
          stopRecordingCleanly();
          return;
        }
        rafId = window.requestAnimationFrame(drawTick);
      };
      rafId = window.requestAnimationFrame(drawTick);

      const blob = await recordingDone;
      window.clearTimeout(safetyStopTimer);
      window.cancelAnimationFrame(rafId);
      combinedStream.getTracks().forEach((t) => t.stop());

      if (abortEncodingRef.current) return;

      const dataUrl = await readBlobAsNormalizedVideoDataUrl(blob);
      if (dataUrl.length > maxDataUrlChars) {
        const estimatedKb = Math.round(blob.size / 1024);
        setErrorMsg(
          `Cet extrait fait encore ~${estimatedKb} Ko. Sélectionnez une durée recommandée plus courte (ex. 15s ou 30s) puis réessayez.`
        );
        setEncoding(false);
        setProgressPct(0);
        return;
      }

      setProgressPct(100);
      onConfirm({
        dataUrl,
        durationSec: roundedSelectedDurationSec,
        posterUrl,
      });
    } catch (err) {
      if (!abortEncodingRef.current) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Impossible de découper cette vidéo sur cet appareil.'
        );
      }
      setEncoding(false);
      setProgressPct(0);
    } finally {
      window.clearTimeout(safetyStopTimer);
      window.cancelAnimationFrame(rafId);
      workVideo.onended = null;
      workVideo.pause();
      workVideo.src = '';
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
      }
    }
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
          <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs cursor-pointer">
            <span className="text-white/90 font-medium">Conserver le son de la vidéo</span>
            <input
              type="checkbox"
              disabled={encoding}
              checked={includeAudio}
              onChange={(e) => setIncludeAudio(e.target.checked)}
              className="w-4 h-4 accent-[#25D366]"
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
