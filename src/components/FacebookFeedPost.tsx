import { useEffect, useRef, useState, type MouseEvent } from 'react';
import {
  BadgeCheck,
  BedDouble,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Heart,
  MapPin,
  MessageCircle,
  MessageSquare,
  MessageSquareText,
  Music2,
  Pencil,
  Phone,
  Play,
  Share2,
  ShieldCheck,
  Square,
  Trash2,
  Video,
} from 'lucide-react';
import { FollowOwnerButton } from './FollowOwnerButton';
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
  proximityLabel?: string | null;
  recommendationReason?: string | null;
  isRecent?: boolean;
  isFirstPost?: boolean;
  isLiked?: boolean;
  likeCount?: number;
  shareCount?: number;
  isFollowingOwner?: boolean;
  canFollowOwner?: boolean;
  onInspect: (room: Room) => void;
  onRentRequest: (room: Room) => void;
  onOpenChat?: (room: Room) => void;
  onOpenPublisherProfile?: (ownerUid: string, ownerName: string) => void;
  onAdminChatOwner?: (ownerUid: string, ownerName: string, room: Room) => void;
  onContactTrack?: (room: Room) => void;
  onToggleLike?: (room: Room) => void;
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
  proximityLabel,
  recommendationReason,
  isRecent,
  isFirstPost = false,
  isLiked = false,
  likeCount = 0,
  shareCount = 0,
  isFollowingOwner = false,
  canFollowOwner = false,
  onInspect,
  onRentRequest,
  onOpenChat,
  onOpenPublisherProfile,
  onAdminChatOwner,
  onContactTrack,
  onToggleLike,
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

  const postRef = useRef<HTMLElement | null>(null);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const visibleSinceRef = useRef<number | null>(null);
  const onDwellRef = useRef(onDwell);
  const roomRef = useRef(room);

  useEffect(() => {
    onDwellRef.current = onDwell;
    roomRef.current = room;
  }, [onDwell, room]);

  useEffect(() => {
    if (!playingMusic) return;
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== ytIframeRef.current?.contentWindow) return;
      if (
        typeof event.origin === 'string' &&
        !event.origin.includes('youtube-nocookie.com') &&
        !event.origin.includes('youtube.com')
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
  const hasLongDesc = (room.description || '').trim().length > 150;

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

  return (
    <article
      ref={postRef}
      id={isFirstPost ? 'first-feed-post' : undefined}
      className="bg-white border border-[#E4E7E5] rounded-2xl overflow-hidden shadow-[0_2px_12px_rgba(20,23,26,0.05)]"
    >
      {/* Branded Listing Header (matches top page header with logo background) */}
      <div className="relative overflow-hidden bg-[#0B3A2C] border-b border-[#FDE68A]/35 px-4 sm:px-5 pt-3.5 pb-3.5 flex items-center justify-between gap-3">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <img
            src="/logo-labyrinthe-kolda.png"
            alt=""
            className="w-full h-full object-cover object-[50%_42%] scale-125 blur-[4px] brightness-90 saturate-125 select-none"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#062118]/84 via-[#0F4C3A]/66 to-[#062118]/84" />
        </div>

        <button
          type="button"
          onClick={() => {
            if (onOpenPublisherProfile) {
              onOpenPublisherProfile(room.ownerUid || '', publisherName);
            } else {
              onInspect(room);
            }
          }}
          className="relative z-10 flex items-center gap-3 min-w-0 text-left cursor-pointer group/pub"
        >
          <span className="rounded-full ring-2 ring-[#FDE68A]/85 shadow-md shrink-0">
            <PublisherAvatar
              name={publisherName}
              size="md"
              photoUrl={publisherPhotoUrl}
            />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-sm sm:text-[15px] font-bold text-white truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)] group-hover/pub:text-[#FDE68A] transition-colors">
                {publisherName}
              </span>
              {room.verifiedOnSite && (
                <BadgeCheck
                  className="w-4 h-4 text-[#38BDF8] shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="mt-0.5 text-xs text-white/92 font-medium flex flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-snug drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]">
              <span>{relativeTime}</span>
              <span className="text-white/55" aria-hidden="true">·</span>
              <span className="truncate max-w-[170px] text-white font-medium">
                {room.neighborhood.split(',')[0]}
              </span>
              {proximityLabel && (
                <>
                  <span className="text-white/55" aria-hidden="true">·</span>
                  <span className="text-[#FDE68A] font-semibold">{proximityLabel}</span>
                </>
              )}
              <span className="text-white/55" aria-hidden="true">·</span>
              <span
                className={
                  room.available
                    ? 'text-[#86EFAC] font-semibold'
                    : 'text-[#FCA5A5] font-semibold'
                }
              >
                {room.available ? 'Disponible' : 'Occupée'}
              </span>
            </div>
          </div>
        </button>

        <div className="relative z-10 flex items-center gap-2 shrink-0">
          {canFollowOwner && room.ownerUid && onToggleFollowOwner && (
            <FollowOwnerButton
              ownerUid={room.ownerUid}
              ownerName={publisherName}
              isFollowing={isFollowingOwner}
              onToggle={onToggleFollowOwner}
              size="sm"
              tone="dark"
            />
          )}
        </div>
      </div>

      {/* Subtle behavioral context strip */}
      {recommendationReason && (
        <div className="px-4 sm:px-5 py-1.5 bg-[#F4F8F6] border-b border-[#E4E7E5] flex items-center justify-between gap-2 text-[11px] font-medium text-[#0F4C3A]">
          <span className="truncate">{recommendationReason}</span>
          {isRecent && (
            <span className="font-semibold text-[#8C3B2B] shrink-0 whitespace-nowrap">
              Nouveau
            </span>
          )}
        </div>
      )}

      {/* Facebook Post Text & Key Pricing */}
      <div className="px-4 sm:px-5 pt-3.5 pb-3.5 space-y-2.5">
        <button
          type="button"
          onClick={() => onInspect(room)}
          className="block w-full text-left cursor-pointer group/title"
        >
          <h3 className="text-base sm:text-lg font-bold text-[#14171A] leading-snug group-hover/title:text-[#0F4C3A] transition-colors">
            {room.title}
          </h3>
        </button>

        <div className="text-sm sm:text-[15px] text-[#14171A]/90 leading-relaxed">
          <p className={expandedText ? '' : 'line-clamp-3'}>{room.description}</p>
          {hasLongDesc && (
            <button
              type="button"
              onClick={() => setExpandedText((v) => !v)}
              className="mt-0.5 text-xs font-semibold text-[#0F4C3A] hover:underline cursor-pointer"
            >
              {expandedText ? 'Voir moins' : 'Voir plus'}
            </button>
          )}
        </div>

        {/* Clean Unboxed Price & Specs Row */}
        <div className="pt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs sm:text-[13px] text-[#525C58] tabular-nums">
          <span className="font-mono text-lg sm:text-xl font-bold text-[#0F4C3A]">
            {formatFcfa(room.priceMonthFcfa)}
            <span className="text-xs font-sans font-medium text-[#525C58]"> / mois</span>
          </span>
          {room.priceNightFcfa > 0 && (
            <span className="font-mono text-xs sm:text-sm font-semibold text-[#14171A]">
              {formatFcfa(room.priceNightFcfa)} / nuit
            </span>
          )}
          <span aria-hidden="true">·</span>
          <span>{ROOM_CATEGORY_LABELS[room.category]}</span>
          <span aria-hidden="true">·</span>
          <span>{room.surfaceM2} m²</span>
          <span aria-hidden="true">·</span>
          <span>
            {room.capacity} {room.capacity > 1 ? 'pers.' : 'pers.'}
          </span>
          {room.amenities.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[260px]">
                {room.amenities.slice(0, 3).join(', ')}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Edge-to-edge Facebook Media Stage (swipe strictly inside the photo area) */}
      <div
        className={`relative aspect-[4/4] sm:aspect-[4/3] w-full bg-[#14171A] overflow-hidden border-y border-[#E4E7E5] touch-pan-y select-none ${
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
              style={{ transform: `translateX(calc(-${safeIdx * 100}% + ${dragOffsetX}px))` }}
            >
              {allPhotos.map((photoUrl, idx) => (
                <div key={`${room.id}-slide-${idx}`} className="w-full h-full shrink-0">
                  {!failedPhotoMap[idx] && photoUrl ? (
                    <img
                      src={photoUrl}
                      alt={`${room.title} à ${room.neighborhood} — photo ${idx + 1}`}
                      loading={idx === 0 ? 'lazy' : 'eager'}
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

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/70 via-black/20 to-transparent"
          />

          <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
            {room.verifiedOnSite && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/60 backdrop-blur-sm text-white text-[11px] font-semibold">
                <ShieldCheck className="w-3.5 h-3.5 text-[#6EE7B7]" aria-hidden="true" />
                <span>Vérifié sur place</span>
              </span>
            )}
            {room.videoUrl && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/60 backdrop-blur-sm text-[#FDE68A] text-[11px] font-semibold">
                <Video className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Vidéo</span>
              </span>
            )}
          </div>

          <div className="absolute bottom-2.5 left-3.5 right-3.5 flex items-center justify-between gap-2 text-white text-xs">
            <span className="truncate font-medium drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]">
              {room.neighborhood}
              {room.locationDetails ? ` — ${room.locationDetails}` : ''}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white/92 text-[#0F4C3A] font-semibold text-[11px] shrink-0 whitespace-nowrap shadow-sm">
              Voir l’annonce
            </span>
          </div>
        </button>

        {totalPhotos > 1 && (
          <>
            <span className="pointer-events-none absolute top-3 right-3 px-2 py-0.5 rounded-lg bg-black/60 backdrop-blur-sm text-white text-[11px] font-mono tabular-nums">
              {safeIdx + 1}/{totalPhotos}
            </span>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={handlePrevPhoto}
              aria-label="Photo précédente"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center backdrop-blur-xs transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={handleNextPhoto}
              aria-label="Photo suivante"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/50 hover:bg-black/75 text-white flex items-center justify-center backdrop-blur-xs transition-colors cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
            <div className="pointer-events-none absolute bottom-1.5 inset-x-0 flex items-center justify-center gap-1">
              {allPhotos.slice(0, 8).map((_, idx) => (
                <span
                  key={`${room.id}-fdot-${idx}`}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === safeIdx ? 'w-4 bg-[#FDE68A]' : 'w-1.5 bg-white/55'
                  }`}
                />
              ))}
            </div>
          </>
        )}

        {isValidYouTubeVideoId(room.youtubeVideoId) && (() => {
          const ytId = room.youtubeVideoId!.trim();
          return (
            <>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setPlayingMusic((p) => !p);
                }}
                aria-label={playingMusic ? 'Arrêter la chanson' : 'Écouter la chanson de l’annonce'}
                className="absolute bottom-11 left-3 z-10 max-w-[calc(100%-24px)] inline-flex items-center gap-1.5 pl-1.5 pr-2.5 py-1 rounded-full bg-black/70 hover:bg-black/85 border border-white/15 backdrop-blur-sm text-white text-[11px] font-medium shadow-md cursor-pointer"
              >
                <img
                  src={getYouTubeThumbnailUrl(ytId)}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-5 h-5 rounded-full object-cover shrink-0 border border-white/30"
                />
                <Music2
                  className={`w-3.5 h-3.5 text-[#FDE68A] shrink-0 ${playingMusic ? 'animate-pulse' : ''}`}
                  aria-hidden="true"
                />
                <span className="truncate">{room.youtubeTitle || 'Musique'}</span>
                <span className="text-[10px] text-white/75 shrink-0">
                  Complète
                </span>
                <span className="w-5 h-5 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                  {playingMusic ? (
                    <Square className="w-2.5 h-2.5 fill-white text-white" aria-hidden="true" />
                  ) : (
                    <Play className="w-2.5 h-2.5 fill-white text-white ml-0.5" aria-hidden="true" />
                  )}
                </span>
              </button>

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

      {/* Admin-only quick landlord bar */}
      {isAdmin && (hasLandlordPhone || canAdminChatOwner) && (
        <div className="px-4 py-2.5 bg-[#F4F8F6] border-b border-[#E4E7E5] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="min-w-0">
            <span className="text-[#525C58]">Propriétaire : </span>
            <strong className="text-[#14171A]">{room.contactName || publisherName}</strong>
            {hasLandlordPhone && (
              <span className="ml-2 font-mono font-semibold text-[#0F4C3A] tabular-nums">
                {formatPhoneDisplay(room.contactPhone)}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {canAdminChatOwner && (
              <button
                type="button"
                onClick={() => onAdminChatOwner?.(room.ownerUid!, room.contactName || publisherName, room)}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#14171A] text-white text-[11px] font-semibold rounded-lg cursor-pointer"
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
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#DCE7E1] text-[#14171A] text-[11px] font-semibold rounded-lg"
                >
                  <Phone className="w-3 h-3 text-[#0F4C3A]" aria-hidden="true" />
                  <span>Appeler</span>
                </a>
              </>
            )}
          </div>
        </div>
      )}

      {/* Public Exact Engagement Counter Strip */}
      <div className="px-4 py-2 border-b border-[#F1F3F2] flex items-center justify-between gap-3 text-xs text-[#525C58] tabular-nums">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Heart
            className={`w-3.5 h-3.5 ${
              likeCount > 0 || isLiked ? 'fill-[#B91C1C] text-[#B91C1C]' : 'text-[#8C9691]'
            }`}
            aria-hidden="true"
          />
          <span>
            <strong className="font-bold text-[#14171A]">{likeCount}</strong> J&apos;aime
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Share2 className="w-3.5 h-3.5 text-[#0F4C3A]" aria-hidden="true" />
          <span>
            <strong className="font-bold text-[#14171A]">{shareCount}</strong>{' '}
            {shareCount > 1 ? 'partages' : 'partage'}
          </span>
        </span>
      </div>

      {/* Facebook-style Action Footer */}
      <div className="px-2 sm:px-3 py-1.5 grid grid-cols-4 gap-1 border-b border-[#F1F3F2]">
        <button
          type="button"
          onClick={() => onToggleLike?.(room)}
          aria-pressed={isLiked}
          className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
            isLiked
              ? 'text-[#B91C1C] bg-[#FEF2F2]'
              : 'text-[#525C58] hover:bg-[#F7F8F7] hover:text-[#14171A]'
          }`}
        >
          <Heart
            className={`w-4 h-4 shrink-0 ${isLiked ? 'fill-[#B91C1C] text-[#B91C1C]' : ''}`}
            aria-hidden="true"
          />
          <span className="truncate tabular-nums">
            {isLiked ? 'Aimé' : "J'aime"} · {likeCount}
          </span>
        </button>

        {onOpenChat ? (
          <button
            type="button"
            onClick={() => onOpenChat(room)}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl text-xs font-semibold text-[#0F4C3A] hover:bg-[#0F4C3A]/10 transition-colors cursor-pointer"
          >
            <MessageSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">Chat</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onRentRequest(room)}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl text-xs font-semibold text-[#0F4C3A] hover:bg-[#0F4C3A]/10 transition-colors cursor-pointer"
          >
            <MessageSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">Visiter</span>
          </button>
        )}

        <a
          href={contactUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onContactTrack?.(room)}
          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl text-xs font-semibold text-[#15803D] hover:bg-[#15803D]/10 transition-colors"
        >
          <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="truncate">WhatsApp</span>
        </a>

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
          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl text-xs font-semibold text-[#525C58] hover:bg-[#F7F8F7] hover:text-[#14171A] transition-colors"
        >
          <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="truncate tabular-nums">Partager · {shareCount}</span>
        </a>
      </div>

      {/* Quiet Secondary Footer (Maps / Copy / Owner Controls) */}
      <div className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#525C58]">
        <div className="flex items-center gap-3">
          {(room.locationDetails || room.locationCoords) && (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:text-[#0F4C3A] font-medium"
            >
              <MapPin className="w-3.5 h-3.5 text-[#0F4C3A]" aria-hidden="true" />
              <span>Carte</span>
            </a>
          )}
          <button
            type="button"
            onClick={handleCopyShareText}
            className="inline-flex items-center gap-1 hover:text-[#14171A] font-medium cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#0F4C3A]" aria-hidden="true" />
                <span className="text-[#0F4C3A]">Texte copié</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copier</span>
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isAdmin && room.inFirestore && onToggleVerified && (
            <button
              type="button"
              onClick={() => onToggleVerified(room)}
              className="font-medium text-[#0F4C3A] hover:underline cursor-pointer"
            >
              {room.verifiedOnSite ? 'Retirer vérif.' : 'Vérifier'}
            </button>
          )}
          {canManage && onEdit && (
            <button
              type="button"
              onClick={() => onEdit(room)}
              className="inline-flex items-center gap-1 font-medium text-[#0F4C3A] hover:underline cursor-pointer"
            >
              <Pencil className="w-3 h-3" aria-hidden="true" />
              <span>Modifier</span>
            </button>
          )}
          {canManage && onToggleAvailability && (
            <button
              type="button"
              onClick={() => onToggleAvailability(room)}
              className="font-medium text-[#525C58] hover:text-[#14171A] underline underline-offset-2 cursor-pointer"
            >
              {room.available ? 'Occupée' : 'Libre'}
            </button>
          )}
          {canManage && onDelete && (
            <button
              type="button"
              onClick={() => onDelete(room)}
              className="p-1 text-[#525C58] hover:text-[#8C3B2B] cursor-pointer"
              aria-label={`Supprimer ${room.title}`}
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onInspect(room)}
            className="font-semibold text-[#0F4C3A] hover:underline cursor-pointer"
          >
            Ouvrir l’annonce →
          </button>
        </div>
      </div>
    </article>
  );
}
