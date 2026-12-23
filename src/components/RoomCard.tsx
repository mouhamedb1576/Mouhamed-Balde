import { useEffect, useState, type MouseEvent } from 'react';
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
  Pencil,
  Phone,
  Share2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { FollowOwnerButton } from './FollowOwnerButton';
import { getPublicPublisherName, PublisherAvatar } from './PublisherAvatar';
import { usePhotoSwipe } from '../hooks/usePhotoSwipe';
import {
  COORDINATOR_WHATSAPP_DISPLAY,
  COORDINATOR_WHATSAPP_LOCAL,
  ROOM_CATEGORY_LABELS,
  type Room,
  type RoomShareChannel,
} from '../types';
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

interface RoomCardProps {
  room: Room;
  appUrl: string;
  isAdmin: boolean;
  canManage: boolean;
  currentUserUid?: string | null;
  publisherPhotoUrl?: string | null;
  proximityLabel?: string | null;
  recommendationReason?: string | null;
  isRecent?: boolean;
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
  onToggleFollowOwner?: (ownerUid: string, ownerName?: string) => void;
  onEdit?: (room: Room) => void;
  onToggleAvailability?: (room: Room) => void;
  onToggleVerified?: (room: Room) => void;
  onDelete?: (room: Room) => void;
}

export function RoomCard({
  room,
  appUrl,
  isAdmin,
  canManage,
  currentUserUid,
  publisherPhotoUrl,
  proximityLabel,
  recommendationReason,
  isRecent,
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
  onToggleFollowOwner,
  onEdit,
  onToggleAvailability,
  onToggleVerified,
  onDelete,
}: RoomCardProps) {
  const [failedPhotoMap, setFailedPhotoMap] = useState<Record<number, boolean>>({});
  const [copied, setCopied] = useState(false);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);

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
    <article className="group bg-white border border-[#E4E7E5] rounded-2xl overflow-hidden flex flex-col shadow-[0_6px_24px_rgba(20,23,26,0.05)] transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_34px_rgba(15,76,58,0.10)]">
      {/* Branded Card Header (matches top page header with logo background) */}
      <div className="relative overflow-hidden bg-[#0B3A2C] border-b border-[#FDE68A]/35 px-3.5 py-2.5 flex items-center justify-between gap-2.5">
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
          className="relative z-10 flex items-center gap-2.5 min-w-0 text-left cursor-pointer group/pub"
        >
          <span className="rounded-full ring-2 ring-[#FDE68A]/85 shadow-md shrink-0">
            <PublisherAvatar name={publisherName} size="sm" photoUrl={publisherPhotoUrl} />
          </span>
          <div className="min-w-0 leading-tight">
            <div className="flex items-center gap-1">
              <span className="text-xs sm:text-[13px] font-bold text-white truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)] group-hover/pub:text-[#FDE68A] transition-colors">
                {publisherName}
              </span>
              {room.verifiedOnSite && (
                <BadgeCheck
                  className="w-3.5 h-3.5 text-[#38BDF8] shrink-0"
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-white/90 font-medium truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]">
              <span>{room.neighborhood}</span>
              {proximityLabel ? (
                <span className="text-[#FDE68A] font-semibold"> · {proximityLabel}</span>
              ) : null}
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
          <span
            className={`text-[11px] font-semibold shrink-0 whitespace-nowrap drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] ${
              room.available ? 'text-[#86EFAC]' : 'text-[#FCA5A5]'
            }`}
          >
            {room.available ? 'Disponible' : 'Occupée'}
          </span>
        </div>
      </div>
      {recommendationReason && (
        <div className="px-3.5 py-1 bg-[#F4F8F6] border-b border-[#E8EFEA] text-[10.5px] font-medium text-[#0F4C3A] truncate">
          {recommendationReason}
        </div>
      )}

      {/* Full-bleed Instagram-style Media Stage with Swipe Carousel & Price Scrim */}
      <div
        className={`relative aspect-[4/4] sm:aspect-[4/4] w-full bg-[#14171A] overflow-hidden touch-pan-y select-none ${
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
          aria-label={`Voir les détails de ${room.title}`}
        >
          {totalPhotos > 0 ? (
            <div
              className={`flex w-full h-full ${
                isDragging ? 'transition-none' : 'transition-transform duration-300 ease-out'
              }`}
              style={{ transform: `translateX(calc(-${safeIdx * 100}% + ${dragOffsetX}px))` }}
            >
              {allPhotos.map((photoUrl, idx) => (
                <div key={`${room.id}-cslide-${idx}`} className="w-full h-full shrink-0">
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
                      className="w-full h-full object-cover select-none pointer-events-none transition-transform duration-500 group-hover:scale-[1.03]"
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

          {/* Smooth measured contrast scrim with price overlay */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/82 via-black/38 to-transparent"
          />

          {/* Top-left subtle label when verified or recent */}
          {(room.verifiedOnSite || isRecent) && (
            <div className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-sm text-white text-[10px] font-semibold">
              {room.verifiedOnSite ? (
                <>
                  <ShieldCheck className="w-3 h-3 text-[#6EE7B7]" aria-hidden="true" />
                  <span>Vérifié sur place</span>
                </>
              ) : (
                <span className="text-[#FDE68A]">Nouvelle annonce</span>
              )}
            </div>
          )}

          {/* Bottom-left bold price anchor */}
          <div className="absolute bottom-3 left-3.5 right-3.5 flex items-end justify-between gap-2 text-white">
            <div className="min-w-0">
              <div className="flex items-baseline gap-1">
                <span className="font-mono text-2xl font-bold tracking-tight tabular-nums drop-shadow-[0_1px_3px_rgba(0,0,0,0.6)]">
                  {formatFcfa(room.priceMonthFcfa)}
                </span>
                <span className="text-[11px] font-medium text-white/85">/ mois</span>
              </div>
              {room.priceNightFcfa > 0 && (
                <div className="font-mono text-[11px] text-[#FDE68A] tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
                  {formatFcfa(room.priceNightFcfa)} / nuit
                </div>
              )}
            </div>
            <span className="text-[11px] font-medium text-white/90 whitespace-nowrap shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
              {ROOM_CATEGORY_LABELS[room.category]}
            </span>
          </div>
        </button>

        {/* Carousel arrows + counter + dots */}
        {totalPhotos > 1 && (
          <>
            <span className="pointer-events-none absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-sm text-white text-[10px] font-mono tabular-nums">
              {safeIdx + 1}/{totalPhotos}
            </span>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={handlePrevPhoto}
              aria-label="Photo précédente"
              className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center backdrop-blur-xs transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={handleNextPhoto}
              aria-label="Photo suivante"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center backdrop-blur-xs transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <div className="pointer-events-none absolute bottom-1.5 inset-x-0 flex items-center justify-center gap-1">
              {allPhotos.slice(0, 7).map((_, idx) => (
                <span
                  key={`${room.id}-dot-${idx}`}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === safeIdx
                      ? 'w-4 bg-[#FDE68A]'
                      : 'w-1.5 bg-white/55'
                  }`}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* Instagram Icon Action Row */}
      <div className="px-3.5 pt-2.5 pb-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onToggleLike?.(room)}
            aria-pressed={isLiked}
            title={isLiked ? "Retirer J'aime" : "Aimer cette publication"}
            aria-label={`J'aime (${likeCount}) pour ${room.title}`}
            className={`h-9 px-2 rounded-full inline-flex items-center gap-1 text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
              isLiked
                ? 'text-[#B91C1C] bg-[#FEF2F2]'
                : 'text-[#14171A] hover:bg-[#F1F3F2]'
            }`}
          >
            <Heart
              className={`w-[18px] h-[18px] ${isLiked ? 'fill-[#B91C1C] text-[#B91C1C]' : ''}`}
              strokeWidth={1.9}
              aria-hidden="true"
            />
            <span>{likeCount}</span>
          </button>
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
            title="Partager l'annonce"
            aria-label={`Partager ${room.title} (${shareCount} partages)`}
            className="h-9 px-2 rounded-full inline-flex items-center gap-1 text-xs font-semibold text-[#14171A] hover:bg-[#F1F3F2] transition-colors tabular-nums"
          >
            <Share2 className="w-[17px] h-[17px]" strokeWidth={1.9} aria-hidden="true" />
            <span>{shareCount}</span>
          </a>
          {onOpenChat ? (
            <button
              type="button"
              onClick={() => onOpenChat(room)}
              title="Discuter en direct"
              aria-label={`Chat direct pour ${room.title}`}
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#0F4C3A] hover:bg-[#0F4C3A]/10 transition-colors cursor-pointer"
            >
              <MessageSquare className="w-[18px] h-[18px]" strokeWidth={1.9} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onRentRequest(room)}
              title="Laisser mon numéro"
              aria-label="Laisser mon numéro"
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#0F4C3A] hover:bg-[#0F4C3A]/10 transition-colors cursor-pointer"
            >
              <MessageSquare className="w-[18px] h-[18px]" strokeWidth={1.9} aria-hidden="true" />
            </button>
          )}
          <a
            href={contactUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onContactTrack?.(room)}
            title="WhatsApp officiel"
            aria-label={`Contacter sur WhatsApp pour ${room.title}`}
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#15803D] hover:bg-[#15803D]/10 transition-colors"
          >
            <MessageCircle className="w-[18px] h-[18px]" strokeWidth={1.9} aria-hidden="true" />
          </a>
          {(room.locationDetails || room.locationCoords) && (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Voir sur la carte"
              aria-label="Voir la localisation"
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#525C58] hover:bg-[#F1F3F2] hover:text-[#0F4C3A] transition-colors"
            >
              <MapPin className="w-[18px] h-[18px]" strokeWidth={1.9} aria-hidden="true" />
            </a>
          )}
        </div>

        <button
          type="button"
          onClick={handleCopyShareText}
          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#525C58] hover:text-[#14171A] rounded-lg hover:bg-[#F1F3F2] transition-colors cursor-pointer whitespace-nowrap"
          aria-label="Copier l'annonce"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#0F4C3A]" aria-hidden="true" />
              <span className="text-[#0F4C3A]">Copié</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Copier</span>
            </>
          )}
        </button>
      </div>

      {/* Caption & Details Block */}
      <div className="px-4 pb-4 flex-1 flex flex-col">
        <div className="mb-1.5 text-[11.5px] font-semibold text-[#14171A] tabular-nums flex items-center gap-2">
          <span>{likeCount} J&apos;aime</span>
          <span className="text-[#B8C0BC]" aria-hidden="true">·</span>
          <span className="text-[#525C58]">
            <strong className="font-semibold text-[#14171A]">{shareCount}</strong>{' '}
            {shareCount > 1 ? 'partages' : 'partage'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => onInspect(room)}
          className="text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F4C3A]"
        >
          <p className="text-[13.5px] text-[#14171A] leading-snug line-clamp-2">
            <span className="font-bold mr-1.5">{publisherName}</span>
            <span className="font-semibold group-hover:text-[#0F4C3A] transition-colors">
              {room.title}
            </span>
          </p>
        </button>

        <p className="mt-1 text-xs text-[#525C58] leading-relaxed line-clamp-2">
          {room.description}
        </p>

        {/* Quiet unboxed specs line */}
        <div className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#525C58] tabular-nums">
          <span>{room.surfaceM2} m²</span>
          <span aria-hidden="true">·</span>
          <span>
            {room.capacity} {room.capacity > 1 ? 'personnes' : 'personne'}
          </span>
          {room.amenities.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[200px]">
                {room.amenities.slice(0, 3).join(', ')}
              </span>
            </>
          )}
        </div>

        {/* Admin-only Landlord Private Number + Send Entire Ad via Chat direct / WhatsApp / SMS / Call */}
        {isAdmin && (hasLandlordPhone || canAdminChatOwner) && (
          <div className="mt-3 p-2.5 bg-[#F4F8F6] border border-[#DCE7E1] rounded-xl space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 truncate">
                <span className="text-[#525C58]">Propriétaire : </span>
                <strong className="text-[#14171A] font-semibold">
                  {room.contactName || publisherName}
                </strong>
              </div>
              {hasLandlordPhone && (
                <span className="font-mono font-semibold text-[#0F4C3A] tabular-nums shrink-0">
                  {formatPhoneDisplay(room.contactPhone)}
                </span>
              )}
            </div>
            {canAdminChatOwner && (
              <button
                type="button"
                onClick={() => onAdminChatOwner?.(room.ownerUid!, room.contactName || publisherName, room)}
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 bg-[#14171A] hover:bg-[#2A2F35] text-white text-[11px] font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <MessageSquare className="w-3 h-3" aria-hidden="true" />
                <span>Chat direct publieur (envoyer la pub)</span>
              </button>
            )}
            {hasLandlordPhone && (
              <div className="grid grid-cols-3 gap-1.5">
                <a
                  href={buildAdminToLandlordWhatsappUrl(room, appUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1 py-1.5 px-2 bg-[#15803D] hover:bg-[#116430] text-white text-[11px] font-semibold rounded-lg transition-colors whitespace-nowrap"
                >
                  <MessageCircle className="w-3 h-3" aria-hidden="true" />
                  <span>WhatsApp</span>
                </a>
                <a
                  href={buildAdminToLandlordSmsUrl(room, appUrl)}
                  className="inline-flex items-center justify-center gap-1 py-1.5 px-2 bg-[#0284C7] hover:bg-[#0369A1] text-white text-[11px] font-semibold rounded-lg transition-colors whitespace-nowrap"
                >
                  <MessageSquareText className="w-3 h-3" aria-hidden="true" />
                  <span>SMS pub</span>
                </a>
                <a
                  href={buildTelHref(room.contactPhone)}
                  className="inline-flex items-center justify-center gap-1 py-1.5 px-2 bg-white border border-[#DCE7E1] text-[#14171A] text-[11px] font-semibold rounded-lg hover:bg-[#E4ECE8] transition-colors whitespace-nowrap"
                >
                  <Phone className="w-3 h-3 text-[#0F4C3A]" aria-hidden="true" />
                  <span>Appeler</span>
                </a>
              </div>
            )}
          </div>
        )}

        {/* Primary CTA Band (automatically sends entire ad!) */}
        <div className="mt-auto pt-3 flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            {onOpenChat ? (
              <button
                type="button"
                onClick={() => onOpenChat(room)}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#0F4C3A] text-white text-xs font-semibold rounded-xl hover:bg-[#0B3A2C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Chat direct</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onRentRequest(room)}
                className="min-h-[42px] px-3 py-2 bg-[#0F4C3A] text-white text-xs font-semibold rounded-xl hover:bg-[#0B3A2C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Réserver visite
              </button>
            )}
            <a
              href={contactUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onContactTrack?.(room)}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#15803D] text-white text-xs font-semibold rounded-xl hover:bg-[#116430] transition-colors whitespace-nowrap shrink-0"
            >
              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>WhatsApp</span>
            </a>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
            <a
              href={buildTelHref(COORDINATOR_WHATSAPP_LOCAL)}
              className="inline-flex items-center gap-1 font-medium text-[#525C58] hover:text-[#0F4C3A] tabular-nums whitespace-nowrap"
            >
              <Phone className="w-3 h-3 text-[#0F4C3A]" aria-hidden="true" />
              <span>{COORDINATOR_WHATSAPP_DISPLAY}</span>
            </a>

            <div className="flex items-center gap-2.5">
              {isAdmin && room.inFirestore && onToggleVerified && (
                <button
                  type="button"
                  onClick={() => onToggleVerified(room)}
                  className="font-medium text-[#0F4C3A] hover:underline cursor-pointer whitespace-nowrap"
                >
                  {room.verifiedOnSite ? 'Retirer vérif.' : 'Vérifier'}
                </button>
              )}
              {canManage && onEdit && (
                <button
                  type="button"
                  onClick={() => onEdit(room)}
                  className="inline-flex items-center gap-1 font-medium text-[#0F4C3A] hover:underline cursor-pointer whitespace-nowrap"
                  aria-label={`Modifier ${room.title}`}
                >
                  <Pencil className="w-3 h-3" aria-hidden="true" />
                  <span>Modifier</span>
                </button>
              )}
              {canManage && onToggleAvailability && (
                <button
                  type="button"
                  onClick={() => onToggleAvailability(room)}
                  className="font-medium text-[#525C58] hover:text-[#14171A] underline underline-offset-2 cursor-pointer whitespace-nowrap"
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
                className="font-semibold text-[#0F4C3A] hover:underline cursor-pointer whitespace-nowrap"
              >
                Voir tout →
              </button>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
