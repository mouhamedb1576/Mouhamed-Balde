import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Bell,
  BellRing,
  Bookmark,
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
  Palette,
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

import {
  APP_THEMES,
  applyAppTheme,
  getStoredTheme,
  getThemeOption,
  THEME_CHANGE_EVENT,
  type AppThemeId,
} from '../utils/theme';

export type UserSpaceTab =
  | 'menu'
  | 'profile'
  | 'messages'
  | 'publications'
  | 'saved'
  | 'listings'
  | 'settings';

interface UserSpaceModalProps {
  open: boolean;
  initialTab?: UserSpaceTab;
  user: User;
  profile: UserProfile | null;
  notifications: UserNotification[];
  availableRooms?: Room[];
  savedRooms?: Array<{ room: Room; savedAtMs: number }>;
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
  onToggleSaveRoom?: (room: Room) => void;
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
  savedRooms = [],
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
  onToggleSaveRoom,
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
  const [currentTheme, setCurrentTheme] = useState<AppThemeId>(() => getStoredTheme());

  useEffect(() => {
    const handleThemeChange = (e: Event) => {
      const next = (e as CustomEvent<AppThemeId>).detail;
      if (next) setCurrentTheme(next);
    };
    window.addEventListener(THEME_CHANGE_EVENT, handleThemeChange);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, handleThemeChange);
  }, []);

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
      <div className="bg-lk-surface border border-lk-border rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.45)]">
        {/* Header with Unique Identity Summary */}
        <div className="px-5 py-4 sm:px-6 border-b border-lk-border bg-lk-canvas-alt flex items-center justify-between gap-4">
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
              className="w-12 h-12 rounded-full overflow-hidden border border-lk-accent-line/35 bg-lk-primary text-white flex items-center justify-center shrink-0 hover:scale-105 hover:ring-2 hover:ring-lk-accent-line/40 transition-all cursor-pointer"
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
                <h2 className="font-display text-lg font-semibold text-lk-ink truncate">
                  {displayName}
                </h2>
                <span className="text-xs text-lk-accent font-medium">
                  · {isAdmin ? 'Gestionnaire' : role === 'bailleur' ? 'Propriétaire' : 'Locataire'}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-lk-ink-muted font-mono tabular-nums">
                <span>ID #{user.uid.slice(0, 8).toUpperCase()}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {phone ? formatPhoneDisplay(phone) : getPublicDisplayEmail(user) || 'Membre'}
                </span>
                {(phoneVerified || user.emailVerified) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-lk-ok font-sans font-medium">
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
            className="p-2 text-lk-ink-muted hover:text-lk-ink rounded-lg hover:bg-lk-track cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-view Back Header when inside a detail section */}
        {activeTab !== 'menu' && (
          <div className="px-4 sm:px-6 py-2.5 border-b border-lk-border bg-lk-surface flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('menu')}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-2 text-xs font-semibold text-lk-accent hover:bg-lk-surface-soft rounded-lg transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Retour au profil</span>
            </button>
            <span className="text-xs font-medium text-lk-ink-muted">
              {activeTab === 'profile'
                ? 'Mon Profil & Photo'
                : activeTab === 'messages'
                ? 'Messages & Suivis'
                : activeTab === 'publications'
                ? 'Publications disponibles'
                : activeTab === 'saved'
                ? 'Annonces enregistrées'
                : activeTab === 'settings'
                ? 'Apparence & Thèmes'
                : 'Mes Publications'}
            </span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {activeTab === 'menu' ? (
            <div className="divide-y divide-lk-border border border-lk-border rounded-2xl bg-lk-surface-soft overflow-hidden">
              <button
                type="button"
                onClick={() => setActiveTab('profile')}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-lk-track transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-lk-accent-tint/12 text-lk-accent flex items-center justify-center shrink-0">
                    <UserIcon className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-lk-ink">Mon Profil & Photo</div>
                    <div className="text-xs text-lk-ink-muted truncate">
                      Modifier identité, quartier, photo et WhatsApp
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-lk-ink-subtle shrink-0" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('publications')}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-lk-track transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-lk-ok-soft text-lk-ok flex items-center justify-center shrink-0">
                    <Home className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-lk-ink">Alertes publications dispos</div>
                    <div className="text-xs text-lk-ink-muted truncate">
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
                    <span className="font-mono text-xs text-lk-ink-muted tabular-nums">
                      {availableRooms.length}
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-lk-ink-subtle" aria-hidden="true" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('messages')}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-lk-track transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-lk-accent-tint/12 text-lk-accent flex items-center justify-center shrink-0">
                    <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-lk-ink">Messages & Suivis</div>
                    <div className="text-xs text-lk-ink-muted truncate">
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
                    <span className="font-mono text-xs text-lk-ink-muted tabular-nums">
                      {notifications.length}
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-lk-ink-subtle" aria-hidden="true" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('saved')}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-lk-track transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-lk-accent-tint/12 text-lk-accent flex items-center justify-center shrink-0">
                    <Bookmark className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-lk-ink">Annonces enregistrées</div>
                    <div className="text-xs text-lk-ink-muted truncate">
                      Dernière enregistrée en tête de liste
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-xs font-medium text-lk-ink-muted tabular-nums">
                    {savedRooms.length}
                  </span>
                  <ChevronRight className="w-4 h-4 text-lk-ink-subtle" aria-hidden="true" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('listings')}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-lk-track transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-lk-accent-tint/12 text-lk-accent flex items-center justify-center shrink-0">
                    <Building2 className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-lk-ink">Mes Publications</div>
                    <div className="text-xs text-lk-ink-muted truncate">
                      Gérer mes chambres et maisons publiées
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-xs font-medium text-lk-ink-muted tabular-nums">
                    {myRooms.length}
                  </span>
                  <ChevronRight className="w-4 h-4 text-lk-ink-subtle" aria-hidden="true" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPublishRoom();
                }}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-lk-track transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-lk-track text-lk-accent flex items-center justify-center shrink-0">
                    <Plus className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-lk-ink">Publier un logement</div>
                    <div className="text-xs text-lk-ink-muted truncate">
                      Ajouter une chambre ou maison gratuitement
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-lk-ink-subtle shrink-0" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-lk-track transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-lk-accent-tint/12 text-lk-accent flex items-center justify-center shrink-0">
                    <Palette className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-lk-ink">Apparence & Thèmes</div>
                    <div className="text-xs text-lk-ink-muted truncate">
                      Nuit Émeraude, Noir Instagram, Sauge, Sable…
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium text-lk-ink-muted whitespace-nowrap"
                  >
                    <span
                      className="w-3 h-3 rounded-full border border-lk-border-strong shrink-0"
                      style={{ backgroundColor: getThemeOption(currentTheme).preview.canvas }}
                      aria-hidden="true"
                    />
                    <span className="hidden sm:inline">{getThemeOption(currentTheme).name}</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-lk-ink-subtle shrink-0" aria-hidden="true" />
                </div>
              </button>

              {onOpenShare && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenShare();
                  }}
                  className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-lk-track transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-lk-track text-lk-accent flex items-center justify-center shrink-0">
                      <Share2 className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-lk-ink">
                        Télécharger & Partager l’appli
                      </div>
                      <div className="text-xs text-lk-ink-muted truncate">
                        WhatsApp, Facebook, TikTok, Instagram
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-lk-ink-subtle shrink-0" aria-hidden="true" />
                </button>
              )}

              <a
                href={buildCoordinatorContactUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-lk-track transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#15803D]/20 text-lk-ok flex items-center justify-center shrink-0">
                    <MessageCircle className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-lk-ink">
                      Liaison WhatsApp ({COORDINATOR_WHATSAPP_DISPLAY})
                    </div>
                    <div className="text-xs text-lk-ink-muted truncate">
                      Assistance visites et mise en relation
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-lk-ink-subtle shrink-0" aria-hidden="true" />
              </a>

              {onOpenPrivacy && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPrivacy();
                  }}
                  className="w-full min-h-[58px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-lk-track transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-lk-track text-lk-ink-muted flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-lk-ink">
                        Confidentialité & Conditions
                      </div>
                      <div className="text-xs text-lk-ink-muted truncate">
                        Protection des contacts et règles
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-lk-ink-subtle shrink-0" aria-hidden="true" />
                </button>
              )}
            </div>
          ) : activeTab === 'profile' ? (
            <form onSubmit={handleSaveProfile} className="space-y-5">
              {/* Photo Editor */}
              <div className="p-4 bg-lk-surface-soft border border-lk-border rounded-xl flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="w-20 h-20 rounded-full overflow-hidden border-2 border-lk-accent-line/40 shadow-sm bg-lk-primary text-white flex items-center justify-center shrink-0">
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
                    <h3 className="text-sm font-semibold text-lk-ink">
                      Photo de profil personnelle
                    </h3>
                    <p className="text-xs text-lk-ink-muted">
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
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-lk-track border border-lk-border text-lk-ink text-xs font-medium rounded-lg hover:bg-lk-track-hover cursor-pointer"
                    >
                      <ImagePlus className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                      <span>{processingPhoto ? 'Traitement...' : 'Choisir dans la galerie'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={cameraOpen ? stopCamera : handleOpenCamera}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-lk-track border border-lk-border text-lk-ink text-xs font-medium rounded-lg hover:bg-lk-track-hover cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                      <span>{cameraOpen ? 'Fermer caméra' : 'Prendre un selfie'}</span>
                    </button>

                    {photoUrl && (
                      <>
                        <button
                          type="button"
                          onClick={() => setEditingProfilePhoto(photoUrl)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-lk-track border border-lk-border text-lk-accent text-xs font-medium rounded-lg hover:bg-lk-track-hover cursor-pointer"
                        >
                          <Crop className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Rogner / Modifier</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPhotoUrl('')}
                          className="px-2.5 py-1.5 text-xs text-lk-danger-text hover:underline cursor-pointer"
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
                  <label htmlFor="sp-first" className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate">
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
                    className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface focus:outline-none focus:border-lk-accent-line rounded-xl text-[13px] sm:text-sm text-lk-ink"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="sp-last" className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate">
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
                    className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface focus:outline-none focus:border-lk-accent-line rounded-xl text-[13px] sm:text-sm text-lk-ink"
                  />
                </div>

                <div className="min-w-0">
                  <label htmlFor="sp-region" className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate">
                    Région
                  </label>
                  <select
                    id="sp-region"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    className="w-full min-w-0 px-2 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface focus:outline-none focus:border-lk-accent-line rounded-xl text-[13px] sm:text-sm text-lk-ink"
                  >
                    {SENEGAL_REGIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0">
                  <label htmlFor="sp-quartier" className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate">
                    Quartier
                  </label>
                  {region === 'Kolda' ? (
                    <select
                      id="sp-quartier"
                      value={neighborhoodSelect}
                      onChange={(e) => setNeighborhoodSelect(e.target.value)}
                      className="w-full min-w-0 px-2 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface focus:outline-none focus:border-lk-accent-line rounded-xl text-[13px] sm:text-sm text-lk-ink"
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
                      className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface focus:outline-none focus:border-lk-accent-line rounded-xl text-[13px] sm:text-sm text-lk-ink"
                    />
                  )}
                </div>

                {region === 'Kolda' && neighborhoodSelect === 'Autre quartier' && (
                  <div className="col-span-2">
                    <label htmlFor="sp-custom-quartier" className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1">
                      Précisez votre quartier
                    </label>
                    <input
                      id="sp-custom-quartier"
                      type="text"
                      required
                      value={customNeighborhood}
                      onChange={(e) => setCustomNeighborhood(e.target.value)}
                      className="w-full px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface focus:outline-none focus:border-lk-accent-line rounded-xl text-sm text-lk-ink"
                    />
                  </div>
                )}

                <div className="min-w-0">
                  <label htmlFor="sp-birthdate" className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate">
                    Date de naissance
                  </label>
                  <input
                    id="sp-birthdate"
                    type="date"
                    required
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="w-full min-w-0 px-2 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface focus:outline-none focus:border-lk-accent-line rounded-xl text-[12px] sm:text-sm font-mono tabular-nums text-lk-ink"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="sp-birthplace" className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate">
                    Lieu de naissance
                  </label>
                  <input
                    id="sp-birthplace"
                    type="text"
                    required
                    value={birthPlace}
                    onChange={(e) => setBirthPlace(e.target.value)}
                    className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface focus:outline-none focus:border-lk-accent-line rounded-xl text-[13px] sm:text-sm text-lk-ink"
                  />
                </div>

                <div className="col-span-2 sm:col-span-1 min-w-0">
                  <label htmlFor="sp-role" className="block text-xs font-medium text-lk-ink mb-1">
                    Profil sur la plateforme
                  </label>
                  <select
                    id="sp-role"
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface focus:outline-none focus:border-lk-accent-line rounded-xl text-sm text-lk-ink"
                  >
                    <option value="locataire">Locataire (recherche de chambre)</option>
                    <option value="bailleur">Propriétaire bailleur (mise en location)</option>
                  </select>
                </div>

                <div className="col-span-2 sm:col-span-1 min-w-0">
                  <label htmlFor="sp-email" className="block text-xs font-medium text-lk-ink mb-1">
                    Adresse Gmail / e-mail de contact
                  </label>
                  <input
                    id="sp-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="exemple@gmail.com"
                    className="w-full px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface focus:outline-none focus:border-lk-accent-line rounded-xl text-sm text-lk-ink placeholder:text-lk-ink-subtle"
                  />
                </div>
              </div>

              {/* WhatsApp Number Declaration (Official verification badge is admin-controlled) */}
              <div className="p-4 bg-lk-surface-soft border border-lk-border rounded-xl space-y-2">
                <label htmlFor="sp-phone" className="block text-xs font-medium text-lk-ink">
                  Votre numéro WhatsApp personnel{' '}
                  <span className={phoneVerified ? 'text-lk-ok' : 'text-lk-ink-muted'}>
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
                  className="w-full px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface focus:outline-none focus:border-lk-accent-line rounded-xl text-sm font-mono tabular-nums text-lk-ink placeholder:text-lk-ink-subtle"
                />
                {!phoneVerified && phone.trim().length >= 8 && (
                  <p className="text-[11px] text-lk-ink-muted leading-relaxed">
                    Ce numéro reste confidentiel. La mention « Vérifié » est accordée uniquement par l’administration après contact via la liaison {COORDINATOR_WHATSAPP_DISPLAY}.
                  </p>
                )}
              </div>

              {profileErr && (
                <p role="alert" className="p-3 rounded-lg bg-lk-danger-bg/80 border border-lk-danger-border/35 text-xs text-lk-danger-text">
                  {profileErr}
                </p>
              )}
              {profileMsg && (
                <p role="status" className="p-3 rounded-lg bg-lk-ok-soft border border-lk-accent-line/30 text-xs text-lk-accent">
                  {profileMsg}
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-lk-primary text-white text-sm font-medium rounded-xl border border-lk-accent-line/25 hover:bg-lk-primary-hover disabled:opacity-60 transition-colors cursor-pointer"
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
                className="grid grid-cols-2 gap-1.5 p-1 bg-lk-track rounded-xl border border-lk-border"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'messages'}
                  onClick={() => setActiveTab('messages')}
                  className={`min-h-[40px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    activeTab === 'messages'
                      ? 'bg-lk-surface text-lk-accent shadow-xs'
                      : 'text-lk-ink-muted hover:text-lk-ink'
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
                      ? 'bg-lk-surface text-lk-ok shadow-xs'
                      : 'text-lk-ink-muted hover:text-lk-ink'
                  }`}
                >
                  <Home className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">Publications dispos</span>
                  {unseenPublicationsCount > 0 ? (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#15803D] text-white text-[10px] font-mono font-bold tabular-nums leading-none">
                      +{unseenPublicationsCount > 99 ? '99+' : unseenPublicationsCount}
                    </span>
                  ) : (
                    <span className="text-[11px] font-mono text-lk-ink-subtle tabular-nums">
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
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-lk-accent-tint/12 hover:bg-lk-accent-tint/20 text-lk-accent text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Activer les alertes téléphone</span>
                      </button>
                    )}
                    {notifPermission === 'granted' && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-lk-ok">
                        <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Alertes téléphone activées</span>
                      </span>
                    )}
                    {notifPermission === 'denied' && (
                      <span className="text-[11px] text-lk-ink-muted">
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
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-lk-track hover:bg-lk-track-hover text-lk-ink text-xs font-medium rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      <CheckCheck className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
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
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-lk-ok-soft hover:bg-lk-accent-tint/25 text-lk-accent text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                    >
                      <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Tout marquer comme vu</span>
                    </button>
                  )}
                </div>
              )}

              {activeTab === 'publications' ? (
                <div className="space-y-3">
                  <div className="p-3 bg-lk-ok-soft border border-lk-accent-line/30 rounded-xl text-xs text-lk-accent flex items-center justify-between gap-2">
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
                    <div className="p-8 text-center border border-lk-border rounded-xl bg-lk-surface-soft">
                      <Home className="w-6 h-6 text-lk-ink-subtle mx-auto mb-2" aria-hidden="true" />
                      <p className="text-sm font-medium text-lk-ink">
                        Aucune publication disponible pour le moment
                      </p>
                      <p className="mt-1 text-xs text-lk-ink-muted">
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
                                ? 'bg-lk-ok-soft/65 border-lk-accent-line/40 hover:bg-lk-ok-soft'
                                : 'bg-lk-surface-soft border-lk-border hover:border-lk-accent-line/45 hover:bg-lk-track'
                            }`}
                          >
                            <img
                              src={room.imageUrl}
                              alt={room.title}
                              referrerPolicy="no-referrer"
                              className="w-16 h-16 rounded-lg object-cover bg-lk-track shrink-0"
                            />
                            <div className="flex-1 min-w-0 space-y-0.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-sm font-semibold text-lk-ink truncate">
                                  {room.title}
                                </span>
                                {isNewPub && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#15803D] text-white text-[10px] font-bold uppercase tracking-wide shrink-0">
                                    Nouveau
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 text-xs text-lk-ink-muted truncate">
                                <MapPin className="w-3 h-3 text-lk-accent shrink-0" aria-hidden="true" />
                                <span className="truncate">{room.neighborhood}</span>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{ROOM_CATEGORY_LABELS[room.category]}</span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                                <span className="font-mono font-semibold text-lk-accent tabular-nums">
                                  {formatFcfa(room.priceMonthFcfa)}/mois
                                </span>
                                {room.verifiedOnSite && (
                                  <span className="text-[11px] font-medium text-lk-ok">
                                    · Vérifié sur place
                                  </span>
                                )}
                                {room.createdAtMs && room.createdAtMs > 0 && (
                                  <span className="text-[11px] text-lk-ink-subtle tabular-nums">
                                    ·{' '}
                                    {new Date(room.createdAtMs).toLocaleDateString('fr-FR', {
                                      day: '2-digit',
                                      month: 'short',
                                    })}
                                  </span>
                                )}
                              </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-lk-ink-subtle shrink-0" aria-hidden="true" />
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
                          ? 'bg-lk-primary hover:bg-lk-primary-hover border border-lk-accent-line/25 text-white'
                          : 'bg-lk-surface-soft border border-lk-border hover:border-lk-accent-line/45 text-lk-ink'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <MessageSquare
                          className={`w-4 h-4 shrink-0 ${
                            chatUnreadCount > 0 ? 'text-[#FDE68A]' : 'text-lk-accent'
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
                              chatUnreadCount > 0 ? 'text-white/80' : 'text-lk-ink-muted'
                            }`}
                          >
                            SMS, vocaux, photos, vidéos et documents
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-semibold shrink-0 whitespace-nowrap ${
                          chatUnreadCount > 0 ? 'text-[#FDE68A]' : 'text-lk-accent'
                        }`}
                      >
                        Ouvrir →
                      </span>
                    </button>
                  )}

                  <div className="p-3.5 bg-lk-surface-soft border border-lk-border rounded-xl text-xs text-lk-ink-muted leading-relaxed">
                    <strong className="text-lk-ink">Mise en relation sécurisée :</strong> lorsqu’un locataire s’intéresse à l’une de vos chambres, vous recevez ici son prénom et son besoin sans divulgation de numéros personnels. Répondez uniquement via la liaison{' '}
                    <span className="font-mono font-semibold text-lk-ink">{COORDINATOR_WHATSAPP_DISPLAY}</span>.
                  </div>

                  {notifications.length === 0 ? (
                    <div className="p-8 text-center border border-lk-border rounded-xl bg-lk-surface-soft">
                      <Bell className="w-6 h-6 text-lk-ink-subtle mx-auto mb-2" aria-hidden="true" />
                      <p className="text-sm font-medium text-lk-ink">
                        Aucun message reçu pour l’instant
                      </p>
                      <p className="mt-1 text-xs text-lk-ink-muted">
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
                          ? 'bg-lk-surface-soft border-lk-border'
                          : 'bg-lk-accent-tint/10 border-lk-accent-line/35'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                            <span className="font-semibold text-lk-ink">
                              {notif.roomTitle}
                            </span>
                            {!notif.read && (
                              <span className="font-medium text-lk-accent">· Nouveau</span>
                            )}
                            {notif.rentalDuration !== 'info' && (
                              <span className="text-lk-ink-muted">
                                · {RENTAL_DURATION_LABELS[notif.rentalDuration]}
                              </span>
                            )}
                            {notif.createdAtMs > 0 && (
                              <span className="text-lk-ink-subtle tabular-nums">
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
                          <p className="text-sm text-lk-ink leading-relaxed">
                            {notif.message}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {!notif.read && (
                            <button
                              type="button"
                              onClick={() => onMarkNotificationRead(notif.id)}
                              title="Marquer comme lu"
                              className="p-1.5 text-lk-accent hover:bg-lk-accent-tint/15 rounded-lg cursor-pointer"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteNotification(notif.id)}
                            title="Supprimer ce message"
                            className="p-1.5 text-lk-ink-subtle hover:text-lk-danger-text rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {notif.type === 'inquiry_interest' && (
                        <div className="mt-3 pt-3 border-t border-lk-border flex flex-wrap items-center gap-2">
                          <a
                            href={buildCoordinatorInterestResponseUrl(notif)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => {
                              if (!notif.read) {
                                onMarkNotificationRead(notif.id).catch(() => undefined);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-lk-primary text-white text-xs font-medium rounded-lg hover:bg-lk-primary-hover transition-colors"
                          >
                            <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Confirmer via la liaison ({COORDINATOR_WHATSAPP_DISPLAY})</span>
                          </a>

                          {phone.trim() && isValidPhone(phone) && (
                            <a
                              href={buildOwnWhatsappAlertCopyUrl(phone, notif)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-2 bg-lk-track text-lk-ink text-xs font-medium rounded-lg hover:bg-lk-track-hover transition-colors"
                            >
                              <ExternalLink className="w-3.5 h-3.5 text-lk-ok" aria-hidden="true" />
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
          ) : activeTab === 'settings' ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-lk-surface-soft border border-lk-border flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-lk-accent-tint/12 text-lk-accent flex items-center justify-center shrink-0">
                  <Palette className="w-4.5 h-4.5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-base font-semibold text-lk-ink">
                    Choisir le thème d’affichage
                  </h3>
                  <p className="text-xs text-lk-ink-muted leading-relaxed mt-0.5">
                    Changement instantané et sans rechargement. Votre préférence est enregistrée automatiquement sur cet appareil.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Thèmes de l’application">
                {APP_THEMES.map((themeOption) => {
                  const isActive = currentTheme === themeOption.id;
                  const p = themeOption.preview;
                  return (
                    <button
                      key={themeOption.id}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      onClick={() => {
                        applyAppTheme(themeOption.id);
                        setCurrentTheme(themeOption.id);
                      }}
                      className={`group text-left rounded-2xl border p-3 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 ${
                        isActive
                          ? 'bg-lk-accent-tint/10 border-lk-accent-line ring-1 ring-lk-accent-line/40 shadow-sm'
                          : 'bg-lk-surface-soft border-lk-border hover:border-lk-accent-line/60 hover:bg-lk-track/60'
                      }`}
                    >
                      {/* Miniature live palette preview */}
                      <div
                        className="rounded-xl overflow-hidden border mb-3"
                        style={{
                          backgroundColor: p.canvas,
                          borderColor: p.border,
                        }}
                        aria-hidden="true"
                      >
                        {/* Branded emerald mini header bar */}
                        <div className="h-5 px-2.5 bg-[#0B3A2C] flex items-center justify-between">
                          <span className="w-10 h-1.5 rounded-full bg-white/85" />
                          <span className="w-2 h-2 rounded-full bg-[#FDE68A]" />
                        </div>
                        {/* Mini card + controls */}
                        <div className="p-2.5 space-y-2">
                          <div
                            className="rounded-lg p-2 border flex items-center gap-2"
                            style={{
                              backgroundColor: p.surface,
                              borderColor: p.border,
                            }}
                          >
                            <span
                              className="w-6 h-6 rounded-md shrink-0"
                              style={{ backgroundColor: p.surfaceSoft }}
                            />
                            <div className="flex-1 min-w-0 space-y-1">
                              <span
                                className="block h-1.5 w-3/4 rounded-full"
                                style={{ backgroundColor: p.ink }}
                              />
                              <span
                                className="block h-1.5 w-1/2 rounded-full opacity-75"
                                style={{ backgroundColor: p.inkMuted }}
                              />
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className="h-3.5 w-14 rounded-full"
                              style={{ backgroundColor: p.primary }}
                            />
                            <div className="flex items-center gap-1">
                              <span
                                className="w-2.5 h-2.5 rounded-full"
                                style={{ backgroundColor: p.accent }}
                              />
                              <span
                                className="w-2.5 h-2.5 rounded-full border"
                                style={{
                                  backgroundColor: p.surface,
                                  borderColor: p.border,
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-lk-ink truncate">
                            {themeOption.name}
                          </div>
                          <div className="text-[11px] text-lk-ink-muted truncate">
                            {themeOption.mood}
                          </div>
                        </div>
                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                            isActive
                              ? 'bg-lk-primary text-white'
                              : 'bg-lk-track border border-lk-border text-transparent'
                          }`}
                          aria-hidden="true"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="px-3.5 py-2.5 rounded-xl bg-lk-surface-soft border border-lk-border flex items-center justify-between gap-2 text-xs">
                <span className="text-lk-ink-muted">Thème actif</span>
                <span className="font-semibold text-lk-ink inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-lk-border-strong"
                    style={{ backgroundColor: getThemeOption(currentTheme).preview.canvas }}
                    aria-hidden="true"
                  />
                  {getThemeOption(currentTheme).name}
                </span>
              </div>
            </div>
          ) : activeTab === 'saved' ? (
            <div className="space-y-4">
              <div className="p-3 bg-lk-accent-tint/10 border border-lk-accent-line/30 rounded-xl text-xs text-lk-ink flex items-center justify-between gap-2">
                <span>
                  <strong className="text-lk-accent">{savedRooms.length}</strong> annonce
                  {savedRooms.length > 1 ? 's' : ''} enregistrée
                  {savedRooms.length > 1 ? 's' : ''} · dernière en tête de liste
                </span>
              </div>

              {savedRooms.length === 0 ? (
                <div className="p-8 text-center border border-lk-border rounded-xl bg-lk-surface-soft">
                  <Bookmark className="w-6 h-6 text-lk-ink-subtle mx-auto mb-2" aria-hidden="true" />
                  <p className="text-sm font-medium text-lk-ink">
                    Aucune annonce enregistrée pour le moment
                  </p>
                  <p className="mt-1 text-xs text-lk-ink-muted">
                    Appuyez sur l’icône marque-page d’une annonce pour la retrouver ici facilement.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {savedRooms.map(({ room, savedAtMs }, idx) => (
                    <div
                      key={`us-saved-${room.id}`}
                      className="p-3 border border-lk-border rounded-xl bg-lk-surface-soft flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onInspectRoom(room);
                        }}
                        className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer group"
                      >
                        <img
                          src={room.imageUrl}
                          alt={room.title}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-lg object-cover bg-lk-track shrink-0"
                        />
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[10px] font-mono font-bold text-lk-accent shrink-0">
                              #{idx + 1}
                            </span>
                            <span className="text-sm font-semibold text-lk-ink group-hover:text-lk-accent group-hover:underline truncate">
                              {room.title}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 text-xs text-lk-ink-muted truncate">
                            <MapPin className="w-3 h-3 text-lk-accent shrink-0" aria-hidden="true" />
                            <span className="truncate">{room.neighborhood}</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{ROOM_CATEGORY_LABELS[room.category]}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                            <span className="font-mono font-semibold text-lk-accent tabular-nums">
                              {formatFcfa(room.priceMonthFcfa)}/mois
                            </span>
                            <span className={room.available ? 'text-lk-ok font-medium' : 'text-lk-danger-text'}>
                              · {room.available ? 'Disponible' : 'Occupée'}
                            </span>
                            {savedAtMs > 0 && (
                              <span className="text-[11px] text-lk-ink-subtle tabular-nums">
                                · Enreg. {new Date(savedAtMs).toLocaleDateString('fr-FR', {
                                  day: '2-digit',
                                  month: 'short',
                                })}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      {onToggleSaveRoom && (
                        <button
                          type="button"
                          onClick={() => onToggleSaveRoom(room)}
                          aria-label={`Retirer ${room.title} des annonces enregistrées`}
                          title="Retirer des annonces enregistrées"
                          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-lk-track hover:bg-lk-track-hover text-lk-accent shrink-0 cursor-pointer"
                        >
                          <Bookmark className="w-4 h-4 fill-current" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs sm:text-sm text-lk-ink-muted">
                  Vos dernières chambres et maisons publiées sur Le Labyrinthe Kolda.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPublishRoom();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-lk-primary text-white text-xs font-medium rounded-lg hover:bg-lk-primary-hover whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Publier un logement</span>
                </button>
              </div>

              {myRooms.length === 0 ? (
                <div className="p-8 text-center border border-lk-border rounded-xl bg-lk-surface-soft">
                  <p className="text-sm font-medium text-lk-ink">
                    Vous n’avez pas encore publié de chambre ou maison
                  </p>
                  <p className="mt-1 text-xs text-lk-ink-muted">
                    Ajoutez votre bien gratuitement : les demandes arrivent ici et via la liaison {COORDINATOR_WHATSAPP_DISPLAY}.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {myRooms.map((room) => (
                    <div
                      key={room.id}
                      className="p-3.5 border border-lk-border rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-lk-surface-soft"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={room.imageUrl}
                          alt={room.title}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-lg object-cover bg-lk-track shrink-0"
                        />
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onInspectRoom(room);
                            }}
                            className="text-sm font-semibold text-lk-ink hover:text-lk-accent hover:underline truncate block text-left cursor-pointer"
                          >
                            {room.title}
                          </button>
                          <div className="mt-0.5 text-xs text-lk-ink-muted">
                            {room.neighborhood} ·{' '}
                            <span className="font-mono font-medium text-lk-ink tabular-nums">
                              {formatFcfa(room.priceMonthFcfa)}/mois
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-lk-ink-muted">
                            <span className={room.available ? 'text-lk-ok font-medium' : 'text-lk-danger-text'}>
                              {room.available ? 'Disponible' : 'Occupée'}
                            </span>
                            {room.verifiedOnSite && (
                              <span className="text-lk-accent"> · Vérifié sur place</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onToggleRoomAvailability(room)}
                          className="px-3 py-1.5 bg-lk-track text-lk-ink text-xs font-medium rounded-lg hover:bg-lk-track-hover cursor-pointer"
                        >
                          {room.available ? 'Marquer occupée' : 'Remettre libre'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRoom(room)}
                          aria-label={`Supprimer ${room.title}`}
                          className="p-2 text-lk-ink-muted hover:text-lk-danger-text rounded-lg hover:bg-lk-track cursor-pointer"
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
        <div className="p-4 border-t border-lk-border bg-lk-surface shrink-0">
          <button
            type="button"
            onClick={onSignOut}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-lk-danger-bg/80 hover:bg-lk-danger-hover border border-lk-danger-border/35 text-lk-danger-text text-sm font-semibold rounded-xl transition-colors cursor-pointer"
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
