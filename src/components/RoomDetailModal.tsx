import { useEffect, useState } from 'react';
import {
  BedDouble,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  Play,
  Share2,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react';
import {
  COORDINATOR_WHATSAPP_DISPLAY,
  COORDINATOR_WHATSAPP_LOCAL,
  ROOM_CATEGORY_LABELS,
  type Room,
} from '../types';
import {
  formatVideoDuration,
  parseRoomVideo,
  triggerPhotoDownload,
} from '../utils/media';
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

interface RoomDetailModalProps {
  room: Room | null;
  appUrl: string;
  isAdmin: boolean;
  onClose: () => void;
  onRentRequest: (room: Room) => void;
  onOpenChat?: (room: Room) => void;
}

export function RoomDetailModal({
  room,
  appUrl,
  isAdmin,
  onClose,
  onRentRequest,
  onOpenChat,
}: RoomDetailModalProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [showVideo, setShowVideo] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setActivePhotoIdx(0);
    setShowVideo(false);
    setImgFailed(false);
  }, [room?.id]);

  if (!room) return null;

  const allPhotos = [room.imageUrl, ...(room.galleryUrls || [])].filter(Boolean);
  const currentPhoto = allPhotos[activePhotoIdx] || room.imageUrl;
  const parsedVideo = parseRoomVideo(room.videoUrl);
  const hasVideo = parsedVideo.kind !== 'none';

  const shareText = buildRoomShareText(room, appUrl);
  const shareUrl = buildRoomShareUrl(room, appUrl);
  const contactUrl = buildCoordinatorContactUrl(room);
  const mapsUrl = buildMapsUrl(room);
  const hasLandlordPhone = Boolean(room.contactPhone && room.contactPhone.trim().length >= 8);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handlePrevPhoto = () => {
    setImgFailed(false);
    setActivePhotoIdx((prev) => (prev === 0 ? allPhotos.length - 1 : prev - 1));
  };

  const handleNextPhoto = () => {
    setImgFailed(false);
    setActivePhotoIdx((prev) => (prev + 1) % allPhotos.length);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14171A]/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="room-detail-title"
      onClick={onClose}
    >
      <div
        className="bg-white border border-[#E4E7E5] rounded-xl max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E4E7E5]">
          <div className="text-xs text-[#525C58] flex flex-wrap items-center gap-2">
            <span>{ROOM_CATEGORY_LABELS[room.category]}</span>
            <span aria-hidden="true">·</span>
            <span>{room.neighborhood}</span>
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
            onClick={onClose}
            className="p-2 text-[#525C58] hover:text-[#14171A] rounded-lg hover:bg-[#F1F3F2] transition-colors cursor-pointer"
            aria-label="Fermer la fiche"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2">
          <div className="bg-[#F1F3F2] flex flex-col">
            <div className="relative aspect-[4/3] md:flex-1 bg-[#14171A]">
              {showVideo && hasVideo ? (
                parsedVideo.kind === 'direct' ? (
                  <video
                    src={parsedVideo.src}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full h-full object-contain bg-black"
                  />
                ) : parsedVideo.kind === 'youtube' || parsedVideo.kind === 'gdrive' ? (
                  <iframe
                    src={parsedVideo.embedUrl}
                    title={`Vidéo de visite — ${room.title}`}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    className="w-full h-full border-0 bg-black"
                  />
                ) : (
                  <div className="w-full h-full min-h-[240px] flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-[#082B20] to-[#0F4C3A] text-white gap-3">
                    <Video className="w-10 h-10 text-[#FDE68A]" aria-hidden="true" />
                    <div className="text-sm font-semibold">Vidéo de visite disponible</div>
                    <a
                      href={parsedVideo.watchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#FDE68A] hover:bg-[#F6D365] text-[#082B20] text-xs font-semibold transition-colors"
                    >
                      <ExternalLink className="w-4 h-4" aria-hidden="true" />
                      <span>{parsedVideo.label}</span>
                    </a>
                  </div>
                )
              ) : !imgFailed && currentPhoto ? (
                <img
                  src={currentPhoto}
                  alt={`${room.title} — photo ${activePhotoIdx + 1}`}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full min-h-[240px] flex flex-col items-center justify-center p-6 bg-[#E4E7E5] text-[#525C58]">
                  <BedDouble className="w-10 h-10 mb-2 text-[#0F4C3A]" />
                  <span className="text-sm font-medium">{room.title}</span>
                </div>
              )}

              {!showVideo && allPhotos.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={handlePrevPhoto}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75 transition-colors cursor-pointer"
                    aria-label="Photo précédente"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleNextPhoto}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75 transition-colors cursor-pointer"
                    aria-label="Photo suivante"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                  <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded bg-black/70 text-white text-[11px] font-mono tabular-nums">
                    {activePhotoIdx + 1} / {allPhotos.length}
                  </span>
                </>
              )}

              {!showVideo && hasVideo && (
                <button
                  type="button"
                  onClick={() => setShowVideo(true)}
                  className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F4C3A]/95 hover:bg-[#0B3A2C] text-white text-[11px] font-semibold shadow-md cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span>
                    Voir la vidéo
                    {room.videoDurationSec && room.videoDurationSec > 0
                      ? ` (${formatVideoDuration(room.videoDurationSec)})`
                      : ''}
                  </span>
                </button>
              )}
            </div>

            {(allPhotos.length > 1 || hasVideo) && (
              <div className="px-3 pt-2.5 pb-2 bg-[#F7F8F7] grid grid-cols-5 sm:grid-cols-6 gap-1.5">
                {allPhotos.map((photo, idx) => (
                  <button
                    key={`${room.id}-thumb-${idx}`}
                    type="button"
                    onClick={() => {
                      setShowVideo(false);
                      setImgFailed(false);
                      setActivePhotoIdx(idx);
                    }}
                    className={`aspect-[4/3] rounded overflow-hidden border-2 cursor-pointer transition-opacity ${
                      !showVideo && idx === activePhotoIdx
                        ? 'border-[#0F4C3A] opacity-100'
                        : 'border-transparent opacity-70 hover:opacity-100'
                    }`}
                    aria-label={`Afficher photo ${idx + 1}`}
                  >
                    <img
                      src={photo}
                      alt={`Miniature ${idx + 1}`}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
                {hasVideo && (
                  <button
                    type="button"
                    onClick={() => setShowVideo(true)}
                    className={`aspect-[4/3] rounded overflow-hidden border-2 cursor-pointer flex flex-col items-center justify-center bg-[#082B20] text-white transition-opacity ${
                      showVideo
                        ? 'border-[#FDE68A] opacity-100'
                        : 'border-transparent opacity-80 hover:opacity-100'
                    }`}
                    aria-label="Afficher la vidéo de visite"
                  >
                    <Play className="w-3.5 h-3.5 fill-current text-[#FDE68A]" aria-hidden="true" />
                    <span className="text-[9px] font-medium mt-0.5 leading-none">
                      {room.videoDurationSec && room.videoDurationSec > 0
                        ? formatVideoDuration(room.videoDurationSec)
                        : 'Vidéo'}
                    </span>
                  </button>
                )}
              </div>
            )}

            <div className="p-3 border-t border-[#E4E7E5] bg-[#F7F8F7] flex items-center justify-between gap-2">
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F4C3A] hover:underline"
              >
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Voir la localisation</span>
              </a>
              {showVideo && hasVideo ? (
                <a
                  href={parsedVideo.kind === 'direct' ? parsedVideo.src : parsedVideo.watchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#525C58] hover:text-[#14171A]"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Ouvrir la vidéo</span>
                </a>
              ) : (
                !imgFailed && currentPhoto && (
                  <button
                    type="button"
                    onClick={() =>
                      triggerPhotoDownload(currentPhoto, `${room.title}-${activePhotoIdx + 1}.jpg`)
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#525C58] hover:text-[#14171A] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Télécharger la photo</span>
                  </button>
                )
              )}
            </div>
          </div>

          <div className="p-6 flex flex-col justify-between gap-5">
            <div>
              <h2
                id="room-detail-title"
                className="font-display text-2xl font-semibold text-[#14171A] leading-tight"
              >
                {room.title}
              </h2>

              <div className="mt-2 flex items-center gap-2 text-xs text-[#525C58] tabular-nums">
                <span>{room.surfaceM2} m²</span>
                <span aria-hidden="true">·</span>
                <span>{room.capacity} {room.capacity > 1 ? 'personnes' : 'personne'}</span>
                <span aria-hidden="true">·</span>
                <span className={room.available ? 'text-[#0F4C3A] font-medium' : 'text-[#8C3B2B] font-medium'}>
                  {room.available ? 'Disponible' : 'Occupée'}
                </span>
              </div>

              <div className="mt-4 pb-4 border-b border-[#E4E7E5] flex items-baseline gap-4">
                <div>
                  <span className="font-mono text-2xl font-semibold text-[#14171A] tabular-nums">
                    {formatFcfa(room.priceMonthFcfa)}
                  </span>
                  <span className="text-xs text-[#525C58] ml-1">/ mois</span>
                </div>
                {room.priceNightFcfa > 0 && (
                  <span className="font-mono text-sm text-[#525C58] tabular-nums">
                    {formatFcfa(room.priceNightFcfa)} / nuit
                  </span>
                )}
              </div>

              <div className="mt-4 text-xs text-[#525C58] space-y-1">
                <div className="font-medium text-[#14171A]">Localisation</div>
                <div>
                  {room.neighborhood}
                  {room.locationDetails ? ` — ${room.locationDetails}` : ''}
                </div>
                {room.locationCoords && (
                  <div className="font-mono text-[11px] tabular-nums">
                    GPS : {room.locationCoords}
                  </div>
                )}
              </div>

              {/* Admin-only landlord contact block (loaded from isolated collection) */}
              {isAdmin && hasLandlordPhone && (
                <div className="mt-4 p-3 bg-[#F7F8F7] border border-[#E4E7E5] rounded-lg flex items-center justify-between gap-3">
                  <div className="text-xs text-[#525C58]">
                    <div>Propriétaire (confidentiel)</div>
                    <div className="text-sm font-semibold text-[#14171A]">
                      {room.contactName || 'Annonceur'}
                    </div>
                  </div>
                  <a
                    href={buildAdminToLandlordWhatsappUrl(room)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-sm font-semibold text-[#15803D] hover:underline tabular-nums"
                  >
                    {formatPhoneDisplay(room.contactPhone)}
                  </a>
                </div>
              )}

              <p className="mt-4 text-sm text-[#525C58] leading-relaxed">
                {room.description}
              </p>

              {room.amenities.length > 0 && (
                <div className="mt-4">
                  <div className="text-xs font-medium text-[#14171A] mb-1.5">
                    Équipements inclus
                  </div>
                  <p className="text-xs text-[#525C58] leading-relaxed">
                    {room.amenities.join(' · ')}
                  </p>
                </div>
              )}

              <div className="mt-5 p-3.5 bg-[#F7F8F7] border border-[#E4E7E5] rounded-lg">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-medium text-[#14171A]">
                    Aperçu du partage WhatsApp
                  </span>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C3A] hover:underline cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copié' : 'Copier le texte'}</span>
                  </button>
                </div>
                <pre className="text-xs text-[#525C58] whitespace-pre-wrap font-sans leading-relaxed max-h-24 overflow-y-auto">
                  {shareText}
                </pre>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <p className="text-[11px] text-[#525C58]">
                Visite organisée avant tout engagement — règlement en liquide sur place après accord.
              </p>
              {onOpenChat && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenChat(room);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 bg-[#0F4C3A] text-white text-sm font-medium rounded-lg hover:bg-[#0B3A2C] transition-colors cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  <span>Discuter dans l’appli (Chat direct)</span>
                </button>
              )}
              <a
                href={contactUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-medium rounded-lg transition-colors ${
                  onOpenChat
                    ? 'bg-[#15803D] text-white hover:bg-[#116430]'
                    : 'bg-[#0F4C3A] text-white hover:bg-[#0B3A2C]'
                }`}
              >
                <MessageCircle className="w-4 h-4" aria-hidden="true" />
                <span>Contacter sur WhatsApp ({COORDINATOR_WHATSAPP_DISPLAY})</span>
              </a>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRentRequest(room);
                }}
                className="w-full py-2.5 px-4 bg-[#F1F3F2] text-[#14171A] text-xs font-medium rounded-lg hover:bg-[#E4E7E5] transition-colors cursor-pointer"
              >
                Laisser mon numéro pour visiter
              </button>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#15803D] text-white text-xs font-medium rounded-lg hover:bg-[#116430] transition-colors whitespace-nowrap"
                >
                  <Share2 className="w-4 h-4" aria-hidden="true" />
                  <span>Partager WhatsApp</span>
                </a>
                <a
                  href={buildTelHref(COORDINATOR_WHATSAPP_LOCAL)}
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#F1F3F2] text-[#14171A] text-xs font-medium rounded-lg hover:bg-[#E4E7E5] transition-colors whitespace-nowrap tabular-nums"
                >
                  <Phone className="w-4 h-4 text-[#0F4C3A]" aria-hidden="true" />
                  <span>Appeler {COORDINATOR_WHATSAPP_DISPLAY}</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
