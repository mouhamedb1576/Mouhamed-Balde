import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Bell,
  BellRing,
  Building2,
  Camera,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  Crop,
  ExternalLink,
  Home,
  ImagePlus,
  LogOut,
  MapPin,
  MessageCircle,
  MessageSquare,
  Plus,
  Share2,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { getPublicDisplayEmail } from '../firebase';
import {
  COORDINATOR_WHATSAPP_DISPLAY,
  KOLDA_QUARTIERS,
  RENTAL_DURATION_LABELS,
  ROOM_CATEGORY_LABELS,
  SENEGAL_REGIONS,
  type Room,
  type UserNotification,
  type UserProfile,
  type UserRole,
} from '../types';
import { captureVideoFrame } from '../utils/media';
import { PhotoEditorModal } from './PhotoEditorModal';
import {
  clampToMaxDigits,
  countDigits,
  hasTooManyDigits,
  MAX_ALLOWED_DIGITS,
} from '../utils/textGuard';
import {
  buildCoordinatorContactUrl,
  buildCoordinatorInterestResponseUrl,
  buildOwnWhatsappAlertCopyUrl,
  formatFcfa,
  formatPhoneDisplay,
  isValidPhone,
} from '../utils/whatsapp';

export type UserSpaceTab = 'menu' | 'profile' | 'messages' | 'publications' | 'listings';

interface UserSpaceModalProps {
  open: boolean;
  initialTab?: UserSpaceTab;
  user: User;
  profile: UserProfile | null;
  notifications: UserNotification[];
  availableRooms?: Room[];
  lastSeenPubsAtMs?: number;
  unseenPublicationsCount?: number;
  onMarkPublicationsSeen?: () => void;
  myRooms: Room[];
  isAdmin: boolean;
  onClose: () => void;
  onUpdateProfile: (updates: {
    firstName: string;
    lastName: string;
    region: string;
    neighborhood: string;
    birthDate: string;
    birthPlace: string;
    phone: string;
    email: string;
    phoneVerified: boolean;
    photoUrl: string;
    role: UserRole;
  }) => Promise<void>;
  onMarkNotificationRead: (notifId: string) => Promise<void>;
  onMarkAllNotificationsRead?: () => Promise<void>;
  onDeleteNotification: (notifId: string) => Promise<void>;
  onToggleRoomAvailability: (room: Room) => Promise<void>;
  onDeleteRoom: (room: Room) => Promise<void>;
  onOpenPublishRoom: () => void;
  onOpenShare?: () => void;
  onOpenPrivacy?: () => void;
  chatUnreadCount?: number;
  onOpenChat?: () => void;
  onInspectRoom: (room: Room) => void;
  onOpenOwnPage?: () => void;
  onSignOut: () => Promise<void>;
}

export function UserSpaceModal({
  open,
  initialTab = 'menu',
  user,
  profile,
  notifications,
  availableRooms = [],
  lastSeenPubsAtMs = 0,
  unseenPublicationsCount = 0,
  onMarkPublicationsSeen,
  myRooms,
  isAdmin,
  onClose,
  onUpdateProfile,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onDeleteNotification,
  onToggleRoomAvailability,
  onDeleteRoom,
  onOpenPublishRoom,
  onOpenShare,
  onOpenPrivacy,
  chatUnreadCount = 0,
  onOpenChat,
  onInspectRoom,
  onOpenOwnPage,
  onSignOut,
}: UserSpaceModalProps) {
  const [activeTab, setActiveTab] = useState<UserSpaceTab>(initialTab);
  const [pubsSeenCutoffMs, setPubsSeenCutoffMs] = useState<number>(lastSeenPubsAtMs);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [region, setRegion] = useState('Kolda');
  const [neighborhoodSelect, setNeighborhoodSelect] = useState('Sikilo, Kolda');
  const [customNeighborhood, setCustomNeighborhood] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [birthPlace, setBirthPlace] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('locataire');
  const [photoUrl, setPhotoUrl] = useState('');
  const [phoneVerified, setPhoneVerified] = useState(false);

  // Camera state for profile photo
  const [cameraOpen, setCameraOpen] = useState(false);
  const [editingProfilePhoto, setEditingProfilePhoto] = useState<File | string | null>(null);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);

  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && typeof Notification !== 'undefined'
      ? Notification.permission
      : 'unsupported'
  );
  const [markingAllRead, setMarkingAllRead] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setPubsSeenCutoffMs(lastSeenPubsAtMs);
      if (typeof window !== 'undefined' && typeof Notification !== 'undefined') {
        setNotifPermission(Notification.permission);
      }
    }
  }, [open, initialTab, lastSeenPubsAtMs]);

  useEffect(() => {
    if (!profile) return;
    setFirstName(profile.firstName || '');
    setLastName(profile.lastName || '');
    setRegion(profile.region || 'Kolda');

    const knownQuartier = KOLDA_QUARTIERS.includes(profile.neighborhood);
    if (profile.region === 'Kolda' && knownQuartier && profile.neighborhood !== 'Autre quartier') {
      setNeighborhoodSelect(profile.neighborhood);
      setCustomNeighborhood('');
    } else {
      setNeighborhoodSelect('Autre quartier');
      setCustomNeighborhood(profile.neighborhood || '');
    }

    setBirthDate(profile.birthDate || '');
    setBirthPlace(profile.birthPlace || '');
    setPhone(profile.phone || '');
    setEmail(profile.email || getPublicDisplayEmail(user));
    setRole(profile.role || 'locataire');
    setPhotoUrl(profile.photoUrl || '');
    setPhoneVerified(Boolean(profile.phoneVerified));
    setProfileMsg(null);
    setProfileErr(null);
  }, [profile, user, open]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [open]);

  // Handle Android Back press inside profile modal (return to menu when user navigated from menu)
  useEffect(() => {
    if (!open) return;
    const onBackPress = (event: Event) => {
      if (cameraOpen) {
        event.preventDefault();
        stopCamera();
        return;
      }
      if (initialTab === 'menu' && activeTab !== 'menu') {
        event.preventDefault();
        setActiveTab('menu');
      }
    };
    window.addEventListener('lk-back-press', onBackPress);
    return () => window.removeEventListener('lk-back-press', onBackPress);
  }, [open, initialTab, activeTab, cameraOpen]);

  if (!open) return null;

  const unreadCount = notifications.filter((n) => !n.read).length;
  const totalMessagesUnread = unreadCount + chatUnreadCount;
  const isNotifView = activeTab === 'messages' || activeTab === 'publications';

  const displayName =
    [firstName, lastName].filter(Boolean).join(' ').trim() ||
    user.displayName ||
    'Membre Kolda';

  const initials =
    displayName
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('') || 'LK';

  const resolvedNeighborhood =
    region === 'Kolda' && neighborhoodSelect !== 'Autre quartier'
      ? neighborhoodSelect
      : customNeighborhood.trim();

  const handleOpenCamera = async () => {
    setProfileErr(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setProfileErr('La caméra directe n’est pas disponible. Choisissez une photo dans votre galerie.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => undefined);
        }
      });
    } catch {
      setProfileErr('Accès caméra refusé ou indisponible. Utilisez la galerie photo.');
    }
  };

  const handleCapturePhoto = () => {
    if (!videoRef.current) return;
    setProcessingPhoto(true);
    try {
      const dataUrl = captureVideoFrame(videoRef.current, 1080, 450000);
      stopCamera();
      setEditingProfilePhoto(dataUrl);
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Erreur capture photo.');
    } finally {
      setProcessingPhoto(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProfileErr(null);
    e.target.value = '';
    setEditingProfilePhoto(file);
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileErr(null);
    setProfileMsg(null);

    if (firstName.trim().length < 1 || lastName.trim().length < 1) {
      setProfileErr('Votre prénom et votre nom sont requis.');
      return;
    }
    if (hasTooManyDigits(`${firstName.trim()}${lastName.trim()}`)) {
      setProfileErr(
        `Votre nom complet ne peut pas contenir plus de ${MAX_ALLOWED_DIGITS} chiffres (aucun numéro de téléphone autorisé).`
      );
      return;
    }
    if (resolvedNeighborhood.length < 2) {
      setProfileErr('Précisez votre quartier.');
      return;
    }
    if (!birthDate || birthDate.trim().length < 4) {
      setProfileErr('Précisez votre date de naissance.');
      return;
    }
    if (birthPlace.trim().length < 2) {
      setProfileErr('Précisez votre lieu de naissance.');
      return;
    }
    if (phone.trim() && !isValidPhone(phone)) {
      setProfileErr('Le numéro saisi est invalide.');
      return;
    }

    const normalizedPhone = phone.trim() ? formatPhoneDisplay(phone) : '';
    const effectivePhoneVerified = isAdmin
      ? phoneVerified
      : Boolean(profile?.phoneVerified && normalizedPhone === (profile.phone || ''));

    setSavingProfile(true);
    try {
      await onUpdateProfile({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        region: region.trim(),
        neighborhood: resolvedNeighborhood,
        birthDate: birthDate.trim(),
        birthPlace: birthPlace.trim(),
        phone: normalizedPhone,
        email: email.trim(),
        phoneVerified: effectivePhoneVerified,
        photoUrl,
        role,
      });
      setProfileMsg('Votre profil unique a été enregistré.');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Mon Espace Personnel Le Labyrinthe Kolda"
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-5 overflow-y-auto"
      >
      <div className="bg-[#0E2019] border border-[#204235] rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.45)]">
        {/* Header with Unique Identity Summary */}
        <div className="px-5 py-4 sm:px-6 border-b border-[#204235] bg-[#0A1A14] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (onOpenOwnPage) {
                  onClose();
                  onOpenOwnPage();
                }
              }}
              aria-label="Voir ma page personnelle"
              title="Voir ma page personnelle"
              className="w-12 h-12 rounded-full overflow-hidden border border-[#34D399]/35 bg-[#146B52] text-white flex items-center justify-center shrink-0 hover:scale-105 hover:ring-2 hover:ring-[#34D399]/40 transition-all cursor-pointer"
            >
              {photoUrl ? (
                <img
                  src={photoUrl}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="font-display text-base font-semibold">{initials}</span>
              )}
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 className="font-display text-lg font-semibold text-[#ECF7F1] truncate">
                  {displayName}
                </h2>
                <span className="text-xs text-[#6EE7B7] font-medium">
                  · {isAdmin ? 'Gestionnaire' : role === 'bailleur' ? 'Propriétaire' : 'Locataire'}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#A3BEB1] font-mono tabular-nums">
                <span>ID #{user.uid.slice(0, 8).toUpperCase()}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {phone ? formatPhoneDisplay(phone) : getPublicDisplayEmail(user) || 'Membre'}
                </span>
                {(phoneVerified || user.emailVerified) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#4ADE80] font-sans font-medium">
                      {phoneVerified ? 'Numéro vérifié' : 'E-mail vérifié'}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer mon espace"
            className="p-2 text-[#A3BEB1] hover:text-[#ECF7F1] rounded-lg hover:bg-[#163227] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-view Back Header when inside a detail section */}
        {activeTab !== 'menu' && (
          <div className="px-4 sm:px-6 py-2.5 border-b border-[#204235] bg-[#0E2019] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('menu')}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-2 text-xs font-semibold text-[#6EE7B7] hover:bg-[#122920] rounded-lg transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Retour au profil</span>
            </button>
            <span className="text-xs font-medium text-[#A3BEB1]">
              {activeTab === 'profile'
                ? 'Mon Profil & Photo'
                : activeTab === 'messages'
                ? 'Messages & Suivis'
                : activeTab === 'publications'
                ? 'Publications disponibles'
                : 'Mes Publications'}
            </span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {activeTab === 'menu' ? (
            <div className="divide-y divide-[#204235] border border-[#204235] rounded-2xl bg-[#122920] overflow-hidden">
              <button
                type="button"
                onClick={() => setActiveTab('profile')}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#163227] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#10B981]/12 text-[#6EE7B7] flex items-center justify-center shrink-0">
                    <UserIcon className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#ECF7F1]">Mon Profil & Photo</div>
                    <div className="text-xs text-[#A3BEB1] truncate">
                      Modifier identité, quartier, photo et WhatsApp
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#769486] shrink-0" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('publications')}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#163227] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#0B3B2B] text-[#4ADE80] flex items-center justify-center shrink-0">
                    <Home className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#ECF7F1]">Alertes publications dispos</div>
                    <div className="text-xs text-[#A3BEB1] truncate">
                      Nouvelles chambres et maisons libres à Kolda
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {unseenPublicationsCount > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-[#15803D] text-white font-mono text-[11px] font-bold tabular-nums">
                      +{unseenPublicationsCount}
                    </span>
                  ) : (
                    <span className="font-mono text-xs text-[#A3BEB1] tabular-nums">
                      {availableRooms.length}
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-[#769486]" aria-hidden="true" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('messages')}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#163227] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#10B981]/12 text-[#6EE7B7] flex items-center justify-center shrink-0">
                    <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#ECF7F1]">Messages & Suivis</div>
                    <div className="text-xs text-[#A3BEB1] truncate">
                      Chat direct, demandes et notifications perso
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {totalMessagesUnread > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-[#B91C1C] text-white font-mono text-[11px] font-bold tabular-nums">
                      {totalMessagesUnread}
                    </span>
                  ) : (
                    <span className="font-mono text-xs text-[#A3BEB1] tabular-nums">
                      {notifications.length}
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-[#769486]" aria-hidden="true" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('listings')}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#163227] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#10B981]/12 text-[#6EE7B7] flex items-center justify-center shrink-0">
                    <Building2 className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#ECF7F1]">Mes Publications</div>
                    <div className="text-xs text-[#A3BEB1] truncate">
                      Gérer mes chambres et maisons publiées
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-xs font-medium text-[#A3BEB1] tabular-nums">
                    {myRooms.length}
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#769486]" aria-hidden="true" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPublishRoom();
                }}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#163227] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#163227] text-[#6EE7B7] flex items-center justify-center shrink-0">
                    <Plus className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#ECF7F1]">Publier un logement</div>
                    <div className="text-xs text-[#A3BEB1] truncate">
                      Ajouter une chambre ou maison gratuitement
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#769486] shrink-0" aria-hidden="true" />
              </button>

              {onOpenShare && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenShare();
                  }}
                  className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#163227] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#163227] text-[#6EE7B7] flex items-center justify-center shrink-0">
                      <Share2 className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#ECF7F1]">
                        Télécharger & Partager l’appli
                      </div>
                      <div className="text-xs text-[#A3BEB1] truncate">
                        WhatsApp, Facebook, TikTok, Instagram
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#769486] shrink-0" aria-hidden="true" />
                </button>
              )}

              <a
                href={buildCoordinatorContactUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#163227] transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#15803D]/20 text-[#4ADE80] flex items-center justify-center shrink-0">
                    <MessageCircle className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#ECF7F1]">
                      Liaison WhatsApp ({COORDINATOR_WHATSAPP_DISPLAY})
                    </div>
                    <div className="text-xs text-[#A3BEB1] truncate">
                      Assistance visites et mise en relation
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#769486] shrink-0" aria-hidden="true" />
              </a>

              {onOpenPrivacy && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPrivacy();
                  }}
                  className="w-full min-h-[58px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#163227] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#163227] text-[#A3BEB1] flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#ECF7F1]">
                        Confidentialité & Conditions
                      </div>
                      <div className="text-xs text-[#A3BEB1] truncate">
                        Protection des contacts et règles
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#769486] shrink-0" aria-hidden="true" />
                </button>
              )}
            </div>
          ) : activeTab === 'profile' ? (
            <form onSubmit={handleSaveProfile} className="space-y-5">
              {/* Photo Editor */}
              <div className="p-4 bg-[#122920] border border-[#204235] rounded-xl flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="w-20 h-20 rounded-full overflow-hidden border-2 border-[#34D399]/40 shadow-sm bg-[#146B52] text-white flex items-center justify-center shrink-0">
                  {photoUrl ? (
                    <img
                      src={photoUrl}
                      alt={displayName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-2xl font-semibold">{initials}</span>
                  )}
                </div>

                <div className="flex-1 space-y-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#ECF7F1]">
                      Photo de profil personnelle
                    </h3>
                    <p className="text-xs text-[#A3BEB1]">
                      Ajoutez ou modifiez votre portrait depuis la caméra ou votre galerie.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={processingPhoto}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#163227] border border-[#204235] text-[#ECF7F1] text-xs font-medium rounded-lg hover:bg-[#1D3F31] cursor-pointer"
                    >
                      <ImagePlus className="w-3.5 h-3.5 text-[#6EE7B7]" aria-hidden="true" />
                      <span>{processingPhoto ? 'Traitement...' : 'Choisir dans la galerie'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={cameraOpen ? stopCamera : handleOpenCamera}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#163227] border border-[#204235] text-[#ECF7F1] text-xs font-medium rounded-lg hover:bg-[#1D3F31] cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 text-[#6EE7B7]" aria-hidden="true" />
                      <span>{cameraOpen ? 'Fermer caméra' : 'Prendre un selfie'}</span>
                    </button>

                    {photoUrl && (
                      <>
                        <button
                          type="button"
                          onClick={() => setEditingProfilePhoto(photoUrl)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#163227] border border-[#204235] text-[#6EE7B7] text-xs font-medium rounded-lg hover:bg-[#1D3F31] cursor-pointer"
                        >
                          <Crop className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Rogner / Modifier</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPhotoUrl('')}
                          className="px-2.5 py-1.5 text-xs text-[#FCA5A5] hover:underline cursor-pointer"
                        >
                          Retirer
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {cameraOpen && (
                <div className="p-4 bg-[#14171A] rounded-xl space-y-3">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full max-h-60 object-cover rounded-lg bg-black"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="px-3 py-1.5 text-xs text-white/80 hover:text-white cursor-pointer"
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      onClick={handleCapturePhoto}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#15803D] text-white text-xs font-medium rounded-lg hover:bg-[#116430] cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Capturer ma photo</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5">
                <div className="min-w-0">
                  <label htmlFor="sp-first" className="block text-[11px] sm:text-xs font-medium text-[#ECF7F1] mb-1 truncate">
                    Prénom
                  </label>
                  <input
                    id="sp-first"
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => {
                      const remaining = Math.max(0, MAX_ALLOWED_DIGITS - countDigits(lastName));
                      setFirstName(clampToMaxDigits(e.target.value, remaining));
                    }}
                    className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-[#0A1A14] border border-[#204235] focus:bg-[#0E2019] focus:outline-none focus:border-[#34D399] rounded-xl text-[13px] sm:text-sm text-[#ECF7F1]"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="sp-last" className="block text-[11px] sm:text-xs font-medium text-[#ECF7F1] mb-1 truncate">
                    Nom
                  </label>
                  <input
                    id="sp-last"
                    type="text"
                    required
                    value={lastName}
                    onChange={(e) => {
                      const remaining = Math.max(0, MAX_ALLOWED_DIGITS - countDigits(firstName));
                      setLastName(clampToMaxDigits(e.target.value, remaining));
                    }}
                    className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-[#0A1A14] border border-[#204235] focus:bg-[#0E2019] focus:outline-none focus:border-[#34D399] rounded-xl text-[13px] sm:text-sm text-[#ECF7F1]"
                  />
                </div>

                <div className="min-w-0">
                  <label htmlFor="sp-region" className="block text-[11px] sm:text-xs font-medium text-[#ECF7F1] mb-1 truncate">
                    Région
                  </label>
                  <select
                    id="sp-region"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    className="w-full min-w-0 px-2 sm:px-3 py-2 bg-[#0A1A14] border border-[#204235] focus:bg-[#0E2019] focus:outline-none focus:border-[#34D399] rounded-xl text-[13px] sm:text-sm text-[#ECF7F1]"
                  >
                    {SENEGAL_REGIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0">
                  <label htmlFor="sp-quartier" className="block text-[11px] sm:text-xs font-medium text-[#ECF7F1] mb-1 truncate">
                    Quartier
                  </label>
                  {region === 'Kolda' ? (
                    <select
                      id="sp-quartier"
                      value={neighborhoodSelect}
                      onChange={(e) => setNeighborhoodSelect(e.target.value)}
                      className="w-full min-w-0 px-2 sm:px-3 py-2 bg-[#0A1A14] border border-[#204235] focus:bg-[#0E2019] focus:outline-none focus:border-[#34D399] rounded-xl text-[13px] sm:text-sm text-[#ECF7F1]"
                    >
                      {KOLDA_QUARTIERS.map((q) => (
                        <option key={q} value={q}>
                          {q}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="sp-quartier"
                      type="text"
                      required
                      value={customNeighborhood}
                      onChange={(e) => setCustomNeighborhood(e.target.value)}
                      className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-[#0A1A14] border border-[#204235] focus:bg-[#0E2019] focus:outline-none focus:border-[#34D399] rounded-xl text-[13px] sm:text-sm text-[#ECF7F1]"
                    />
                  )}
                </div>

                {region === 'Kolda' && neighborhoodSelect === 'Autre quartier' && (
                  <div className="col-span-2">
                    <label htmlFor="sp-custom-quartier" className="block text-[11px] sm:text-xs font-medium text-[#ECF7F1] mb-1">
                      Précisez votre quartier
                    </label>
                    <input
                      id="sp-custom-quartier"
                      type="text"
                      required
                      value={customNeighborhood}
                      onChange={(e) => setCustomNeighborhood(e.target.value)}
                      className="w-full px-3 py-2 bg-[#0A1A14] border border-[#204235] focus:bg-[#0E2019] focus:outline-none focus:border-[#34D399] rounded-xl text-sm text-[#ECF7F1]"
                    />
                  </div>
                )}

                <div className="min-w-0">
                  <label htmlFor="sp-birthdate" className="block text-[11px] sm:text-xs font-medium text-[#ECF7F1] mb-1 truncate">
                    Date de naissance
                  </label>
                  <input
                    id="sp-birthdate"
                    type="date"
                    required
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="w-full min-w-0 px-2 sm:px-3 py-2 bg-[#0A1A14] border border-[#204235] focus:bg-[#0E2019] focus:outline-none focus:border-[#34D399] rounded-xl text-[12px] sm:text-sm font-mono tabular-nums text-[#ECF7F1]"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="sp-birthplace" className="block text-[11px] sm:text-xs font-medium text-[#ECF7F1] mb-1 truncate">
                    Lieu de naissance
                  </label>
                  <input
                    id="sp-birthplace"
                    type="text"
                    required
                    value={birthPlace}
                    onChange={(e) => setBirthPlace(e.target.value)}
                    className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-[#0A1A14] border border-[#204235] focus:bg-[#0E2019] focus:outline-none focus:border-[#34D399] rounded-xl text-[13px] sm:text-sm text-[#ECF7F1]"
                  />
                </div>

                <div className="col-span-2 sm:col-span-1 min-w-0">
                  <label htmlFor="sp-role" className="block text-xs font-medium text-[#ECF7F1] mb-1">
                    Profil sur la plateforme
                  </label>
                  <select
                    id="sp-role"
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 bg-[#0A1A14] border border-[#204235] focus:bg-[#0E2019] focus:outline-none focus:border-[#34D399] rounded-xl text-sm text-[#ECF7F1]"
                  >
                    <option value="locataire">Locataire (recherche de chambre)</option>
                    <option value="bailleur">Propriétaire bailleur (mise en location)</option>
                  </select>
                </div>

                <div className="col-span-2 sm:col-span-1 min-w-0">
                  <label htmlFor="sp-email" className="block text-xs font-medium text-[#ECF7F1] mb-1">
                    Adresse Gmail / e-mail de contact
                  </label>
                  <input
                    id="sp-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="exemple@gmail.com"
                    className="w-full px-3 py-2 bg-[#0A1A14] border border-[#204235] focus:bg-[#0E2019] focus:outline-none focus:border-[#34D399] rounded-xl text-sm text-[#ECF7F1] placeholder:text-[#769486]"
                  />
                </div>
              </div>

              {/* WhatsApp Number Declaration (Official verification badge is admin-controlled) */}
              <div className="p-4 bg-[#122920] border border-[#204235] rounded-xl space-y-2">
                <label htmlFor="sp-phone" className="block text-xs font-medium text-[#ECF7F1]">
                  Votre numéro WhatsApp personnel{' '}
                  <span className={phoneVerified ? 'text-[#4ADE80]' : 'text-[#A3BEB1]'}>
                    {phoneVerified ? '· Vérifié par l’administration' : '· Déclaré'}
                  </span>
                </label>
                <input
                  id="sp-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setPhone(nextVal);
                    if (
                      !isAdmin &&
                      (!profile?.phone || formatPhoneDisplay(nextVal) !== profile.phone)
                    ) {
                      setPhoneVerified(false);
                    }
                  }}
                  placeholder="Ex : 77 123 45 67"
                  className="w-full px-3 py-2 bg-[#0A1A14] border border-[#204235] focus:bg-[#0E2019] focus:outline-none focus:border-[#34D399] rounded-xl text-sm font-mono tabular-nums text-[#ECF7F1] placeholder:text-[#769486]"
                />
                {!phoneVerified && phone.trim().length >= 8 && (
                  <p className="text-[11px] text-[#A3BEB1] leading-relaxed">
                    Ce numéro reste confidentiel. La mention « Vérifié » est accordée uniquement par l’administration après contact via la liaison {COORDINATOR_WHATSAPP_DISPLAY}.
                  </p>
                )}
              </div>

              {profileErr && (
                <p role="alert" className="p-3 rounded-lg bg-[#451418]/80 border border-[#F87171]/35 text-xs text-[#FCA5A5]">
                  {profileErr}
                </p>
              )}
              {profileMsg && (
                <p role="status" className="p-3 rounded-lg bg-[#0B3B2B] border border-[#34D399]/30 text-xs text-[#6EE7B7]">
                  {profileMsg}
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#146B52] text-white text-sm font-medium rounded-xl border border-[#34D399]/25 hover:bg-[#198264] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>{savingProfile ? 'Sauvegarde...' : 'Enregistrer mon profil'}</span>
                </button>
              </div>
            </form>
          ) : isNotifView ? (
            <div className="space-y-4">
              {/* Segmented Switcher: Publications dispos vs Messages */}
              <div
                role="tablist"
                aria-label="Filtrer les notifications"
                className="grid grid-cols-2 gap-1.5 p-1 bg-[#163227] rounded-xl border border-[#204235]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'messages'}
                  onClick={() => setActiveTab('messages')}
                  className={`min-h-[40px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    activeTab === 'messages'
                      ? 'bg-[#0E2019] text-[#6EE7B7] shadow-xs'
                      : 'text-[#A3BEB1] hover:text-[#ECF7F1]'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">Messages</span>
                  {totalMessagesUnread > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#B91C1C] text-white text-[10px] font-mono font-bold tabular-nums leading-none">
                      {totalMessagesUnread > 99 ? '99+' : totalMessagesUnread}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'publications'}
                  onClick={() => setActiveTab('publications')}
                  className={`min-h-[40px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    activeTab === 'publications'
                      ? 'bg-[#0E2019] text-[#4ADE80] shadow-xs'
                      : 'text-[#A3BEB1] hover:text-[#ECF7F1]'
                  }`}
                >
                  <Home className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">Publications dispos</span>
                  {unseenPublicationsCount > 0 ? (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#15803D] text-white text-[10px] font-mono font-bold tabular-nums leading-none">
                      +{unseenPublicationsCount > 99 ? '99+' : unseenPublicationsCount}
                    </span>
                  ) : (
                    <span className="text-[11px] font-mono text-[#769486] tabular-nums">
                      ({availableRooms.length})
                    </span>
                  )}
                </button>
              </div>

              {/* Shared Phone Notification Status & Contextual Mark-All Action */}
              {(notifPermission !== 'unsupported' ||
                (activeTab === 'messages' && unreadCount > 1 && onMarkAllNotificationsRead) ||
                (activeTab === 'publications' && unseenPublicationsCount > 0 && onMarkPublicationsSeen)) && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    {notifPermission === 'default' && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await Notification.requestPermission();
                            setNotifPermission(res);
                          } catch {
                            setNotifPermission('denied');
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#10B981]/12 hover:bg-[#10B981]/20 text-[#6EE7B7] text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Activer les alertes téléphone</span>
                      </button>
                    )}
                    {notifPermission === 'granted' && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4ADE80]">
                        <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Alertes téléphone activées</span>
                      </span>
                    )}
                    {notifPermission === 'denied' && (
                      <span className="text-[11px] text-[#A3BEB1]">
                        Alertes bloquées : autorisez-les dans les réglages du navigateur.
                      </span>
                    )}
                  </div>

                  {activeTab === 'messages' && unreadCount > 1 && onMarkAllNotificationsRead && (
                    <button
                      type="button"
                      disabled={markingAllRead}
                      onClick={async () => {
                        setMarkingAllRead(true);
                        try {
                          await onMarkAllNotificationsRead();
                        } finally {
                          setMarkingAllRead(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#163227] hover:bg-[#1D3F31] text-[#ECF7F1] text-xs font-medium rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      <CheckCheck className="w-3.5 h-3.5 text-[#6EE7B7]" aria-hidden="true" />
                      <span>{markingAllRead ? 'Mise à jour...' : 'Tout marquer comme lu'}</span>
                    </button>
                  )}

                  {activeTab === 'publications' && unseenPublicationsCount > 0 && onMarkPublicationsSeen && (
                    <button
                      type="button"
                      onClick={() => {
                        setPubsSeenCutoffMs(Date.now());
                        onMarkPublicationsSeen();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B3B2B] hover:bg-[#114D39] text-[#6EE7B7] text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                    >
                      <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Tout marquer comme vu</span>
                    </button>
                  )}
                </div>
              )}

              {activeTab === 'publications' ? (
                <div className="space-y-3">
                  <div className="p-3 bg-[#0B3B2B] border border-[#34D399]/30 rounded-xl text-xs text-[#6EE7B7] flex items-center justify-between gap-2">
                    <span>
                      <strong>{availableRooms.length}</strong> logement{availableRooms.length > 1 ? 's' : ''} actuellement disponible{availableRooms.length > 1 ? 's' : ''} à Kolda
                    </span>
                    {unseenPublicationsCount > 0 && (
                      <span className="font-semibold shrink-0">
                        {unseenPublicationsCount} nouveau{unseenPublicationsCount > 1 ? 'x' : ''}
                      </span>
                    )}
                  </div>

                  {availableRooms.length === 0 ? (
                    <div className="p-8 text-center border border-[#204235] rounded-xl bg-[#122920]">
                      <Home className="w-6 h-6 text-[#769486] mx-auto mb-2" aria-hidden="true" />
                      <p className="text-sm font-medium text-[#ECF7F1]">
                        Aucune publication disponible pour le moment
                      </p>
                      <p className="mt-1 text-xs text-[#A3BEB1]">
                        Dès qu’une nouvelle chambre ou maison est publiée, elle apparaîtra ici et sur votre téléphone.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {availableRooms.map((room) => {
                        const isNewPub =
                          room.ownerUid !== user.uid &&
                          Boolean(room.createdAtMs && room.createdAtMs > pubsSeenCutoffMs);
                        return (
                          <button
                            key={room.id}
                            type="button"
                            onClick={() => {
                              if (isNewPub && onMarkPublicationsSeen) {
                                onMarkPublicationsSeen();
                              }
                              onClose();
                              onInspectRoom(room);
                            }}
                            className={`w-full p-3 border rounded-xl text-left flex items-center gap-3 transition-colors cursor-pointer ${
                              isNewPub
                                ? 'bg-[#0B3B2B]/65 border-[#34D399]/40 hover:bg-[#0B3B2B]'
                                : 'bg-[#122920] border-[#204235] hover:border-[#34D399]/45 hover:bg-[#163227]'
                            }`}
                          >
                            <img
                              src={room.imageUrl}
                              alt={room.title}
                              referrerPolicy="no-referrer"
                              className="w-16 h-16 rounded-lg object-cover bg-[#163227] shrink-0"
                            />
                            <div className="flex-1 min-w-0 space-y-0.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-sm font-semibold text-[#ECF7F1] truncate">
                                  {room.title}
                                </span>
                                {isNewPub && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#15803D] text-white text-[10px] font-bold uppercase tracking-wide shrink-0">
                                    Nouveau
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 text-xs text-[#A3BEB1] truncate">
                                <MapPin className="w-3 h-3 text-[#6EE7B7] shrink-0" aria-hidden="true" />
                                <span className="truncate">{room.neighborhood}</span>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{ROOM_CATEGORY_LABELS[room.category]}</span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                                <span className="font-mono font-semibold text-[#6EE7B7] tabular-nums">
                                  {formatFcfa(room.priceMonthFcfa)}/mois
                                </span>
                                {room.verifiedOnSite && (
                                  <span className="text-[11px] font-medium text-[#4ADE80]">
                                    · Vérifié sur place
                                  </span>
                                )}
                                {room.createdAtMs && room.createdAtMs > 0 && (
                                  <span className="text-[11px] text-[#769486] tabular-nums">
                                    ·{' '}
                                    {new Date(room.createdAtMs).toLocaleDateString('fr-FR', {
                                      day: '2-digit',
                                      month: 'short',
                                    })}
                                  </span>
                                )}
                              </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-[#769486] shrink-0" aria-hidden="true" />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {onOpenChat && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenChat();
                      }}
                      className={`w-full p-3.5 rounded-xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                        chatUnreadCount > 0
                          ? 'bg-[#146B52] hover:bg-[#198264] border border-[#34D399]/25 text-white'
                          : 'bg-[#122920] border border-[#204235] hover:border-[#34D399]/45 text-[#ECF7F1]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <MessageSquare
                          className={`w-4 h-4 shrink-0 ${
                            chatUnreadCount > 0 ? 'text-[#FDE68A]' : 'text-[#6EE7B7]'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">
                            {chatUnreadCount > 0
                              ? `${chatUnreadCount} message${chatUnreadCount > 1 ? 's' : ''} non lu${chatUnreadCount > 1 ? 's' : ''} dans le Chat direct`
                              : 'Chat direct en ligne'}
                          </div>
                          <div
                            className={`text-[11px] truncate ${
                              chatUnreadCount > 0 ? 'text-white/80' : 'text-[#A3BEB1]'
                            }`}
                          >
                            SMS, vocaux, photos, vidéos et documents
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-semibold shrink-0 whitespace-nowrap ${
                          chatUnreadCount > 0 ? 'text-[#FDE68A]' : 'text-[#6EE7B7]'
                        }`}
                      >
                        Ouvrir →
                      </span>
                    </button>
                  )}

                  <div className="p-3.5 bg-[#122920] border border-[#204235] rounded-xl text-xs text-[#A3BEB1] leading-relaxed">
                    <strong className="text-[#ECF7F1]">Mise en relation sécurisée :</strong> lorsqu’un locataire s’intéresse à l’une de vos chambres, vous recevez ici son prénom et son besoin sans divulgation de numéros personnels. Répondez uniquement via la liaison{' '}
                    <span className="font-mono font-semibold text-[#ECF7F1]">{COORDINATOR_WHATSAPP_DISPLAY}</span>.
                  </div>

                  {notifications.length === 0 ? (
                    <div className="p-8 text-center border border-[#204235] rounded-xl bg-[#122920]">
                      <Bell className="w-6 h-6 text-[#769486] mx-auto mb-2" aria-hidden="true" />
                      <p className="text-sm font-medium text-[#ECF7F1]">
                        Aucun message reçu pour l’instant
                      </p>
                      <p className="mt-1 text-xs text-[#A3BEB1]">
                        Vos suivis de demandes et confirmations de compte apparaîtront ici en temps réel.
                      </p>
                    </div>
                  ) : (
                <div className="space-y-3">
                  {notifications.map((notif) => (
                    <article
                      key={notif.id}
                      className={`p-4 border rounded-xl transition-colors ${
                        notif.read
                          ? 'bg-[#122920] border-[#204235]'
                          : 'bg-[#10B981]/10 border-[#34D399]/35'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                            <span className="font-semibold text-[#ECF7F1]">
                              {notif.roomTitle}
                            </span>
                            {!notif.read && (
                              <span className="font-medium text-[#6EE7B7]">· Nouveau</span>
                            )}
                            {notif.rentalDuration !== 'info' && (
                              <span className="text-[#A3BEB1]">
                                · {RENTAL_DURATION_LABELS[notif.rentalDuration]}
                              </span>
                            )}
                            {notif.createdAtMs > 0 && (
                              <span className="text-[#769486] tabular-nums">
                                ·{' '}
                                {new Date(notif.createdAtMs).toLocaleDateString('fr-FR', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-[#ECF7F1] leading-relaxed">
                            {notif.message}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {!notif.read && (
                            <button
                              type="button"
                              onClick={() => onMarkNotificationRead(notif.id)}
                              title="Marquer comme lu"
                              className="p-1.5 text-[#6EE7B7] hover:bg-[#10B981]/15 rounded-lg cursor-pointer"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteNotification(notif.id)}
                            title="Supprimer ce message"
                            className="p-1.5 text-[#769486] hover:text-[#FCA5A5] rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {notif.type === 'inquiry_interest' && (
                        <div className="mt-3 pt-3 border-t border-[#204235] flex flex-wrap items-center gap-2">
                          <a
                            href={buildCoordinatorInterestResponseUrl(notif)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => {
                              if (!notif.read) {
                                onMarkNotificationRead(notif.id).catch(() => undefined);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#146B52] text-white text-xs font-medium rounded-lg hover:bg-[#198264] transition-colors"
                          >
                            <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Confirmer via la liaison ({COORDINATOR_WHATSAPP_DISPLAY})</span>
                          </a>

                          {phone.trim() && isValidPhone(phone) && (
                            <a
                              href={buildOwnWhatsappAlertCopyUrl(phone, notif)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#163227] text-[#ECF7F1] text-xs font-medium rounded-lg hover:bg-[#1D3F31] transition-colors"
                            >
                              <ExternalLink className="w-3.5 h-3.5 text-[#4ADE80]" aria-hidden="true" />
                              <span>Garder l’alerte sur mon WhatsApp</span>
                            </a>
                          )}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs sm:text-sm text-[#A3BEB1]">
                  Vos dernières chambres et maisons publiées sur Le Labyrinthe Kolda.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPublishRoom();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#146B52] text-white text-xs font-medium rounded-lg hover:bg-[#198264] whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Publier un logement</span>
                </button>
              </div>

              {myRooms.length === 0 ? (
                <div className="p-8 text-center border border-[#204235] rounded-xl bg-[#122920]">
                  <p className="text-sm font-medium text-[#ECF7F1]">
                    Vous n’avez pas encore publié de chambre ou maison
                  </p>
                  <p className="mt-1 text-xs text-[#A3BEB1]">
                    Ajoutez votre bien gratuitement : les demandes arrivent ici et via la liaison {COORDINATOR_WHATSAPP_DISPLAY}.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {myRooms.map((room) => (
                    <div
                      key={room.id}
                      className="p-3.5 border border-[#204235] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#122920]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={room.imageUrl}
                          alt={room.title}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-lg object-cover bg-[#163227] shrink-0"
                        />
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onInspectRoom(room);
                            }}
                            className="text-sm font-semibold text-[#ECF7F1] hover:text-[#6EE7B7] hover:underline truncate block text-left cursor-pointer"
                          >
                            {room.title}
                          </button>
                          <div className="mt-0.5 text-xs text-[#A3BEB1]">
                            {room.neighborhood} ·{' '}
                            <span className="font-mono font-medium text-[#ECF7F1] tabular-nums">
                              {formatFcfa(room.priceMonthFcfa)}/mois
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#A3BEB1]">
                            <span className={room.available ? 'text-[#4ADE80] font-medium' : 'text-[#FCA5A5]'}>
                              {room.available ? 'Disponible' : 'Occupée'}
                            </span>
                            {room.verifiedOnSite && (
                              <span className="text-[#6EE7B7]"> · Vérifié sur place</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onToggleRoomAvailability(room)}
                          className="px-3 py-1.5 bg-[#163227] text-[#ECF7F1] text-xs font-medium rounded-lg hover:bg-[#1D3F31] cursor-pointer"
                        >
                          {room.available ? 'Marquer occupée' : 'Remettre libre'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRoom(room)}
                          aria-label={`Supprimer ${room.title}`}
                          className="p-2 text-[#A3BEB1] hover:text-[#FCA5A5] rounded-lg hover:bg-[#163227] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Pinned Bottom Red Sign Out Bar */}
        <div className="p-4 border-t border-[#204235] bg-[#0E2019] shrink-0">
          <button
            type="button"
            onClick={onSignOut}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#451418]/80 hover:bg-[#5E1D22] border border-[#F87171]/35 text-[#FCA5A5] text-sm font-semibold rounded-xl transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Se déconnecter</span>
          </button>
        </div>
      </div>
      </div>

      <PhotoEditorModal
        source={editingProfilePhoto}
        mode="profile"
        title="Rogner & modifier la photo de profil"
        onConfirm={(editedDataUrl) => {
          setPhotoUrl(editedDataUrl);
          setEditingProfilePhoto(null);
        }}
        onCancel={() => setEditingProfilePhoto(null)}
      />
    </>
  );
}
