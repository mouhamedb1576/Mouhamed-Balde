import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  Camera,
  Crop,
  Download,
  ImagePlus,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Music2,
  Navigation,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Star,
  Trash2,
  Video,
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

export function AdminRoomModal({
  open,
  user,
  userProfile,
  myRooms,
  editingRoom = null,
  onClose,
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

  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraFileInputRef = useRef<HTMLInputElement | null>(null);
  const galleryFileInputRef = useRef<HTMLInputElement | null>(null);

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
      setLocalEditingRoom(null);
      setActiveTab('publish');
      resetFormToEmpty();
    }
    return () => {
      stopCameraStream();
    };
  }, [open, editingRoom, user?.uid, userProfile?.neighborhood]);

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

    setSaving(true);
    try {
      if (user) {
        const customPhotos = photos.filter((p) =>
          /^data:image\/(jpeg|png|webp);base64,/.test((p || '').trim())
        );
        if (customPhotos.length > 0) {
          const moderation = await moderateMediaAgainstSenegalPhones({
            user,
            caption: finalDescription,
            extraText: `${title}\n${neighborhood}\n${locationDetails}\n${amenitiesText}`,
            photos: customPhotos,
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
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-room-modal-title"
        onClick={onClose}
      >
      <div
        className="bg-lk-surface border border-lk-border rounded-xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-lk-border">
          <div>
            <h2 id="admin-room-modal-title" className="font-display text-xl font-semibold text-lk-ink">
              {isEditing ? 'Modifier la publication' : 'Espace Bailleur — Le Labyrinthe Kolda'}
            </h2>
            <p className="text-xs text-lk-ink-muted mt-0.5">
              {isEditing
                ? 'Mettez à jour les photos, le prix, le quartier ou la description de cette annonce.'
                : `Publiez jusqu’à 10 photos HD et gérez vos logements en toute confidentialité (${COORDINATOR_WHATSAPP_DISPLAY}).`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-lk-ink-muted hover:text-lk-ink rounded-lg hover:bg-lk-track cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!user ? (
          <div className="py-6 space-y-5">
            <div className="p-4 bg-lk-surface-soft border border-lk-border rounded-xl space-y-2 text-xs text-lk-ink-muted leading-relaxed">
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
                  className="px-5 py-2.5 bg-lk-primary text-white text-xs font-medium rounded-lg hover:bg-lk-primary-hover border border-lk-accent-line/25 transition-colors cursor-pointer"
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
                    className="px-4 py-2.5 bg-lk-track border border-lk-border text-lk-ink text-xs font-medium rounded-lg hover:bg-lk-track-hover transition-colors cursor-pointer"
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
            <div className="p-4 bg-lk-surface-soft border border-lk-border rounded-xl space-y-2 text-xs text-lk-ink-muted leading-relaxed">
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
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-lk-primary text-white text-xs font-medium rounded-lg hover:bg-lk-primary-hover border border-lk-accent-line/25 disabled:opacity-60 cursor-pointer"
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
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-lk-track border border-lk-border text-lk-ink text-xs font-medium rounded-lg hover:bg-lk-track-hover disabled:opacity-60 cursor-pointer"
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
            <div className="inline-flex items-center gap-1 p-1 bg-lk-track rounded-lg mb-5">
              <button
                type="button"
                onClick={() => setActiveTab('publish')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  activeTab === 'publish'
                    ? 'bg-lk-surface text-lk-accent shadow-sm'
                    : 'text-lk-ink-muted hover:text-lk-ink'
                }`}
              >
                Publier une chambre
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('manage')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer tabular-nums ${
                  activeTab === 'manage'
                    ? 'bg-lk-surface text-lk-accent shadow-sm'
                    : 'text-lk-ink-muted hover:text-lk-ink'
                }`}
              >
                Mes annonces ({myRooms.length})
              </button>
            </div>

            {activeTab === 'manage' ? (
              <div className="space-y-3">
                {myRooms.length === 0 ? (
                  <div className="p-8 text-center border border-lk-border rounded-xl bg-lk-surface-soft space-y-3">
                    <p className="text-sm font-medium text-lk-ink">
                      Vous n’avez pas encore publié de chambre avec ce compte
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('publish')}
                      className="px-4 py-2 bg-lk-primary text-white text-xs font-medium rounded-lg hover:bg-lk-primary-hover border border-lk-accent-line/25 cursor-pointer"
                    >
                      Publier ma première chambre
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-lk-border border border-lk-border rounded-xl overflow-hidden">
                    {myRooms.map((room) => (
                      <div
                        key={room.id}
                        className="p-4 bg-lk-surface-soft flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={room.imageUrl}
                            alt={room.title}
                            className="w-16 h-12 rounded-lg object-cover shrink-0 bg-lk-track"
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
              <form onSubmit={handleSubmit} className="space-y-5">
                {/* 1. Multi-Photo Capture & Upload Section (up to 10 photos) */}
                <div className="p-4 bg-lk-surface-soft border border-lk-border rounded-xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-lk-ink">
                      1. Photos de la chambre, studio ou maison ({hasCustomPhoto ? photos.length : 0} / {MAX_PHOTOS})
                    </span>
                    {hasCustomPhoto && photos[0] && (
                      <button
                        type="button"
                        onClick={() =>
                          triggerPhotoDownload(photos[0], `${title.trim() || 'logement-kolda'}.jpg`)
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-lk-accent hover:underline cursor-pointer"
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
                          className="px-4 py-2 bg-lk-track border border-lk-border text-lk-ink text-xs font-medium rounded-lg hover:bg-lk-track-hover cursor-pointer"
                        >
                          Fermer la caméra
                        </button>
                        <button
                          type="button"
                          onClick={handleSnapFromVideo}
                          className="inline-flex items-center gap-2 px-5 py-2.5 bg-lk-primary text-white text-xs font-medium rounded-lg hover:bg-lk-primary-hover border border-lk-accent-line/25 cursor-pointer"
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
                        <div className="relative sm:col-span-5 aspect-[4/3] bg-lk-canvas-alt rounded-lg overflow-hidden border border-lk-border">
                          <img
                            src={photos[0]}
                            alt="Photo principale du logement"
                            className="w-full h-full object-cover"
                          />
                          {hasCustomPhoto && photos[0] && (
                            <button
                              type="button"
                              onClick={() =>
                                setPhotoEditSession({
                                  queue: [photos[0]],
                                  index: 0,
                                  replaceIndex: 0,
                                })
                              }
                              className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-black/75 hover:bg-lk-primary text-white text-[11px] font-medium shadow-sm cursor-pointer"
                            >
                              <Crop className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Rogner / Modifier</span>
                            </button>
                          )}
                        </div>
                        <div className="sm:col-span-7 flex flex-col gap-2.5">
                          <button
                            type="button"
                            disabled={processingPhoto}
                            onClick={handleOpenCamera}
                            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-lk-primary text-white text-xs font-medium rounded-lg hover:bg-lk-primary-hover border border-lk-accent-line/25 transition-colors cursor-pointer"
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
                            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-lk-track border border-lk-border text-lk-ink text-xs font-medium rounded-lg hover:bg-lk-track-hover transition-colors cursor-pointer"
                          >
                            <ImagePlus className="w-4 h-4 text-lk-accent" aria-hidden="true" />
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
                            className="px-3 py-2 bg-lk-canvas-alt border border-lk-border rounded-lg text-xs text-lk-ink-muted focus:outline-none focus:border-lk-accent-line"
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
                              className="relative aspect-[4/3] rounded-lg overflow-hidden border border-lk-border bg-lk-canvas-alt"
                            >
                              <img
                                src={photo}
                                alt={`Photo ${idx + 1}`}
                                className="w-full h-full object-cover"
                              />
                              <div className="absolute inset-x-1 bottom-1 flex items-center justify-between gap-1">
                                {idx === 0 ? (
                                  <span className="px-1.5 py-0.5 rounded bg-lk-primary text-white text-[10px] font-medium">
                                    Principale
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleSetPrimaryPhoto(idx)}
                                    className="p-1 rounded bg-black/65 text-white hover:bg-lk-primary cursor-pointer"
                                    title="Définir comme photo principale"
                                    aria-label="Définir comme photo principale"
                                  >
                                    <Star className="w-3 h-3" />
                                  </button>
                                )}
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPhotoEditSession({
                                        queue: [photo],
                                        index: 0,
                                        replaceIndex: idx,
                                      })
                                    }
                                    className="p-1 rounded bg-black/65 text-white hover:bg-lk-primary cursor-pointer"
                                    title="Rogner ou modifier cette photo"
                                    aria-label={`Rogner ou modifier photo ${idx + 1}`}
                                  >
                                    <Crop className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRemovePhoto(idx)}
                                    className="p-1 rounded bg-black/65 text-white hover:bg-[#B91C1C] cursor-pointer"
                                    aria-label={`Supprimer photo ${idx + 1}`}
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Optional Background Song (YouTube search + Instagram-style trimmer) */}
                <div className="p-3.5 bg-lk-surface-soft border border-lk-border rounded-xl space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowMusicPicker((v) => !v)}
                      className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                    >
                      <span
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          roomMusic.videoId
                            ? 'bg-lk-primary text-white'
                            : 'bg-lk-track border border-lk-border text-lk-danger-border'
                        }`}
                      >
                        <Music2 className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-lk-ink truncate">
                          {roomMusic.videoId
                            ? roomMusic.title || 'Chanson liée'
                            : 'Ajouter une chanson (facultatif)'}
                        </p>
                        <p className="text-[11px] text-lk-ink-muted truncate">
                          {roomMusic.videoId
                            ? 'Chanson entière · Toucher pour modifier ou retirer'
                            : 'Recherche YouTube ou lien — chanson entière'}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowMusicPicker((v) => !v)}
                      className="px-3 py-1.5 rounded-lg bg-lk-track border border-lk-border text-[11px] font-semibold text-lk-accent hover:bg-lk-track-hover cursor-pointer shrink-0"
                    >
                      {showMusicPicker ? 'Masquer' : roomMusic.videoId ? 'Modifier' : 'Choisir'}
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

                {/* Video Coming Soon Notice */}
                <div className="p-3.5 bg-lk-surface-soft border border-lk-border rounded-xl flex items-start gap-2.5 text-xs text-lk-ink-muted">
                  <Video className="w-4 h-4 text-lk-accent shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="leading-relaxed">
                    <strong className="text-lk-ink">Vidéo de visite — bientôt disponible.</strong>{' '}
                    Bientôt, vous pourrez aussi publier de courtes vidéos avec vos photos pour offrir un meilleur aperçu de votre logement.
                  </p>
                </div>

                {/* 2. Essential Info (Zero owner phone on publication) */}
                <div className="space-y-3">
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
                        className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface focus:outline-none focus:border-lk-accent-line rounded-lg text-[13px] sm:text-sm text-lk-ink placeholder:text-lk-ink-subtle"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate">
                        Type de bien
                      </label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value as RoomCategory)}
                        className="w-full min-w-0 px-2 sm:px-3 py-2 border border-lk-border rounded-lg text-[13px] sm:text-sm bg-lk-canvas-alt text-lk-ink focus:outline-none focus:border-lk-accent-line"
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
                      className="w-full px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface focus:outline-none focus:border-lk-accent-line rounded-lg font-mono text-sm tabular-nums text-lk-ink"
                    />
                  </div>
                </div>

                {/* 3. Essential Location Section */}
                <div className="p-3.5 sm:p-4 bg-lk-surface-soft border border-lk-border rounded-xl space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-lk-ink">
                      <MapPin className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                      <span>2. Localisation</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleDetectGps}
                      disabled={locatingGps}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-lk-track border border-lk-border text-xs font-medium text-lk-accent rounded-lg hover:bg-lk-track-hover cursor-pointer whitespace-nowrap"
                    >
                      <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{locatingGps ? 'Localisation...' : 'Ma position GPS'}</span>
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
                        className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border rounded-lg text-[13px] sm:text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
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
                        className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border rounded-lg text-[13px] sm:text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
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

                {/* 4. Optional Extra Details (collapsed by default) */}
                <details className="rounded-xl border border-lk-border bg-lk-surface-soft px-4 py-3">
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
                          className="w-full min-w-0 px-2 py-2 bg-lk-canvas-alt border border-lk-border rounded-lg font-mono text-xs tabular-nums text-lk-ink focus:outline-none focus:border-lk-accent-line"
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
                          className="w-full min-w-0 px-2 py-2 bg-lk-canvas-alt border border-lk-border rounded-lg font-mono text-xs tabular-nums text-lk-ink focus:outline-none focus:border-lk-accent-line"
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
                          className="w-full min-w-0 px-2 py-2 bg-lk-canvas-alt border border-lk-border rounded-lg font-mono text-xs tabular-nums text-lk-ink focus:outline-none focus:border-lk-accent-line"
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
                        className="w-full px-3 py-2 bg-lk-canvas-alt border border-lk-border rounded-lg text-xs text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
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
                        className="w-full px-3 py-2 bg-lk-canvas-alt border border-lk-border rounded-lg text-xs text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line resize-none"
                      />
                    </div>
                  </div>
                </details>

                {/* 5. Mandatory Mediator Rule — No Phone Number on Publication */}
                <div className="p-3.5 sm:p-4 bg-lk-surface-soft border border-lk-border rounded-xl space-y-2.5">
                  <p className="text-xs text-lk-ink-muted leading-relaxed">
                    <strong className="text-lk-ink">Aucun numéro personnel sur l’annonce.</strong> Toute prise de contact avec les chercheurs de location passe uniquement par le gestionnaire au{' '}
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
                  <label className="flex items-center gap-2.5 p-3 bg-lk-surface-soft border border-lk-border rounded-xl text-xs font-medium text-lk-ink cursor-pointer">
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

                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setLocalEditingRoom(null);
                      onClose();
                    }}
                    className="px-4 py-2.5 bg-lk-track text-lk-ink text-xs font-medium rounded-lg hover:bg-lk-track-hover cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={saving || processingPhoto}
                    className="px-5 py-2.5 bg-lk-primary text-white text-xs font-medium rounded-lg hover:bg-lk-primary-hover border border-lk-accent-line/25 disabled:opacity-60 cursor-pointer"
                  >
                    {saving
                      ? 'Enregistrement...'
                      : isEditing
                        ? 'Enregistrer les modifications'
                        : 'Publier sur l’application'}
                  </button>
                </div>
              </form>
            )}
          </div>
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
    </>
  );
}
