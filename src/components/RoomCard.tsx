import { useState } from 'react';
import {
  BedDouble,
  Check,
  Copy,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  Share2,
  ShieldCheck,
  Trash2,
  Video,
} from 'lucide-react';
import {
  COORDINATOR_WHATSAPP_DISPLAY,
  COORDINATOR_WHATSAPP_LOCAL,
  ROOM_CATEGORY_LABELS,
  type Room,
} from '../types';
import { formatVideoDuration } from '../utils/media';
import {
  buildAdminToLandlordWhatsappUrl,
  buildCoordinatorContactUrl,
  buildMapsUrl,
  buildRoomShareText,
  buildRoomShareUrl,
  buildTelHref,
  formatFcfa,
  formatPhoneDisplay,
} from '../utils/whatsapp';

interface RoomCardProps {
  room: Room;
  appUrl: string;
  isAdmin: boolean;
  canManage: boolean;
  proximityLabel?: string | null;
  isRecent?: boolean;
  onInspect: (room: Room) => void;
  onRentRequest: (room: Room) => void;
  onOpenChat?: (room: Room) => void;
  onToggleAvailability?: (room: Room) => void;
  onToggleVerified?: (room: Room) => void;
  onDelete?: (room: Room) => void;
}

export function RoomCard({
  room,
  appUrl,
  isAdmin,
  canManage,
  proximityLabel,
  isRecent,
  onInspect,
  onRentRequest,
  onOpenChat,
  onToggleAvailability,
  onToggleVerified,
  onDelete,
}: RoomCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  const shareUrl = buildRoomShareUrl(room, appUrl);
  const contactUrl = buildCoordinatorContactUrl(room);
  const mapsUrl = buildMapsUrl(room);
  const hasLandlordPhone = Boolean(room.contactPhone && room.contactPhone.trim().length >= 8);
  const totalPhotos = 1 + (room.galleryUrls ? room.galleryUrls.length : 0);
  const hasVideo = Boolean(room.videoUrl && room.videoUrl.trim().startsWith('https://'));

  const handleCopyShareText = async () => {
    try {
      await navigator.clipboard.writeText(buildRoomShareText(room, appUrl));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <article className="group bg-white border border-[#E4E7E5] rounded-xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_28px_rgba(20,23,26,0.06)]">
      {/* 4:3 Image Frame */}
      <button
        type="button"
        onClick={() => onInspect(room)}
        className="relative aspect-[4/3] w-full bg-[#F1F3F2] overflow-hidden text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F4C3A]"
        aria-label={`Voir les détails de ${room.title}`}
      >
        {!imgFailed && room.imageUrl ? (
          <>
            <img
              src={room.imageUrl}
              alt={`${room.title} à ${room.neighborhood}`}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            />
            {(totalPhotos > 1 || hasVideo) && (
              <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5">
                {hasVideo && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0F4C3A]/90 text-white text-[11px] font-mono tabular-nums">
                    <Video className="w-3 h-3" aria-hidden="true" />
                    <span>
                      {room.videoDurationSec && room.videoDurationSec > 0
                        ? formatVideoDuration(room.videoDurationSec)
                        : 'Vidéo'}
                    </span>
                  </span>
                )}
                {totalPhotos > 1 && (
                  <span className="px-2 py-0.5 rounded bg-black/70 text-white text-[11px] font-mono tabular-nums">
                    {totalPhotos} photos
                  </span>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 bg-gradient-to-br from-[#F1F3F2] to-[#E4E7E5] text-[#525C58]">
            <BedDouble className="w-8 h-8 mb-2 text-[#0F4C3A]" />
            <span className="text-sm font-medium text-center text-[#14171A]">{room.title}</span>
          </div>
        )}
      </button>

      {/* Card Content */}
      <div className="p-5 flex-1 flex flex-col">
        {/* Unboxed metadata line */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#525C58] mb-2">
          <span>{ROOM_CATEGORY_LABELS[room.category]}</span>
          <span aria-hidden="true">·</span>
          <span>{room.neighborhood}</span>
          <span aria-hidden="true">·</span>
          <span className={room.available ? 'text-[#0F4C3A] font-medium' : 'text-[#8C3B2B] font-medium'}>
            {room.available ? 'Disponible' : 'Occupée'}
          </span>
          {proximityLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-0.5 text-[#0F4C3A] font-semibold">
                <MapPin className="w-3 h-3" aria-hidden="true" />
                <span>{proximityLabel}</span>
              </span>
            </>
          )}
          {isRecent && !proximityLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#8A5A00] font-medium">Récent</span>
            </>
          )}
          {room.verifiedOnSite && (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-[#0F4C3A] font-medium">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Vérifié sur place</span>
              </span>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => onInspect(room)}
          className="text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F4C3A]"
        >
          <h3 className="text-lg font-semibold text-[#14171A] leading-snug group-hover:text-[#0F4C3A] transition-colors">
            {room.title}
          </h3>
        </button>

        <p className="mt-2 text-sm text-[#525C58] leading-relaxed line-clamp-2">
          {room.description}
        </p>

        {/* Location landmark + Maps link */}
        {(room.locationDetails || room.locationCoords) && (
          <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-[#525C58]">
            <span className="truncate">
              {room.locationDetails || room.neighborhood}
            </span>
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[#0F4C3A] font-medium hover:underline whitespace-nowrap shrink-0"
            >
              <MapPin className="w-3 h-3" aria-hidden="true" />
              <span>Localisation</span>
            </a>
          </div>
        )}

        {/* Specs line */}
        <div className="mt-2.5 text-xs text-[#525C58] tabular-nums">
          <span>{room.surfaceM2} m²</span>
          <span className="mx-1.5" aria-hidden="true">·</span>
          <span>
            {room.capacity} {room.capacity > 1 ? 'personnes' : 'personne'}
          </span>
          {room.amenities.length > 0 && (
            <>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>{room.amenities.slice(0, 2).join(', ')}</span>
            </>
          )}
        </div>

        {/* Admin-only Landlord Private Number (isolated in roomPrivateContacts, hidden from public) */}
        {isAdmin && hasLandlordPhone && (
          <div className="mt-3 p-2.5 bg-[#F7F8F7] border border-[#E4E7E5] rounded-lg flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <span className="text-[#525C58]">Propriétaire : </span>
              <strong className="text-[#14171A] font-medium truncate">
                {room.contactName || 'Annonceur'}
              </strong>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={buildAdminToLandlordWhatsappUrl(room)}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono font-semibold text-[#15803D] hover:underline tabular-nums"
              >
                {formatPhoneDisplay(room.contactPhone)}
              </a>
            </div>
          </div>
        )}

        {/* Pricing */}
        <div className="mt-3 pt-3 border-t border-[#E4E7E5] flex items-baseline justify-between gap-3">
          <div>
            <span className="font-mono text-lg font-semibold text-[#14171A] tabular-nums">
              {formatFcfa(room.priceMonthFcfa)}
            </span>
            <span className="text-xs text-[#525C58] ml-1">/ mois</span>
          </div>
          {room.priceNightFcfa > 0 && (
            <span className="font-mono text-xs text-[#525C58] tabular-nums">
              {formatFcfa(room.priceNightFcfa)} / nuit
            </span>
          )}
        </div>

        {/* Actions: Public Visitor always contacts 77 938 52 43 or uses direct in-app chat */}
        <div className="mt-4 flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            {onOpenChat ? (
              <button
                type="button"
                onClick={() => onOpenChat(room)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-[#0F4C3A] text-white text-xs font-medium rounded-lg hover:bg-[#0B3A2C] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F4C3A]"
              >
                <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Chat direct</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onRentRequest(room)}
                className="px-3.5 py-2.5 bg-[#F1F3F2] text-[#14171A] text-xs font-medium rounded-lg hover:bg-[#E4E7E5] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F4C3A]"
              >
                Laisser mon numéro
              </button>
            )}
            <a
              href={contactUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-[#15803D] text-white text-xs font-medium rounded-lg hover:bg-[#116430] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F4C3A]"
            >
              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>WhatsApp</span>
            </a>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-3">
              <a
                href={buildTelHref(COORDINATOR_WHATSAPP_LOCAL)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#14171A] hover:text-[#0F4C3A] transition-colors whitespace-nowrap tabular-nums"
              >
                <Phone className="w-3.5 h-3.5 text-[#0F4C3A]" aria-hidden="true" />
                <span>{COORDINATOR_WHATSAPP_DISPLAY}</span>
              </a>
              <a
                href={shareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D] hover:text-[#116430] transition-colors whitespace-nowrap"
              >
                <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Partager</span>
              </a>
            </div>

            <div className="flex items-center gap-2.5">
              {isAdmin && room.inFirestore && onToggleVerified && (
                <button
                  type="button"
                  onClick={() => onToggleVerified(room)}
                  className="text-xs font-medium text-[#0F4C3A] hover:underline underline-offset-2 cursor-pointer whitespace-nowrap"
                >
                  {room.verifiedOnSite ? 'Retirer vérif.' : 'Vérifier'}
                </button>
              )}
              {canManage && onToggleAvailability && (
                <button
                  type="button"
                  onClick={() => onToggleAvailability(room)}
                  className="text-xs font-medium text-[#525C58] hover:text-[#14171A] underline underline-offset-2 cursor-pointer whitespace-nowrap"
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
                onClick={handleCopyShareText}
                className="inline-flex items-center gap-1 text-xs text-[#525C58] hover:text-[#14171A] cursor-pointer whitespace-nowrap"
                aria-label="Copier l'annonce WhatsApp"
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
          </div>
        </div>
      </div>
    </article>
  );
}
