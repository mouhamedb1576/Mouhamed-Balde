import { useEffect, useMemo, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import {
  BadgeCheck,
  Grid3X3,
  Heart,
  LayoutList,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  Settings,
  ShieldCheck,
  UserRound,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import { ADMIN_EMAIL, ROOM_CATEGORY_LABELS, type Room, type UserProfile } from '../types';
import { buildTelHref, formatFcfa } from '../utils/whatsapp';
import { FollowOwnerButton } from './FollowOwnerButton';
import { PublisherAvatar } from './PublisherAvatar';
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
  proximityMap: Record<string, string | null | undefined>;
  onClose: () => void;
  onToggleFollow: (ownerUid: string, ownerName?: string) => void;
  onInspectRoom: (room: Room) => void;
  onRentRequest: (room: Room) => void;
  onOpenChat: (room: Room) => void;
  onOpenManagerChat?: () => void;
  onAdminChatOwner?: (ownerUid: string, ownerName: string, room?: Room) => void;
  onContactTrack?: (room: Room) => void;
  onEditRoom?: (room: Room) => void;
  onToggleAvailability?: (room: Room) => void;
  onToggleVerified?: (room: Room) => void;
  onDeleteRoom?: (room: Room) => void;
  onOpenPublish?: () => void;
  onOpenAccountSettings?: () => void;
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
  proximityMap,
  onClose,
  onToggleFollow,
  onInspectRoom,
  onRentRequest,
  onOpenChat,
  onOpenManagerChat,
  onAdminChatOwner,
  onContactTrack,
  onEditRoom,
  onToggleAvailability,
  onToggleVerified,
  onDeleteRoom,
  onOpenPublish,
  onOpenAccountSettings,
}: PublisherProfileModalProps) {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [memberProfile, setMemberProfile] = useState<Partial<UserProfile> | null>(null);
  const [publicIsManager, setPublicIsManager] = useState(false);

  const targetOwnerUid = target?.ownerUid ?? '';
  const isSyntheticManagerId = targetOwnerUid === '__official_manager__';
  const isOwnProfileTarget = Boolean(
    currentUserUid && targetOwnerUid && !isSyntheticManagerId && currentUserUid === targetOwnerUid
  );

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4 bg-[#14171A]/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Profil de ${displayName}`}
      onClick={onClose}
    >
      <div
        className="bg-white w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-3xl sm:rounded-2xl border border-[#E4E7E5] overflow-y-auto shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar (Instagram-style handle bar) */}
        <div className="sticky top-0 z-20 px-4 py-3 bg-white/95 backdrop-blur-sm border-b border-[#E4E7E5] flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#14171A] truncate">
              {displayName}
            </h2>
            {stats.verifiedCount > 0 && (
              <BadgeCheck className="w-4 h-4 text-[#0284C7] shrink-0" aria-hidden="true" />
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#525C58] hover:text-[#14171A] rounded-lg hover:bg-[#F1F3F2] transition-colors cursor-pointer shrink-0"
            aria-label="Fermer le profil"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Personal & Public Profile Header */}
        <div className="px-4 sm:px-6 pt-5 pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-7">
            <div className="flex items-center gap-4 sm:gap-0">
              <PublisherAvatar
                name={displayName}
                size="lg"
                photoUrl={resolvedMemberProfile?.photoUrl}
              />
              <div className="sm:hidden min-w-0">
                <div className="text-sm font-bold text-[#14171A] truncate">{displayName}</div>
                <div className="text-xs text-[#0F4C3A] font-medium">
                  {isOwnProfile
                    ? 'Votre page personnelle'
                    : isManagerProfile
                      ? 'Compte officiel épinglé'
                      : 'Membre Le Labyrinthe Kolda'}
                </div>
              </div>
            </div>

            {/* 4-Column Social Stats: Publications · Abonnements · Suivis · J'aime */}
            <div className="flex-1 grid grid-cols-4 gap-1.5 sm:gap-3 text-center">
              <div className="py-1.5 px-1">
                <div className="text-base sm:text-xl font-bold text-[#14171A] tabular-nums leading-tight">
                  {stats.total}
                </div>
                <div className="text-[10.5px] sm:text-xs text-[#525C58] truncate">
                  {stats.total > 1 ? 'Publications' : 'Publication'}
                </div>
              </div>
              <div className="py-1.5 px-1">
                <div className="text-base sm:text-xl font-bold text-[#14171A] tabular-nums leading-tight">
                  {followingCount}
                </div>
                <div className="text-[10.5px] sm:text-xs text-[#525C58] truncate">
                  {followingCount > 1 ? 'Abonnements' : 'Abonnement'}
                </div>
              </div>
              <div className="py-1.5 px-1">
                <div className="text-base sm:text-xl font-bold text-[#0F4C3A] tabular-nums leading-tight">
                  {followersCount}
                </div>
                <div className="text-[10.5px] sm:text-xs text-[#525C58] truncate">
                  {followersCount > 1 ? 'Suivis' : 'Suivi'}
                </div>
              </div>
              <div className="py-1.5 px-1">
                <div className="text-base sm:text-xl font-bold text-[#B91C1C] tabular-nums leading-tight inline-flex items-center justify-center gap-1">
                  <Heart className="w-3.5 h-3.5 fill-[#B91C1C] text-[#B91C1C] shrink-0" aria-hidden="true" />
                  <span>{totalLikesCount}</span>
                </div>
                <div className="text-[10.5px] sm:text-xs text-[#525C58] truncate">
                  J’aime
                </div>
              </div>
            </div>
          </div>

          {/* Public Bio & Safe Info (Zero phone, zero email, zero PII!) */}
          <div className="mt-4 space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-sm font-bold text-[#14171A]">{displayName}</span>
              {isManagerProfile && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0F4C3A] text-[#FDE68A] text-[10px] font-semibold">
                  Gestionnaire · {ADMIN_EMAIL}
                </span>
              )}
              <span className="text-xs text-[#525C58]">
                {isOwnProfile
                  ? 'Votre page personnelle'
                  : isManagerProfile
                    ? 'Compte officiel épinglé'
                    : stats.total > 0
                      ? 'Publieur sur Le Labyrinthe Kolda'
                      : 'Membre sur Le Labyrinthe Kolda'}
              </span>
              {stats.availableCount > 0 && (
                <span className="text-xs font-medium text-[#0F4C3A] tabular-nums">
                  · {stats.availableCount} {stats.availableCount > 1 ? 'dispos' : 'dispo'}
                </span>
              )}
              {stats.verifiedCount > 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F4C3A]">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {stats.verifiedCount} {stats.verifiedCount > 1 ? 'biens vérifiés' : 'bien vérifié'}
                  </span>
                </span>
              )}
            </div>

            {stats.neighborhoods.length > 0 && (
              <p className="text-xs text-[#525C58] flex items-start gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#0F4C3A] shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Quartiers couverts :{' '}
                  <strong className="font-medium text-[#14171A]">
                    {stats.neighborhoods.slice(0, 6).join(', ')}
                    {stats.neighborhoods.length > 6 ? '…' : ''}
                  </strong>
                </span>
              </p>
            )}

            {stats.categories.length > 0 && (
              <p className="text-xs text-[#525C58]">
                Types : {stats.categories.join(' · ')}
              </p>
            )}

            {stats.minPrice > 0 && (
              <p className="text-xs text-[#525C58] tabular-nums">
                Tarifs :{' '}
                <strong className="font-semibold text-[#0F4C3A]">
                  {stats.minPrice === stats.maxPrice
                    ? `${formatFcfa(stats.minPrice)} / mois`
                    : `${formatFcfa(stats.minPrice)} – ${formatFcfa(stats.maxPrice)} / mois`}
                </strong>
              </p>
            )}

            {roleLabel && (
              <p className="text-xs text-[#525C58] flex items-center gap-1.5">
                <UserRound className="w-3.5 h-3.5 text-[#0F4C3A] shrink-0" aria-hidden="true" />
                <span>
                  Statut : <strong className="font-medium text-[#14171A]">{roleLabel}</strong>
                  {publicMemberLocation ? ` · ${publicMemberLocation}` : ''}
                </span>
              </p>
            )}

            {isAdmin && (adminMemberPhone || adminMemberEmail) && (
              <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs">
                {adminMemberPhone && (
                  <a
                    href={buildTelHref(adminMemberPhone)}
                    className="inline-flex items-center gap-1 font-medium text-[#0F4C3A] hover:underline tabular-nums"
                  >
                    <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{adminMemberPhone}</span>
                  </a>
                )}
                {adminMemberEmail && (
                  <a
                    href={`mailto:${adminMemberEmail}`}
                    className="inline-flex items-center gap-1 font-medium text-[#525C58] hover:text-[#14171A] hover:underline truncate max-w-full"
                  >
                    <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{adminMemberEmail}</span>
                  </a>
                )}
              </div>
            )}

            <p className="text-[11px] text-[#525C58] pt-0.5">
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
                className="flex-1 min-w-[160px] min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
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
                className="flex-1 min-w-[160px] min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#14171A] hover:bg-[#2A2F35] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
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
                className="flex-1 min-w-[140px] min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Nouvelle publication</span>
              </button>
            )}

            {isOwnProfile && onOpenAccountSettings && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAccountSettings();
                }}
                className="flex-1 min-w-[140px] min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#F7F8F7] hover:bg-[#EEF2F0] border border-[#E4E7E5] text-[#14171A] text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                <Settings className="w-4 h-4 text-[#0F4C3A]" aria-hidden="true" />
                <span>Paramètres & Mon compte</span>
              </button>
            )}
          </div>
        </div>

        {/* Instagram-style Grid / Feed Switcher Tabs */}
        <div className="grid grid-cols-2 border-t border-b border-[#E4E7E5]" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'grid'}
            onClick={() => setViewMode('grid')}
            className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer border-b-2 ${
              viewMode === 'grid'
                ? 'border-[#14171A] text-[#14171A]'
                : 'border-transparent text-[#525C58] hover:text-[#14171A]'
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
                ? 'border-[#14171A] text-[#14171A]'
                : 'border-transparent text-[#525C58] hover:text-[#14171A]'
            }`}
          >
            <LayoutList className="w-4 h-4" aria-hidden="true" />
            <span>Annonces</span>
          </button>
        </div>

        {/* Content Area */}
        <div className="flex-1 bg-[#F7F8F7]">
          {publisherRooms.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-semibold text-[#14171A]">
                Aucune publication active pour le moment
              </p>
              <p className="text-xs text-[#525C58] mt-1">
                Les logements ajoutés par {displayName} apparaîtront ici.
              </p>
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-3 gap-[2px] bg-[#E4E7E5]">
              {publisherRooms.map((room) => (
                <button
                  key={`prof-grid-${room.id}`}
                  type="button"
                  onClick={() => onInspectRoom(room)}
                  className="relative aspect-square bg-[#14171A] overflow-hidden group cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#0F4C3A]"
                  aria-label={`Ouvrir ${room.title}`}
                >
                  <img
                    src={room.imageUrl}
                    alt={room.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 p-1.5 sm:p-2 bg-gradient-to-t from-black/75 via-black/30 to-transparent text-left">
                    <div className="text-[10px] sm:text-xs font-bold text-white leading-tight truncate tabular-nums">
                      {formatFcfa(room.priceMonthFcfa)}
                    </div>
                    <div className="text-[9px] sm:text-[10px] text-white/85 truncate">
                      {room.neighborhood.split(',')[0]}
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
                    proximityLabel={proximityMap[room.id]}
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
    </div>
  );
}
