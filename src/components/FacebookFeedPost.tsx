import { useEffect, useRef, useState, type MouseEvent } from 'react';
import {
  BadgeCheck,
  BedDouble,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Heart,
  MapPin,
  MessageCircle,
  MessageSquare,
  MessageSquareText,
  MoreHorizontal,
  Music2,
  Pencil,
  Phone,
  Send,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getPublicPublisherName, PublisherAvatar } from './PublisherAvatar';
import { usePhotoSwipe } from '../hooks/usePhotoSwipe';
import { ROOM_CATEGORY_LABELS, type Room, type RoomShareChannel } from '../types';
import { handleVerifiedAnchorShare } from '../utils/shareVerification';
import {
  buildAdminToLandlordSmsUrl,
  buildAdminToLandlordWhatsappUrl,
  buildCoordinatorContactUrl,
  buildMapsUrl,
  buildRoomShareText,
  buildRoomShareUrl,
  buildTelHref,
  formatFcfa,
  formatPhoneDisplay,
  resolvePublicShareUrl,
} from '../utils/whatsapp';
import {
  buildYouTubeEmbedUrl,
  getYouTubeThumbnailUrl,
  isValidYouTubeVideoId,
} from '../utils/youtube';

interface FacebookFeedPostProps {
  room: Room;
  appUrl: string;
  isAdmin: boolean;
  canManage: boolean;
  currentUserUid?: string | null;
  publisherPhotoUrl?: string | null;
  publisherNeighborhood?: string | null;
  proximityLabel?: string | null;
  recommendationReason?: string | null;
  isRecent?: boolean;
  isFirstPost?: boolean;
  isLiked?: boolean;
  isSaved?: boolean;
  hasActiveStory?: boolean;
  likeCount?: number;
  shareCount?: number;
  isFollowingOwner?: boolean;
  canFollowOwner?: boolean;
  onInspect: (room: Room) => void;
  onRentRequest: (room: Room) => void;
  onOpenChat?: (room: Room) => void;
  onOpenPublisherProfile?: (ownerUid: string, ownerName: string) => void;
  onOpenAuthorStory?: (authorUid: string) => void;
  onAdminChatOwner?: (ownerUid: string, ownerName: string, room: Room) => void;
  onContactTrack?: (room: Room) => void;
  onToggleLike?: (room: Room) => void;
  onToggleSave?: (room: Room) => void;
  onShare?: (room: Room, channel?: RoomShareChannel) => void;
  onDwell?: (room: Room, durationMs: number) => void;
  onToggleFollowOwner?: (ownerUid: string, ownerName?: string) => void;
  onEdit?: (room: Room) => void;
  onToggleAvailability?: (room: Room) => void;
  onToggleVerified?: (room: Room) => void;
  onDelete?: (room: Room) => void;
}

function formatRelativeFeedTime(createdAtMs?: number): string {
  if (!createdAtMs || !Number.isFinite(createdAtMs)) return 'Récent';
  const diffSec = Math.max(0, Math.floor((Date.now() - createdAtMs) / 1000));
  if (diffSec < 90) return "À l'instant";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Il y a ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Hier';
  if (days < 7) return `Il y a ${days} j`;
  return new Date(createdAtMs).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
  });
}

export function FacebookFeedPost({
  room,
  appUrl,
  isAdmin,
  canManage,
  currentUserUid,
  publisherPhotoUrl,
  publisherNeighborhood,
  proximityLabel,
  recommendationReason,
  isRecent,
  isFirstPost = false,
  isLiked = false,
  isSaved = false,
  hasActiveStory = false,
  likeCount = 0,
  shareCount = 0,
  isFollowingOwner = false,
  canFollowOwner = false,
  onInspect,
  onRentRequest,
  onOpenChat,
  onOpenPublisherProfile,
  onOpenAuthorStory,
  onAdminChatOwner,
  onContactTrack,
  onToggleLike,
  onToggleSave,
  onShare,
  onDwell,
  onToggleFollowOwner,
  onEdit,
  onToggleAvailability,
  onToggleVerified,
  onDelete,
}: FacebookFeedPostProps) {
  const [failedPhotoMap, setFailedPhotoMap] = useState<Record<number, boolean>>({});
  const [copied, setCopied] = useState(false);
  const [expandedText, setExpandedText] = useState(false);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [playingMusic, setPlayingMusic] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [unfollowConfirmOpen, setUnfollowConfirmOpen] = useState(false);

  const postRef = useRef<HTMLElement | null>(null);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const followRef = useRef<HTMLDivElement | null>(null);
  const visibleSinceRef = useRef<number | null>(null);
  const onDwellRef = useRef(onDwell);
  const roomRef = useRef(room);

  useEffect(() => {
    onDwellRef.current = onDwell;
    roomRef.current = room;
  }, [onDwell, room]);

  useEffect(() => {
    if (!isFollowingOwner) {
      setUnfollowConfirmOpen(false);
    }
  }, [isFollowingOwner]);

  useEffect(() => {
    if (!menuOpen && !unfollowConfirmOpen) return;
    const handleOutside = (e: globalThis.MouseEvent) => {
      const target = e.target as Node;
      if (menuOpen && menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
      if (unfollowConfirmOpen && followRef.current && !followRef.current.contains(target)) {
        setUnfollowConfirmOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setUnfollowConfirmOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen, unfollowConfirmOpen]);

  useEffect(() => {
    if (!playingMusic) return;
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== ytIframeRef.current?.contentWindow) return;
      if (
        event.origin !== 'https://www.youtube.com' &&
        event.origin !== 'https://www.youtube-nocookie.com' &&
        event.origin !== 'https://youtube.com'
      ) {
        return;
      }
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.event === 'onReady') {
          const win = ytIframeRef.current?.contentWindow;
          win?.postMessage(JSON.stringify({ event: 'command', func: 'unMute', args: '' }), '*');
          win?.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: '' }), '*');
        }
      } catch {
        // Ignore non-JSON messages
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [playingMusic]);

  // Passive viewport dwell tracker for deep behavioral analysis
  useEffect(() => {
    const el = postRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const flushDwell = () => {
      if (visibleSinceRef.current !== null) {
        const elapsed = Date.now() - visibleSinceRef.current;
        visibleSinceRef.current = null;
        if (elapsed >= 1500 && onDwellRef.current) {
          onDwellRef.current(roomRef.current, elapsed);
        }
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const isVisible =
          entry.isIntersecting &&
          entry.intersectionRatio >= 0.5 &&
          document.visibilityState === 'visible';
        if (isVisible) {
          if (visibleSinceRef.current === null) {
            visibleSinceRef.current = Date.now();
          }
        } else {
          flushDwell();
          if (!entry.isIntersecting) {
            setPlayingMusic(false);
          }
        }
      },
      { threshold: [0.2, 0.5, 0.75] }
    );

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') {
        flushDwell();
      }
    };

    observer.observe(el);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', handleVisibility);
      flushDwell();
    };
  }, [room.id]);

  const allPhotos = [room.imageUrl, ...(room.galleryUrls || [])].filter(Boolean);
  const safeIdx = activePhotoIdx < allPhotos.length ? activePhotoIdx : 0;
  const totalPhotos = allPhotos.length;

  useEffect(() => {
    setActivePhotoIdx(0);
    setFailedPhotoMap({});
    setMenuOpen(false);
    setExpandedText(false);
  }, [room.id]);

  const { dragOffsetX, isDragging, consumeDidSwipe, swipeHandlers } = usePhotoSwipe({
    count: totalPhotos,
    activeIndex: safeIdx,
    onChangeIndex: setActivePhotoIdx,
    resetKey: room.id,
  });

  const shareUrl = buildRoomShareUrl(room, appUrl);
  const contactUrl = buildCoordinatorContactUrl(room, appUrl);
  const mapsUrl = buildMapsUrl(room);
  const hasLandlordPhone = Boolean(room.contactPhone && room.contactPhone.trim().length >= 8);
  const publisherName = getPublicPublisherName(room);
  const canAdminChatOwner = Boolean(
    isAdmin && room.ownerUid && room.ownerUid !== currentUserUid && onAdminChatOwner
  );
  const relativeTime = formatRelativeFeedTime(room.createdAtMs);
  const fullCaption = `${room.title}${room.description ? ` — ${room.description.trim()}` : ''}`;
  const hasLongCaption = fullCaption.length > 105;

  const authorSignupArea = (publisherNeighborhood || '').trim();
  const headerSubline = authorSignupArea
    ? recommendationReason
      ? `Quartier : ${authorSignupArea} · ${recommendationReason}`
      : isRecent
        ? `Quartier : ${authorSignupArea} · Nouveau`
        : `Quartier : ${authorSignupArea} · ${relativeTime}`
    : recommendationReason
      ? recommendationReason
      : isRecent
        ? `Nouveau · ${room.neighborhood.split(',')[0]}`
        : `${room.neighborhood.split(',')[0]} · ${relativeTime}`;

  const handleCopyShareText = async () => {
    try {
      await navigator.clipboard.writeText(buildRoomShareText(room, appUrl));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handlePrevPhoto = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setActivePhotoIdx((prev) => (prev === 0 ? totalPhotos - 1 : prev - 1));
  };

  const handleNextPhoto = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setActivePhotoIdx((prev) => (prev + 1) % totalPhotos);
  };

  const handleAvatarTap = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (hasActiveStory && room.ownerUid && onOpenAuthorStory) {
      onOpenAuthorStory(room.ownerUid);
      return;
    }
    if (onOpenPublisherProfile) {
      onOpenPublisherProfile(room.ownerUid || '', publisherName);
    } else {
      onInspect(room);
    }
  };

  const handleAuthorNameTap = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (onOpenPublisherProfile) {
      onOpenPublisherProfile(room.ownerUid || '', publisherName);
    } else {
      onInspect(room);
    }
  };

  return (
    <article
      ref={postRef}
      id={isFirstPost ? 'first-feed-post' : undefined}
      className="-mx-2.5 sm:mx-0 bg-lk-surface border-y sm:border border-lk-border sm:rounded-2xl overflow-hidden shadow-[0_6px_24px_rgba(0,0,0,0.32)]"
    >
      {/* Immersive Edge-to-Edge Instagram Media Stage */}
      <div
        className={`relative aspect-[4/5] sm:aspect-[4/4] w-full bg-lk-canvas overflow-hidden touch-pan-y select-none ${
          totalPhotos > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : ''
        }`}
        {...swipeHandlers}
      >
        <button
          type="button"
          onClick={() => {
            if (consumeDidSwipe()) return;
            onInspect(room);
          }}
          className="block w-full h-full text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#FDE68A]"
          aria-label={`Ouvrir l'annonce ${room.title}`}
        >
          {totalPhotos > 0 ? (
            <div
              className={`flex w-full h-full ${
                isDragging ? 'transition-none' : 'transition-transform duration-300 ease-out'
              }`}
              style={{ transform: `translate3d(calc(-${safeIdx * 100}% + ${dragOffsetX}px), 0, 0)` }}
            >
              {allPhotos.map((photoUrl, idx) => (
                <div key={`${room.id}-slide-${idx}`} className="w-full h-full shrink-0">
                  {!failedPhotoMap[idx] && photoUrl ? (
                    <img
                      src={photoUrl}
                      alt={`${room.title} à ${room.neighborhood} — photo ${idx + 1}`}
                      loading={idx === 0 ? 'eager' : 'lazy'}
                      draggable={false}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedPhotoMap((prev) => ({ ...prev, [idx]: true }))
                      }
                      className="w-full h-full object-cover select-none pointer-events-none"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-6 bg-gradient-to-br from-[#0F4C3A] to-[#082B20] text-white">
                      <BedDouble className="w-10 h-10 mb-2 text-[#FDE68A]" />
                      <span className="text-sm font-medium text-center">{room.title}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 bg-gradient-to-br from-[#0F4C3A] to-[#082B20] text-white">
              <BedDouble className="w-10 h-10 mb-2 text-[#FDE68A]" />
              <span className="text-sm font-medium text-center">{room.title}</span>
            </div>
          )}

          {/* Top & Bottom Contrast Scrims (guarantee legibility on any photo) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/72 via-black/32 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/78 via-black/28 to-transparent"
          />

          {/* Bottom-left subtle price & location caption inside media */}
          <div className="absolute bottom-3 left-3.5 right-16 flex flex-col gap-0.5 text-white">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-base sm:text-lg font-bold tracking-tight text-white tabular-nums drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
                {formatFcfa(room.priceMonthFcfa)}
                <span className="font-sans text-[11px] font-medium text-white/85"> / mois</span>
              </span>
              {room.videoUrl && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/55 backdrop-blur-xs text-[#FDE68A] text-[10.5px] font-semibold">
                  <Video className="w-3 h-3" aria-hidden="true" />
                  <span>
                    {room.videoDurationSec && room.videoDurationSec > 0
                      ? `Vidéo · ${room.videoDurationSec}s`
                      : 'Vidéo'}
                  </span>
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-white/92 font-medium truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
              <MapPin className="w-3 h-3 text-[#FDE68A] shrink-0" aria-hidden="true" />
              <span className="truncate">
                {room.neighborhood}
                {room.locationDetails ? ` — ${room.locationDetails}` : ''}
              </span>
            </div>
          </div>
        </button>

        {/* INSTAGRAM OVERLAY TOP BAR (Avatar + Verified Name + Subline + Suivre + More Menu) */}
        <div
          className="absolute top-0 inset-x-0 z-20 px-3 sm:px-3.5 pt-3 pb-2 flex items-center justify-between gap-2.5"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleAvatarTap}
              aria-label={
                hasActiveStory
                  ? `Voir la story de ${publisherName}`
                  : `Ouvrir le profil de ${publisherName}`
              }
              className={`shrink-0 rounded-full cursor-pointer transition-transform active:scale-95 ${
                hasActiveStory
                  ? 'p-[2px] bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] shadow-md'
                  : 'ring-1 ring-white/40 shadow-sm'
              }`}
            >
              <span
                className={`block rounded-full ${hasActiveStory ? 'p-[1.5px] bg-black/75' : ''}`}
              >
                <PublisherAvatar
                  name={publisherName}
                  size="sm"
                  photoUrl={publisherPhotoUrl}
                />
              </span>
            </button>

            <button
              type="button"
              onClick={handleAuthorNameTap}
              className="min-w-0 text-left cursor-pointer group/author"
            >
              <div className="flex items-center gap-1 min-w-0">
                <span className="text-[13.5px] font-bold text-white truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)] group-hover/author:underline">
                  {publisherName}
                </span>
                {room.verifiedOnSite && (
                  <BadgeCheck
                    className="w-4 h-4 text-[#3897F0] fill-[#3897F0]/20 shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]"
                    aria-hidden="true"
                  />
                )}
              </div>
              <p className="text-[11.5px] text-white/90 font-normal truncate leading-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]">
                {headerSubline}
              </p>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canFollowOwner && room.ownerUid && onToggleFollowOwner && (
              <div ref={followRef} className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!isFollowingOwner) {
                      onToggleFollowOwner(room.ownerUid!, publisherName);
                    } else {
                      setUnfollowConfirmOpen((prev) => !prev);
                    }
                  }}
                  aria-pressed={isFollowingOwner}
                  aria-expanded={isFollowingOwner ? unfollowConfirmOpen : undefined}
                  className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap backdrop-blur-xs transition-colors cursor-pointer inline-flex items-center gap-1 ${
                    isFollowingOwner
                      ? 'bg-white/20 border border-white/55 text-white hover:bg-white/30'
                      : 'bg-black/25 border border-white/85 text-white hover:bg-white/15'
                  }`}
                >
                  {isFollowingOwner ? (
                    <>
                      <UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Abonné</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Suivre</span>
                    </>
                  )}
                </button>

                {isFollowingOwner && unfollowConfirmOpen && (
                  <div
                    role="menu"
                    onClick={(e) => e.stopPropagation()}
                    className="absolute right-0 top-[calc(100%+6px)] z-40 w-44 bg-lk-surface border border-lk-border rounded-xl shadow-[0_12px_32px_rgba(0,0,0,0.55)] p-1.5"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={(e) => {
                        e.stopPropagation();
                        setUnfollowConfirmOpen(false);
                        onToggleFollowOwner(room.ownerUid!, publisherName);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-lk-danger-text hover:bg-lk-danger-bg/80 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <UserMinus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Ne plus suivre</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={(e) => {
                        e.stopPropagation();
                        setUnfollowConfirmOpen(false);
                      }}
                      className="w-full mt-0.5 flex items-center justify-center px-3 py-1.5 text-[11px] font-medium text-lk-ink-muted hover:bg-lk-track rounded-lg transition-colors cursor-pointer"
                    >
                      Annuler
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Top-right Instagram `···` Options Popover */}
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen((prev) => !prev);
                }}
                aria-label="Options de la publication"
                aria-expanded={menuOpen}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full text-white hover:bg-black/35 transition-colors cursor-pointer"
              >
                <MoreHorizontal className="w-5 h-5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 top-[calc(100%+4px)] z-40 w-52 bg-lk-surface border border-lk-border rounded-xl shadow-[0_14px_36px_rgba(0,0,0,0.55)] p-1.5 text-xs text-lk-ink"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onInspect(room);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-lk-track font-medium cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-lk-accent shrink-0" />
                    <span>Ouvrir l’annonce</span>
                  </button>

                  {(room.locationDetails || room.locationCoords) && (
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-lk-track font-medium"
                    >
                      <MapPin className="w-3.5 h-3.5 text-lk-accent shrink-0" />
                      <span>Voir sur la carte</span>
                    </a>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      void handleCopyShareText();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-lk-track font-medium cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-lk-accent shrink-0" />
                        <span className="text-lk-accent">Texte copié</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-lk-ink-muted shrink-0" />
                        <span>Copier l’annonce</span>
                      </>
                    )}
                  </button>

                  {isAdmin && room.inFirestore && onToggleVerified && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onToggleVerified(room);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-lk-track font-medium text-lk-accent cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>{room.verifiedOnSite ? 'Retirer vérif.' : 'Vérifier sur place'}</span>
                    </button>
                  )}

                  {canManage && onEdit && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onEdit(room);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-lk-track font-medium cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5 text-lk-accent shrink-0" />
                      <span>Modifier</span>
                    </button>
                  )}

                  {canManage && onToggleAvailability && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onToggleAvailability(room);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-lk-track font-medium cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5 text-lk-ok shrink-0" />
                      <span>{room.available ? 'Marquer occupée' : 'Marquer libre'}</span>
                    </button>
                  )}

                  {canManage && onDelete && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onDelete(room);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-lk-danger-bg/80 font-medium text-lk-danger-text cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Supprimer</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Multi-photo counter & carousel navigation */}
        {totalPhotos > 1 && (
          <>
            <span className="pointer-events-none absolute top-14 right-3 z-10 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-sm text-white text-[11px] font-mono tabular-nums">
              {safeIdx + 1}/{totalPhotos}
            </span>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={handlePrevPhoto}
              aria-label="Photo précédente"
              className="hidden sm:flex absolute left-2.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-black/50 hover:bg-black/75 text-white items-center justify-center backdrop-blur-xs transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={handleNextPhoto}
              aria-label="Photo suivante"
              className="hidden sm:flex absolute right-2.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-black/50 hover:bg-black/75 text-white items-center justify-center backdrop-blur-xs transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <div className="pointer-events-none absolute bottom-1.5 inset-x-0 z-10 flex items-center justify-center gap-1">
              {allPhotos.slice(0, 8).map((_, idx) => (
                <span
                  key={`${room.id}-fdot-${idx}`}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === safeIdx ? 'w-4 bg-white' : 'w-1.5 bg-white/50'
                  }`}
                />
              ))}
            </div>
          </>
        )}

        {/* Instagram-style Bottom-Right Circular Speaker / Music Toggle */}
        {isValidYouTubeVideoId(room.youtubeVideoId) && (() => {
          const ytId = room.youtubeVideoId!.trim();
          return (
            <>
              <div
                className="absolute bottom-3 right-3 z-20 flex items-center gap-2"
                onPointerDown={(e) => e.stopPropagation()}
              >
                {playingMusic && (
                  <span className="max-w-[165px] inline-flex items-center gap-1.5 pl-1.5 pr-2.5 py-1 rounded-full bg-black/70 border border-white/15 backdrop-blur-sm text-white text-[11px] font-medium shadow-md">
                    <img
                      src={getYouTubeThumbnailUrl(ytId)}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-4 h-4 rounded-full object-cover shrink-0"
                    />
                    <Music2 className="w-3 h-3 text-[#FDE68A] shrink-0 animate-pulse" />
                    <span className="truncate">{room.youtubeTitle || 'Musique'}</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPlayingMusic((p) => !p);
                  }}
                  aria-label={playingMusic ? 'Couper le son' : 'Activer la musique de l’annonce'}
                  className="w-8 h-8 rounded-full bg-black/65 hover:bg-black/85 border border-white/20 backdrop-blur-sm text-white flex items-center justify-center shadow-md cursor-pointer transition-colors"
                >
                  {playingMusic ? (
                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <VolumeX className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              {playingMusic && (
                <iframe
                  ref={ytIframeRef}
                  title={`Musique · ${room.youtubeTitle || room.title}`}
                  src={buildYouTubeEmbedUrl(ytId, {
                    autoplay: true,
                    muted: false,
                    loop: true,
                    controls: false,
                  })}
                  onLoad={() => {
                    const sendListen = () => {
                      try {
                        ytIframeRef.current?.contentWindow?.postMessage(
                          JSON.stringify({ event: 'listening', id: `room-post-${room.id}` }),
                          '*'
                        );
                      } catch {
                        // Ignore cross-origin frame messaging errors before load
                      }
                    };
                    sendListen();
                    window.setTimeout(sendListen, 350);
                  }}
                  allow="autoplay; encrypted-media; picture-in-picture"
                  className="pointer-events-none absolute -left-[9999px] -top-[9999px] w-[200px] h-[200px] opacity-0 border-0"
                  aria-hidden="true"
                />
              )}
            </>
          );
        })()}
      </div>

      {/* INSTAGRAM ACTION BAR BELOW MEDIA (Heart, Chat/Visiter, Send, WhatsApp + Bookmark right) */}
      <div className="px-3 sm:px-4 pt-1.5 pb-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <button
            type="button"
            onClick={() => onToggleLike?.(room)}
            aria-pressed={isLiked}
            aria-label={isLiked ? "Retirer le J'aime" : "Aimer cette annonce"}
            className="min-h-[44px] inline-flex items-center gap-1.5 text-lk-ink hover:opacity-80 transition-opacity cursor-pointer"
          >
            <Heart
              className={`w-[23px] h-[23px] shrink-0 transition-transform active:scale-125 ${
                isLiked ? 'fill-[#FF3040] text-[#FF3040]' : 'text-lk-ink'
              }`}
              strokeWidth={1.9}
              aria-hidden="true"
            />
            {likeCount > 0 && (
              <span className="text-[13.5px] font-semibold tabular-nums text-lk-ink">
                {likeCount}
              </span>
            )}
          </button>

          {onOpenChat ? (
            <button
              type="button"
              onClick={() => onOpenChat(room)}
              aria-label="Ouvrir le chat de l'annonce"
              className="min-h-[44px] inline-flex items-center gap-1.5 text-lk-ink hover:text-lk-accent transition-colors cursor-pointer"
            >
              <MessageCircle className="w-[22px] h-[22px] shrink-0" strokeWidth={1.9} aria-hidden="true" />
              <span className="text-[13px] font-semibold">Chat</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onRentRequest(room)}
              aria-label="Demander une visite"
              className="min-h-[44px] inline-flex items-center gap-1.5 text-lk-ink hover:text-lk-accent transition-colors cursor-pointer"
            >
              <MessageCircle className="w-[22px] h-[22px] shrink-0" strokeWidth={1.9} aria-hidden="true" />
              <span className="text-[13px] font-semibold">Visiter</span>
            </button>
          )}

          <a
            href={shareUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              void handleVerifiedAnchorShare(
                e,
                {
                  title: room.title,
                  text: buildRoomShareText(room, appUrl),
                  url: resolvePublicShareUrl(appUrl),
                },
                (channel) => {
                  onShare?.(room, channel);
                }
              );
            }}
            aria-label="Partager cette annonce"
            className="min-h-[44px] inline-flex items-center gap-1.5 text-lk-ink hover:text-lk-accent transition-colors"
          >
            <Send className="w-[21px] h-[21px] shrink-0 -rotate-6" strokeWidth={1.9} aria-hidden="true" />
            {shareCount > 0 && (
              <span className="text-[13.5px] font-semibold tabular-nums text-lk-ink">
                {shareCount}
              </span>
            )}
          </a>

          <a
            href={contactUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onContactTrack?.(room)}
            className="min-h-[44px] inline-flex items-center gap-1 text-xs font-semibold text-lk-ok hover:opacity-85 transition-opacity whitespace-nowrap"
          >
            <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>WhatsApp</span>
          </a>
        </div>

        <button
          type="button"
          onClick={() => onToggleSave?.(room)}
          aria-pressed={isSaved}
          aria-label={isSaved ? "Retirer des annonces enregistrées" : "Enregistrer l'annonce"}
          className="min-h-[44px] min-w-[44px] flex items-center justify-end text-lk-ink hover:opacity-80 transition-opacity cursor-pointer"
        >
          <Bookmark
            className={`w-[22px] h-[22px] transition-transform active:scale-110 ${
              isSaved ? 'fill-lk-accent text-lk-accent' : 'text-lk-ink'
            }`}
            strokeWidth={1.9}
            aria-hidden="true"
          />
        </button>
      </div>

      {/* INSTAGRAM INLINE CAPTION & SPECS BLOCK */}
      <div className="px-3.5 sm:px-4 pb-3.5 space-y-1.5">
        {/* Inline bold publisher name + title & description (... plus) */}
        <div className="text-[13.5px] sm:text-sm text-lk-ink leading-snug">
          <div className={expandedText ? '' : 'line-clamp-2'}>
            <button
              type="button"
              onClick={() => {
                if (onOpenPublisherProfile) {
                  onOpenPublisherProfile(room.ownerUid || '', publisherName);
                } else {
                  onInspect(room);
                }
              }}
              className="font-bold text-lk-ink hover:text-lk-accent mr-1.5 cursor-pointer inline"
            >
              {publisherName}
            </button>
            <span
              onClick={() => onInspect(room)}
              className="font-semibold text-lk-ink cursor-pointer hover:underline"
            >
              {room.title}
            </span>
            {room.description ? (
              <span className="text-lk-ink/88 font-normal"> — {room.description}</span>
            ) : null}
          </div>
          {hasLongCaption && (
            <button
              type="button"
              onClick={() => setExpandedText((v) => !v)}
              className="text-xs font-medium text-lk-ink-muted hover:text-lk-ink cursor-pointer mt-0.5"
            >
              {expandedText ? 'moins' : '... plus'}
            </button>
          )}
        </div>

        {/* Clean Unboxed Key Specs + Timestamp + Open Link */}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11.5px] text-lk-ink-muted tabular-nums pt-0.5">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span>{ROOM_CATEGORY_LABELS[room.category]}</span>
            <span aria-hidden="true">·</span>
            <span>{room.surfaceM2} m²</span>
            <span aria-hidden="true">·</span>
            <span className={room.available ? 'text-lk-ok font-semibold' : 'text-lk-danger-text font-semibold'}>
              {room.available ? 'Disponible' : 'Occupée'}
            </span>
            {proximityLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-lk-accent font-medium">{proximityLabel}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{relativeTime}</span>
          </div>

          <button
            type="button"
            onClick={() => onInspect(room)}
            className="font-semibold text-lk-accent hover:underline whitespace-nowrap cursor-pointer"
          >
            Voir l’annonce →
          </button>
        </div>
      </div>

      {/* Admin-only quick landlord bar */}
      {isAdmin && (hasLandlordPhone || canAdminChatOwner) && (
        <div className="px-3.5 sm:px-4 py-2.5 bg-lk-surface-soft border-t border-lk-border flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="min-w-0">
            <span className="text-lk-ink-muted">Propriétaire : </span>
            <strong className="text-lk-ink">{room.contactName || publisherName}</strong>
            {hasLandlordPhone && (
              <span className="ml-2 font-mono font-semibold text-lk-accent tabular-nums">
                {formatPhoneDisplay(room.contactPhone)}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {canAdminChatOwner && (
              <button
                type="button"
                onClick={() => onAdminChatOwner?.(room.ownerUid!, room.contactName || publisherName, room)}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#193A2E] hover:bg-[#214B3C] border border-[#2A5947] text-white text-[11px] font-semibold rounded-lg cursor-pointer"
              >
                <MessageSquare className="w-3 h-3" aria-hidden="true" />
                <span>Chat publieur</span>
              </button>
            )}
            {hasLandlordPhone && (
              <>
                <a
                  href={buildAdminToLandlordWhatsappUrl(room, appUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#15803D] text-white text-[11px] font-semibold rounded-lg"
                >
                  <MessageCircle className="w-3 h-3" aria-hidden="true" />
                  <span>WA</span>
                </a>
                <a
                  href={buildAdminToLandlordSmsUrl(room, appUrl)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#0284C7] text-white text-[11px] font-semibold rounded-lg"
                >
                  <MessageSquareText className="w-3 h-3" aria-hidden="true" />
                  <span>SMS</span>
                </a>
                <a
                  href={buildTelHref(room.contactPhone)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-lk-surface border border-lk-border text-lk-ink hover:bg-lk-track text-[11px] font-semibold rounded-lg"
                >
                  <Phone className="w-3 h-3 text-lk-accent" aria-hidden="true" />
                  <span>Appeler</span>
                </a>
              </>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
