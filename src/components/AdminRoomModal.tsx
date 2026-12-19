import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  Camera,
  Download,
  ImagePlus,
  Link2,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Navigation,
  RefreshCw,
  ShieldCheck,
  Square,
  Star,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { isUserVerified, uploadRoomVideoToStorage } from '../firebase';
import {
  COORDINATOR_WHATSAPP_DISPLAY,
  KOLDA_QUARTIERS,
  ROOM_CATEGORY_LABELS,
  type Room,
  type RoomCategory,
  type UserProfile,
} from '../types';
import {
  captureVideoFrame,
  compressImageFile,
  formatVideoDuration,
  isValidVideoHttpsUrl,
  MAX_ROOM_PHOTOS,
  MAX_ROOM_VIDEO_BYTES,
  MAX_ROOM_VIDEO_DURATION_SEC,
  pickSupportedVideoMimeType,
  probeVideoFileDuration,
  triggerPhotoDownload,
  triggerVideoDownload,
} from '../utils/media';
import {
  buildLandlordToCoordinatorUrl,
  formatFcfa,
} from '../utils/whatsapp';

interface AdminRoomModalProps {
  open: boolean;
  user: User | null;
  userProfile?: UserProfile | null;
  myRooms: Room[];
  onClose: () => void;
  onSignIn: () => Promise<void>;
  onOpenAuthPage?: () => void;
  onReloadUser?: () => Promise<void>;
  onResendVerification?: () => Promise<void>;
  onCreateRoom: (room: Omit<Room, 'id' | 'inFirestore'>) => Promise<void>;
  onToggleAvailability: (room: Room) => Promise<void>;
  onDeleteRoom: (room: Room) => Promise<void>;
}

const IMAGE_PRESETS = [
  {
    label: 'Chambre Confort Climatisée',
    url: '/src/assets/images/room_chambre_confort_1797448418451.jpg',
  },
  {
    label: 'Studio Meublé',
    url: '/src/assets/images/room_studio_meuble_1797448420476.jpg',
  },
  {
    label: 'Maison / Suite Familiale',
    url: '/src/assets/images/room_suite_familiale_1797448419506.jpg',
  },
  {
    label: 'Chambre Ventilée',
    url: '/src/assets/images/room_chambre_ventilee_1797448419444.jpg',
  },
];

const MAX_PHOTOS = MAX_ROOM_PHOTOS;

export function AdminRoomModal({
  open,
  user,
  userProfile,
  myRooms,
  onClose,
  onSignIn,
  onOpenAuthPage,
  onReloadUser,
  onResendVerification,
  onCreateRoom,
  onToggleAvailability,
  onDeleteRoom,
}: AdminRoomModalProps) {
  const [activeTab, setActiveTab] = useState<'publish' | 'manage'>('publish');
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);
  const [checkingVerify, setCheckingVerify] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<RoomCategory>('chambre_climatisee');
  const [neighborhood, setNeighborhood] = useState('Sikilo, Kolda');
  const [locationDetails, setLocationDetails] = useState('');
  const [locationCoords, setLocationCoords] = useState('');
  const [locatingGps, setLocatingGps] = useState(false);

  const [priceMonthFcfa, setPriceMonthFcfa] = useState('45000');
  const [priceNightFcfa, setPriceNightFcfa] = useState('0');
  const [surfaceM2, setSurfaceM2] = useState('20');
  const [capacity, setCapacity] = useState('2');
  const [description, setDescription] = useState('');
  const [amenitiesText, setAmenitiesText] = useState('');

  const [photos, setPhotos] = useState<string[]>([IMAGE_PRESETS[0].url]);
  const [hasCustomPhoto, setHasCustomPhoto] = useState(false);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraFileInputRef = useRef<HTMLInputElement | null>(null);
  const galleryFileInputRef = useRef<HTMLInputElement | null>(null);

  // Room tour video state (max 5 minutes)
  const [videoBlob, setVideoBlob] = useState<Blob | null>(null);
  const [videoExt, setVideoExt] = useState('mp4');
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string>('');
  const [videoDurationSec, setVideoDurationSec] = useState(0);
  const [videoLinkInput, setVideoLinkInput] = useState('');
  const [recordingVideo, setRecordingVideo] = useState(false);
  const [videoRecorderOpen, setVideoRecorderOpen] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [videoUploadProgress, setVideoUploadProgress] = useState<number | null>(null);
  const [videoStorageWarning, setVideoStorageWarning] = useState<string | null>(null);
  const [processingVideo, setProcessingVideo] = useState(false);

  const recorderVideoRef = useRef<HTMLVideoElement | null>(null);
  const recorderStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartMsRef = useRef<number>(0);
  const videoCameraFileInputRef = useRef<HTMLInputElement | null>(null);
  const videoGalleryFileInputRef = useRef<HTMLInputElement | null>(null);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  const stopVideoTimer = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  };

  const stopVideoRecorderStream = () => {
    stopVideoTimer();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore already-stopped recorder
      }
    }
    mediaRecorderRef.current = null;
    if (recorderStreamRef.current) {
      recorderStreamRef.current.getTracks().forEach((track) => track.stop());
      recorderStreamRef.current = null;
    }
    setRecordingVideo(false);
    setVideoRecorderOpen(false);
  };

  const clearSelectedVideo = () => {
    if (videoPreviewUrl) {
      URL.revokeObjectURL(videoPreviewUrl);
    }
    setVideoBlob(null);
    setVideoPreviewUrl('');
    setVideoDurationSec(0);
    setVideoStorageWarning(null);
    setVideoUploadProgress(null);
  };

  useEffect(() => {
    if (open && user && userProfile?.neighborhood && KOLDA_QUARTIERS.includes(userProfile.neighborhood)) {
      setNeighborhood(userProfile.neighborhood);
    }
    if (!open) {
      stopCameraStream();
      stopVideoRecorderStream();
      setActiveTab('publish');
    }
    return () => {
      stopCameraStream();
      stopVideoRecorderStream();
    };
  }, [open, user, userProfile]);

  useEffect(() => {
    return () => {
      if (videoPreviewUrl) {
        URL.revokeObjectURL(videoPreviewUrl);
      }
    };
  }, [videoPreviewUrl]);

  if (!open) return null;

  const appendPhoto = (newUrl: string) => {
    setPhotos((prev) => {
      const base = !hasCustomPhoto ? [] : prev;
      return [...base, newUrl].slice(0, MAX_PHOTOS);
    });
    setHasCustomPhoto(true);
  };

  const handleOpenCamera = async () => {
    setErrorMsg(null);
    if (photos.length >= MAX_PHOTOS && hasCustomPhoto) {
      setErrorMsg(`Vous avez déjà ${MAX_PHOTOS} photos. Supprimez-en une pour en reprendre une autre.`);
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cameraFileInputRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      cameraFileInputRef.current?.click();
    }
  };

  const handleSnapFromVideo = () => {
    if (!videoRef.current) return;
    try {
      const dataUrl = captureVideoFrame(videoRef.current);
      appendPhoto(dataUrl);
      stopCameraStream();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la capture photo.');
    }
  };

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    setErrorMsg(null);
    setProcessingPhoto(true);
    try {
      const remainingSlots = !hasCustomPhoto ? MAX_PHOTOS : Math.max(0, MAX_PHOTOS - photos.length);
      if (remainingSlots === 0) {
        setErrorMsg(`Maximum ${MAX_PHOTOS} photos par logement atteint.`);
        return;
      }
      const selected = files.slice(0, remainingSlots);
      const compressedList: string[] = [];
      for (const file of selected) {
        const compressed = await compressImageFile(file);
        compressedList.push(compressed);
      }
      setPhotos((prev) => {
        const base = !hasCustomPhoto ? [] : prev;
        return [...base, ...compressedList].slice(0, MAX_PHOTOS);
      });
      setHasCustomPhoto(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Impossible de charger l'image.");
    } finally {
      setProcessingPhoto(false);
    }
  };

  const handleRemovePhoto = (index: number) => {
    setPhotos((prev) => {
      const next = prev.filter((_, i) => i !== index);
      if (next.length === 0) {
        setHasCustomPhoto(false);
        return [IMAGE_PRESETS[0].url];
      }
      return next;
    });
  };

  const handleSetPrimaryPhoto = (index: number) => {
    if (index === 0) return;
    setPhotos((prev) => {
      const target = prev[index];
      if (!target) return prev;
      return [target, ...prev.filter((_, i) => i !== index)];
    });
  };

  const applyLocalVideo = (blob: Blob, durationSec: number, ext: string) => {
    if (videoPreviewUrl) {
      URL.revokeObjectURL(videoPreviewUrl);
    }
    const nextUrl = URL.createObjectURL(blob);
    setVideoBlob(blob);
    setVideoExt(ext);
    setVideoPreviewUrl(nextUrl);
    setVideoDurationSec(Math.min(MAX_ROOM_VIDEO_DURATION_SEC, Math.max(0, Math.round(durationSec))));
    setVideoStorageWarning(null);
    setVideoLinkInput('');
  };

  const handleOpenVideoRecorder = async () => {
    setErrorMsg(null);
    setVideoStorageWarning(null);
    stopCameraStream();

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      videoCameraFileInputRef.current?.click();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: true,
      });
      recorderStreamRef.current = stream;
      setVideoRecorderOpen(true);
      setRecordingSeconds(0);
      requestAnimationFrame(() => {
        if (recorderVideoRef.current) {
          recorderVideoRef.current.srcObject = stream;
        }
      });
    } catch {
      // Fallback to native phone camera app (video mode)
      videoCameraFileInputRef.current?.click();
    }
  };

  const handleStartVideoRecording = () => {
    const stream = recorderStreamRef.current;
    if (!stream || recordingVideo) return;
    setErrorMsg(null);
    recordedChunksRef.current = [];
    const chosen = pickSupportedVideoMimeType();
    try {
      const recorder = new MediaRecorder(
        stream,
        chosen ? { mimeType: chosen.mimeType, videoBitsPerSecond: 900_000 } : undefined
      );
      const ext = chosen?.ext || 'webm';
      mediaRecorderRef.current = recorder;
      recordStartMsRef.current = Date.now();
      setRecordingSeconds(0);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          recordedChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        stopVideoTimer();
        const elapsedSec = Math.max(1, Math.round((Date.now() - recordStartMsRef.current) / 1000));
        const blobType = chosen?.mimeType.split(';')[0] || 'video/webm';
        const blob = new Blob(recordedChunksRef.current, { type: blobType });
        recordedChunksRef.current = [];

        if (recorderStreamRef.current) {
          recorderStreamRef.current.getTracks().forEach((t) => t.stop());
          recorderStreamRef.current = null;
        }
        setRecordingVideo(false);
        setVideoRecorderOpen(false);

        if (blob.size === 0) {
          setErrorMsg('Aucune vidéo enregistrée. Réessayez.');
          return;
        }
        if (blob.size > MAX_ROOM_VIDEO_BYTES) {
          setErrorMsg('La vidéo dépasse 50 Mo. Enregistrez une séquence plus courte.');
          return;
        }
        applyLocalVideo(blob, Math.min(elapsedSec, MAX_ROOM_VIDEO_DURATION_SEC), ext);
      };

      recorder.start(500);
      setRecordingVideo(true);
      recordTimerRef.current = window.setInterval(() => {
        const secs = Math.floor((Date.now() - recordStartMsRef.current) / 1000);
        setRecordingSeconds(secs);
        if (secs >= MAX_ROOM_VIDEO_DURATION_SEC) {
          if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
          }
        }
      }, 250);
    } catch {
      stopVideoRecorderStream();
      videoCameraFileInputRef.current?.click();
    }
  };

  const handleStopVideoRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      stopVideoRecorderStream();
    }
  };

  const handleVideoFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setVideoStorageWarning(null);
    if (!file.type.startsWith('video/')) {
      setErrorMsg('Veuillez sélectionner un fichier vidéo valide (MP4, WebM, MOV).');
      return;
    }
    if (file.size > MAX_ROOM_VIDEO_BYTES) {
      setErrorMsg('Cette vidéo dépasse 50 Mo. Choisissez une vidéo plus légère (5 min max).');
      return;
    }

    setProcessingVideo(true);
    try {
      const durationSec = await probeVideoFileDuration(file);
      if (durationSec > MAX_ROOM_VIDEO_DURATION_SEC + 1) {
        setErrorMsg(
          `Cette vidéo dure ${formatVideoDuration(durationSec)}. La limite maximale est de 5 minutes (05:00).`
        );
        return;
      }
      const extMatch = file.name.match(/\.([a-z0-9]+)$/i);
      const ext = extMatch?.[1]?.toLowerCase() || (file.type.includes('webm') ? 'webm' : 'mp4');
      applyLocalVideo(file, durationSec, ext);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de lire cette vidéo.');
    } finally {
      setProcessingVideo(false);
    }
  };

  const handleDetectGps = () => {
    setErrorMsg(null);
    if (!navigator.geolocation) {
      setErrorMsg('La géolocalisation n’est pas disponible sur cet appareil.');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        setLocationCoords(`${lat},${lng}`);
        setLocatingGps(false);
      },
      () => {
        setErrorMsg('Position GPS refusée ou indisponible. Vous pouvez saisir le quartier et un repère.');
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (title.trim().length < 3) {
      setErrorMsg('Ajoutez un titre court (au moins 3 caractères).');
      return;
    }
    if (neighborhood.trim().length < 2) {
      setErrorMsg('Indiquez le quartier à Kolda.');
      return;
    }
    if (!acceptedTerms) {
      setErrorMsg('Veuillez confirmer que les échanges passent par le 77 938 52 43.');
      return;
    }

    const month = Math.max(5000, parseInt(priceMonthFcfa, 10) || 45000);
    const night = Math.max(0, parseInt(priceNightFcfa, 10) || 0);
    const surface = Math.max(6, Math.min(1000, parseInt(surfaceM2, 10) || 20));
    const cap = Math.max(1, Math.min(20, parseInt(capacity, 10) || 2));
    const amenities = amenitiesText
      .split(',')
      .map((s) => s.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 10);

    const trimmedDesc = description.trim();
    const fallbackDesc = `${ROOM_CATEGORY_LABELS[category]} disponible à ${neighborhood.trim()}${
      locationDetails.trim() ? ` (${locationDetails.trim()})` : ''
    }. Pour visiter ou louer, contactez uniquement Le Labyrinthe Kolda au ${COORDINATOR_WHATSAPP_DISPLAY}.`;
    const finalDescription = (trimmedDesc.length >= 10 ? trimmedDesc : fallbackDesc).slice(0, 800);

    const trimmedVideoLink = videoLinkInput.trim();
    if (!videoBlob && trimmedVideoLink && !isValidVideoHttpsUrl(trimmedVideoLink)) {
      setErrorMsg('Le lien vidéo doit commencer par https:// (YouTube, Google Drive, TikTok, etc.).');
      return;
    }

    const primaryImage = photos[0] || IMAGE_PRESETS[0].url;
    const galleryUrls = photos.slice(1, MAX_PHOTOS);

    setSaving(true);
    setVideoStorageWarning(null);
    let finalVideoUrl = trimmedVideoLink;
    let finalVideoDuration = videoDurationSec;

    try {
      if (videoBlob && user) {
        setVideoUploadProgress(0);
        try {
          finalVideoUrl = await uploadRoomVideoToStorage(
            videoBlob,
            user.uid,
            videoExt,
            (pct) => setVideoUploadProgress(pct)
          );
        } catch (uploadErr) {
          setVideoUploadProgress(null);
          setSaving(false);
          const errCode =
            typeof uploadErr === 'object' && uploadErr !== null && 'code' in uploadErr
              ? String((uploadErr as { code: unknown }).code)
              : uploadErr instanceof Error
                ? uploadErr.message
                : '';
          const storageHint =
            errCode.includes('storage/unauthorized') ||
            errCode.includes('storage/bucket-not-found') ||
            errCode.includes('storage/retry-limit-exceeded') ||
            errCode === 'STORAGE_TIMEOUT'
              ? 'Le stockage vidéo direct Firebase Storage n’est pas encore activé ou autorisé sur ce projet.'
              : 'L’envoi direct de la vidéo a échoué (connexion lente ou stockage indisponible).';
          setVideoStorageWarning(
            `${storageHint} Vous pouvez télécharger votre vidéo pour la mettre sur YouTube/Google Drive et coller son lien HTTPS ci-dessous, ou la retirer pour publier les 5 photos tout de suite.`
          );
          return;
        }
      } else if (!videoBlob) {
        finalVideoDuration = 0;
      }

      await onCreateRoom({
        title: title.trim().slice(0, 100),
        category,
        neighborhood: neighborhood.trim().slice(0, 80),
        locationDetails: locationDetails.trim().slice(0, 200),
        locationCoords: locationCoords.trim().slice(0, 60),
        priceMonthFcfa: month,
        priceNightFcfa: night,
        surfaceM2: surface,
        capacity: cap,
        description: finalDescription,
        amenities,
        imageUrl: primaryImage,
        galleryUrls,
        videoUrl: finalVideoUrl.slice(0, 500),
        videoDurationSec: Math.max(0, Math.min(MAX_ROOM_VIDEO_DURATION_SEC, Math.round(finalVideoDuration))),
        available: true,
        verifiedOnSite: false,
        contactName: '',
        contactPhone: '',
      });
      setTitle('');
      setLocationDetails('');
      setLocationCoords('');
      setDescription('');
      setAmenitiesText('');
      setPhotos([IMAGE_PRESETS[0].url]);
      setHasCustomPhoto(false);
      clearSelectedVideo();
      setVideoLinkInput('');
      setAcceptedTerms(false);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la publication.');
    } finally {
      setVideoUploadProgress(null);
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14171A]/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-room-modal-title"
      onClick={onClose}
    >
      <div
        className="bg-white border border-[#E4E7E5] rounded-xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-[#E4E7E5]">
          <div>
            <h2 id="admin-room-modal-title" className="font-display text-xl font-semibold text-[#14171A]">
              Espace Bailleur — Le Labyrinthe Kolda
            </h2>
            <p className="text-xs text-[#525C58] mt-0.5">
              Publiez jusqu’à 5 photos HD et une vidéo (5 min max) en toute confidentialité ({COORDINATOR_WHATSAPP_DISPLAY}).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#525C58] hover:text-[#14171A] rounded-lg hover:bg-[#F1F3F2] cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!user ? (
          <div className="py-6 space-y-5">
            <div className="p-4 bg-[#F7F8F7] border border-[#E4E7E5] rounded-xl space-y-2 text-xs text-[#525C58] leading-relaxed">
              <div className="font-semibold text-[#14171A] text-sm">
                Inscription & Mise en relation des bailleurs
              </div>
              <p>
                Lorsque vous publiez une chambre ou une maison sur Le Labyrinthe Kolda, votre numéro personnel est stocké de façon isolée et n’apparaît jamais au public : les locataires intéressés contactent d’abord notre responsable au <strong className="font-mono text-[#14171A]">{COORDINATOR_WHATSAPP_DISPLAY}</strong> qui organise la visite et le règlement en liquide après accord.
              </p>
              <p>
                Une commission d’intermédiation (bénéfice de mise en relation convenu ensemble) s’applique uniquement lorsqu’une location est conclue grâce à la plateforme.
              </p>
            </div>

            <div className="text-center space-y-3">
              <Lock className="w-7 h-7 text-[#0F4C3A] mx-auto" aria-hidden="true" />
              <p className="text-sm font-medium text-[#14171A]">
                Connectez-vous en un clic pour photographier et publier votre chambre
              </p>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onSignIn}
                  className="px-5 py-2.5 bg-[#0F4C3A] text-white text-xs font-medium rounded-lg hover:bg-[#0B3A2C] transition-colors cursor-pointer"
                >
                  Continuer avec Google
                </button>
                {onOpenAuthPage && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAuthPage();
                    }}
                    className="px-4 py-2.5 bg-[#F7F8F7] border border-[#E4E7E5] text-[#14171A] text-xs font-medium rounded-lg hover:bg-[#F1F3F2] transition-colors cursor-pointer"
                  >
                    WhatsApp ou E-mail
                  </button>
                )}
                <a
                  href={buildLandlordToCoordinatorUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#15803D] text-white text-xs font-medium rounded-lg hover:bg-[#116430] transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>WhatsApp ({COORDINATOR_WHATSAPP_DISPLAY})</span>
                </a>
              </div>
            </div>
          </div>
        ) : !isUserVerified(user) ? (
          <div className="py-6 space-y-4">
            <div className="p-4 bg-[#F7F8F7] border border-[#E4E7E5] rounded-xl space-y-2 text-xs text-[#525C58] leading-relaxed">
              <div className="flex items-center gap-2 font-semibold text-[#14171A] text-sm">
                <Mail className="w-4 h-4 text-[#0F4C3A]" aria-hidden="true" />
                <span>Validation de votre e-mail requise avant publication</span>
              </div>
              <p>
                Un lien de confirmation a été envoyé à <strong className="text-[#14171A]">{user.email}</strong>. Cliquez sur ce lien dans votre boîte Gmail/e-mail puis actualisez ici pour publier votre chambre.
              </p>
              {verifyMsg && (
                <p className="text-[#0F4C3A] font-medium">{verifyMsg}</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {onReloadUser && (
                <button
                  type="button"
                  disabled={checkingVerify}
                  onClick={async () => {
                    setCheckingVerify(true);
                    setVerifyMsg(null);
                    try {
                      await onReloadUser();
                      setVerifyMsg('Statut vérifié.');
                    } finally {
                      setCheckingVerify(false);
                    }
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0F4C3A] text-white text-xs font-medium rounded-lg hover:bg-[#0B3A2C] disabled:opacity-60 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>J’ai validé mon e-mail</span>
                </button>
              )}
              {onResendVerification && (
                <button
                  type="button"
                  disabled={checkingVerify}
                  onClick={async () => {
                    setCheckingVerify(true);
                    setVerifyMsg(null);
                    try {
                      await onResendVerification();
                      setVerifyMsg('Lien renvoyé ! Consultez votre boîte mail.');
                    } finally {
                      setCheckingVerify(false);
                    }
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-white border border-[#E4E7E5] text-[#14171A] text-xs font-medium rounded-lg hover:bg-[#F7F8F7] disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Renvoyer l’e-mail</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-4">
            {/* Tabs: Publier | Mes annonces */}
            <div className="inline-flex items-center gap-1 p-1 bg-[#F1F3F2] rounded-lg mb-5">
              <button
                type="button"
                onClick={() => setActiveTab('publish')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  activeTab === 'publish'
                    ? 'bg-white text-[#14171A] shadow-sm'
                    : 'text-[#525C58] hover:text-[#14171A]'
                }`}
              >
                Publier une chambre
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('manage')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer tabular-nums ${
                  activeTab === 'manage'
                    ? 'bg-white text-[#14171A] shadow-sm'
                    : 'text-[#525C58] hover:text-[#14171A]'
                }`}
              >
                Mes annonces ({myRooms.length})
              </button>
            </div>

            {activeTab === 'manage' ? (
              <div className="space-y-3">
                {myRooms.length === 0 ? (
                  <div className="p-8 text-center border border-[#E4E7E5] rounded-xl bg-[#F7F8F7] space-y-3">
                    <p className="text-sm font-medium text-[#14171A]">
                      Vous n’avez pas encore publié de chambre avec ce compte
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('publish')}
                      className="px-4 py-2 bg-[#0F4C3A] text-white text-xs font-medium rounded-lg hover:bg-[#0B3A2C] cursor-pointer"
                    >
                      Publier ma première chambre
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-[#E4E7E5] border border-[#E4E7E5] rounded-xl overflow-hidden">
                    {myRooms.map((room) => (
                      <div
                        key={room.id}
                        className="p-4 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={room.imageUrl}
                            alt={room.title}
                            className="w-16 h-12 rounded-lg object-cover shrink-0 bg-[#F1F3F2]"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-[#14171A] truncate">
                              {room.title}
                            </div>
                            <div className="text-xs text-[#525C58] flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                              <span>{room.neighborhood}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono font-medium text-[#14171A]">
                                {formatFcfa(room.priceMonthFcfa)}/mois
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className={room.available ? 'text-[#0F4C3A]' : 'text-[#8C3B2B]'}>
                                {room.available ? 'Disponible' : 'Occupée'}
                              </span>
                              {room.verifiedOnSite && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1 text-[#0F4C3A]">
                                    <ShieldCheck className="w-3 h-3" />
                                    <span>Vérifié</span>
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => onToggleAvailability(room)}
                            className="px-3 py-1.5 bg-[#F1F3F2] text-[#14171A] text-xs font-medium rounded-lg hover:bg-[#E4E7E5] cursor-pointer"
                          >
                            {room.available ? 'Marquer occupée' : 'Marquer libre'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteRoom(room)}
                            className="p-2 text-[#525C58] hover:text-[#8C3B2B] rounded-lg hover:bg-[#F7F8F7] cursor-pointer"
                            aria-label={`Supprimer ${room.title}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                {/* 1. Multi-Photo Capture & Upload Section (up to 5 photos) */}
                <div className="p-4 bg-[#F7F8F7] border border-[#E4E7E5] rounded-xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#14171A]">
                      1. Photos de la chambre, studio ou maison ({hasCustomPhoto ? photos.length : 0} / {MAX_PHOTOS})
                    </span>
                    {hasCustomPhoto && photos[0] && (
                      <button
                        type="button"
                        onClick={() =>
                          triggerPhotoDownload(photos[0], `${title.trim() || 'logement-kolda'}.jpg`)
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C3A] hover:underline cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Télécharger</span>
                      </button>
                    )}
                  </div>

                  <input
                    ref={cameraFileInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleFileSelected}
                    className="hidden"
                  />
                  <input
                    ref={galleryFileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleFileSelected}
                    className="hidden"
                  />

                  {cameraOpen ? (
                    <div className="space-y-3">
                      <div className="relative aspect-[4/3] w-full bg-[#14171A] rounded-lg overflow-hidden">
                        <video
                          ref={videoRef}
                          autoPlay
                          playsInline
                          muted
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={stopCameraStream}
                          className="px-4 py-2 bg-white border border-[#E4E7E5] text-xs font-medium rounded-lg hover:bg-[#F1F3F2] cursor-pointer"
                        >
                          Fermer la caméra
                        </button>
                        <button
                          type="button"
                          onClick={handleSnapFromVideo}
                          className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F4C3A] text-white text-xs font-medium rounded-lg hover:bg-[#0B3A2C] cursor-pointer"
                        >
                          <Camera className="w-4 h-4" aria-hidden="true" />
                          <span>
                            Capturer ({hasCustomPhoto ? Math.min(MAX_PHOTOS, photos.length + 1) : 1}/{MAX_PHOTOS})
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                        <div className="sm:col-span-5 aspect-[4/3] bg-[#E4E7E5] rounded-lg overflow-hidden border border-[#E4E7E5]">
                          <img
                            src={photos[0]}
                            alt="Photo principale du logement"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="sm:col-span-7 flex flex-col gap-2.5">
                          <button
                            type="button"
                            disabled={processingPhoto}
                            onClick={handleOpenCamera}
                            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F4C3A] text-white text-xs font-medium rounded-lg hover:bg-[#0B3A2C] transition-colors cursor-pointer"
                          >
                            <Camera className="w-4 h-4" aria-hidden="true" />
                            <span>
                              {processingPhoto
                                ? 'Compression HD...'
                                : hasCustomPhoto
                                  ? 'Prendre une autre photo'
                                  : 'Photographier la chambre'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={processingPhoto}
                            onClick={() => galleryFileInputRef.current?.click()}
                            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-[#E4E7E5] text-[#14171A] text-xs font-medium rounded-lg hover:bg-[#F1F3F2] transition-colors cursor-pointer"
                          >
                            <ImagePlus className="w-4 h-4 text-[#0F4C3A]" aria-hidden="true" />
                            <span>Importer jusqu’à {MAX_PHOTOS} photos du téléphone</span>
                          </button>

                          <select
                            aria-label="Ou choisir une photo type"
                            value={hasCustomPhoto ? '' : photos[0]}
                            onChange={(e) => {
                              if (e.target.value) {
                                setPhotos([e.target.value]);
                                setHasCustomPhoto(false);
                              }
                            }}
                            className="px-3 py-2 bg-white border border-[#E4E7E5] rounded-lg text-xs text-[#525C58]"
                          >
                            <option value="">
                              {hasCustomPhoto
                                ? `${photos.length} photo(s) personnelle(s) chargée(s)`
                                : 'Ou choisir un aperçu modèle'}
                            </option>
                            {IMAGE_PRESETS.map((p) => (
                              <option key={p.url} value={p.url}>
                                Modèle : {p.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {hasCustomPhoto && photos.length > 0 && (
                        <div className="grid grid-cols-5 gap-2 pt-1">
                          {photos.map((photo, idx) => (
                            <div
                              key={`upload-thumb-${idx}`}
                              className="relative aspect-[4/3] rounded-lg overflow-hidden border border-[#E4E7E5] bg-white"
                            >
                              <img
                                src={photo}
                                alt={`Photo ${idx + 1}`}
                                className="w-full h-full object-cover"
                              />
                              <div className="absolute inset-x-1 bottom-1 flex items-center justify-between gap-1">
                                {idx === 0 ? (
                                  <span className="px-1.5 py-0.5 rounded bg-[#0F4C3A] text-white text-[10px] font-medium">
                                    Principale
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleSetPrimaryPhoto(idx)}
                                    className="p-1 rounded bg-black/65 text-white hover:bg-[#0F4C3A] cursor-pointer"
                                    title="Définir comme photo principale"
                                    aria-label="Définir comme photo principale"
                                  >
                                    <Star className="w-3 h-3" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleRemovePhoto(idx)}
                                  className="p-1 rounded bg-black/65 text-white hover:bg-[#8C3B2B] cursor-pointer"
                                  aria-label={`Supprimer photo ${idx + 1}`}
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 2. Short Tour Video Section (optional, up to 5 minutes) */}
                <div className="p-4 bg-[#F7F8F7] border border-[#E4E7E5] rounded-xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#14171A]">
                      <Video className="w-3.5 h-3.5 text-[#0F4C3A]" aria-hidden="true" />
                      <span>2. Vidéo de visite (facultative · 5 min max)</span>
                    </span>
                    {videoBlob && (
                      <span className="font-mono text-[11px] font-semibold text-[#0F4C3A] tabular-nums">
                        {videoDurationSec > 0 ? `${formatVideoDuration(videoDurationSec)} · ` : ''}
                        {(videoBlob.size / (1024 * 1024)).toFixed(1)} Mo
                      </span>
                    )}
                  </div>

                  <input
                    ref={videoCameraFileInputRef}
                    type="file"
                    accept="video/*"
                    capture="environment"
                    onChange={handleVideoFileSelected}
                    className="hidden"
                  />
                  <input
                    ref={videoGalleryFileInputRef}
                    type="file"
                    accept="video/*"
                    onChange={handleVideoFileSelected}
                    className="hidden"
                  />

                  {videoRecorderOpen ? (
                    <div className="space-y-3">
                      <div className="relative aspect-video w-full bg-black rounded-lg overflow-hidden">
                        <video
                          ref={recorderVideoRef}
                          autoPlay
                          playsInline
                          muted
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/70 text-white text-[11px] font-mono tabular-nums">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              recordingVideo ? 'bg-[#DC2626] animate-pulse' : 'bg-white/60'
                            }`}
                          />
                          <span>
                            {formatVideoDuration(recordingSeconds)} / 05:00
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={stopVideoRecorderStream}
                          className="px-4 py-2 bg-white border border-[#E4E7E5] text-xs font-medium rounded-lg hover:bg-[#F1F3F2] cursor-pointer"
                        >
                          Fermer
                        </button>
                        {!recordingVideo ? (
                          <button
                            type="button"
                            onClick={handleStartVideoRecording}
                            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            <Video className="w-4 h-4" aria-hidden="true" />
                            <span>Démarrer l’enregistrement</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleStopVideoRecording}
                            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                            <span>Terminer ({formatVideoDuration(recordingSeconds)})</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ) : videoPreviewUrl ? (
                    <div className="space-y-2.5">
                      <div className="aspect-video w-full bg-black rounded-lg overflow-hidden border border-[#E4E7E5]">
                        <video
                          src={videoPreviewUrl}
                          controls
                          playsInline
                          className="w-full h-full object-contain"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            triggerVideoDownload(
                              videoBlob || videoPreviewUrl,
                              `${title.trim() || 'visite-logement-kolda'}.${videoExt}`
                            )
                          }
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F4C3A] hover:underline cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Télécharger la vidéo</span>
                        </button>
                        <button
                          type="button"
                          onClick={clearSelectedVideo}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#8C3B2B] hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Retirer la vidéo</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={processingVideo}
                        onClick={handleOpenVideoRecorder}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F4C3A] text-white text-xs font-medium rounded-lg hover:bg-[#0B3A2C] transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <Video className="w-4 h-4" aria-hidden="true" />
                        <span>{processingVideo ? 'Vérification...' : 'Filmer une vidéo (5 min max)'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={processingVideo}
                        onClick={() => videoGalleryFileInputRef.current?.click()}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-[#E4E7E5] text-[#14171A] text-xs font-medium rounded-lg hover:bg-[#F1F3F2] transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <Upload className="w-4 h-4 text-[#0F4C3A]" aria-hidden="true" />
                        <span>Importer une vidéo (5 min max)</span>
                      </button>
                    </div>
                  )}

                  {!videoBlob && (
                    <div className="pt-1 space-y-1">
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#525C58]">
                        <Link2 className="w-3 h-3 text-[#0F4C3A]" aria-hidden="true" />
                        <span>Ou coller un lien vidéo (YouTube, Google Drive, TikTok, Facebook)</span>
                      </label>
                      <input
                        type="url"
                        value={videoLinkInput}
                        onChange={(e) => setVideoLinkInput(e.target.value)}
                        placeholder="https://youtu.be/... ou https://drive.google.com/..."
                        className="w-full px-3 py-2 bg-white border border-[#E4E7E5] rounded-lg text-xs text-[#14171A]"
                      />
                    </div>
                  )}

                  {videoUploadProgress !== null && (
                    <div className="space-y-1 pt-1">
                      <div className="flex items-center justify-between text-[11px] font-medium text-[#0F4C3A] tabular-nums">
                        <span>Envoi de la vidéo en cours...</span>
                        <span>{videoUploadProgress}%</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#DCE4E0] overflow-hidden">
                        <div
                          className="h-full bg-[#0F4C3A] transition-all duration-150"
                          style={{ width: `${videoUploadProgress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {videoStorageWarning && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-[#FEF3C7] border border-[#F59E0B]/40 text-xs text-[#78350F] space-y-2"
                    >
                      <p className="leading-relaxed">{videoStorageWarning}</p>
                      <div className="flex flex-wrap items-center gap-3">
                        {videoBlob && (
                          <button
                            type="button"
                            onClick={() =>
                              triggerVideoDownload(
                                videoBlob,
                                `${title.trim() || 'visite-logement-kolda'}.${videoExt}`
                              )
                            }
                            className="font-semibold underline cursor-pointer"
                          >
                            Télécharger la vidéo
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={clearSelectedVideo}
                          className="font-semibold text-[#0F4C3A] underline cursor-pointer"
                        >
                          Retirer et publier les photos
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* 2. Essential Info (Zero owner phone on publication) */}
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                    <div className="min-w-0">
                      <label className="block text-[11px] sm:text-xs font-medium text-[#14171A] mb-1 truncate">
                        Titre de l’annonce
                      </label>
                      <input
                        type="text"
                        required
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="Ex : Chambre climatisée"
                        className="w-full min-w-0 px-2.5 sm:px-3 py-2 border border-[#E4E7E5] rounded-lg text-[13px] sm:text-sm"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[11px] sm:text-xs font-medium text-[#14171A] mb-1 truncate">
                        Type de bien
                      </label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value as RoomCategory)}
                        className="w-full min-w-0 px-2 sm:px-3 py-2 border border-[#E4E7E5] rounded-lg text-[13px] sm:text-sm bg-white"
                      >
                        {Object.entries(ROOM_CATEGORY_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] sm:text-xs font-medium text-[#14171A] mb-1">
                      Prix par mois (FCFA)
                    </label>
                    <input
                      type="number"
                      min={5000}
                      required
                      value={priceMonthFcfa}
                      onChange={(e) => setPriceMonthFcfa(e.target.value)}
                      className="w-full px-3 py-2 border border-[#E4E7E5] rounded-lg font-mono text-sm tabular-nums"
                    />
                  </div>
                </div>

                {/* 3. Essential Location Section */}
                <div className="p-3.5 sm:p-4 bg-[#F7F8F7] border border-[#E4E7E5] rounded-xl space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#14171A]">
                      <MapPin className="w-3.5 h-3.5 text-[#0F4C3A]" aria-hidden="true" />
                      <span>3. Localisation</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleDetectGps}
                      disabled={locatingGps}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E4E7E5] text-xs font-medium text-[#0F4C3A] rounded-lg hover:bg-[#F1F3F2] cursor-pointer whitespace-nowrap"
                    >
                      <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{locatingGps ? 'Localisation...' : 'Ma position GPS'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                    <div className="min-w-0">
                      <label className="block text-[11px] sm:text-xs font-medium text-[#14171A] mb-1 truncate">
                        Quartier à Kolda
                      </label>
                      <input
                        type="text"
                        list="kolda-quartiers"
                        required
                        value={neighborhood}
                        onChange={(e) => setNeighborhood(e.target.value)}
                        placeholder="Ex : Sikilo, Kolda"
                        className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-white border border-[#E4E7E5] rounded-lg text-[13px] sm:text-sm"
                      />
                      <datalist id="kolda-quartiers">
                        {KOLDA_QUARTIERS.filter((q) => q !== 'Autre quartier').map((q) => (
                          <option key={q} value={q} />
                        ))}
                      </datalist>
                    </div>

                    <div className="min-w-0">
                      <label className="block text-[11px] sm:text-xs font-medium text-[#14171A] mb-1 truncate">
                        Repère précis
                      </label>
                      <input
                        type="text"
                        maxLength={200}
                        value={locationDetails}
                        onChange={(e) => setLocationDetails(e.target.value)}
                        placeholder="Ex : Près du marché"
                        className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-white border border-[#E4E7E5] rounded-lg text-[13px] sm:text-sm"
                      />
                    </div>
                  </div>

                  {locationCoords && (
                    <div className="text-xs text-[#0F4C3A] font-mono tabular-nums flex items-center justify-between gap-2">
                      <span>GPS enregistré : {locationCoords}</span>
                      <button
                        type="button"
                        onClick={() => setLocationCoords('')}
                        className="font-sans text-[#525C58] hover:text-[#14171A] underline cursor-pointer"
                      >
                        Effacer
                      </button>
                    </div>
                  )}
                </div>

                {/* 4. Optional Extra Details (collapsed by default) */}
                <details className="rounded-xl border border-[#E4E7E5] bg-white px-4 py-3">
                  <summary className="text-xs font-semibold text-[#525C58] hover:text-[#14171A] cursor-pointer select-none">
                    + Détails facultatifs (prix/nuit, surface, équipements, description)
                  </summary>
                  <div className="mt-3 pt-3 border-t border-[#E4E7E5] space-y-3">
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="min-w-0">
                        <label className="block text-[11px] font-medium text-[#14171A] mb-1 truncate">
                          Prix / nuit
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={priceNightFcfa}
                          onChange={(e) => setPriceNightFcfa(e.target.value)}
                          className="w-full min-w-0 px-2 py-2 border border-[#E4E7E5] rounded-lg font-mono text-xs tabular-nums"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-[11px] font-medium text-[#14171A] mb-1 truncate">
                          Surface (m²)
                        </label>
                        <input
                          type="number"
                          min={6}
                          max={1000}
                          value={surfaceM2}
                          onChange={(e) => setSurfaceM2(e.target.value)}
                          className="w-full min-w-0 px-2 py-2 border border-[#E4E7E5] rounded-lg font-mono text-xs tabular-nums"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-[11px] font-medium text-[#14171A] mb-1 truncate">
                          Personnes
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={capacity}
                          onChange={(e) => setCapacity(e.target.value)}
                          className="w-full min-w-0 px-2 py-2 border border-[#E4E7E5] rounded-lg font-mono text-xs tabular-nums"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-[#14171A] mb-1">
                        Équipements (séparés par des virgules)
                      </label>
                      <input
                        type="text"
                        value={amenitiesText}
                        onChange={(e) => setAmenitiesText(e.target.value)}
                        placeholder="Ex : Clim, Eau, Wi-Fi, Cour"
                        className="w-full px-3 py-2 border border-[#E4E7E5] rounded-lg text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-[#14171A] mb-1">
                        Description courte
                      </label>
                      <textarea
                        rows={2}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Eau/électricité, cour, accès..."
                        className="w-full px-3 py-2 border border-[#E4E7E5] rounded-lg text-xs resize-none"
                      />
                    </div>
                  </div>
                </details>

                {/* 5. Mandatory Mediator Rule — No Phone Number on Publication */}
                <div className="p-3.5 sm:p-4 bg-[#F7F8F7] border border-[#E4E7E5] rounded-xl space-y-2.5">
                  <p className="text-xs text-[#525C58] leading-relaxed">
                    <strong className="text-[#14171A]">Aucun numéro personnel sur l’annonce.</strong> Toute prise de contact avec les chercheurs de location passe uniquement par le gestionnaire au{' '}
                    <strong className="font-mono text-[#0F4C3A]">{COORDINATOR_WHATSAPP_DISPLAY}</strong>.
                  </p>
                  <label className="flex items-start gap-2.5 text-xs text-[#14171A] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => setAcceptedTerms(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-[#0F4C3A] rounded"
                    />
                    <span>
                      J’accepte de passer uniquement par Le Labyrinthe Kolda ({COORDINATOR_WHATSAPP_DISPLAY}) pour toute visite ou location.
                    </span>
                  </label>
                  <div>
                    <a
                      href={buildLandlordToCoordinatorUrl(title.trim())}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] hover:underline"
                    >
                      <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Écrire au gestionnaire ({COORDINATOR_WHATSAPP_DISPLAY})</span>
                    </a>
                  </div>
                </div>

                {errorMsg && (
                  <p className="text-xs font-medium text-[#8C3B2B]" role="alert">
                    {errorMsg}
                  </p>
                )}

                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 bg-[#F1F3F2] text-[#14171A] text-xs font-medium rounded-lg hover:bg-[#E4E7E5] cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={saving || processingPhoto || processingVideo || recordingVideo}
                    className="px-5 py-2.5 bg-[#0F4C3A] text-white text-xs font-medium rounded-lg hover:bg-[#0B3A2C] disabled:opacity-60 cursor-pointer"
                  >
                    {videoUploadProgress !== null
                      ? `Envoi vidéo ${videoUploadProgress}%...`
                      : saving
                        ? 'Publication...'
                        : 'Publier sur l’application'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
