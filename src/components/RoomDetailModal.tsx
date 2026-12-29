import { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  BedDouble,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Heart,
  MapPin,
  Maximize2,
  MessageCircle,
  MessageSquare,
  MessageSquareText,
  Music2,
  Phone,
  Pencil,
  Play,
  Share2,
  ShieldCheck,
  Square,
  Trash2,
  Video,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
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
import { triggerPhotoDownload } from '../utils/media';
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
import {
  createBlobUrlFromDataUrl,
  getVideoMimeSubtype,
  isDataVideoUrl,
} from '../utils/videoDataUrl';

interface RoomDetailModalProps {
  room: Room | null;
  appUrl: string;
  isAdmin: boolean;
  canManage?: boolean;
  currentUserUid?: string | null;
  publisherPhotoUrl?: string | null;
  publisherNeighborhood?: string | null;
  canFollowOwner?: boolean;
  isFollowingOwner?: boolean;
  isLiked?: boolean;
  isSaved?: boolean;
  likeCount?: number;
  shareCount?: number;
  onToggleFollowOwner?: (ownerUid: string, ownerName?: string) => void;
  onOpenPublisherProfile?: (ownerUid: string, ownerName: string) => void;
  onAdminChatOwner?: (ownerUid: string, ownerName: string, room: Room) => void;
  onEdit?: (room: Room) => void;
  onDelete?: (room: Room) => void;
  onContactTrack?: (room: Room) => void;
  onToggleLike?: (room: Room) => void;
  onToggleSave?: (room: Room) => void;
  onShare?: (room: Room, channel?: RoomShareChannel) => void;
  onDwell?: (room: Room, durationMs: number) => void;
  onClose: () => void;
  onRentRequest: (room: Room) => void;
  onOpenChat?: (room: Room) => void;
}

export function RoomDetailModal({
  room,
  appUrl,
  isAdmin,
  canManage = false,
  currentUserUid,
  publisherPhotoUrl,
  publisherNeighborhood,
  canFollowOwner = false,
  isFollowingOwner = false,
  isLiked = false,
  isSaved = false,
  likeCount = 0,
  shareCount = 0,
  onToggleFollowOwner,
  onOpenPublisherProfile,
  onAdminChatOwner,
  onEdit,
  onDelete,
  onContactTrack,
  onToggleLike,
  onToggleSave,
  onShare,
  onDwell,
  onClose,
  onRentRequest,
  onOpenChat,
}: RoomDetailModalProps) {
  const [failedPhotoMap, setFailedPhotoMap] = useState<Record<number, boolean>>({});
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [copied, setCopied] = useState(false);
  const [playingMusic, setPlayingMusic] = useState(false);
  const [showVisitVideo, setShowVisitVideo] = useState(false);
  const [visitVideoBlobUrl, setVisitVideoBlobUrl] = useState('');
  const [visitVideoForceRaw, setVisitVideoForceRaw] = useState(false);
  const [visitVideoError, setVisitVideoError] = useState(false);
  const [visitVideoErrorDetail, setVisitVideoErrorDetail] = useState('');
  const [visitVideoMuted, setVisitVideoMuted] = useState(false);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [fullscreenZoomed, setFullscreenZoomed] = useState(false);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const onDwellRef = useRef(onDwell);

  useEffect(() => {
    onDwellRef.current = onDwell;
  }, [onDwell]);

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

  useEffect(() => {
    setActivePhotoIdx(0);
    setFailedPhotoMap({});
    setPlayingMusic(false);
    setShowVisitVideo(false);
    setVisitVideoForceRaw(false);
    setVisitVideoError(false);
    setVisitVideoErrorDetail('');
    setVisitVideoMuted(Boolean(room?.videoMuted));
    setFullscreenOpen(false);
    setFullscreenZoomed(false);
  }, [room?.id, room?.videoMuted]);

  // Decode data:video/... URLs inside useEffect so React StrictMode never revokes a reused blob URL
  useEffect(() => {
    setVisitVideoForceRaw(false);
    setVisitVideoError(false);
    setVisitVideoErrorDetail('');
    if (!showVisitVideo || !room?.videoUrl || !isDataVideoUrl(room.videoUrl)) {
      setVisitVideoBlobUrl('');
      return;
    }
    const blobUrl = createBlobUrlFromDataUrl(room.videoUrl);
    setVisitVideoBlobUrl(blobUrl);
    return () => {
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
      }
    };
  }, [showVisitVideo, room?.videoUrl]);

  useEffect(() => {
    setFullscreenZoomed(false);
  }, [activePhotoIdx, fullscreenOpen]);

  // Measure active inspection dwell time on the announcement page
  useEffect(() => {
    if (!room) return;
    let startedAt: number | null =
      typeof document !== 'undefined' && document.visibilityState === 'visible'
        ? Date.now()
        : null;

    const flush = () => {
      if (startedAt !== null) {
        const elapsed = Date.now() - startedAt;
        startedAt = null;
        if (elapsed >= 1200 && onDwellRef.current) {
          onDwellRef.current(room, elapsed);
        }
      }
    };

    const onVis = () => {
      if (document.visibilityState === 'visible') {
        if (startedAt === null) startedAt = Date.now();
      } else {
        flush();
      }
    };

    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      flush();
    };
  }, [room?.id]);

  const allPhotos = room ? [room.imageUrl, ...(room.galleryUrls || [])].filter(Boolean) : [];
  const safePhotoIdx = activePhotoIdx < allPhotos.length ? activePhotoIdx : 0;
  const { dragOffsetX, isDragging, consumeDidSwipe, swipeHandlers } = usePhotoSwipe({
    count: allPhotos.length,
    activeIndex: safePhotoIdx,
    onChangeIndex: setActivePhotoIdx,
    resetKey: room?.id,
  });
  const fsSwipe = usePhotoSwipe({
    count: fullscreenOpen && !fullscreenZoomed ? allPhotos.length : 0,
    activeIndex: safePhotoIdx,
    onChangeIndex: setActivePhotoIdx,
    resetKey: `${room?.id}-${fullscreenOpen}`,
  });

  useEffect(() => {
    if (!room || !fullscreenOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setFullscreenOpen(false);
      } else if (e.key === 'ArrowLeft' && allPhotos.length > 1) {
        setActivePhotoIdx((prev) => (prev === 0 ? allPhotos.length - 1 : prev - 1));
      } else if (e.key === 'ArrowRight' && allPhotos.length > 1) {
        setActivePhotoIdx((prev) => (prev + 1) % allPhotos.length);
      }
    };
    const handleBack = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      setFullscreenOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('lk-back-press', handleBack);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('lk-back-press', handleBack);
    };
  }, [room, fullscreenOpen, allPhotos.length]);

  if (!room) return null;

  const currentPhoto = allPhotos[safePhotoIdx] || room.imageUrl;
  const shareText = buildRoomShareText(room, appUrl);
  const shareUrl = buildRoomShareUrl(room, appUrl);
  const contactUrl = buildCoordinatorContactUrl(room, appUrl);
  const mapsUrl = buildMapsUrl(room);
  const hasLandlordPhone = Boolean(room.contactPhone && room.contactPhone.trim().length >= 8);
  const publisherName = getPublicPublisherName(room);
  const canAdminChatOwner = Boolean(
    isAdmin && room.ownerUid && room.ownerUid !== currentUserUid && onAdminChatOwner
  );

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
    setActivePhotoIdx((prev) => (prev === 0 ? allPhotos.length - 1 : prev - 1));
  };

  const handleNextPhoto = () => {
    setActivePhotoIdx((prev) => (prev + 1) % allPhotos.length);
  };

  return (
    <div
      className="fixed inset-0 z-[55] flex items-center justify-center p-4 bg-black/75 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="room-detail-title"
      onClick={onClose}
    >
      <div
        className="bg-lk-surface border border-lk-border rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Branded Listing Modal Header (matches top page header with logo background) */}
        <div className="sticky top-0 z-20 overflow-hidden bg-[#0B3A2C] border-b border-[#FDE68A]/35 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 rounded-t-2xl">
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
                onClose();
                onOpenPublisherProfile(room.ownerUid || '', publisherName);
              }
            }}
            className="relative z-10 flex items-center gap-3 min-w-0 text-left cursor-pointer group/pub"
          >
            <span className="rounded-full ring-2 ring-[#FDE68A]/85 shadow-md shrink-0">
              <PublisherAvatar name={publisherName} size="sm" photoUrl={publisherPhotoUrl} />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold text-white truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)] group-hover/pub:text-[#FDE68A] transition-colors">
                  {publisherName}
                </span>
                {room.verifiedOnSite && (
                  <BadgeCheck className="w-4 h-4 text-lk-info shrink-0" aria-hidden="true" />
                )}
              </div>
              <div className="mt-0.5 text-[11.5px] text-white/92 font-medium flex flex-wrap items-center gap-x-1.5 gap-y-0.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]">
                {publisherNeighborhood?.trim() && (
                  <>
                    <span className="text-[#FDE68A]">
                      Quartier : {publisherNeighborhood.trim()}
                    </span>
                    <span className="text-white/55" aria-hidden="true">·</span>
                  </>
                )}
                <span>{ROOM_CATEGORY_LABELS[room.category]}</span>
                <span className="text-white/55" aria-hidden="true">·</span>
                <span className="text-white">{room.neighborhood}</span>
                {room.verifiedOnSite && (
                  <>
                    <span className="text-white/55" aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-0.5 text-[#86EFAC] font-semibold">
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Vérifié</span>
                    </span>
                  </>
                )}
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
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-white/90 hover:text-white rounded-lg bg-white/12 hover:bg-white/25 transition-colors cursor-pointer shrink-0"
              aria-label="Fermer la fiche"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2">
          <div className="bg-lk-surface-soft flex flex-col">
            <div
              className={`relative aspect-[4/3] md:flex-1 bg-lk-canvas-alt overflow-hidden touch-pan-y select-none ${
                allPhotos.length > 1
                  ? isDragging
                    ? 'cursor-grabbing'
                    : 'cursor-zoom-in'
                  : 'cursor-zoom-in'
              }`}
              {...swipeHandlers}
              onClick={() => {
                if (consumeDidSwipe()) return;
                if (!failedPhotoMap[safePhotoIdx] && currentPhoto) {
                  setFullscreenOpen(true);
                }
              }}
              role="button"
              tabIndex={0}
              aria-label="Agrandir la photo en plein écran"
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (!failedPhotoMap[safePhotoIdx] && currentPhoto) {
                    setFullscreenOpen(true);
                  }
                }
              }}
            >
              {allPhotos.length > 0 ? (
                <div
                  className={`flex w-full h-full ${
                    isDragging ? 'transition-none' : 'transition-transform duration-300 ease-out'
                  }`}
                  style={{ transform: `translateX(calc(-${safePhotoIdx * 100}% + ${dragOffsetX}px))` }}
                >
                  {allPhotos.map((photoUrl, idx) => (
                    <div key={`${room.id}-dslide-${idx}`} className="w-full h-full shrink-0">
                      {!failedPhotoMap[idx] && photoUrl ? (
                        <img
                          src={photoUrl}
                          alt={`${room.title} — photo ${idx + 1}`}
                          draggable={false}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedPhotoMap((prev) => ({ ...prev, [idx]: true }))
                          }
                          className="w-full h-full object-cover select-none pointer-events-none"
                        />
                      ) : (
                        <div className="w-full h-full min-h-[240px] flex flex-col items-center justify-center p-6 text-lk-ink-muted">
                          <BedDouble className="w-10 h-10 mb-2 text-lk-accent" />
                          <span className="text-sm font-medium">{room.title}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="w-full h-full min-h-[240px] flex flex-col items-center justify-center p-6 text-lk-ink-muted">
                  <BedDouble className="w-10 h-10 mb-2 text-lk-accent" />
                  <span className="text-sm font-medium">{room.title}</span>
                </div>
              )}

              {!failedPhotoMap[safePhotoIdx] && currentPhoto && (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setFullscreenOpen(true);
                  }}
                  aria-label="Afficher la photo en plein écran"
                  title="Plein écran"
                  className="absolute top-2.5 left-2.5 w-8 h-8 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}

              {allPhotos.length > 1 && (
                <>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePrevPhoto();
                    }}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75 transition-colors cursor-pointer"
                    aria-label="Photo précédente"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleNextPhoto();
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75 transition-colors cursor-pointer"
                    aria-label="Photo suivante"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                  <span className="pointer-events-none absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-black/60 backdrop-blur-sm text-white text-[11px] font-mono tabular-nums">
                    {safePhotoIdx + 1} / {allPhotos.length}
                  </span>
                  <div className="pointer-events-none absolute bottom-2.5 inset-x-0 flex items-center justify-center gap-1">
                    {allPhotos.slice(0, 8).map((_, idx) => (
                      <span
                        key={`${room.id}-mdot-${idx}`}
                        className={`h-1.5 rounded-full transition-all ${
                          idx === safePhotoIdx ? 'w-4 bg-[#FDE68A]' : 'w-1.5 bg-white/60'
                        }`}
                      />
                    ))}
                  </div>
                </>
              )}

              {showVisitVideo && room.videoUrl && (
                <div
                  className="absolute inset-0 z-20 bg-black flex items-center justify-center"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/^data:video\//i.test(room.videoUrl) ||
                  /\.(mp4|webm|mov|m4v)(\?|$)/i.test(room.videoUrl) ? (
                    (() => {
                      const isData = isDataVideoUrl(room.videoUrl);
                      const effectiveSrc = isData
                        ? visitVideoForceRaw
                          ? room.videoUrl
                          : visitVideoBlobUrl
                        : room.videoUrl;
                      return (
                        <>
                          {effectiveSrc && !visitVideoError && (
                            <video
                              key={effectiveSrc}
                              src={effectiveSrc}
                              controls
                              autoPlay
                              muted={visitVideoMuted || playingMusic}
                              playsInline
                              preload="auto"
                              onVolumeChange={(e) => {
                                if (!playingMusic) {
                                  setVisitVideoMuted(e.currentTarget.muted);
                                }
                              }}
                              onLoadedData={() => {
                                setVisitVideoError(false);
                                setVisitVideoErrorDetail('');
                              }}
                              onError={(e) => {
                                if (!visitVideoForceRaw && visitVideoBlobUrl && isData) {
                                  setVisitVideoForceRaw(true);
                                  return;
                                }
                                const errCode = e.currentTarget.error?.code;
                                const subtype = getVideoMimeSubtype(room.videoUrl) || 'vidéo';
                                setVisitVideoErrorDetail(
                                  errCode ? `${subtype} · code ${errCode}` : subtype
                                );
                                setVisitVideoError(true);
                              }}
                              className="w-full h-full object-contain"
                            />
                          )}
                          {visitVideoError && (
                            <div className="p-6 text-center text-white space-y-2.5">
                              <Video className="w-9 h-9 text-[#FDE68A] mx-auto" aria-hidden="true" />
                              <div className="space-y-1">
                                <p className="text-xs font-medium text-white/90">
                                  Cette vidéo ne peut pas être lue sur cet appareil.
                                </p>
                                {visitVideoErrorDetail && (
                                  <p className="text-[10.5px] text-white/60">
                                    Format : {visitVideoErrorDetail}
                                  </p>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setVisitVideoError(false);
                                  setVisitVideoErrorDetail('');
                                  setVisitVideoForceRaw((prev) => !prev);
                                }}
                                className="min-h-[36px] px-4 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer"
                              >
                                Réessayer
                              </button>
                            </div>
                          )}
                        </>
                      );
                    })()
                  ) : /^https:\/\/[^\s]+$/i.test(room.videoUrl.trim()) ? (
                    <div className="p-6 text-center text-white space-y-3">
                      <Video className="w-9 h-9 text-[#FDE68A] mx-auto" aria-hidden="true" />
                      <p className="text-xs text-white/85">
                        Vidéo hébergée via un lien externe sécurisé.
                      </p>
                      <a
                        href={room.videoUrl.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-lk-primary text-white text-xs font-semibold"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                        <span>Lire la vidéo externe</span>
                      </a>
                    </div>
                  ) : (
                    <div className="p-6 text-center text-white space-y-2">
                      <Video className="w-9 h-9 text-[#FDE68A] mx-auto" aria-hidden="true" />
                      <p className="text-xs text-white/80">
                        Format de lien vidéo externe non pris en charge.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {room.videoUrl && (
              <div className="px-3 py-2 bg-lk-surface-soft border-t border-lk-border flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0 text-xs font-semibold text-lk-ink">
                  <Video className="w-4 h-4 text-lk-accent shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    Vidéo de visite
                    {room.videoDurationSec && room.videoDurationSec > 0
                      ? ` (${room.videoDurationSec}s)`
                      : ''}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {showVisitVideo && (
                    <button
                      type="button"
                      onClick={() => {
                        if (playingMusic) {
                          setPlayingMusic(false);
                          setVisitVideoMuted(false);
                        } else {
                          setVisitVideoMuted((m) => !m);
                        }
                      }}
                      aria-label={
                        visitVideoMuted || playingMusic
                          ? 'Activer le son d’origine de la vidéo'
                          : 'Couper le son d’origine de la vidéo'
                      }
                      className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                        visitVideoMuted || playingMusic
                          ? 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                          : 'bg-lk-track border-lk-border text-lk-ink hover:bg-lk-track-hover'
                      }`}
                    >
                      {visitVideoMuted || playingMusic ? (
                        <VolumeX className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span className="hidden sm:inline">
                        {playingMusic
                          ? 'Muet (musique)'
                          : visitVideoMuted
                            ? 'Muet'
                            : 'Son'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowVisitVideo((v) => !v)}
                    className="min-h-[34px] px-3 rounded-lg bg-lk-primary hover:bg-lk-primary-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    {showVisitVideo ? (
                      <>
                        <span>Voir les photos</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                        <span>Regarder la vidéo</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {isValidYouTubeVideoId(room.youtubeVideoId) && (() => {
              const ytId = room.youtubeVideoId!.trim();
              return (
                <div className="px-3 py-2.5 bg-lk-surface-soft border-t border-lk-border flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <img
                      src={getYouTubeThumbnailUrl(ytId)}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-lg object-cover shrink-0 bg-lk-canvas-alt"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-lk-ink truncate flex items-center gap-1">
                        <Music2
                          className={`w-3.5 h-3.5 text-lk-accent shrink-0 ${playingMusic ? 'animate-pulse' : ''}`}
                          aria-hidden="true"
                        />
                        <span className="truncate">{room.youtubeTitle || 'Musique de l’annonce'}</span>
                      </p>
                      <p className="text-[10.5px] text-lk-ink-muted">
                        Chanson complète
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPlayingMusic((p) => !p)}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors ${
                      playingMusic
                        ? 'bg-[#991B1B] hover:bg-[#B91C1C] text-white'
                        : 'bg-lk-primary hover:bg-lk-primary-hover text-white'
                    }`}
                  >
                    {playingMusic ? (
                      <>
                        <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                        <span>Écouter</span>
                      </>
                    )}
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
                              JSON.stringify({ event: 'listening', id: `room-detail-${room.id}` }),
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
                </div>
              );
            })()}

            {allPhotos.length > 1 && (
              <div className="px-3 pt-2.5 pb-1 bg-lk-canvas-alt grid grid-cols-5 gap-1.5">
                {allPhotos.map((photo, idx) => (
                  <button
                    key={`${room.id}-thumb-${idx}`}
                    type="button"
                    onClick={() => {
                      setActivePhotoIdx(idx);
                    }}
                    className={`aspect-[4/3] rounded overflow-hidden border-2 cursor-pointer transition-opacity ${
                      idx === safePhotoIdx
                        ? 'border-lk-accent-line opacity-100'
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
              </div>
            )}

            {!failedPhotoMap[safePhotoIdx] && currentPhoto && (
              <div className="p-3 border-t border-lk-border bg-lk-surface-soft flex items-center justify-between">
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-lk-accent hover:underline"
                >
                  <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Voir la localisation</span>
                </a>
                <button
                  type="button"
                  onClick={() =>
                    triggerPhotoDownload(currentPhoto, `${room.title}-${safePhotoIdx + 1}.jpg`)
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-lk-ink-muted hover:text-lk-ink cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Télécharger la photo</span>
                </button>
              </div>
            )}
          </div>

          <div className="p-6 flex flex-col justify-between gap-5">
            <div>
              <h2
                id="room-detail-title"
                className="font-display text-2xl font-semibold text-lk-ink leading-tight"
              >
                {room.title}
              </h2>

              <div className="mt-2 flex items-center gap-2 text-xs text-lk-ink-muted tabular-nums">
                <span>{room.surfaceM2} m²</span>
                <span aria-hidden="true">·</span>
                <span>{room.capacity} {room.capacity > 1 ? 'personnes' : 'personne'}</span>
                <span aria-hidden="true">·</span>
                <span className={room.available ? 'text-lk-accent font-medium' : 'text-lk-danger-text font-medium'}>
                  {room.available ? 'Disponible' : 'Occupée'}
                </span>
              </div>

              <div className="mt-4 pb-4 border-b border-lk-border flex items-baseline gap-4">
                <div>
                  <span className="font-mono text-2xl font-semibold text-lk-ink tabular-nums">
                    {formatFcfa(room.priceMonthFcfa)}
                  </span>
                  <span className="text-xs text-lk-ink-muted ml-1">/ mois</span>
                </div>
                {room.priceNightFcfa > 0 && (
                  <span className="font-mono text-sm text-lk-ink-muted tabular-nums">
                    {formatFcfa(room.priceNightFcfa)} / nuit
                  </span>
                )}
              </div>

              {/* Exact Public Likes & Shares Counter + Quick Like */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-lk-border text-xs tabular-nums">
                <button
                  type="button"
                  onClick={() => onToggleLike?.(room)}
                  aria-pressed={isLiked}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                    isLiked
                      ? 'bg-lk-danger-bg/80 border border-lk-danger-border/35 text-lk-danger-text'
                      : 'bg-lk-surface-soft text-lk-ink hover:bg-lk-track'
                  }`}
                >
                  <Heart
                    className={`w-4 h-4 ${isLiked ? 'fill-lk-danger-border text-lk-danger-border' : 'text-lk-ink-muted'}`}
                    aria-hidden="true"
                  />
                  <span>
                    {isLiked ? 'Aimé' : "J'aime"} · {likeCount}
                  </span>
                </button>
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-lk-surface-soft text-lk-ink font-semibold">
                  <Share2 className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                  <span>
                    {shareCount} {shareCount > 1 ? 'partages' : 'partage'}
                  </span>
                </div>
                {onToggleSave && (
                  <button
                    type="button"
                    onClick={() => onToggleSave(room)}
                    aria-pressed={isSaved}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      isSaved
                        ? 'bg-lk-accent-tint/15 border-lk-accent-line/45 text-lk-accent'
                        : 'bg-lk-surface-soft border-lk-border text-lk-ink hover:bg-lk-track'
                    }`}
                  >
                    <Bookmark
                      className={`w-3.5 h-3.5 ${isSaved ? 'fill-lk-accent text-lk-accent' : 'text-lk-ink-muted'}`}
                      aria-hidden="true"
                    />
                    <span>{isSaved ? 'Enregistrée' : 'Enregistrer'}</span>
                  </button>
                )}
              </div>

              <div className="mt-4 text-xs text-lk-ink-muted space-y-1">
                <div className="font-medium text-lk-ink">Localisation</div>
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

              {/* Owner / Admin Edit & Delete controls */}
              {canManage && (onEdit || onDelete) && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {onEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onEdit(room);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-lk-accent-tint/12 hover:bg-lk-accent-tint/20 border border-lk-accent-line/25 text-lk-accent text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Modifier l’annonce</span>
                    </button>
                  )}
                  {onDelete && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onDelete(room);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-lk-danger-bg/80 hover:bg-lk-danger-hover border border-lk-danger-border/35 text-lk-danger-text text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Supprimer</span>
                    </button>
                  )}
                </div>
              )}

              {/* Admin-only landlord contact block (loaded from isolated collection) */}
              {isAdmin && (hasLandlordPhone || canAdminChatOwner) && (
                <div className="mt-4 p-3.5 bg-lk-surface-soft border border-lk-border rounded-xl space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-xs text-lk-ink-muted">
                      <div className="font-medium text-lk-accent">Propriétaire (admin uniquement)</div>
                      <div className="text-sm font-semibold text-lk-ink">
                        {room.contactName || publisherName}
                      </div>
                    </div>
                    {hasLandlordPhone && (
                      <span className="font-mono text-sm font-semibold text-lk-accent tabular-nums">
                        {formatPhoneDisplay(room.contactPhone)}
                      </span>
                    )}
                  </div>
                  {canAdminChatOwner && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onAdminChatOwner?.(room.ownerUid!, room.contactName || publisherName, room);
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-3 bg-[#193A2E] hover:bg-[#214B3C] border border-[#2A5947] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Chat direct avec le publieur (envoyer la pub)</span>
                    </button>
                  )}
                  {hasLandlordPhone && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <a
                        href={buildAdminToLandlordWhatsappUrl(room, appUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-[#15803D] hover:bg-[#116430] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                      >
                        <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>WhatsApp (pub)</span>
                      </a>
                      <a
                        href={buildAdminToLandlordSmsUrl(room, appUrl)}
                        className="inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                      >
                        <MessageSquareText className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>SMS (pub entière)</span>
                      </a>
                      <a
                        href={buildTelHref(room.contactPhone)}
                        className="inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-lk-track border border-lk-border text-lk-ink text-xs font-semibold rounded-lg hover:bg-lk-track-hover transition-colors whitespace-nowrap"
                      >
                        <Phone className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                        <span>Appeler</span>
                      </a>
                    </div>
                  )}
                </div>
              )}

              <p className="mt-4 text-sm text-lk-ink-muted leading-relaxed">
                {room.description}
              </p>

              {room.amenities.length > 0 && (
                <div className="mt-4">
                  <div className="text-xs font-medium text-lk-ink mb-1.5">
                    Équipements inclus
                  </div>
                  <p className="text-xs text-lk-ink-muted leading-relaxed">
                    {room.amenities.join(' · ')}
                  </p>
                </div>
              )}

              <div className="mt-5 p-3.5 bg-lk-surface-soft border border-lk-border rounded-lg">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-medium text-lk-ink">
                    Aperçu du partage WhatsApp
                  </span>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1 text-xs font-medium text-lk-accent hover:underline cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copié' : 'Copier le texte'}</span>
                  </button>
                </div>
                <pre className="text-xs text-lk-ink-muted whitespace-pre-wrap font-sans leading-relaxed max-h-24 overflow-y-auto">
                  {shareText}
                </pre>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <p className="text-[11px] text-lk-ink-muted">
                Visite organisée avant tout engagement — règlement en liquide sur place après accord.
              </p>
              {onOpenChat && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenChat(room);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 bg-lk-primary text-white text-sm font-medium rounded-lg border border-lk-accent-line/25 hover:bg-lk-primary-hover transition-colors cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  <span>Discuter dans l’appli (Chat direct)</span>
                </button>
              )}
              <a
                href={contactUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onContactTrack?.(room)}
                className={`w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-medium rounded-lg transition-colors ${
                  onOpenChat
                    ? 'bg-[#15803D] text-white hover:bg-[#116430]'
                    : 'bg-lk-primary text-white border border-lk-accent-line/25 hover:bg-lk-primary-hover'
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
                className="w-full py-2.5 px-4 bg-lk-track border border-lk-border text-lk-ink text-xs font-medium rounded-lg hover:bg-lk-track-hover transition-colors cursor-pointer"
              >
                Laisser mon numéro pour visiter
              </button>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    void handleVerifiedAnchorShare(
                      e,
                      {
                        title: room.title,
                        text: shareText,
                        url: resolvePublicShareUrl(appUrl),
                      },
                      (channel) => {
                        onShare?.(room, channel);
                      }
                    );
                  }}
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#15803D] text-white text-xs font-medium rounded-lg hover:bg-[#116430] transition-colors whitespace-nowrap tabular-nums"
                >
                  <Share2 className="w-4 h-4" aria-hidden="true" />
                  <span>Partager WhatsApp ({shareCount})</span>
                </a>
                <a
                  href={buildTelHref(COORDINATOR_WHATSAPP_LOCAL)}
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-lk-track border border-lk-border text-lk-ink text-xs font-medium rounded-lg hover:bg-lk-track-hover transition-colors whitespace-nowrap tabular-nums"
                >
                  <Phone className="w-4 h-4 text-lk-accent" aria-hidden="true" />
                  <span>Appeler {COORDINATOR_WHATSAPP_DISPLAY}</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Full-Screen Photo Lightbox Viewer */}
      {fullscreenOpen && currentPhoto && (
        <div
          className="fixed inset-0 z-[80] bg-black/98 flex flex-col select-none"
          role="dialog"
          aria-modal="true"
          aria-label={`Photo plein écran de ${room.title}`}
          onClick={(e) => {
            e.stopPropagation();
            if (fsSwipe.consumeDidSwipe()) return;
            setFullscreenOpen(false);
          }}
        >
          {/* Top Bar */}
          <div
            className="px-3 sm:px-5 py-3 flex items-center justify-between gap-3 bg-gradient-to-b from-black/85 to-transparent shrink-0 z-10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-white truncate">
                {room.title}
              </p>
              <p className="text-[11px] text-white/70 tabular-nums">
                {safePhotoIdx + 1} / {allPhotos.length}
                {fullscreenZoomed ? ' · Zoomé' : ''}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setFullscreenZoomed((z) => !z)}
                aria-label={fullscreenZoomed ? 'Réduire' : 'Zoomer'}
                title={fullscreenZoomed ? 'Réduire' : 'Zoomer'}
                className="w-10 h-10 rounded-full bg-white/12 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                {fullscreenZoomed ? (
                  <ZoomOut className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <ZoomIn className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerPhotoDownload(currentPhoto, `${room.title}-${safePhotoIdx + 1}.jpg`)
                }
                aria-label="Télécharger cette photo"
                title="Télécharger"
                className="w-10 h-10 rounded-full bg-white/12 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setFullscreenOpen(false)}
                aria-label="Fermer le plein écran"
                title="Fermer"
                className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/30 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Main Full-Screen Swipeable Photo Stage */}
          <div
            className={`relative flex-1 min-h-0 flex items-center justify-center ${
              fullscreenZoomed ? 'overflow-auto' : 'overflow-hidden touch-pan-y'
            }`}
            {...(fullscreenZoomed ? {} : fsSwipe.swipeHandlers)}
            onClick={(e) => e.stopPropagation()}
          >
            {fullscreenZoomed ? (
              <button
                type="button"
                onClick={() => setFullscreenZoomed(false)}
                className="min-w-full min-h-full flex items-center justify-center p-2 cursor-zoom-out"
                aria-label="Dézoomer la photo"
              >
                <img
                  src={currentPhoto}
                  alt={`${room.title} — photo ${safePhotoIdx + 1}`}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="max-w-none w-[180%] sm:w-[150%] h-auto object-contain select-none"
                />
              </button>
            ) : (
              <div
                className={`flex w-full h-full ${
                  fsSwipe.isDragging
                    ? 'transition-none'
                    : 'transition-transform duration-300 ease-out'
                }`}
                style={{
                  transform: `translateX(calc(-${safePhotoIdx * 100}% + ${fsSwipe.dragOffsetX}px))`,
                }}
              >
                {allPhotos.map((photoUrl, idx) => (
                  <div
                    key={`${room.id}-fs-${idx}`}
                    className="w-full h-full shrink-0 flex items-center justify-center p-2 sm:p-5"
                    onClick={() => {
                      if (fsSwipe.consumeDidSwipe()) return;
                      if (!failedPhotoMap[idx] && photoUrl) {
                        setFullscreenZoomed(true);
                      }
                    }}
                  >
                    {!failedPhotoMap[idx] && photoUrl ? (
                      <img
                        src={photoUrl}
                        alt={`${room.title} — photo ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        draggable={false}
                        className="max-w-full max-h-full w-auto h-auto object-contain rounded-sm cursor-zoom-in select-none"
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center p-6 text-white/70">
                        <BedDouble className="w-12 h-12 mb-2 text-[#FDE68A]" />
                        <span className="text-sm">{room.title}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {!fullscreenZoomed && allPhotos.length > 1 && (
              <>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePrevPhoto();
                  }}
                  aria-label="Photo précédente"
                  className="absolute left-2.5 sm:left-5 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-6 h-6" />
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleNextPhoto();
                  }}
                  aria-label="Photo suivante"
                  className="absolute right-2.5 sm:right-5 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-6 h-6" />
                </button>
              </>
            )}
          </div>

          {/* Bottom Thumbnail Strip when multiple photos exist */}
          {allPhotos.length > 1 && (
            <div
              className="px-4 py-3 bg-gradient-to-t from-black/90 to-transparent flex items-center justify-center gap-2 overflow-x-auto shrink-0 z-10"
              onClick={(e) => e.stopPropagation()}
            >
              {allPhotos.map((photoUrl, idx) => (
                <button
                  key={`${room.id}-fsthumb-${idx}`}
                  type="button"
                  onClick={() => {
                    setFullscreenZoomed(false);
                    setActivePhotoIdx(idx);
                  }}
                  aria-label={`Afficher photo ${idx + 1}`}
                  className={`w-12 h-10 sm:w-14 sm:h-11 rounded-md overflow-hidden border-2 shrink-0 transition cursor-pointer ${
                    idx === safePhotoIdx
                      ? 'border-[#FDE68A] scale-105 opacity-100'
                      : 'border-white/25 opacity-60 hover:opacity-100'
                  }`}
                >
                  <img
                    src={photoUrl}
                    alt={`Miniature ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
