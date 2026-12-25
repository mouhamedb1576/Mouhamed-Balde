import { useState } from 'react';
import { ArrowLeft, Bookmark, Clock, Compass, Trash2 } from 'lucide-react';
import type { Room, RoomShareChannel } from '../types';
import { FacebookFeedPost } from './FacebookFeedPost';

export interface SavedRoomItem {
  room: Room;
  savedAtMs: number;
}

interface SavedRoomsSectionProps {
  savedItems: SavedRoomItem[];
  appUrl: string;
  isAdmin: boolean;
  currentUserUid?: string | null;
  ownerPhotoMap: Record<string, string>;
  ownerNeighborhoodMap?: Record<string, string>;
  roomProximityMap: Record<string, { proximityLabel?: string | null }>;
  recentIdsSet: Set<string>;
  likedRoomSet: Set<string>;
  likesCountByRoomId: Record<string, number>;
  sharesCountByRoomId: Record<string, number>;
  followedOwnerSet: Set<string>;
  storiesByAuthorUid: Record<string, unknown[]>;
  onBackToHome: () => void;
  onBrowseSearch?: () => void;
  onInspectRoom: (room: Room) => void;
  onRentRequest: (room: Room) => void;
  onOpenChat: (room?: Room) => void;
  onOpenPublisherProfile: (ownerUid: string, ownerName: string) => void;
  onOpenAuthorStory: (authorUid: string) => void;
  onAdminChatOwner: (ownerUid: string, ownerName: string, room: Room) => void;
  onEditRoom: (room: Room) => void;
  onContactTrack: (room: Room) => void;
  onToggleLikeRoom: (room: Room) => void;
  onToggleSaveRoom: (room: Room) => void;
  onClearAllSaved: () => void;
  onShareRoom: (room: Room, channel?: RoomShareChannel) => void;
  onToggleFollowOwner: (ownerUid: string, ownerName?: string) => void;
  onToggleRoomAvailability: (room: Room) => void;
  onToggleRoomVerified?: (room: Room) => void;
  onDeleteRoom: (room: Room) => void;
}

function formatSavedTimeLabel(savedAtMs: number): string {
  if (!savedAtMs || !Number.isFinite(savedAtMs)) return 'Enregistrée';
  const diffSec = Math.max(0, Math.floor((Date.now() - savedAtMs) / 1000));
  if (diffSec < 60) return "Enregistrée à l'instant";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Enregistrée il y a ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Enregistrée il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Enregistrée hier';
  if (days < 7) return `Enregistrée il y a ${days} j`;
  return `Enregistrée le ${new Date(savedAtMs).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
  })}`;
}

export function SavedRoomsSection({
  savedItems,
  appUrl,
  isAdmin,
  currentUserUid,
  ownerPhotoMap,
  ownerNeighborhoodMap = {},
  roomProximityMap,
  recentIdsSet,
  likedRoomSet,
  likesCountByRoomId,
  sharesCountByRoomId,
  followedOwnerSet,
  storiesByAuthorUid,
  onBackToHome,
  onBrowseSearch,
  onInspectRoom,
  onRentRequest,
  onOpenChat,
  onOpenPublisherProfile,
  onOpenAuthorStory,
  onAdminChatOwner,
  onEditRoom,
  onContactTrack,
  onToggleLikeRoom,
  onToggleSaveRoom,
  onClearAllSaved,
  onShareRoom,
  onToggleFollowOwner,
  onToggleRoomAvailability,
  onToggleRoomVerified,
  onDeleteRoom,
}: SavedRoomsSectionProps) {
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  return (
    <section
      aria-label="Annonces enregistrées"
      className="min-h-full bg-lk-canvas py-4 sm:py-6 px-2.5 sm:px-6"
    >
      <div className="max-w-2xl mx-auto space-y-4">
        {/* Header Bar */}
        <div className="rounded-2xl bg-lk-surface border border-lk-border p-3.5 sm:p-4 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBackToHome}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-xl bg-lk-track hover:bg-lk-track-hover text-lk-ink text-xs font-semibold transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-lk-accent" aria-hidden="true" />
              <span>Accueil</span>
            </button>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-lk-accent-tint/15 border border-lk-accent-line/30 text-lk-accent text-xs font-mono font-bold tabular-nums">
              <Bookmark className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span>
                {savedItems.length} {savedItems.length > 1 ? 'annonces' : 'annonce'}
              </span>
            </span>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-xl font-bold text-lk-ink">
                Annonces enregistrées
              </h1>
              <p className="text-xs text-lk-ink-muted flex items-center gap-1.5 mt-0.5">
                <Clock className="w-3.5 h-3.5 text-lk-accent shrink-0" aria-hidden="true" />
                <span>La dernière annonce enregistrée apparaît toujours en tête de liste.</span>
              </p>
            </div>

            {savedItems.length > 1 && (
              <div className="flex items-center gap-1.5 shrink-0">
                {confirmClearAll ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmClearAll(false);
                        onClearAllSaved();
                      }}
                      className="min-h-[34px] px-3 rounded-lg bg-lk-danger-bg hover:bg-lk-danger-hover border border-lk-danger-border/40 text-lk-danger-text text-xs font-semibold cursor-pointer"
                    >
                      Confirmer tout retirer
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="min-h-[34px] px-2.5 rounded-lg bg-lk-track text-lk-ink-muted hover:text-lk-ink text-xs font-medium cursor-pointer"
                    >
                      Annuler
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-lg bg-lk-track hover:bg-lk-track-hover text-lk-ink-muted hover:text-lk-danger-text text-xs font-medium transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Tout retirer</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Empty State or Ordered List (newest saved first) */}
        {savedItems.length === 0 ? (
          <div className="rounded-2xl bg-lk-surface border border-lk-border p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-lk-accent-tint/15 text-lk-accent flex items-center justify-center mx-auto">
              <Bookmark className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold text-lk-ink">
                Aucune annonce enregistrée pour l’instant
              </h2>
              <p className="text-xs text-lk-ink-muted max-w-sm mx-auto leading-relaxed">
                Appuyez sur l’icône marque-page en bas à droite d’une annonce pour la sauvegarder et la retrouver rapidement ici.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={onBackToHome}
                className="min-h-[40px] px-4 rounded-xl bg-lk-primary hover:bg-lk-primary-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Compass className="w-4 h-4" aria-hidden="true" />
                <span>Voir le fil d’annonces</span>
              </button>
              {onBrowseSearch && (
                <button
                  type="button"
                  onClick={onBrowseSearch}
                  className="min-h-[40px] px-4 rounded-xl bg-lk-track hover:bg-lk-track-hover text-lk-ink text-xs font-semibold cursor-pointer"
                >
                  Rechercher un logement
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {savedItems.map(({ room, savedAtMs }, idx) => {
              const canManage = Boolean(
                currentUserUid && room.inFirestore && (isAdmin || room.ownerUid === currentUserUid)
              );
              const canFollowOwner = Boolean(
                currentUserUid && room.ownerUid && room.ownerUid !== currentUserUid
              );
              return (
                <div key={`saved-post-${room.id}`} className="space-y-1.5">
                  <div className="px-2 flex items-center justify-between gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-lk-accent">
                      <Bookmark className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true" />
                      <span>
                        {idx === 0
                          ? `#1 · Dernière enregistrée`
                          : `#${idx + 1} · ${formatSavedTimeLabel(savedAtMs)}`}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onToggleSaveRoom(room)}
                      className="text-lk-ink-muted hover:text-lk-danger-text font-medium cursor-pointer"
                    >
                      Retirer
                    </button>
                  </div>

                  <FacebookFeedPost
                    room={room}
                    appUrl={appUrl}
                    isAdmin={isAdmin}
                    canManage={canManage}
                    currentUserUid={currentUserUid}
                    publisherPhotoUrl={ownerPhotoMap[room.ownerUid || '']}
                    publisherNeighborhood={ownerNeighborhoodMap[room.ownerUid || '']}
                    proximityLabel={roomProximityMap[room.id]?.proximityLabel}
                    recommendationReason={idx === 0 ? formatSavedTimeLabel(savedAtMs) : undefined}
                    isRecent={recentIdsSet.has(room.id)}
                    isFirstPost={idx === 0}
                    isLiked={likedRoomSet.has(room.id)}
                    isSaved={true}
                    hasActiveStory={Boolean(
                      room.ownerUid && storiesByAuthorUid[room.ownerUid]?.length
                    )}
                    likeCount={likesCountByRoomId[room.id] ?? 0}
                    shareCount={sharesCountByRoomId[room.id] ?? 0}
                    isFollowingOwner={Boolean(
                      room.ownerUid && followedOwnerSet.has(room.ownerUid)
                    )}
                    canFollowOwner={canFollowOwner}
                    onToggleFollowOwner={onToggleFollowOwner}
                    onOpenPublisherProfile={onOpenPublisherProfile}
                    onOpenAuthorStory={onOpenAuthorStory}
                    onAdminChatOwner={onAdminChatOwner}
                    onEdit={onEditRoom}
                    onContactTrack={onContactTrack}
                    onToggleLike={onToggleLikeRoom}
                    onToggleSave={onToggleSaveRoom}
                    onShare={onShareRoom}
                    onInspect={onInspectRoom}
                    onRentRequest={onRentRequest}
                    onOpenChat={onOpenChat}
                    onToggleAvailability={onToggleRoomAvailability}
                    onToggleVerified={onToggleRoomVerified}
                    onDelete={onDeleteRoom}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
