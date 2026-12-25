import { useEffect, useMemo, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import {
  BadgeCheck,
  Camera,
  Download,
  Expand,
  Film,
  Grid3X3,
  Heart,
  LayoutList,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  Settings,
  Share2,
  ShieldCheck,
  UserRound,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { db } from '../firebase';
import {
  ADMIN_EMAIL,
  ROOM_CATEGORY_LABELS,
  type Room,
  type RoomShareChannel,
  type Story,
  type UserProfile,
} from '../types';
import { triggerPhotoDownload } from '../utils/media';
import { buildTelHref, formatFcfa } from '../utils/whatsapp';
import { FollowOwnerButton } from './FollowOwnerButton';
import { getPublisherInitials, PublisherAvatar } from './PublisherAvatar';
import { RoomCard } from './RoomCard';

export interface PublisherProfileTarget {
  ownerUid: string;
  ownerName: string;
  isOfficialManager?: boolean;
}

interface PublisherProfileModalProps {
  target: PublisherProfileTarget | null;
  rooms: Room[];
  appUrl: string;
  currentUserUid?: string | null;
  ownUserProfile?: UserProfile | null;
  ownFallbackDisplayName?: string;
  isAdmin: boolean;
  isFollowing: boolean;
  followingCount?: number;
  followersCount?: number;
  totalLikesCount?: number;
  likedRoomIds?: Set<string>;
  likesCountByRoomId?: Record<string, number>;
  sharesCountByRoomId?: Record<string, number>;
  proximityMap: Record<string, string | null | undefined>;
  onClose: () => void;
  onToggleFollow: (ownerUid: string, ownerName?: string) => void;
  onInspectRoom: (room: Room) => void;
  onRentRequest: (room: Room) => void;
  onOpenChat: (room: Room) => void;
  onOpenManagerChat?: () => void;
  onAdminChatOwner?: (ownerUid: string, ownerName: string, room?: Room) => void;
  onContactTrack?: (room: Room) => void;
  onToggleLikeRoom?: (room: Room) => void;
  onShareRoom?: (room: Room, channel?: RoomShareChannel) => void;
  onEditRoom?: (room: Room) => void;
  onToggleAvailability?: (room: Room) => void;
  onToggleVerified?: (room: Room) => void;
  onDeleteRoom?: (room: Room) => void;
  onOpenPublish?: () => void;
  onOpenAccountSettings?: () => void;
  authorStories?: Story[];
  hasUnseenStories?: boolean;
  onOpenStories?: (authorUid: string) => void;
  onOpenCreateStory?: () => void;
}

export function PublisherProfileModal({
  target,
  rooms,
  appUrl,
  currentUserUid,
  ownUserProfile,
  ownFallbackDisplayName,
  isAdmin,
  isFollowing,
  followingCount = 0,
  followersCount = 0,
  totalLikesCount = 0,
  likedRoomIds,
  likesCountByRoomId = {},
  sharesCountByRoomId = {},
  proximityMap,
  onClose,
  onToggleFollow,
  onInspectRoom,
  onRentRequest,
  onOpenChat,
  onOpenManagerChat,
  onAdminChatOwner,
  onContactTrack,
  onToggleLikeRoom,
  onShareRoom,
  onEditRoom,
  onToggleAvailability,
  onToggleVerified,
  onDeleteRoom,
  onOpenPublish,
  onOpenAccountSettings,
  authorStories = [],
  hasUnseenStories = false,
  onOpenStories,
  onOpenCreateStory,
}: PublisherProfileModalProps) {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [memberProfile, setMemberProfile] = useState<Partial<UserProfile> | null>(null);
  const [publicIsManager, setPublicIsManager] = useState(false);
  const [showPhotoViewer, setShowPhotoViewer] = useState(false);
  const [photoZoomed, setPhotoZoomed] = useState(false);
  const [photoLoadError, setPhotoLoadError] = useState(false);

  const targetOwnerUid = target?.ownerUid ?? '';
  const isSyntheticManagerId = targetOwnerUid === '__official_manager__';
  const isOwnProfileTarget = Boolean(
    currentUserUid && targetOwnerUid && !isSyntheticManagerId && currentUserUid === targetOwnerUid
  );

  useEffect(() => {
    setShowPhotoViewer(false);
    setPhotoZoomed(false);
    setPhotoLoadError(false);
  }, [targetOwnerUid]);

  useEffect(() => {
    if (!showPhotoViewer) return;
    const handleBack = (e: Event) => {
      e.preventDefault();
      setShowPhotoViewer(false);
      setPhotoZoomed(false);
    };
    window.addEventListener('lk-back-press', handleBack);
    return () => window.removeEventListener('lk-back-press', handleBack);
  }, [showPhotoViewer]);

  useEffect(() => {
    setMemberProfile(null);
    setPublicIsManager(Boolean(target?.isOfficialManager));
    if (!targetOwnerUid || isOwnProfileTarget || isSyntheticManagerId) return;
    let cancelled = false;
    const loadPublicFallback = () =>
      getDoc(doc(db, 'publicProfiles', targetOwnerUid))
        .then((snap) => {
          if (cancelled || !snap.exists()) return;
          const data = snap.data() as Record<string, unknown>;
          if (data.isOfficialManager === true) {
            setPublicIsManager(true);
          }
          setMemberProfile({
            uid: String(data.uid ?? targetOwnerUid),
            firstName: String(data.displayName ?? ''),
            lastName: '',
            region: String(data.region ?? ''),
            neighborhood: String(data.neighborhood ?? ''),
            phone: '',
            email: '',
            photoUrl: String(data.photoUrl ?? ''),
            role: data.role === 'bailleur' ? 'bailleur' : 'locataire',
          });
        })
        .catch(() => {
          // Non-critical: public directory card may not exist yet.
        });

    if (isAdmin) {
      getDoc(doc(db, 'users', targetOwnerUid))
        .then((snap) => {
          if (cancelled) return;
          if (!snap.exists()) {
            void loadPublicFallback();
            return;
          }
          const data = snap.data() as Record<string, unknown>;
          if (String(data.email ?? '').toLowerCase() === ADMIN_EMAIL) {
            setPublicIsManager(true);
          }
          setMemberProfile({
            uid: String(data.uid ?? targetOwnerUid),
            firstName: String(data.firstName ?? ''),
            lastName: String(data.lastName ?? ''),
            region: String(data.region ?? ''),
            neighborhood: String(data.neighborhood ?? ''),
            phone: String(data.phone ?? ''),
            email: String(data.email ?? ''),
            photoUrl: String(data.photoUrl ?? ''),
            role: data.role === 'bailleur' ? 'bailleur' : 'locataire',
          });
        })
        .catch(() => {
          void loadPublicFallback();
        });
    } else {
      void loadPublicFallback();
    }
    return () => {
      cancelled = true;
    };
  }, [isAdmin, targetOwnerUid, isOwnProfileTarget, isSyntheticManagerId, target?.isOfficialManager]);

  const publisherRooms = useMemo(() => {
    if (!target) return [];
    const list = rooms.filter((r) => {
      if (target.ownerUid && target.ownerUid !== '__official_manager__') {
        return r.ownerUid === target.ownerUid;
      }
      return !r.ownerUid || r.ownerName?.trim() === 'Le Labyrinthe Kolda';
    });
    return [...list].sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
  }, [target, rooms]);

  const stats = useMemo(() => {
    const total = publisherRooms.length;
    const availableCount = publisherRooms.filter((r) => r.available).length;
    const verifiedCount = publisherRooms.filter((r) => r.verifiedOnSite).length;
    const neighborhoods = Array.from(
      new Set(
        publisherRooms
          .map((r) => (r.neighborhood || '').split(',')[0].trim())
          .filter(Boolean)
      )
    );
    const categories = Array.from(
      new Set(publisherRooms.map((r) => ROOM_CATEGORY_LABELS[r.category]).filter(Boolean))
    );
    const prices = publisherRooms.map((r) => r.priceMonthFcfa).filter((p) => p > 0);
    const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
    const maxPrice = prices.length > 0 ? Math.max(...prices) : 0;
    return {
      total,
      availableCount,
      verifiedCount,
      neighborhoods,
      categories,
      minPrice,
      maxPrice,
    };
  }, [publisherRooms]);

  if (!target) return null;

  const isManagerProfile = Boolean(target.isOfficialManager || publicIsManager || isSyntheticManagerId);
  const isOwnProfile = Boolean(
    currentUserUid && target.ownerUid && !isSyntheticManagerId && currentUserUid === target.ownerUid
  );
  const canFollow = Boolean(currentUserUid && target.ownerUid && !isSyntheticManagerId && !isOwnProfile);
  const resolvedMemberProfile = isOwnProfile && ownUserProfile ? ownUserProfile : memberProfile;
  const profileFullName =
    resolvedMemberProfile && (resolvedMemberProfile.firstName || resolvedMemberProfile.lastName)
      ? `${resolvedMemberProfile.firstName || ''} ${resolvedMemberProfile.lastName || ''}`.trim()
      : '';
  const displayName =
    (isOwnProfile ? profileFullName || ownFallbackDisplayName?.trim() : '') ||
    publisherRooms.find((r) => r.ownerName?.trim())?.ownerName?.trim() ||
    profileFullName ||
    target.ownerName.trim() ||
    'Le Labyrinthe Kolda';
  const roleLabel = isManagerProfile
    ? 'Gestionnaire officiel · Le Labyrinthe Kolda'
    : resolvedMemberProfile?.role === 'bailleur'
      ? 'Bailleur inscrit'
      : resolvedMemberProfile?.role === 'locataire'
        ? 'Locataire inscrit'
        : null;
  const adminMemberPhone = isAdmin && !isOwnProfile ? (memberProfile?.phone || '').trim() : '';
  const adminMemberEmail = isAdmin && !isOwnProfile ? (memberProfile?.email || '').trim() : '';
  const publicMemberLocation = [
    resolvedMemberProfile?.neighborhood,
    resolvedMemberProfile?.region,
  ]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join(', ');

  const resolvedPhotoUrl = (resolvedMemberProfile?.photoUrl || '').trim();
  const isBrandFallback =
    !resolvedPhotoUrl && (isManagerProfile || displayName === 'Le Labyrinthe Kolda');
  const fullPhotoSrc = resolvedPhotoUrl || (isBrandFallback ? '/logo-labyrinthe-kolda.png' : '');
  const storyAuthorUid =
    authorStories[0]?.authorUid || (!isSyntheticManagerId ? target.ownerUid : '');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Profil de ${displayName}`}
      onClick={onClose}
    >
      <div
        className="bg-lk-surface w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-3xl sm:rounded-2xl border border-lk-border overflow-y-auto shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar (Instagram-style handle bar) */}
        <div className="sticky top-0 z-20 px-4 py-3 bg-lk-surface/95 backdrop-blur-sm border-b border-lk-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-lk-ink truncate">
              {displayName}
            </h2>
            {stats.verifiedCount > 0 && (
              <BadgeCheck className="w-4 h-4 text-lk-info shrink-0" aria-hidden="true" />
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-lk-ink-muted hover:text-lk-ink rounded-lg hover:bg-lk-track transition-colors cursor-pointer shrink-0"
            aria-label="Fermer le profil"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Personal & Public Profile Header */}
        <div className="px-4 sm:px-6 pt-5 pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-7">
            <div className="flex items-center gap-4 sm:gap-0">
              <button
                type="button"
                onClick={() => {
                  setPhotoZoomed(false);
                  setPhotoLoadError(false);
                  setShowPhotoViewer(true);
                }}
                className="relative group rounded-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lk-accent-line shrink-0"
                aria-label={`Ouvrir la photo de profil de ${displayName}`}
                title="Appuyer pour agrandir la photo de profil"
              >
                <div className="transition-transform duration-200 group-hover:scale-[1.03] group-active:scale-95">
                  <PublisherAvatar
                    name={displayName}
                    size="lg"
                    photoUrl={resolvedMemberProfile?.photoUrl}
                  />
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 w-7 h-7 rounded-full bg-lk-primary text-white border-2 border-lk-surface shadow-md flex items-center justify-center group-hover:bg-lk-primary-hover transition-colors">
                  <Expand className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </button>
              <div className="sm:hidden min-w-0">
                <div className="text-sm font-bold text-lk-ink truncate">{displayName}</div>
                <div className="text-xs text-lk-accent font-medium">
                  {isOwnProfile
                    ? 'Votre page personnelle'
                    : isManagerProfile
                      ? 'Compte officiel épinglé'
                      : 'Membre Le Labyrinthe Kolda'}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPhotoZoomed(false);
                    setPhotoLoadError(false);
                    setShowPhotoViewer(true);
                  }}
                  className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-lk-ink-muted hover:text-lk-accent cursor-pointer"
                >
                  <Expand className="w-3 h-3" aria-hidden="true" />
                  <span>Voir la photo de profil</span>
                </button>
              </div>
            </div>

            {/* 4-Column Social Stats: Publications · Abonnements · Suivis · J'aime */}
            <div className="flex-1 grid grid-cols-4 gap-1.5 sm:gap-3 text-center">
              <div className="py-1.5 px-1">
                <div className="text-base sm:text-xl font-bold text-lk-ink tabular-nums leading-tight">
                  {stats.total}
                </div>
                <div className="text-[10.5px] sm:text-xs text-lk-ink-muted truncate">
                  {stats.total > 1 ? 'Publications' : 'Publication'}
                </div>
              </div>
              <div className="py-1.5 px-1">
                <div className="text-base sm:text-xl font-bold text-lk-ink tabular-nums leading-tight">
                  {followingCount}
                </div>
                <div className="text-[10.5px] sm:text-xs text-lk-ink-muted truncate">
                  {followingCount > 1 ? 'Abonnements' : 'Abonnement'}
                </div>
              </div>
              <div className="py-1.5 px-1">
                <div className="text-base sm:text-xl font-bold text-lk-accent tabular-nums leading-tight">
                  {followersCount}
                </div>
                <div className="text-[10.5px] sm:text-xs text-lk-ink-muted truncate">
                  {followersCount > 1 ? 'Suivis' : 'Suivi'}
                </div>
              </div>
              <div className="py-1.5 px-1">
                <div className="text-base sm:text-xl font-bold text-lk-danger-text tabular-nums leading-tight inline-flex items-center justify-center gap-1">
                  <Heart className="w-3.5 h-3.5 fill-lk-danger-border text-lk-danger-border shrink-0" aria-hidden="true" />
                  <span>{totalLikesCount}</span>
                </div>
                <div className="text-[10.5px] sm:text-xs text-lk-ink-muted truncate">
                  J’aime
                </div>
              </div>
            </div>
          </div>

          {/* Public Bio & Safe Info (Zero phone, zero email, zero PII!) */}
          <div className="mt-4 space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-sm font-bold text-lk-ink">{displayName}</span>
              {isManagerProfile && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0B3A2C] border border-[#FDE68A]/35 text-[#FDE68A] text-[10px] font-semibold">
                  Gestionnaire · {ADMIN_EMAIL}
                </span>
              )}
              <span className="text-xs text-lk-ink-muted">
                {isOwnProfile
                  ? 'Votre page personnelle'
                  : isManagerProfile
                    ? 'Compte officiel épinglé'
                    : stats.total > 0
                      ? 'Publieur sur Le Labyrinthe Kolda'
                      : 'Membre sur Le Labyrinthe Kolda'}
              </span>
              {stats.availableCount > 0 && (
                <span className="text-xs font-medium text-lk-accent tabular-nums">
                  · {stats.availableCount} {stats.availableCount > 1 ? 'dispos' : 'dispo'}
                </span>
              )}
              {stats.verifiedCount > 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-lk-accent">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {stats.verifiedCount} {stats.verifiedCount > 1 ? 'biens vérifiés' : 'bien vérifié'}
                  </span>
                </span>
              )}
            </div>

            {stats.neighborhoods.length > 0 && (
              <p className="text-xs text-lk-ink-muted flex items-start gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-lk-accent shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Quartiers couverts :{' '}
                  <strong className="font-medium text-lk-ink">
                    {stats.neighborhoods.slice(0, 6).join(', ')}
                    {stats.neighborhoods.length > 6 ? '…' : ''}
                  </strong>
                </span>
              </p>
            )}

            {stats.categories.length > 0 && (
              <p className="text-xs text-lk-ink-muted">
                Types : {stats.categories.join(' · ')}
              </p>
            )}

            {stats.minPrice > 0 && (
              <p className="text-xs text-lk-ink-muted tabular-nums">
                Tarifs :{' '}
                <strong className="font-semibold text-lk-accent">
                  {stats.minPrice === stats.maxPrice
                    ? `${formatFcfa(stats.minPrice)} / mois`
                    : `${formatFcfa(stats.minPrice)} – ${formatFcfa(stats.maxPrice)} / mois`}
                </strong>
              </p>
            )}

            {roleLabel && (
              <p className="text-xs text-lk-ink-muted flex items-center gap-1.5">
                <UserRound className="w-3.5 h-3.5 text-lk-accent shrink-0" aria-hidden="true" />
                <span>
                  Statut : <strong className="font-medium text-lk-ink">{roleLabel}</strong>
                  {publicMemberLocation ? ` · ${publicMemberLocation}` : ''}
                </span>
              </p>
            )}

            {isAdmin && (adminMemberPhone || adminMemberEmail) && (
              <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs">
                {adminMemberPhone && (
                  <a
                    href={buildTelHref(adminMemberPhone)}
                    className="inline-flex items-center gap-1 font-medium text-lk-accent hover:underline tabular-nums"
                  >
                    <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{adminMemberPhone}</span>
                  </a>
                )}
                {adminMemberEmail && (
                  <a
                    href={`mailto:${adminMemberEmail}`}
                    className="inline-flex items-center gap-1 font-medium text-lk-ink-muted hover:text-lk-ink hover:underline truncate max-w-full"
                  >
                    <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{adminMemberEmail}</span>
                  </a>
                )}
              </div>
            )}

            <p className="text-[11px] text-lk-ink-subtle pt-0.5">
              {isAdmin && !isOwnProfile && target.ownerUid
                ? 'Les coordonnées ci-dessus sont visibles uniquement par l’administrateur.'
                : 'Aucun contact personnel affiché ici. Toute visite passe par la médiation officielle Le Labyrinthe Kolda.'}
            </p>
          </div>

          {/* Action Buttons */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {canFollow && (
              <div className="flex-1 min-w-[140px]">
                <FollowOwnerButton
                  ownerUid={target.ownerUid}
                  ownerName={displayName}
                  isFollowing={isFollowing}
                  onToggle={onToggleFollow}
                  size="md"
                  fullWidth
                />
              </div>
            )}

            {isManagerProfile && !isAdmin && !isOwnProfile && onOpenManagerChat && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenManagerChat();
                }}
                className="flex-1 min-w-[160px] min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-lk-primary hover:bg-lk-primary-hover border border-lk-accent-line/25 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Discuter avec le gestionnaire</span>
              </button>
            )}

            {isAdmin && target.ownerUid && !isSyntheticManagerId && !isOwnProfile && onAdminChatOwner && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onAdminChatOwner(target.ownerUid, displayName, publisherRooms[0]);
                }}
                className="flex-1 min-w-[160px] min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#193A2E] hover:bg-[#214B3C] border border-[#2A5947] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Chat direct (Admin)</span>
              </button>
            )}

            {isOwnProfile && onOpenPublish && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPublish();
                }}
                className="flex-1 min-w-[140px] min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-lk-primary hover:bg-lk-primary-hover border border-lk-accent-line/25 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Nouvelle publication</span>
              </button>
            )}

            {authorStories.length > 0 && storyAuthorUid && onOpenStories && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenStories(storyAuthorUid);
                }}
                className={`flex-1 min-w-[140px] min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap border ${
                  hasUnseenStories
                    ? 'bg-gradient-to-r from-[#0F4C3A] via-[#15803D] to-[#B45309] text-white border-transparent shadow-sm'
                    : 'bg-lk-surface-soft hover:bg-lk-track text-lk-ink border-lk-border'
                }`}
              >
                <Film className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {isOwnProfile
                    ? `Voir ma story (${authorStories.length})`
                    : `Voir la story (${authorStories.length})`}
                </span>
              </button>
            )}

            {isOwnProfile && onOpenCreateStory && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCreateStory();
                }}
                className="flex-1 min-w-[140px] min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-lk-warn-bg/80 hover:bg-lk-warn-bg border border-lk-warn-border/35 text-lk-warn-text text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Ajouter une story</span>
              </button>
            )}

            {isOwnProfile && onOpenAccountSettings && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAccountSettings();
                }}
                className="flex-1 min-w-[140px] min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-lk-surface-soft hover:bg-lk-track border border-lk-border text-lk-ink text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                <Settings className="w-4 h-4 text-lk-accent" aria-hidden="true" />
                <span>Paramètres & Mon compte</span>
              </button>
            )}
          </div>
        </div>

        {/* Instagram-style Grid / Feed Switcher Tabs */}
        <div className="grid grid-cols-2 border-t border-b border-lk-border" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'grid'}
            onClick={() => setViewMode('grid')}
            className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer border-b-2 ${
              viewMode === 'grid'
                ? 'border-lk-accent text-lk-ink'
                : 'border-transparent text-lk-ink-muted hover:text-lk-ink'
            }`}
          >
            <Grid3X3 className="w-4 h-4" aria-hidden="true" />
            <span>Grille</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'list'}
            onClick={() => setViewMode('list')}
            className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer border-b-2 ${
              viewMode === 'list'
                ? 'border-lk-accent text-lk-ink'
                : 'border-transparent text-lk-ink-muted hover:text-lk-ink'
            }`}
          >
            <LayoutList className="w-4 h-4" aria-hidden="true" />
            <span>Annonces</span>
          </button>
        </div>

        {/* Content Area */}
        <div className="flex-1 bg-lk-canvas">
          {publisherRooms.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-semibold text-lk-ink">
                Aucune publication active pour le moment
              </p>
              <p className="text-xs text-lk-ink-muted mt-1">
                Les logements ajoutés par {displayName} apparaîtront ici.
              </p>
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-3 gap-[2px] bg-lk-border">
              {publisherRooms.map((room) => (
                <button
                  key={`prof-grid-${room.id}`}
                  type="button"
                  onClick={() => onInspectRoom(room)}
                  className="relative aspect-square bg-lk-surface overflow-hidden group cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-lk-accent-line"
                  aria-label={`Ouvrir ${room.title}`}
                >
                  <img
                    src={room.imageUrl}
                    alt={room.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 p-1.5 sm:p-2 bg-gradient-to-t from-black/80 via-black/35 to-transparent text-left">
                    <div className="text-[10px] sm:text-xs font-bold text-white leading-tight truncate tabular-nums">
                      {formatFcfa(room.priceMonthFcfa)}
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[9px] sm:text-[10px] text-white/90 tabular-nums">
                      <span className="truncate">{room.neighborhood.split(',')[0]}</span>
                      <span className="inline-flex items-center gap-1.5 shrink-0 font-semibold">
                        <span className="inline-flex items-center gap-0.5">
                          <Heart className="w-2.5 h-2.5 fill-rose-400 text-rose-400" aria-hidden="true" />
                          {likesCountByRoomId[room.id] ?? 0}
                        </span>
                        <span className="inline-flex items-center gap-0.5">
                          <Share2 className="w-2.5 h-2.5 text-lk-accent" aria-hidden="true" />
                          {sharesCountByRoomId[room.id] ?? 0}
                        </span>
                      </span>
                    </div>
                  </div>
                  {!room.available && (
                    <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#8C3B2B]/90 text-white text-[9px] font-semibold">
                      Occupée
                    </span>
                  )}
                  {(room.galleryUrls?.length ?? 0) > 0 && (
                    <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/60 text-white text-[9px] font-mono tabular-nums">
                      +{(room.galleryUrls?.length ?? 0)}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ) : (
            <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
              {publisherRooms.map((room) => {
                const canManage = Boolean(
                  currentUserUid && room.inFirestore && (isAdmin || room.ownerUid === currentUserUid)
                );
                return (
                  <RoomCard
                    key={`prof-list-${room.id}`}
                    room={room}
                    appUrl={appUrl}
                    isAdmin={isAdmin}
                    canManage={canManage}
                    currentUserUid={currentUserUid}
                    publisherPhotoUrl={resolvedPhotoUrl}
                    publisherNeighborhood={resolvedMemberProfile?.neighborhood}
                    proximityLabel={proximityMap[room.id]}
                    isLiked={Boolean(likedRoomIds?.has(room.id))}
                    likeCount={likesCountByRoomId[room.id] ?? 0}
                    shareCount={sharesCountByRoomId[room.id] ?? 0}
                    isFollowingOwner={isFollowing}
                    canFollowOwner={false}
                    onInspect={onInspectRoom}
                    onRentRequest={(r) => {
                      onClose();
                      onRentRequest(r);
                    }}
                    onOpenChat={(r) => {
                      onClose();
                      onOpenChat(r);
                    }}
                    onAdminChatOwner={
                      onAdminChatOwner
                        ? (ownerUid, ownerName, r) => {
                            onClose();
                            onAdminChatOwner(ownerUid, ownerName, r);
                          }
                        : undefined
                    }
                    onContactTrack={onContactTrack}
                    onToggleLike={onToggleLikeRoom}
                    onShare={onShareRoom}
                    onEdit={
                      onEditRoom
                        ? (r) => {
                            onClose();
                            onEditRoom(r);
                          }
                        : undefined
                    }
                    onToggleAvailability={onToggleAvailability}
                    onToggleVerified={isAdmin ? onToggleVerified : undefined}
                    onDelete={onDeleteRoom}
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Full-Screen Profile Photo Lightbox */}
      {showPhotoViewer && (
        <div
          className="fixed inset-0 z-[70] bg-black/95 flex flex-col justify-between"
          role="dialog"
          aria-modal="true"
          aria-label={`Photo de profil de ${displayName}`}
          onClick={(e) => {
            e.stopPropagation();
            setShowPhotoViewer(false);
            setPhotoZoomed(false);
          }}
        >
          {/* Top Lightbox Controls */}
          <div
            className="px-4 py-3 flex items-center justify-between gap-3 bg-gradient-to-b from-black/75 to-transparent"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="text-sm font-bold text-white truncate">{displayName}</p>
              <p className="text-[11px] text-white/70">Photo de profil</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {fullPhotoSrc && !photoLoadError && (
                <>
                  <button
                    type="button"
                    onClick={() => setPhotoZoomed((prev) => !prev)}
                    className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                    aria-label={photoZoomed ? 'Réduire le zoom' : 'Agrandir la photo'}
                  >
                    {photoZoomed ? (
                      <ZoomOut className="w-5 h-5" aria-hidden="true" />
                    ) : (
                      <ZoomIn className="w-5 h-5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerPhotoDownload(
                        fullPhotoSrc,
                        `profil-${displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'membre'}.jpg`
                      )
                    }
                    className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                    aria-label="Télécharger la photo de profil"
                  >
                    <Download className="w-5 h-5" aria-hidden="true" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowPhotoViewer(false);
                  setPhotoZoomed(false);
                }}
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-full bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
                aria-label="Fermer la photo de profil"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Center Photo Stage */}
          <div
            className="flex-1 flex items-center justify-center p-4 overflow-hidden"
            onClick={(e) => {
              e.stopPropagation();
              if (fullPhotoSrc && !photoLoadError) {
                setPhotoZoomed((prev) => !prev);
              }
            }}
          >
            {fullPhotoSrc && !photoLoadError ? (
              <img
                src={fullPhotoSrc}
                alt={`Photo de profil de ${displayName}`}
                referrerPolicy="no-referrer"
                onError={() => setPhotoLoadError(true)}
                className={`max-w-[92vw] max-h-[72vh] w-auto h-auto rounded-3xl object-contain shadow-2xl ring-2 ring-white/20 transition-transform duration-300 select-none ${
                  photoZoomed ? 'scale-150 cursor-zoom-out' : 'scale-100 cursor-zoom-in'
                }`}
              />
            ) : (
              <div
                className="flex flex-col items-center justify-center gap-4 text-center px-6 py-10 rounded-3xl bg-gradient-to-br from-[#06241B] via-[#0F4C3A] to-[#1E6B53] border border-white/15 shadow-2xl max-w-xs w-full"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="w-36 h-36 rounded-full bg-white/10 border-4 border-[#FDE68A]/70 flex items-center justify-center text-white font-display text-5xl font-bold shadow-inner">
                  {getPublisherInitials(displayName)}
                </div>
                <div>
                  <p className="text-base font-bold text-white">{displayName}</p>
                  <p className="text-xs text-white/75 mt-1">
                    Aucune photo de profil personnelle ajoutée pour le moment.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Lightbox Actions */}
          <div
            className="px-4 py-4 flex flex-wrap items-center justify-center gap-2.5 bg-gradient-to-t from-black/80 to-transparent"
            onClick={(e) => e.stopPropagation()}
          >
            {isOwnProfile && onOpenAccountSettings && (
              <button
                type="button"
                onClick={() => {
                  setShowPhotoViewer(false);
                  setPhotoZoomed(false);
                  onClose();
                  onOpenAccountSettings();
                }}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#0F4C3A] hover:bg-[#15803D] text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <Camera className="w-4 h-4" aria-hidden="true" />
                <span>{fullPhotoSrc ? 'Changer ma photo de profil' : 'Ajouter une photo de profil'}</span>
              </button>
            )}
            {authorStories.length > 0 && storyAuthorUid && onOpenStories && (
              <button
                type="button"
                onClick={() => {
                  setShowPhotoViewer(false);
                  setPhotoZoomed(false);
                  onClose();
                  onOpenStories(storyAuthorUid);
                }}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <Film className="w-4 h-4 text-[#FDE68A]" aria-hidden="true" />
                <span>Voir sa story ({authorStories.length})</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
