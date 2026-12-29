import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  RefreshCw,
  RotateCcw,
  Send,
  Smartphone,
  Square,
  Video,
  X,
} from 'lucide-react';
import {
  formatDurationSec,
  formatFileSize,
  MAX_CAMERA_VIDEO_BYTES,
  MAX_CAMERA_VIDEO_SECONDS,
  pickSupportedVideoMimeType,
} from '../utils/chatMedia';

export type CameraCaptureMode = 'photo' | 'video';

interface ChatCameraModalProps {
  initialMode: CameraCaptureMode;
  onClose: () => void;
  onCapturePhoto: (file: File) => Promise<void>;
  onCaptureVideo: (blob: Blob, durationSec: number, mimeType: string) => Promise<void>;
  onFallbackNativeCamera: (mode: CameraCaptureMode) => void;
}

export function ChatCameraModal({
  initialMode,
  onClose,
  onCapturePhoto,
  onCaptureVideo,
  onFallbackNativeCamera,
}: ChatCameraModalProps) {
  const [mode, setMode] = useState<CameraCaptureMode>(initialMode);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [audioMutedFallback, setAudioMutedFallback] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [recordedBytes, setRecordedBytes] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const [capturedPhoto, setCapturedPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [capturedVideo, setCapturedVideo] = useState<{
    blob: Blob;
    url: string;
    durationSec: number;
    mimeType: string;
  } | null>(null);

  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const totalBytesRef = useRef<number>(0);
  const discardingRef = useRef<boolean>(false);
  const capturedPhotoUrlRef = useRef<string | null>(null);
  const capturedVideoUrlRef = useRef<string | null>(null);
  const activeRequestIdRef = useRef<number>(0);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopStream = useCallback(() => {
    stopTimer();
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      discardingRef.current = true;
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoPreviewRef.current) {
      videoPreviewRef.current.srcObject = null;
    }
    setCameraReady(false);
    setIsRecording(false);
  }, [stopTimer]);

  const clearCapturedPreview = useCallback(() => {
    if (capturedPhotoUrlRef.current) {
      URL.revokeObjectURL(capturedPhotoUrlRef.current);
      capturedPhotoUrlRef.current = null;
    }
    if (capturedVideoUrlRef.current) {
      URL.revokeObjectURL(capturedVideoUrlRef.current);
      capturedVideoUrlRef.current = null;
    }
    setCapturedPhoto(null);
    setCapturedVideo(null);
    setRecordSec(0);
    setRecordedBytes(0);
  }, []);

  const startCamera = useCallback(
    async (targetMode: CameraCaptureMode, targetFacing: 'environment' | 'user') => {
      const requestId = ++activeRequestIdRef.current;
      stopStream();
      setCameraError(null);
      setAudioMutedFallback(false);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError("La caméra directe n'est pas disponible dans ce navigateur.");
        return;
      }

      const videoConstraints: MediaTrackConstraints =
        targetMode === 'video'
          ? {
              facingMode: { ideal: targetFacing },
              width: { ideal: 480, max: 640 },
              height: { ideal: 360, max: 480 },
              frameRate: { ideal: 20, max: 24 },
            }
          : {
              facingMode: { ideal: targetFacing },
              width: { ideal: 1280 },
              height: { ideal: 960 },
            };

      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: targetMode === 'video',
        });
      } catch {
        // If audio blocked in video mode, retry video-only
        if (targetMode === 'video') {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: videoConstraints,
              audio: false,
            });
            setAudioMutedFallback(true);
          } catch {
            // Handled below
          }
        }
      }

      if (requestId !== activeRequestIdRef.current) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }

      if (!stream) {
        setCameraError(
          "Accès à la caméra refusé ou indisponible. Autorisez la caméra ou utilisez l'appareil photo du téléphone."
        );
        return;
      }

      streamRef.current = stream;
      const el = videoPreviewRef.current;
      if (el) {
        el.srcObject = stream;
        try {
          await el.play();
        } catch {
          // Autoplay promise may reject silently until ready
        }
      }
      setCameraReady(true);
    },
    [stopStream]
  );

  // Start / restart camera when mode or facing changes (only while no captured preview is shown)
  const hasPreview = Boolean(capturedPhoto || capturedVideo);
  useEffect(() => {
    if (hasPreview) {
      stopStream();
      return;
    }
    void startCamera(mode, facingMode);
    return () => {
      activeRequestIdRef.current += 1;
      stopStream();
    };
  }, [mode, facingMode, hasPreview, startCamera, stopStream]);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      if (capturedPhotoUrlRef.current) URL.revokeObjectURL(capturedPhotoUrlRef.current);
      if (capturedVideoUrlRef.current) URL.revokeObjectURL(capturedVideoUrlRef.current);
    };
  }, []);

  const handleClose = useCallback(() => {
    activeRequestIdRef.current += 1;
    stopStream();
    clearCapturedPreview();
    onClose();
  }, [stopStream, clearCapturedPreview, onClose]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault();
        e.stopPropagation();
        handleClose();
      }
    };
    const onBackPress = (e: Event) => {
      if (submitting) return;
      e.preventDefault();
      e.stopPropagation();
      handleClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('lk-back-press', onBackPress, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('lk-back-press', onBackPress, true);
    };
  }, [submitting, handleClose]);

  const handleSwitchMode = (nextMode: CameraCaptureMode) => {
    if (nextMode === mode || isRecording || submitting) return;
    clearCapturedPreview();
    setMode(nextMode);
  };

  const handleFlipCamera = () => {
    if (isRecording || submitting) return;
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  };

  const handleSnapPhoto = () => {
    const videoEl = videoPreviewRef.current;
    if (!videoEl || !cameraReady || videoEl.videoWidth === 0) return;

    const maxSide = 1280;
    let width = videoEl.videoWidth;
    let height = videoEl.videoHeight;
    if (width > maxSide || height > maxSide) {
      const scale = maxSide / Math.max(width, height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (facingMode === 'user') {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(videoEl, 0, 0, width, height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        capturedPhotoUrlRef.current = url;
        setCapturedPhoto({ blob, url });
      },
      'image/jpeg',
      0.88
    );
  };

  const handleStartVideoRecording = () => {
    const stream = streamRef.current;
    if (!stream || isRecording) return;

    if (typeof MediaRecorder === 'undefined') {
      setCameraError("L'enregistrement vidéo direct n'est pas supporté sur ce navigateur.");
      return;
    }

    const preferredMime = pickSupportedVideoMimeType();
    let recorder: MediaRecorder;
    try {
      const options: MediaRecorderOptions = {
        videoBitsPerSecond: 170000,
        audioBitsPerSecond: 24000,
      };
      if (preferredMime) options.mimeType = preferredMime;
      recorder = new MediaRecorder(stream, options);
    } catch {
      try {
        recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime })
          : new MediaRecorder(stream);
      } catch {
        setCameraError("Impossible de démarrer l'enregistrement vidéo sur cet appareil.");
        return;
      }
    }

    recorderRef.current = recorder;
    chunksRef.current = [];
    totalBytesRef.current = 0;
    discardingRef.current = false;
    startedAtRef.current = Date.now();
    setRecordSec(0);
    setRecordedBytes(0);
    setIsRecording(true);
    setCameraError(null);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push(ev.data);
        totalBytesRef.current += ev.data.size;
        setRecordedBytes(totalBytesRef.current);
        if (
          totalBytesRef.current >= MAX_CAMERA_VIDEO_BYTES - 18000 &&
          recorder.state === 'recording'
        ) {
          recorder.stop();
        }
      }
    };

    recorder.onstop = () => {
      stopTimer();
      setIsRecording(false);
      const shouldDiscard = discardingRef.current;
      const elapsedSec = Math.max(
        1,
        Math.min(MAX_CAMERA_VIDEO_SECONDS, Math.round((Date.now() - startedAtRef.current) / 1000))
      );
      const chunks = [...chunksRef.current];
      const rawMime = (preferredMime || recorder.mimeType || 'video/webm').split(';')[0];
      recorderRef.current = null;
      chunksRef.current = [];

      if (shouldDiscard || chunks.length === 0) return;

      const blob = new Blob(chunks, { type: rawMime });
      if (blob.size < 1000) {
        setCameraError('Vidéo trop courte, réessayez pendant au moins 1 à 2 secondes.');
        return;
      }

      const url = URL.createObjectURL(blob);
      capturedVideoUrlRef.current = url;
      setCapturedVideo({ blob, url, durationSec: elapsedSec, mimeType: rawMime });
    };

    recorder.start(250);
    timerRef.current = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
      setRecordSec(elapsed);
      if (elapsed >= MAX_CAMERA_VIDEO_SECONDS && recorder.state === 'recording') {
        recorder.stop();
      }
    }, 250);
  };

  const handleStopVideoRecording = () => {
    const rec = recorderRef.current;
    if (rec && rec.state === 'recording') {
      try {
        rec.stop();
      } catch {
        stopTimer();
        setIsRecording(false);
      }
    }
  };

  const handleConfirmSend = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      if (capturedPhoto) {
        const file = new File([capturedPhoto.blob], `photo-camera-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        await onCapturePhoto(file);
        handleClose();
      } else if (capturedVideo) {
        await onCaptureVideo(
          capturedVideo.blob,
          capturedVideo.durationSec,
          capturedVideo.mimeType
        );
        handleClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const sizePercent = Math.min(
    100,
    Math.round((recordedBytes / MAX_CAMERA_VIDEO_BYTES) * 100)
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'photo' ? 'Prendre une photo' : 'Filmer une courte vidéo'}
      className="fixed inset-0 z-50 bg-black flex flex-col justify-between"
    >
      {/* Top Controls */}
      <div className="px-4 py-3 flex items-center justify-between gap-2 bg-gradient-to-b from-black/80 to-transparent z-10">
        <button
          type="button"
          onClick={handleClose}
          disabled={submitting}
          aria-label="Fermer la caméra"
          className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>

        {!hasPreview && (
          <div className="inline-flex items-center p-1 rounded-full bg-white/15 backdrop-blur-sm">
            <button
              type="button"
              disabled={isRecording}
              onClick={() => handleSwitchMode('photo')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'photo'
                  ? 'bg-[#FDE68A] text-[#082B20]'
                  : 'text-white/85 hover:text-white'
              }`}
            >
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Photo</span>
            </button>
            <button
              type="button"
              disabled={isRecording}
              onClick={() => handleSwitchMode('video')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'video'
                  ? 'bg-[#FDE68A] text-[#082B20]'
                  : 'text-white/85 hover:text-white'
              }`}
            >
              <Video className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Vidéo</span>
            </button>
          </div>
        )}

        {!hasPreview && cameraReady ? (
          <button
            type="button"
            disabled={isRecording}
            onClick={handleFlipCamera}
            aria-label="Changer de caméra"
            className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
          </button>
        ) : (
          <div className="w-10 h-10" aria-hidden="true" />
        )}
      </div>

      {/* Live Viewfinder or Captured Preview */}
      <div className="relative flex-1 flex items-center justify-center overflow-hidden bg-black">
        {capturedPhoto ? (
          <img
            src={capturedPhoto.url}
            alt="Aperçu de la photo prise"
            className="max-w-full max-h-full object-contain"
          />
        ) : capturedVideo ? (
          <video
            src={capturedVideo.url}
            controls
            playsInline
            autoPlay
            loop
            className="max-w-full max-h-full object-contain"
          />
        ) : cameraError ? (
          <div className="max-w-sm mx-auto px-6 py-8 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-white/10 text-[#FDE68A] flex items-center justify-center mx-auto">
              {mode === 'photo' ? (
                <Camera className="w-7 h-7" aria-hidden="true" />
              ) : (
                <Video className="w-7 h-7" aria-hidden="true" />
              )}
            </div>
            <p className="text-sm font-medium text-white leading-relaxed">{cameraError}</p>
            <button
              type="button"
              onClick={() => {
                handleClose();
                onFallbackNativeCamera(mode);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FDE68A] hover:bg-[#F6D365] text-[#082B20] text-xs font-bold cursor-pointer"
            >
              <Smartphone className="w-4 h-4" aria-hidden="true" />
              <span>
                {mode === 'photo'
                  ? 'Ouvrir l’appareil photo du téléphone'
                  : 'Ouvrir la caméra vidéo du téléphone'}
              </span>
            </button>
          </div>
        ) : (
          <>
            <video
              ref={videoPreviewRef}
              playsInline
              muted
              autoPlay
              className={`w-full h-full object-cover ${
                facingMode === 'user' ? 'scale-x-[-1]' : ''
              }`}
            />
            {!cameraReady && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-white/80 text-xs font-medium">
                Ouverture de la caméra...
              </div>
            )}
            {mode === 'video' && isRecording && (
              <div className="absolute top-3 inset-x-4 max-w-xs mx-auto bg-black/65 backdrop-blur-sm border border-white/15 rounded-2xl px-3.5 py-2 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono text-white tabular-nums">
                  <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-[#FCA5A5]">
                    <span className="w-2 h-2 rounded-full bg-[#EF4444] animate-pulse" />
                    REC {formatDurationSec(recordSec)} / {formatDurationSec(MAX_CAMERA_VIDEO_SECONDS)}
                  </span>
                  <span>{formatFileSize(recordedBytes) || '0 Ko'} / 490 Ko</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/20 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-200 ${
                      sizePercent > 80 ? 'bg-[#EF4444]' : 'bg-[#FDE68A]'
                    }`}
                    style={{ width: `${sizePercent}%` }}
                  />
                </div>
              </div>
            )}
            {mode === 'video' && !isRecording && cameraReady && (
              <div className="absolute bottom-3 inset-x-4 text-center">
                <span className="inline-block px-3 py-1 rounded-full bg-black/60 text-white/90 text-[11px] font-medium">
                  Format léger (max {MAX_CAMERA_VIDEO_SECONDS} s · envoi direct garanti)
                  {audioMutedFallback ? ' · sans micro' : ''}
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Shutter / Preview Actions */}
      <div className="px-5 py-5 bg-gradient-to-t from-black/90 to-transparent flex items-center justify-center gap-4">
        {hasPreview ? (
          <div className="w-full max-w-sm flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={clearCapturedPreview}
              className="flex-1 inline-flex items-center justify-center gap-2 min-h-[46px] rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Reprendre</span>
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleConfirmSend()}
              className="flex-1 inline-flex items-center justify-center gap-2 min-h-[46px] rounded-xl bg-[#0F4C3A] hover:bg-[#15803D] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>
                {submitting
                  ? 'Envoi...'
                  : capturedPhoto
                    ? 'Envoyer la photo'
                    : `Envoyer (${formatFileSize(capturedVideo?.blob.size)})`}
              </span>
            </button>
          </div>
        ) : mode === 'photo' ? (
          <button
            type="button"
            disabled={!cameraReady}
            onClick={handleSnapPhoto}
            aria-label="Prendre la photo"
            className="w-[70px] h-[70px] rounded-full border-4 border-white flex items-center justify-center disabled:opacity-40 cursor-pointer active:scale-95 transition-transform"
          >
            <span className="w-14 h-14 rounded-full bg-white" />
          </button>
        ) : isRecording ? (
          <button
            type="button"
            onClick={handleStopVideoRecording}
            aria-label="Arrêter la vidéo"
            className="w-[70px] h-[70px] rounded-full border-4 border-white flex items-center justify-center bg-[#DC2626] cursor-pointer active:scale-95 transition-transform"
          >
            <Square className="w-6 h-6 text-white fill-white" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            disabled={!cameraReady}
            onClick={handleStartVideoRecording}
            aria-label="Démarrer la vidéo"
            className="w-[70px] h-[70px] rounded-full border-4 border-white flex items-center justify-center disabled:opacity-40 cursor-pointer active:scale-95 transition-transform"
          >
            <span className="w-14 h-14 rounded-full bg-[#DC2626]" />
          </button>
        )}
      </div>
    </div>
  );
}
