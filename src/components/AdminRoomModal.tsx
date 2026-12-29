import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Crop,
  Download,
  ImagePlus,
  Layers,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Music2,
  Navigation,
  Pencil,
  RefreshCw,
  Scissors,
  ShieldCheck,
  Star,
  Trash2,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { isUserVerified } from '../firebase';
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
  MAX_ROOM_PHOTOS,
  triggerPhotoDownload,
} from '../utils/media';
import { PhotoEditorModal } from './PhotoEditorModal';
import { StoryYouTubePicker, type StoryMusicValue } from './StoryYouTubePicker';
import { VideoTrimmerModal } from './VideoTrimmerModal';
import {
  createBlobUrlFromDataUrl,
  getVideoMimeSubtype,
  isDataVideoUrl,
  probeVideoDataUrlPlayable,
} from '../utils/videoDataUrl';
import {
  buildLandlordToCoordinatorUrl,
  formatFcfa,
} from '../utils/whatsapp';
import { analyzeTextForSenegalPhoneNumbers } from '../utils/phoneDetector';
import { moderateMediaAgainstSenegalPhones } from '../utils/phoneModerationClient';
import {
  clampToMaxDigits,
  countDigits,
  hasTooManyDigits,
  MAX_ALLOWED_DIGITS,
} from '../utils/textGuard';

const EMPTY_ROOM_MUSIC: StoryMusicValue = {
  videoId: '',
  title: '',
  linkInput: '',
  durationSec: 0,
  startSec: 0,
  trackDurationSec: 0,
};

interface AdminRoomModalProps {
  open: boolean;
  user: User | null;
  userProfile?: UserProfile | null;
  myRooms: Room[];
  editingRoom?: Room | null;
  onClose: () => void;
  onSwitchToStory?: () => void;
  onSignIn: () => Promise<void>;
  onOpenAuthPage?: () => void;
  onReloadUser?: () => Promise<void>;
  onResendVerification?: () => Promise<void>;
  onCreateRoom: (room: Omit<Room, 'id' | 'inFirestore'>) => Promise<void>;
  onUpdateRoom?: (roomId: string, room: Omit<Room, 'id' | 'inFirestore' | 'ownerUid' | 'verifiedOnSite'>) => Promise<void>;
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
const MAX_ROOM_VIDEO_FILE_BYTES = 380 * 1024;
const MAX_ROOM_VIDEO_DATA_URL_CHARS = 480000;

function readVideoFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Impossible de lire ce fichier vidéo.'));
        return;
      }
      const commaIdx = reader.result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Format vidéo encodé invalide.'));
        return;
      }
      const header = reader.result.slice(0, commaIdx);
      const b64 = reader.result.slice(commaIdx + 1).replace(/\s+/g, '');
      if (b64.length < 1000) {
        reject(new Error('Fichier vidéo vide ou corrompu.'));
        return;
      }
      const baseMimeMatch = header.match(/^data:video\/(mp4|webm|quicktime|3gpp|m4v|x-m4v)/i);
      const subtype = baseMimeMatch ? baseMimeMatch[1].toLowerCase() : 'mp4';
      resolve(`data:video/${subtype};base64,${b64}`);
    };
    reader.onerror = () => reject(new Error('Erreur de lecture de la vidéo.'));
    reader.readAsDataURL(file);
  });
}

function probeRoomVideoDurationSec(file: File): Promise<number> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    const url = URL.createObjectURL(file);
    const done = (sec: number) => {
      video.src = '';
      URL.revokeObjectURL(url);
      resolve(sec);
    };
    video.onloadedmetadata = () => {
      const d = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      done(Math.max(0, d));
    };
    video.onerror = () => done(0);
    video.src = url;
  });
}

export function AdminRoomModal({
  open,
  user,
  userProfile,
  myRooms,
  editingRoom = null,
  onClose,
  onSwitchToStory,
  onSignIn,
  onOpenAuthPage,
  onReloadUser,
  onResendVerification,
  onCreateRoom,
  onUpdateRoom,
  onToggleAvailability,
  onDeleteRoom,
}: AdminRoomModalProps) {
  const [activeTab, setActiveTab] = useState<'publish' | 'manage'>('publish');
  const [localEditingRoom, setLocalEditingRoom] = useState<Room | null>(null);
  const [availableEdit, setAvailableEdit] = useState(true);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);
  const [checkingVerify, setCheckingVerify] = useState(false);

  const activeEditRoom = localEditingRoom ?? editingRoom;
  const isEditing = Boolean(activeEditRoom);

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
  const [photoEditSession, setPhotoEditSession] = useState<{
    queue: (File | string)[];
    index: number;
    replaceIndex?: number;
  } | null>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [roomMusic, setRoomMusic] = useState<StoryMusicValue>(EMPTY_ROOM_MUSIC);
  const [showMusicPicker, setShowMusicPicker] = useState(false);

  // Listing Visit Video (1 min max, auto-trimmed when longer/heavier)
  const [roomVideoUrl, setRoomVideoUrl] = useState('');
  const [roomVideoBlobUrl, setRoomVideoBlobUrl] = useState('');
  const [roomVideoPosterUrl, setRoomVideoPosterUrl] = useState('');
  const [roomVideoForceRaw, setRoomVideoForceRaw] = useState(false);
  const [roomVideoError, setRoomVideoError] = useState(false);
  const [roomVideoErrorDetail, setRoomVideoErrorDetail] = useState('');
  const [roomVideoHttpsInput, setRoomVideoHttpsInput] = useState('');
  const [roomVideoDurationSec, setRoomVideoDurationSec] = useState(0);
  const [roomVideoMuted, setRoomVideoMuted] = useState(false);
  const [rawRoomVideoFile, setRawRoomVideoFile] = useState<File | null>(null);
  const [pendingRoomVideoTrimFile, setPendingRoomVideoTrimFile] = useState<File | null>(null);
  const [processingRoomVideo, setProcessingRoomVideo] = useState(false);
  const [showVideoLinkInput, setShowVideoLinkInput] = useState(false);

  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const musicSectionRef = useRef<HTMLDivElement | null>(null);
  const cameraFileInputRef = useRef<HTMLInputElement | null>(null);
  const galleryFileInputRef = useRef<HTMLInputElement | null>(null);
  const roomVideoCameraInputRef = useRef<HTMLInputElement | null>(null);
  const roomVideoGalleryInputRef = useRef<HTMLInputElement | null>(null);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  const resetFormToEmpty = () => {
    setTitle('');
    setCategory('chambre_climatisee');
    setNeighborhood(
      userProfile?.neighborhood && KOLDA_QUARTIERS.includes(userProfile.neighborhood)
        ? userProfile.neighborhood
        : 'Sikilo, Kolda'
    );
    setLocationDetails('');
    setLocationCoords('');
    setPriceMonthFcfa('45000');
    setPriceNightFcfa('0');
    setSurfaceM2('20');
    setCapacity('2');
    setDescription('');
    setAmenitiesText('');
    setPhotos([IMAGE_PRESETS[0].url]);
    setHasCustomPhoto(false);
    setAvailableEdit(true);
    setAcceptedTerms(false);
    setRoomMusic(EMPTY_ROOM_MUSIC);
    setShowMusicPicker(false);
    setRoomVideoUrl('');
    setRoomVideoPosterUrl('');
    setRoomVideoForceRaw(false);
    setRoomVideoError(false);
    setRoomVideoErrorDetail('');
    setRoomVideoHttpsInput('');
    setRoomVideoDurationSec(0);
    setRoomVideoMuted(false);
    setRawRoomVideoFile(null);
    setPendingRoomVideoTrimFile(null);
    setShowVideoLinkInput(false);
    setErrorMsg(null);
  };

  const loadRoomIntoForm = (target: Room) => {
    setTitle(target.title || '');
    setCategory(target.category || 'chambre_climatisee');
    setNeighborhood(target.neighborhood || 'Sikilo, Kolda');
    setLocationDetails(target.locationDetails || '');
    setLocationCoords(target.locationCoords || '');
    setPriceMonthFcfa(String(target.priceMonthFcfa || 45000));
    setPriceNightFcfa(String(target.priceNightFcfa || 0));
    setSurfaceM2(String(target.surfaceM2 || 20));
    setCapacity(String(target.capacity || 2));
    setDescription(target.description || '');
    setAmenitiesText((target.amenities || []).join(', '));
    const roomPhotos = [target.imageUrl, ...(target.galleryUrls || [])].filter(Boolean);
    if (roomPhotos.length > 0) {
      setPhotos(roomPhotos.slice(0, MAX_PHOTOS));
      setHasCustomPhoto(true);
    } else {
      setPhotos([IMAGE_PRESETS[0].url]);
      setHasCustomPhoto(false);
    }
    setAvailableEdit(Boolean(target.available));
    setAcceptedTerms(true);
    if (target.youtubeVideoId) {
      setRoomMusic({
        videoId: target.youtubeVideoId,
        title: target.youtubeTitle || 'Musique YouTube',
        linkInput: `https://youtu.be/${target.youtubeVideoId}`,
        durationSec: 0,
        startSec: 0,
        trackDurationSec: 0,
      });
    } else {
      setRoomMusic(EMPTY_ROOM_MUSIC);
    }
    const existingVideo = (target.videoUrl || '').trim();
    if (/^https:\/\//i.test(existingVideo)) {
      setRoomVideoUrl('');
      setRoomVideoHttpsInput(existingVideo);
      setShowVideoLinkInput(true);
    } else {
      setRoomVideoUrl(existingVideo);
      setRoomVideoHttpsInput('');
      setShowVideoLinkInput(false);
    }
    setRoomVideoDurationSec(Math.max(0, Math.min(300, Math.round(target.videoDurationSec || 0))));
    setRoomVideoMuted(Boolean(target.videoMuted));
    setRawRoomVideoFile(null);
    setPendingRoomVideoTrimFile(null);
    setShowMusicPicker(false);
    setErrorMsg(null);
    setActiveTab('publish');
  };

  useEffect(() => {
    if (open) {
      if (editingRoom) {
        setLocalEditingRoom(null);
        loadRoomIntoForm(editingRoom);
      } else {
        setLocalEditingRoom(null);
        if (user && userProfile?.neighborhood && KOLDA_QUARTIERS.includes(userProfile.neighborhood)) {
          setNeighborhood(userProfile.neighborhood);
        }
      }
    }
    if (!open) {
      stopCameraStream();
      setPhotoEditSession(null);
      setPendingRoomVideoTrimFile(null);
      setLocalEditingRoom(null);
      setActiveTab('publish');
      resetFormToEmpty();
    }
    return () => {
      stopCameraStream();
    };
  }, [open, editingRoom, user?.uid, userProfile?.neighborhood]);

  useEffect(() => {
    if (!open) return;
    const handleBack = (e: Event) => {
      if (photoEditSession || pendingRoomVideoTrimFile || showMusicPicker) return;
      e.preventDefault();
      if (cameraOpen) {
        stopCameraStream();
        return;
      }
      onClose();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (photoEditSession || pendingRoomVideoTrimFile || showMusicPicker) return;
      e.preventDefault();
      if (cameraOpen) {
        stopCameraStream();
        return;
      }
      onClose();
    };
    window.addEventListener('lk-back-press', handleBack);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('lk-back-press', handleBack);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, photoEditSession, pendingRoomVideoTrimFile, showMusicPicker, cameraOpen, onClose]);

  // Decode data:video/... URLs inside useEffect so React StrictMode never revokes a reused blob URL
  useEffect(() => {
    setRoomVideoForceRaw(false);
    setRoomVideoError(false);
    setRoomVideoErrorDetail('');
    if (!roomVideoUrl || !isDataVideoUrl(roomVideoUrl)) {
      setRoomVideoBlobUrl('');
      return;
    }
    const blobUrl = createBlobUrlFromDataUrl(roomVideoUrl);
    setRoomVideoBlobUrl(blobUrl);
    return () => {
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
      }
    };
  }, [roomVideoUrl]);

  if (!open) return null;

  const customPhotosChars = photos.reduce(
    (sum, p) => sum + (/^data:image\//.test(p) ? p.length : 0),
    0
  );
  const roomVideoCharBudget = Math.max(
    180000,
    Math.min(MAX_ROOM_VIDEO_DATA_URL_CHARS, 880000 - customPhotosChars)
  );
  const activeRoomVideoUrl = roomVideoHttpsInput.trim() || roomVideoUrl.trim();
  const roomVideoIsDataUrl = isDataVideoUrl(activeRoomVideoUrl);
  const effectiveRoomVideoSrc = roomVideoIsDataUrl
    ? roomVideoForceRaw
      ? activeRoomVideoUrl
      : roomVideoBlobUrl
    : activeRoomVideoUrl;

  const handleRoomVideoSelected = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    const hasVideoExt = /\.(mp4|webm|mov|m4v|3gp)$/i.test(file.name);
    if (!file.type.startsWith('video/') && !hasVideoExt) {
      setErrorMsg('Veuillez choisir un fichier vidéo valide (MP4, WebM, MOV).');
      return;
    }

    setProcessingRoomVideo(true);
    try {
      setRawRoomVideoFile(file);
      const duration = await probeRoomVideoDurationSec(file);
      const needsTrimOrCompress =
        duration <= 0 || duration > 60 || file.size > MAX_ROOM_VIDEO_FILE_BYTES;

      if (needsTrimOrCompress) {
        setPendingRoomVideoTrimFile(file);
        return;
      }

      const dataUrl = await readVideoFileAsDataUrl(file);
      if (dataUrl.length > roomVideoCharBudget) {
        setPendingRoomVideoTrimFile(file);
        return;
      }

      const directProbe = await probeVideoDataUrlPlayable(dataUrl, 3000);
      if (!directProbe.ok) {
        setPendingRoomVideoTrimFile(file);
        return;
      }

      setRoomVideoUrl(dataUrl);
      setRoomVideoPosterUrl('');
      setRoomVideoHttpsInput('');
      setRoomVideoDurationSec(duration || Math.round(directProbe.duration) || 15);
    } catch {
      setPendingRoomVideoTrimFile(file);
    } finally {
      setProcessingRoomVideo(false);
    }
  };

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
    setProcessingPhoto(true);
    try {
      const dataUrl = captureVideoFrame(videoRef.current, 1280, 520000);
      stopCameraStream();
      setPhotoEditSession({ queue: [dataUrl], index: 0 });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la capture photo.');
    } finally {
      setProcessingPhoto(false);
    }
  };

  const handleFileSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    setErrorMsg(null);
    const remainingSlots = !hasCustomPhoto ? MAX_PHOTOS : Math.max(0, MAX_PHOTOS - photos.length);
    if (remainingSlots === 0) {
      setErrorMsg(`Maximum ${MAX_PHOTOS} photos par logement atteint.`);
      return;
    }
    const selected = files.slice(0, remainingSlots);
    if (selected.length > 0) {
      setPhotoEditSession({ queue: selected, index: 0 });
    }
  };

  const handleConfirmPhotoEdit = (editedDataUrl: string) => {
    if (!photoEditSession) return;
    if (photoEditSession.replaceIndex !== undefined) {
      const idx = photoEditSession.replaceIndex;
      setPhotos((prev) => prev.map((p, i) => (i === idx ? editedDataUrl : p)));
      setPhotoEditSession(null);
      return;
    }

    appendPhoto(editedDataUrl);
    const nextIdx = photoEditSession.index + 1;
    if (nextIdx < photoEditSession.queue.length) {
      setPhotoEditSession({ ...photoEditSession, index: nextIdx });
    } else {
      setPhotoEditSession(null);
    }
  };

  const handleSkipPhotoEdit = () => {
    if (!photoEditSession) return;
    const nextIdx = photoEditSession.index + 1;
    if (photoEditSession.replaceIndex === undefined && nextIdx < photoEditSession.queue.length) {
      setPhotoEditSession({ ...photoEditSession, index: nextIdx });
    } else {
      setPhotoEditSession(null);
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
    if (!isEditing && !acceptedTerms) {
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
    if (trimmedDesc && hasTooManyDigits(trimmedDesc)) {
      setErrorMsg(
        `La description ne peut pas contenir plus de ${MAX_ALLOWED_DIGITS} chiffres (aucun numéro de téléphone autorisé).`
      );
      return;
    }

    const safeYoutubeTitle = roomMusic.videoId
      ? clampToMaxDigits(roomMusic.title || 'Musique YouTube', MAX_ALLOWED_DIGITS)
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 96)
      : '';
    const combinedTextCheck = analyzeTextForSenegalPhoneNumbers(
      `${title}\n${neighborhood}\n${locationDetails}\n${amenitiesText}\n${trimmedDesc}\n${roomMusic.title}`
    );
    if (combinedTextCheck.hasPhoneNumber) {
      setErrorMsg(
        'Le texte ou le titre musical de l’annonce comporte un numéro sénégalais (77, 78, 71, 75, 76 ou 70 à 9 chiffres). Retirez-le avant de confirmer.'
      );
      return;
    }

    const fallbackDesc = `${ROOM_CATEGORY_LABELS[category]} disponible à ${neighborhood.trim()}${
      locationDetails.trim() ? ` (${locationDetails.trim()})` : ''
    }. Pour visiter ou louer, contactez uniquement Le Labyrinthe Kolda via le chat direct ou WhatsApp officiel.`;
    const finalDescription = (trimmedDesc.length >= 10 ? trimmedDesc : fallbackDesc).slice(0, 800);

    const primaryImage = photos[0] || IMAGE_PRESETS[0].url;
    const galleryUrls = photos.slice(1, MAX_PHOTOS);
    const finalVideoUrl = roomVideoHttpsInput.trim() || roomVideoUrl.trim();
    if (roomVideoHttpsInput.trim()) {
      if (!/^https:\/\/[^\s]+$/.test(roomVideoHttpsInput.trim())) {
        setErrorMsg('Le lien vidéo HTTPS doit commencer par https:// sans espace.');
        return;
      }
      if (roomVideoHttpsInput.trim().length > 500) {
        setErrorMsg('Le lien vidéo HTTPS est trop long (max 500 caractères).');
        return;
      }
    } else if (finalVideoUrl && finalVideoUrl.length > 520000) {
      setErrorMsg(
        'La vidéo de l’annonce dépasse la limite autorisée. Découpez un extrait plus court (15s ou 30s).'
      );
      return;
    }
    const finalVideoDurationSec = finalVideoUrl
      ? Math.max(0, Math.min(300, Math.round(roomVideoDurationSec || 15)))
      : 0;

    setSaving(true);
    try {
      if (user) {
        const customPhotos = photos.filter((p) =>
          /^data:image\/(jpeg|png|webp);base64,/.test((p || '').trim())
        );
        if (customPhotos.length > 0 || finalVideoUrl) {
          const moderation = await moderateMediaAgainstSenegalPhones({
            user,
            caption: finalDescription,
            extraText: `${title}\n${neighborhood}\n${locationDetails}\n${amenitiesText}`,
            photos: customPhotos,
            ...(finalVideoUrl ? { videoUrl: finalVideoUrl } : {}),
          });
          if (!moderation.allowed) {
            setErrorMsg(moderation.messageFr);
            return;
          }
        }
      }
      if (activeEditRoom && onUpdateRoom) {
        await onUpdateRoom(activeEditRoom.id, {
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
          videoUrl: finalVideoUrl,
          videoDurationSec: finalVideoDurationSec,
          videoMuted: Boolean(finalVideoUrl && roomVideoMuted),
          youtubeVideoId: roomMusic.videoId.trim(),
          youtubeTitle: safeYoutubeTitle,
          youtubeStartSec: 0,
          youtubeDurationSec: 0,
          available: availableEdit,
          contactName: activeEditRoom.contactName || '',
          contactPhone: activeEditRoom.contactPhone || '',
          ownerName: activeEditRoom.ownerName,
        });
      } else {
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
          videoUrl: finalVideoUrl,
          videoDurationSec: finalVideoDurationSec,
          videoMuted: Boolean(finalVideoUrl && roomVideoMuted),
          youtubeVideoId: roomMusic.videoId.trim(),
          youtubeTitle: safeYoutubeTitle,
          youtubeStartSec: 0,
          youtubeDurationSec: 0,
          available: true,
          verifiedOnSite: false,
          contactName: '',
          contactPhone: '',
        });
      }
      setLocalEditingRoom(null);
      resetFormToEmpty();
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEditing
            ? 'Erreur lors de la modification.'
            : 'Erreur lors de la publication.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-room-modal-title"
        onClick={onClose}
      >
        <div
          className="bg-lk-surface border border-lk-border w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-lg sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Instagram-style Top Studio Header */}
          <div className="px-3.5 py-2.5 border-b border-lk-border flex items-center justify-between gap-2 bg-lk-canvas shrink-0">
            <button
              type="button"
              onClick={() => {
                setLocalEditingRoom(null);
                onClose();
              }}
              className="w-11 h-11 flex items-center justify-center rounded-full text-lk-ink hover:bg-lk-track transition-colors cursor-pointer shrink-0"
              aria-label="Fermer"
            >
              <X className="w-6 h-6" aria-hidden="true" />
            </button>

            <h2
              id="admin-room-modal-title"
              className="text-base font-bold text-lk-ink tracking-tight truncate text-center"
            >
              {!user || !isUserVerified(user)
                ? 'Espace Bailleur'
                : activeTab === 'manage'
                  ? `Mes annonces (${myRooms.length})`
                  : isEditing
                    ? 'Modifier l’annonce'
                    : 'Nouvelle annonce'}
            </h2>

            {user && isUserVerified(user) ? (
              <button
                type="button"
                onClick={() => setActiveTab((t) => (t === 'publish' ? 'manage' : 'publish'))}
                className={`min-h-[36px] px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap tabular-nums ${
                  activeTab === 'manage'
                    ? 'bg-lk-primary text-white border-lk-accent-line/25'
                    : 'bg-lk-surface-soft border-lk-border text-lk-ink hover:bg-lk-track'
                }`}
              >
                {activeTab === 'manage' ? 'Publier' : `Mes (${myRooms.length})`}
              </button>
            ) : (
              <span className="w-11 shrink-0" aria-hidden="true" />
            )}
          </div>

          {!user ? (
            <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-lk-canvas">
              <div className="p-4 bg-lk-surface-soft border border-lk-border rounded-2xl space-y-2 text-xs text-lk-ink-muted leading-relaxed">
                <div className="font-semibold text-lk-ink text-sm">
                  Inscription & Mise en relation des bailleurs
                </div>
                <p>
                  Lorsque vous publiez une chambre ou une maison sur Le Labyrinthe Kolda, votre numéro personnel est stocké de façon isolée et n’apparaît jamais au public : les locataires intéressés contactent d’abord notre responsable au <strong className="font-mono text-lk-ink">{COORDINATOR_WHATSAPP_DISPLAY}</strong> qui organise la visite et le règlement en liquide après accord.
                </p>
                <p>
                  Une commission d’intermédiation (bénéfice de mise en relation convenu ensemble) s’applique uniquement lorsqu’une location est conclue grâce à la plateforme.
                </p>
              </div>

              <div className="text-center space-y-3">
                <Lock className="w-7 h-7 text-lk-accent mx-auto" aria-hidden="true" />
                <p className="text-sm font-medium text-lk-ink">
                  Connectez-vous en un clic pour photographier et publier votre chambre
                </p>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="px-5 py-2.5 bg-lk-primary text-white text-xs font-medium rounded-xl hover:bg-lk-primary-hover border border-lk-accent-line/25 transition-colors cursor-pointer"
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
                      className="px-4 py-2.5 bg-lk-track border border-lk-border text-lk-ink text-xs font-medium rounded-xl hover:bg-lk-track-hover transition-colors cursor-pointer"
                    >
                      WhatsApp ou E-mail
                    </button>
                  )}
                  <a
                    href={buildLandlordToCoordinatorUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#15803D] text-white text-xs font-medium rounded-xl hover:bg-[#116430] transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>WhatsApp ({COORDINATOR_WHATSAPP_DISPLAY})</span>
                  </a>
                </div>
              </div>
            </div>
          ) : !isUserVerified(user) ? (
            <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-lk-canvas">
              <div className="p-4 bg-lk-surface-soft border border-lk-border rounded-2xl space-y-2 text-xs text-lk-ink-muted leading-relaxed">
                <div className="flex items-center gap-2 font-semibold text-lk-ink text-sm">
                  <Mail className="w-4 h-4 text-lk-accent" aria-hidden="true" />
                  <span>Validation de votre e-mail requise avant publication</span>
                </div>
                <p>
                  Un lien de confirmation a été envoyé à <strong className="text-lk-ink">{user.email}</strong>. Cliquez sur ce lien dans votre boîte Gmail/e-mail puis actualisez ici pour publier votre chambre.
                </p>
                {verifyMsg && (
                  <p className="text-lk-accent font-medium">{verifyMsg}</p>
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
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-lk-primary text-white text-xs font-medium rounded-xl hover:bg-lk-primary-hover border border-lk-accent-line/25 disabled:opacity-60 cursor-pointer"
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
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-lk-track border border-lk-border text-lk-ink text-xs font-medium rounded-xl hover:bg-lk-track-hover disabled:opacity-60 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Renvoyer l’e-mail</span>
                  </button>
                )}
              </div>
            </div>
          ) : activeTab === 'manage' ? (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-lk-canvas">
              {myRooms.length === 0 ? (
                <div className="p-8 text-center border border-lk-border rounded-2xl bg-lk-surface-soft space-y-3">
                  <p className="text-sm font-medium text-lk-ink">
                    Vous n’avez pas encore publié de chambre avec ce compte
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('publish')}
                    className="px-4 py-2 bg-lk-primary text-white text-xs font-semibold rounded-full hover:bg-lk-primary-hover border border-lk-accent-line/25 cursor-pointer"
                  >
                    Publier ma première annonce
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-lk-border border border-lk-border rounded-2xl overflow-hidden">
                  {myRooms.map((room) => (
                    <div
                      key={room.id}
                      className="p-3.5 bg-lk-surface-soft flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={room.imageUrl}
                          alt={room.title}
                          className="w-16 h-12 rounded-xl object-cover shrink-0 bg-lk-track"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-lk-ink truncate">
                            {room.title}
                          </div>
                          <div className="text-xs text-lk-ink-muted flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                            <span>{room.neighborhood}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono font-medium text-lk-ink">
                              {formatFcfa(room.priceMonthFcfa)}/mois
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className={room.available ? 'text-lk-accent' : 'text-lk-danger-text'}>
                              {room.available ? 'Disponible' : 'Occupée'}
                            </span>
                            {room.verifiedOnSite && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-lk-accent">
                                  <ShieldCheck className="w-3 h-3" />
                                  <span>Vérifié</span>
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {onUpdateRoom && (
                          <button
                            type="button"
                            onClick={() => {
                              setLocalEditingRoom(room);
                              loadRoomIntoForm(room);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-lk-accent-tint/15 text-lk-accent text-xs font-semibold rounded-lg hover:bg-lk-accent-tint/25 border border-lk-accent-line/25 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Modifier</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onToggleAvailability(room)}
                          className="px-3 py-1.5 bg-lk-track text-lk-ink text-xs font-medium rounded-lg hover:bg-lk-track-hover cursor-pointer"
                        >
                          {room.available ? 'Marquer occupée' : 'Marquer libre'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRoom(room)}
                          className="p-2 text-lk-ink-muted hover:text-lk-danger-text rounded-lg hover:bg-lk-track cursor-pointer"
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
            <>
              <form
                id="admin-room-form"
                onSubmit={handleSubmit}
                className="flex-1 overflow-y-auto bg-lk-canvas flex flex-col"
              >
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
                <input
                  ref={roomVideoCameraInputRef}
                  type="file"
                  accept="video/*"
                  capture="environment"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    void handleRoomVideoSelected(f);
                  }}
                  className="hidden"
                />
                <input
                  ref={roomVideoGalleryInputRef}
                  type="file"
                  accept="video/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    void handleRoomVideoSelected(f);
                  }}
                  className="hidden"
                />

                {/* 4 Square Studio Shortcut Tiles (Caméra · Galerie · Musique · GPS) */}
                <div className="px-3 pt-3 pb-2 grid grid-cols-4 gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={processingPhoto}
                    onClick={handleOpenCamera}
                    className="rounded-2xl border border-lk-border bg-lk-surface-soft hover:bg-lk-track text-lk-ink py-2.5 px-1.5 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <span className="w-8 h-8 rounded-xl bg-lk-track flex items-center justify-center">
                      <Camera className="w-4 h-4 text-lk-accent" aria-hidden="true" />
                    </span>
                    <span className="text-[11px] font-semibold truncate max-w-full">Caméra</span>
                  </button>

                  <button
                    type="button"
                    disabled={processingPhoto}
                    onClick={() => galleryFileInputRef.current?.click()}
                    className="rounded-2xl border border-lk-border bg-lk-surface-soft hover:bg-lk-track text-lk-ink py-2.5 px-1.5 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <span className="w-8 h-8 rounded-xl bg-lk-track flex items-center justify-center">
                      <ImagePlus className="w-4 h-4 text-amber-400" aria-hidden="true" />
                    </span>
                    <span className="text-[11px] font-semibold truncate max-w-full">Galerie</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowMusicPicker((v) => !v)}
                    className={`rounded-2xl border py-2.5 px-1.5 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      showMusicPicker || roomMusic.videoId
                        ? 'bg-lk-accent-tint/15 border-lk-accent-line text-lk-accent'
                        : 'bg-lk-surface-soft border-lk-border text-lk-ink hover:bg-lk-track'
                    }`}
                  >
                    <span className="relative w-8 h-8 rounded-xl bg-lk-track flex items-center justify-center">
                      <Music2 className="w-4 h-4 text-rose-400" aria-hidden="true" />
                      {roomMusic.videoId && (
                        <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-lk-accent" />
                      )}
                    </span>
                    <span className="text-[11px] font-semibold truncate max-w-full">Musique</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDetectGps}
                    disabled={locatingGps}
                    className={`rounded-2xl border py-2.5 px-1.5 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      locationCoords
                        ? 'bg-lk-accent-tint/15 border-lk-accent-line text-lk-accent'
                        : 'bg-lk-surface-soft border-lk-border text-lk-ink hover:bg-lk-track'
                    }`}
                  >
                    <span className="relative w-8 h-8 rounded-xl bg-lk-track flex items-center justify-center">
                      <Navigation className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                      {locationCoords && (
                        <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-lk-accent" />
                      )}
                    </span>
                    <span className="text-[11px] font-semibold truncate max-w-full">
                      {locatingGps ? 'GPS…' : 'Position'}
                    </span>
                  </button>
                </div>

                {/* Expandable Song Drawer */}
                {(showMusicPicker || roomMusic.videoId) && (
                  <div
                    ref={musicSectionRef}
                    className="mx-3 mb-2 p-3 rounded-2xl border border-lk-border bg-lk-surface-soft space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-2">
                        <Music2 className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
                        <span className="text-xs font-semibold text-lk-ink truncate">
                          {roomMusic.videoId ? roomMusic.title || 'Chanson liée' : 'Musique d’ambiance (YouTube)'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowMusicPicker((v) => !v)}
                        className="px-2.5 py-1 rounded-full bg-lk-track border border-lk-border text-[11px] font-semibold text-lk-accent cursor-pointer shrink-0"
                      >
                        {showMusicPicker ? 'Masquer' : 'Modifier'}
                      </button>
                    </div>
                    {showMusicPicker && (
                      <div className="pt-2 border-t border-lk-border">
                        <StoryYouTubePicker
                          theme="dark"
                          allowTrim={false}
                          showDurationSelector={false}
                          value={roomMusic}
                          onChange={setRoomMusic}
                          onPhoneError={(msg) => {
                            if (msg) setErrorMsg(msg);
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Instagram "Récents v" + "Sélectionner" Bar */}
                <div className="px-3.5 py-2 flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="inline-flex items-center gap-1 text-sm font-bold text-lk-ink tabular-nums">
                      <span>
                        Récents ({hasCustomPhoto ? photos.length : 0}/{MAX_PHOTOS})
                      </span>
                      <ChevronDown className="w-4 h-4 opacity-80" aria-hidden="true" />
                    </span>
                    {hasCustomPhoto && photos[0] && (
                      <button
                        type="button"
                        onClick={() =>
                          triggerPhotoDownload(photos[0], `${title.trim() || 'logement-kolda'}.jpg`)
                        }
                        title="Télécharger la photo principale"
                        aria-label="Télécharger la photo principale"
                        className="p-1.5 rounded-lg text-lk-accent hover:bg-lk-track cursor-pointer"
                      >
                        <Download className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={processingPhoto}
                    onClick={() => galleryFileInputRef.current?.click()}
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-lk-border bg-lk-surface-soft hover:bg-lk-track text-xs font-semibold text-lk-ink transition-colors cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
                  >
                    <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Sélectionner</span>
                  </button>
                </div>

                {/* Live Camera or Instagram 3-Column Photo Grid */}
                {cameraOpen ? (
                  <div className="px-3 pb-2 space-y-2.5">
                    <div className="relative aspect-[4/3] w-full bg-[#14171A] rounded-2xl overflow-hidden border border-lk-border">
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
                        className="px-4 py-2 bg-lk-track border border-lk-border text-lk-ink text-xs font-medium rounded-full hover:bg-lk-track-hover cursor-pointer"
                      >
                        Fermer la caméra
                      </button>
                      <button
                        type="button"
                        onClick={handleSnapFromVideo}
                        className="inline-flex items-center gap-2 px-5 py-2.5 bg-lk-primary text-white text-xs font-semibold rounded-full hover:bg-lk-primary-hover border border-lk-accent-line/25 cursor-pointer"
                      >
                        <Camera className="w-4 h-4" aria-hidden="true" />
                        <span>
                          Capturer ({hasCustomPhoto ? Math.min(MAX_PHOTOS, photos.length + 1) : 1}/{MAX_PHOTOS})
                        </span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="px-0.5 grid grid-cols-3 gap-0.5 shrink-0">
                    {/* Tile 1: Dark Camera Tile */}
                    <button
                      type="button"
                      disabled={processingPhoto}
                      onClick={handleOpenCamera}
                      aria-label="Photographier le logement"
                      className="aspect-[3/4] bg-[#202328] hover:bg-[#282C33] text-white flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Camera className="w-8 h-8" aria-hidden="true" />
                      <span className="text-[11px] font-medium text-white/80">
                        {processingPhoto ? 'Compression…' : 'Caméra'}
                      </span>
                    </button>

                    {hasCustomPhoto ? (
                      <>
                        {photos.map((photo, idx) => (
                          <div
                            key={`upload-thumb-${idx}`}
                            className={`relative aspect-[3/4] bg-lk-track overflow-hidden ${
                              idx === 0 ? 'ring-2 ring-inset ring-lk-accent-line' : ''
                            }`}
                          >
                            <img
                              src={photo}
                              alt={`Photo ${idx + 1}`}
                              className="w-full h-full object-cover"
                            />

                            {/* Primary / Order Badge */}
                            {idx === 0 ? (
                              <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-full bg-lk-primary text-white text-[10px] font-bold shadow border border-white/40">
                                1 · Principale
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleSetPrimaryPhoto(idx)}
                                title="Définir comme photo principale"
                                aria-label="Définir comme photo principale"
                                className="absolute top-1.5 left-1.5 w-6 h-6 rounded-full bg-black/65 hover:bg-lk-primary text-white flex items-center justify-center border border-white/30 cursor-pointer"
                              >
                                <Star className="w-3 h-3" aria-hidden="true" />
                              </button>
                            )}

                            {/* Delete X */}
                            <button
                              type="button"
                              onClick={() => handleRemovePhoto(idx)}
                              aria-label={`Supprimer photo ${idx + 1}`}
                              className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 hover:bg-[#991B1B] text-white flex items-center justify-center border border-white/25 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>

                            {/* Crop / Retouch */}
                            <button
                              type="button"
                              onClick={() =>
                                setPhotoEditSession({
                                  queue: [photo],
                                  index: 0,
                                  replaceIndex: idx,
                                })
                              }
                              aria-label={`Rogner ou modifier photo ${idx + 1}`}
                              className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/70 hover:bg-black/90 text-white text-[10px] font-semibold border border-white/20 cursor-pointer"
                            >
                              <Crop className="w-3 h-3" aria-hidden="true" />
                              <span>Retoucher</span>
                            </button>
                          </div>
                        ))}

                        {photos.length < MAX_PHOTOS && (
                          <button
                            type="button"
                            disabled={processingPhoto}
                            onClick={() => galleryFileInputRef.current?.click()}
                            className="aspect-[3/4] bg-lk-surface-soft hover:bg-lk-track border border-dashed border-lk-border text-lk-ink flex flex-col items-center justify-center gap-1.5 p-2 text-center cursor-pointer disabled:opacity-50"
                          >
                            <ImagePlus className="w-7 h-7 text-lk-accent" aria-hidden="true" />
                            <span className="text-[11px] font-semibold leading-tight">Ajouter</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={processingPhoto}
                          onClick={() => galleryFileInputRef.current?.click()}
                          className="aspect-[3/4] bg-lk-surface-soft hover:bg-lk-track border border-dashed border-lk-border text-lk-ink flex flex-col items-center justify-center gap-1.5 p-2 text-center cursor-pointer disabled:opacity-50"
                        >
                          <ImagePlus className="w-7 h-7 text-lk-accent" aria-hidden="true" />
                          <span className="text-[11px] font-semibold leading-tight">
                            Galerie ({MAX_PHOTOS} max)
                          </span>
                        </button>

                        {IMAGE_PRESETS.map((preset) => {
                          const selected = photos[0] === preset.url;
                          return (
                            <button
                              key={preset.url}
                              type="button"
                              onClick={() => {
                                setPhotos([preset.url]);
                                setHasCustomPhoto(false);
                              }}
                              className={`relative aspect-[3/4] overflow-hidden bg-lk-track text-left cursor-pointer ${
                                selected ? 'ring-2 ring-inset ring-lk-accent-line' : 'opacity-85 hover:opacity-100'
                              }`}
                            >
                              <img
                                src={preset.url}
                                alt={preset.label}
                                className="w-full h-full object-cover"
                              />
                              <div className="pointer-events-none absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/85 via-black/40 to-transparent">
                                <span className="block text-[9.5px] font-semibold text-white leading-tight line-clamp-2">
                                  {preset.label}
                                </span>
                              </div>
                              <span
                                className={`absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center border ${
                                  selected
                                    ? 'bg-lk-primary text-white border-white/80'
                                    : 'bg-black/45 text-transparent border-white/50'
                                }`}
                              >
                                <Check className="w-3 h-3" strokeWidth={3} aria-hidden="true" />
                              </span>
                            </button>
                          );
                        })}
                      </>
                    )}
                  </div>
                )}

                {/* Listing Visit Video Section (1 min max + Auto Trimmer for long videos) */}
                <div className="mx-3 mt-3 p-3 bg-lk-surface-soft border border-lk-border rounded-2xl space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Video className="w-4 h-4 text-lk-accent shrink-0" aria-hidden="true" />
                      <span className="text-xs font-bold text-lk-ink truncate">
                        Vidéo de visite (1 min max · facultatif)
                      </span>
                    </div>
                    {activeRoomVideoUrl && roomVideoDurationSec > 0 && (
                      <span className="text-[11px] font-mono font-semibold text-lk-accent tabular-nums shrink-0">
                        {roomVideoDurationSec} s
                      </span>
                    )}
                  </div>

                  {activeRoomVideoUrl ? (
                    <div className="space-y-2">
                      <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-black border border-lk-border">
                        {/^data:video\//i.test(activeRoomVideoUrl) ||
                        /\.(mp4|webm|mov|m4v)(\?|$)/i.test(activeRoomVideoUrl) ? (
                          <>
                            {roomVideoPosterUrl && (
                              <img
                                src={roomVideoPosterUrl}
                                alt=""
                                aria-hidden="true"
                                className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none"
                              />
                            )}
                            {effectiveRoomVideoSrc && (
                              <video
                                key={effectiveRoomVideoSrc}
                                src={effectiveRoomVideoSrc}
                                poster={roomVideoPosterUrl || undefined}
                                controls
                                muted={roomVideoMuted}
                                playsInline
                                preload="auto"
                                onVolumeChange={(e) => {
                                  setRoomVideoMuted(e.currentTarget.muted);
                                }}
                                onLoadedData={() => {
                                  setRoomVideoError(false);
                                  setRoomVideoErrorDetail('');
                                }}
                                onError={(e) => {
                                  if (!roomVideoForceRaw && roomVideoBlobUrl && roomVideoIsDataUrl) {
                                    setRoomVideoForceRaw(true);
                                    return;
                                  }
                                  const errCode = e.currentTarget.error?.code;
                                  const subtype = getVideoMimeSubtype(activeRoomVideoUrl) || 'vidéo';
                                  setRoomVideoErrorDetail(
                                    errCode ? `${subtype} · code ${errCode}` : subtype
                                  );
                                  setRoomVideoError(true);
                                }}
                                className="relative w-full h-full object-contain"
                              />
                            )}
                            {roomVideoError && (
                              <div className="absolute inset-0 z-10 bg-black/85 p-3 flex flex-col items-center justify-center text-center gap-2 text-white">
                                <p className="text-xs font-medium">
                                  Aperçu vidéo illisible sur cet appareil.
                                </p>
                                {roomVideoErrorDetail && (
                                  <p className="text-[10.5px] text-white/65">
                                    Format détecté : {roomVideoErrorDetail}
                                  </p>
                                )}
                                {rawRoomVideoFile && (
                                  <button
                                    type="button"
                                    onClick={() => setPendingRoomVideoTrimFile(rawRoomVideoFile)}
                                    className="min-h-[34px] px-3.5 rounded-xl bg-[#25D366] text-[#052311] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Redécouper la vidéo</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center text-white/85 text-xs">
                            <Video className="w-7 h-7 text-[#FDE68A] mb-1.5" aria-hidden="true" />
                            <p className="font-semibold">Lien vidéo HTTPS enregistré</p>
                            <p className="text-[11px] text-white/65 truncate max-w-full mt-0.5">
                              {activeRoomVideoUrl}
                            </p>
                          </div>
                        )}
                        {rawRoomVideoFile && (
                          <button
                            type="button"
                            onClick={() => setPendingRoomVideoTrimFile(rawRoomVideoFile)}
                            className="absolute top-2 left-2 z-20 h-7 px-2.5 rounded-full bg-black/75 hover:bg-black/90 text-white text-[11px] font-semibold inline-flex items-center gap-1 border border-white/25 cursor-pointer"
                          >
                            <Scissors className="w-3 h-3 text-[#25D366]" aria-hidden="true" />
                            <span>Découper</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setRoomVideoUrl('');
                            setRoomVideoPosterUrl('');
                            setRoomVideoForceRaw(false);
                            setRoomVideoError(false);
                            setRoomVideoErrorDetail('');
                            setRoomVideoHttpsInput('');
                            setRoomVideoDurationSec(0);
                            setRoomVideoMuted(false);
                            setRawRoomVideoFile(null);
                          }}
                          aria-label="Retirer la vidéo de l’annonce"
                          className="absolute top-2 right-2 z-20 w-7 h-7 rounded-full bg-black/75 hover:bg-black/90 text-white flex items-center justify-center border border-white/20 cursor-pointer"
                        >
                          <X className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setRoomVideoMuted((m) => !m)}
                          aria-pressed={roomVideoMuted}
                          className={`min-h-[36px] px-3 rounded-xl border text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                            roomVideoMuted
                              ? 'bg-amber-500/15 border-amber-400/45 text-amber-200'
                              : 'bg-lk-canvas-alt border-lk-border text-lk-ink hover:bg-lk-track'
                          }`}
                        >
                          {roomVideoMuted ? (
                            <>
                              <VolumeX className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Son d’origine : Coupé</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3.5 h-3.5 shrink-0 text-lk-accent" aria-hidden="true" />
                              <span>Son d’origine : Activé</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowMusicPicker(true);
                            window.setTimeout(() => {
                              musicSectionRef.current?.scrollIntoView({
                                behavior: 'smooth',
                                block: 'center',
                              });
                            }, 80);
                          }}
                          className={`min-h-[36px] px-3 rounded-xl border text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer min-w-0 max-w-full ${
                            roomMusic.videoId
                              ? 'bg-lk-accent-tint/15 border-lk-accent-line text-lk-accent'
                              : 'bg-lk-canvas-alt border-lk-border text-lk-ink hover:bg-lk-track'
                          }`}
                        >
                          <Music2 className="w-3.5 h-3.5 shrink-0 text-rose-400" aria-hidden="true" />
                          <span className="truncate">
                            {roomMusic.videoId
                              ? roomMusic.title || 'Musique YouTube choisie'
                              : 'Ajouter une musique YouTube'}
                          </span>
                        </button>
                      </div>
                      {!roomVideoError && (
                        <p className="text-[11px] font-medium text-lk-accent flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            Vidéo prête ({roomVideoDurationSec || 15} s)
                            {roomVideoMuted ? ' · son d’origine coupé' : ''} — continuez et cliquez sur « Publier l’annonce ».
                          </span>
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        disabled={processingRoomVideo}
                        onClick={() => roomVideoCameraInputRef.current?.click()}
                        className="min-h-[44px] rounded-xl bg-[#202328] hover:bg-[#282C33] text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 px-2 cursor-pointer disabled:opacity-50"
                      >
                        <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Filmer</span>
                      </button>
                      <button
                        type="button"
                        disabled={processingRoomVideo}
                        onClick={() => roomVideoGalleryInputRef.current?.click()}
                        className="col-span-2 min-h-[44px] rounded-xl bg-lk-canvas-alt hover:bg-lk-track border border-dashed border-lk-border text-lk-ink text-[11px] font-semibold flex items-center justify-center gap-1.5 px-3 cursor-pointer disabled:opacity-50"
                      >
                        <Video className="w-3.5 h-3.5 text-lk-accent shrink-0" aria-hidden="true" />
                        <span>
                          {processingRoomVideo
                            ? 'Analyse de la vidéo…'
                            : 'Choisir une vidéo (découpe auto si longue)'}
                        </span>
                      </button>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowVideoLinkInput((v) => !v)}
                      className="text-[11px] font-semibold text-lk-accent hover:underline cursor-pointer"
                    >
                      {showVideoLinkInput ? 'Masquer le lien HTTPS' : '+ Ou coller un lien vidéo HTTPS'}
                    </button>
                    {rawRoomVideoFile && roomVideoUrl && (
                      <button
                        type="button"
                        onClick={() => setPendingRoomVideoTrimFile(rawRoomVideoFile)}
                        className="text-[11px] font-semibold text-lk-accent hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Scissors className="w-3 h-3" aria-hidden="true" />
                        <span>Redécouper</span>
                      </button>
                    )}
                  </div>

                  {showVideoLinkInput && (
                    <input
                      type="url"
                      value={roomVideoHttpsInput}
                      onChange={(e) => {
                        setRoomVideoHttpsInput(e.target.value);
                        if (e.target.value.trim()) {
                          setRoomVideoUrl('');
                        }
                      }}
                      placeholder="https://.../visite-logement.mp4"
                      className="w-full min-h-[38px] px-3 py-1.5 bg-lk-canvas-alt border border-lk-border rounded-xl text-xs text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                    />
                  )}

                  <p className="text-[11px] text-lk-ink-muted leading-snug">
                    La possibilité d’ajouter des vidéos plus longues (&gt; 1 min) sera bientôt disponible.
                  </p>
                </div>

                {/* Form Fields Section */}
                <div className="p-3 space-y-3">
                  {/* Essential Info */}
                  <div className="p-3.5 bg-lk-surface-soft border border-lk-border rounded-2xl space-y-3">
                    <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                      <div className="min-w-0">
                        <label className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate">
                          Titre de l’annonce
                        </label>
                        <input
                          type="text"
                          required
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          placeholder="Ex : Chambre climatisée"
                          className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface focus:outline-none focus:border-lk-accent-line rounded-xl text-[13px] sm:text-sm text-lk-ink placeholder:text-lk-ink-subtle"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate">
                          Type de bien
                        </label>
                        <select
                          value={category}
                          onChange={(e) => setCategory(e.target.value as RoomCategory)}
                          className="w-full min-w-0 px-2 sm:px-3 py-2 border border-lk-border rounded-xl text-[13px] sm:text-sm bg-lk-canvas-alt text-lk-ink focus:outline-none focus:border-lk-accent-line"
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
                      <label className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1">
                        Prix par mois (FCFA)
                      </label>
                      <input
                        type="number"
                        min={5000}
                        required
                        value={priceMonthFcfa}
                        onChange={(e) => setPriceMonthFcfa(e.target.value)}
                        className="w-full px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface focus:outline-none focus:border-lk-accent-line rounded-xl font-mono text-sm tabular-nums text-lk-ink"
                      />
                    </div>
                  </div>

                  {/* Location Section */}
                  <div className="p-3.5 bg-lk-surface-soft border border-lk-border rounded-2xl space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-lk-ink">
                        <MapPin className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                        <span>Localisation</span>
                      </span>
                      <button
                        type="button"
                        onClick={handleDetectGps}
                        disabled={locatingGps}
                        className="inline-flex items-center gap-1.5 px-3 py-1 bg-lk-track border border-lk-border text-[11px] font-medium text-lk-accent rounded-full hover:bg-lk-track-hover cursor-pointer whitespace-nowrap"
                      >
                        <Navigation className="w-3 h-3" aria-hidden="true" />
                        <span>{locatingGps ? 'Localisation…' : 'Ma position GPS'}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                      <div className="min-w-0">
                        <label className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate">
                          Quartier à Kolda
                        </label>
                        <input
                          type="text"
                          list="kolda-quartiers"
                          required
                          value={neighborhood}
                          onChange={(e) => setNeighborhood(e.target.value)}
                          placeholder="Ex : Sikilo, Kolda"
                          className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border rounded-xl text-[13px] sm:text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                        />
                        <datalist id="kolda-quartiers">
                          {KOLDA_QUARTIERS.filter((q) => q !== 'Autre quartier').map((q) => (
                            <option key={q} value={q} />
                          ))}
                        </datalist>
                      </div>

                      <div className="min-w-0">
                        <label className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate">
                          Repère précis
                        </label>
                        <input
                          type="text"
                          maxLength={200}
                          value={locationDetails}
                          onChange={(e) => setLocationDetails(e.target.value)}
                          placeholder="Ex : Près du marché"
                          className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border rounded-xl text-[13px] sm:text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                        />
                      </div>
                    </div>

                    {locationCoords && (
                      <div className="text-xs text-lk-accent font-mono tabular-nums flex items-center justify-between gap-2">
                        <span>GPS enregistré : {locationCoords}</span>
                        <button
                          type="button"
                          onClick={() => setLocationCoords('')}
                          className="font-sans text-lk-ink-muted hover:text-lk-ink underline cursor-pointer"
                        >
                          Effacer
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Optional Extra Details */}
                  <details className="rounded-2xl border border-lk-border bg-lk-surface-soft px-3.5 py-3">
                    <summary className="text-xs font-semibold text-lk-ink-muted hover:text-lk-ink cursor-pointer select-none">
                      + Détails facultatifs (prix/nuit, surface, équipements, description)
                    </summary>
                    <div className="mt-3 pt-3 border-t border-lk-border space-y-3">
                      <div className="grid grid-cols-3 gap-2.5">
                        <div className="min-w-0">
                          <label className="block text-[11px] font-medium text-lk-ink mb-1 truncate">
                            Prix / nuit
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={priceNightFcfa}
                            onChange={(e) => setPriceNightFcfa(e.target.value)}
                            className="w-full min-w-0 px-2 py-2 bg-lk-canvas-alt border border-lk-border rounded-xl font-mono text-xs tabular-nums text-lk-ink focus:outline-none focus:border-lk-accent-line"
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block text-[11px] font-medium text-lk-ink mb-1 truncate">
                            Surface (m²)
                          </label>
                          <input
                            type="number"
                            min={6}
                            max={1000}
                            value={surfaceM2}
                            onChange={(e) => setSurfaceM2(e.target.value)}
                            className="w-full min-w-0 px-2 py-2 bg-lk-canvas-alt border border-lk-border rounded-xl font-mono text-xs tabular-nums text-lk-ink focus:outline-none focus:border-lk-accent-line"
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block text-[11px] font-medium text-lk-ink mb-1 truncate">
                            Personnes
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={capacity}
                            onChange={(e) => setCapacity(e.target.value)}
                            className="w-full min-w-0 px-2 py-2 bg-lk-canvas-alt border border-lk-border rounded-xl font-mono text-xs tabular-nums text-lk-ink focus:outline-none focus:border-lk-accent-line"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-lk-ink mb-1">
                          Équipements (séparés par des virgules)
                        </label>
                        <input
                          type="text"
                          value={amenitiesText}
                          onChange={(e) => setAmenitiesText(e.target.value)}
                          placeholder="Ex : Clim, Eau, Wi-Fi, Cour"
                          className="w-full px-3 py-2 bg-lk-canvas-alt border border-lk-border rounded-xl text-xs text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label className="block text-[11px] font-medium text-lk-ink">
                            Description courte
                          </label>
                          <span
                            className={`text-[10px] font-mono tabular-nums ${
                              countDigits(description) >= MAX_ALLOWED_DIGITS
                                ? 'text-lk-danger-text font-semibold'
                                : 'text-lk-ink-muted'
                            }`}
                          >
                            {countDigits(description)}/{MAX_ALLOWED_DIGITS} chiffres max
                          </span>
                        </div>
                        <textarea
                          rows={2}
                          value={description}
                          onChange={(e) => setDescription(clampToMaxDigits(e.target.value))}
                          placeholder="Eau/électricité, cour, accès... (pas de numéro de téléphone)"
                          className="w-full px-3 py-2 bg-lk-canvas-alt border border-lk-border rounded-xl text-xs text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line resize-none"
                        />
                      </div>

                      <p className="text-[11px] text-lk-ink-muted leading-snug">
                        Astuce : vous pouvez aussi joindre une vidéo de visite (jusqu’à 1 min) juste au-dessus des champs.
                      </p>
                    </div>
                  </details>

                  {/* Mandatory Mediator Rule */}
                  <div className="p-3.5 bg-lk-surface-soft border border-lk-border rounded-2xl space-y-2">
                    <p className="text-xs text-lk-ink-muted leading-relaxed">
                      <strong className="text-lk-ink">Aucun numéro personnel sur l’annonce.</strong> Contact via le gestionnaire au{' '}
                      <strong className="font-mono text-lk-accent">{COORDINATOR_WHATSAPP_DISPLAY}</strong>.
                    </p>
                    <label className="flex items-start gap-2.5 text-xs text-lk-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acceptedTerms}
                        onChange={(e) => setAcceptedTerms(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-lk-accent-line rounded"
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
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-lk-ok hover:underline"
                      >
                        <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Écrire au gestionnaire ({COORDINATOR_WHATSAPP_DISPLAY})</span>
                      </a>
                    </div>
                  </div>

                  {isEditing && (
                    <label className="flex items-center gap-2.5 p-3 bg-lk-surface-soft border border-lk-border rounded-2xl text-xs font-medium text-lk-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={availableEdit}
                        onChange={(e) => setAvailableEdit(e.target.checked)}
                        className="w-4 h-4 accent-lk-accent-line rounded"
                      />
                      <span>Logement actuellement disponible à la location</span>
                    </label>
                  )}

                  {errorMsg && (
                    <p className="text-xs font-medium text-lk-danger-text" role="alert">
                      {errorMsg}
                    </p>
                  )}
                </div>
              </form>

              {/* Instagram Floating-Style Bottom Bar: [ANNONCE | STORY] + Publish CTA */}
              <div className="px-3 py-2.5 border-t border-lk-border bg-lk-canvas/95 backdrop-blur-md flex items-center justify-between gap-2.5 shrink-0">
                {!isEditing && onSwitchToStory ? (
                  <div
                    className="inline-flex items-center p-1 rounded-full bg-[#1C1E22] border border-white/10 shadow-md"
                    role="tablist"
                    aria-label="Mode de publication"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={true}
                      className="min-h-[34px] px-3.5 rounded-full text-[11px] font-bold tracking-wider uppercase bg-white/15 text-white shadow-sm cursor-default"
                    >
                      Annonce
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={false}
                      onClick={() => {
                        setLocalEditingRoom(null);
                        onClose();
                        onSwitchToStory();
                      }}
                      className="min-h-[34px] px-3.5 rounded-full text-[11px] font-bold tracking-wider uppercase text-white/60 hover:text-white transition-colors cursor-pointer"
                    >
                      Story
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setLocalEditingRoom(null);
                      onClose();
                    }}
                    className="min-h-[40px] px-3.5 rounded-full bg-lk-track border border-lk-border text-lk-ink text-xs font-semibold hover:bg-lk-track-hover cursor-pointer"
                  >
                    Annuler
                  </button>
                )}

                <button
                  type="submit"
                  form="admin-room-form"
                  disabled={
                    saving ||
                    processingPhoto ||
                    processingRoomVideo ||
                    (Boolean(activeRoomVideoUrl) && roomVideoError)
                  }
                  className="min-h-[42px] px-5 rounded-full bg-lk-primary text-white text-xs font-bold hover:bg-lk-primary-hover border border-lk-accent-line/25 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-sm ml-auto whitespace-nowrap"
                >
                  {saving
                    ? 'Enregistrement…'
                    : isEditing
                      ? 'Enregistrer'
                      : 'Publier l’annonce'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <PhotoEditorModal
        source={photoEditSession ? photoEditSession.queue[photoEditSession.index] : null}
        mode="listing"
        title="Rogner & modifier la photo du logement"
        storyMusic={{
          value: roomMusic,
          onChange: setRoomMusic,
        }}
        allowMusicTrim={false}
        queueBadge={
          photoEditSession && photoEditSession.queue.length > 1
            ? `${photoEditSession.index + 1}/${photoEditSession.queue.length}`
            : undefined
        }
        canSkip={Boolean(
          photoEditSession &&
            photoEditSession.queue.length > 1 &&
            photoEditSession.replaceIndex === undefined
        )}
        onSkip={handleSkipPhotoEdit}
        onConfirm={handleConfirmPhotoEdit}
        onCancel={() => setPhotoEditSession(null)}
      />

      {pendingRoomVideoTrimFile && (
        <VideoTrimmerModal
          file={pendingRoomVideoTrimFile}
          maxDurationSec={60}
          recommendedDurationSec={30}
          maxDataUrlChars={roomVideoCharBudget}
          showLongerVideoComingSoon
          onConfirm={({ dataUrl, durationSec, posterUrl, muted }) => {
            setRoomVideoUrl(dataUrl);
            setRoomVideoPosterUrl(posterUrl || '');
            setRoomVideoForceRaw(false);
            setRoomVideoError(false);
            setRoomVideoErrorDetail('');
            setRoomVideoHttpsInput('');
            setRoomVideoDurationSec(durationSec);
            if (typeof muted === 'boolean') {
              setRoomVideoMuted(muted);
            }
            setPendingRoomVideoTrimFile(null);
            setErrorMsg(null);
          }}
          onCancel={() => {
            setPendingRoomVideoTrimFile(null);
          }}
        />
      )}
    </>
  );
}
