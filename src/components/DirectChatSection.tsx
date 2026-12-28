import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Camera,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Film,
  Home,
  Image as ImageIcon,
  Loader2,
  MapPin,
  MessageCircle,
  MessageSquare,
  MessageSquareText,
  Mic,
  Paperclip,
  Pause,
  Phone,
  PhoneCall,
  PhoneMissed,
  Play,
  Send,
  ShieldCheck,
  Smile,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { ChatCameraModal, type CameraCaptureMode } from './ChatCameraModal';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  COORDINATOR_WHATSAPP_DISPLAY,
  COORDINATOR_WHATSAPP_LOCAL,
  type ChatConversation,
  type ChatMessage,
  type ChatMessageType,
  type Room,
  type UserProfile,
} from '../types';
import {
  blobToNormalizedDataUrl,
  CHAT_STICKERS,
  dataUrlToBlobUrl,
  formatDurationSec,
  formatFileSize,
  getStickerById,
  MAX_CHAT_MEDIA_DATA_URL_LENGTH,
  MAX_CHAT_RAW_FILE_BYTES,
  MAX_VOICE_SECONDS,
  pickSupportedAudioMimeType,
  resolveSafeFileMime,
  triggerChatMediaDownload,
} from '../utils/chatMedia';
import { compressImageFile } from '../utils/media';
import {
  buildAdminLandlordTemplates,
  buildAdminToLandlordChatMessage,
  buildCoordinatorContactUrl,
  buildFullListingMessage,
  buildTelHref,
  formatFcfa,
} from '../utils/whatsapp';

interface DirectChatSectionProps {
  user: User;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  conversations: ChatConversation[];
  userConversation: ChatConversation | null;
  conversationReady?: boolean;
  rooms?: Room[];
  appUrl?: string;
  contextRoom: Room | null;
  contextRequestKey?: string | null;
  adminTargetOwner?: { ownerUid: string; ownerName: string; neighborhood?: string } | null;
  onClearContextRoom: () => void;
  onClearAdminTargetOwner?: () => void;
  onInspectRoom?: (roomId: string) => void;
  onBackToHome?: () => void;
  onOpenPublisherProfile?: (ownerUid: string, ownerName: string) => void;
  onStartVoiceCall?: (target: {
    memberUid: string;
    calleeName: string;
    roomTitle?: string;
    neighborhood?: string;
  }) => void;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function sanitizeRoomId(raw?: string): string {
  if (!raw) return '';
  const cleaned = raw.trim();
  return VALID_ID_REGEX.test(cleaned) ? cleaned : '';
}

function formatMessageTime(ms: number): string {
  if (!ms) return '';
  try {
    const d = new Date(ms);
    const now = new Date();
    const sameDay =
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear();
    if (sameDay) {
      return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LK';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getGroupNeighborhood(raw?: string): string {
  const cleaned = (raw ?? '').trim();
  return cleaned || 'Quartier non précisé';
}

type MessageReceiptStatus = 'sent' | 'delivered' | 'read';

function getMessageReceiptStatus(
  msg: ChatMessage,
  isAdmin: boolean,
  conversation: ChatConversation | null
): MessageReceiptStatus {
  if (!conversation || msg.isPending || !msg.createdAtMs) return 'sent';
  const recipientReadAt = isAdmin
    ? conversation.userReadAtMs ?? 0
    : conversation.adminReadAtMs ?? 0;
  const recipientDeliveredAt = isAdmin
    ? conversation.userDeliveredAtMs ?? 0
    : conversation.adminDeliveredAtMs ?? 0;
  const recipientUnread = isAdmin
    ? conversation.unreadForUser
    : conversation.unreadForAdmin;

  if (recipientReadAt > 0 && msg.createdAtMs <= recipientReadAt) {
    return 'read';
  }
  // Fallback for older conversations created before read timestamps existed
  if (
    recipientReadAt === 0 &&
    recipientUnread === 0 &&
    conversation.lastMessageAtMs > 0 &&
    msg.createdAtMs <= conversation.lastMessageAtMs
  ) {
    return 'read';
  }
  if (recipientDeliveredAt > 0 && msg.createdAtMs <= recipientDeliveredAt) {
    return 'delivered';
  }
  return 'sent';
}

function getConversationPreviewReceipt(
  conv: ChatConversation
): MessageReceiptStatus {
  const userReadAt = conv.userReadAtMs ?? 0;
  const userDeliveredAt = conv.userDeliveredAtMs ?? 0;
  if (conv.unreadForUser === 0) return 'read';
  if (userReadAt > 0 && conv.lastMessageAtMs > 0 && conv.lastMessageAtMs <= userReadAt) {
    return 'read';
  }
  if (
    userDeliveredAt > 0 &&
    conv.lastMessageAtMs > 0 &&
    conv.lastMessageAtMs <= userDeliveredAt
  ) {
    return 'delivered';
  }
  return 'sent';
}

function MessageReceiptIndicator({
  status,
  showReadLabel = true,
}: {
  status: MessageReceiptStatus;
  showReadLabel?: boolean;
}) {
  if (status === 'read') {
    return (
      <span
        className="inline-flex items-center gap-0.5 text-lk-info font-semibold"
        title="Message lu"
        aria-label="Lu"
      >
        <CheckCheck className="w-3.5 h-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />
        {showReadLabel && <span>Lu</span>}
      </span>
    );
  }
  if (status === 'delivered') {
    return (
      <span
        className="inline-flex items-center text-lk-ink-subtle"
        title="Reçu, pas encore lu"
        aria-label="Reçu"
      >
        <CheckCheck className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} aria-hidden="true" />
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center text-lk-ink-subtle"
      title="Envoyé, pas encore ouvert"
      aria-label="Envoyé"
    >
      <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} aria-hidden="true" />
    </span>
  );
}

function VoiceMessageBubble({
  src,
  mediaName,
  durationSec,
  isMine,
}: {
  src: string;
  mediaName?: string;
  durationSec?: number;
  isMine: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [blobSrc, setBlobSrc] = useState<string>('');
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(durationSec || 0);
  const [detectedMime, setDetectedMime] = useState<string>('audio/webm');

  useEffect(() => {
    setPlaying(false);
    setAudioError(null);
    setCurrentTime(0);
    setTotalDuration(durationSec || 0);

    if (!src) {
      setBlobSrc('');
      setLoading(false);
      setAudioError('Audio introuvable.');
      return;
    }

    if (src.startsWith('data:')) {
      setLoading(true);
      const converted = dataUrlToBlobUrl(src);
      if (converted) {
        setBlobSrc(converted.url);
        setDetectedMime(converted.mime);
        return () => {
          URL.revokeObjectURL(converted.url);
        };
      }
      // Fallback to raw src if decoding fails
      setBlobSrc(src);
      setLoading(false);
      return;
    }

    setBlobSrc(src);
    setLoading(true);
  }, [src, durationSec]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !blobSrc) return;

    const onPlay = () => {
      setPlaying(true);
      setLoading(false);
      setAudioError(null);
    };
    const onPause = () => setPlaying(false);
    const onWaiting = () => setLoading(true);
    const onCanPlay = () => {
      setLoading(false);
      setAudioError(null);
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setTotalDuration(Math.round(audio.duration));
      }
    };
    const onEnded = () => {
      setPlaying(false);
      setCurrentTime(0);
    };
    const onTimeUpdate = () => setCurrentTime(audio.currentTime || 0);
    const onLoaded = () => {
      setLoading(false);
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setTotalDuration(Math.round(audio.duration));
      }
    };
    const onError = () => {
      setPlaying(false);
      setLoading(false);
      setAudioError('Format non lu sur cet appareil. Téléchargez le vocal.');
    };

    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('canplay', onCanPlay);
    audio.addEventListener('canplaythrough', onCanPlay);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoaded);
    audio.addEventListener('error', onError);

    try {
      audio.load();
    } catch {
      setLoading(false);
    }

    // Never leave the spinner stuck forever on mobile WebViews that delay canplay until tap
    const fallbackTimer = window.setTimeout(() => {
      setLoading(false);
    }, 1800);

    return () => {
      window.clearTimeout(fallbackTimer);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('canplaythrough', onCanPlay);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoaded);
      audio.removeEventListener('error', onError);
    };
  }, [blobSrc]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !blobSrc) return;
    setAudioError(null);
    if (playing) {
      audio.pause();
      return;
    }
    setLoading(true);
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          setLoading(false);
          setPlaying(true);
        })
        .catch(() => {
          setLoading(false);
          setPlaying(false);
          setAudioError('Lecture impossible ici. Téléchargez le vocal pour l’écouter.');
        });
    }
  };

  const downloadExt = detectedMime.includes('mp4')
    ? 'm4a'
    : detectedMime.includes('ogg')
      ? 'ogg'
      : detectedMime.includes('mpeg')
        ? 'mp3'
        : 'webm';
  const safeDownloadName = `${mediaName || 'message-vocal'}.${downloadExt}`;

  const progressPct =
    totalDuration > 0 ? Math.min(100, Math.round((currentTime / totalDuration) * 100)) : 0;

  return (
    <div className="min-w-[215px] max-w-[265px] py-0.5 space-y-1.5">
      <div className="flex items-center gap-2.5">
        {blobSrc && (
          <audio
            ref={audioRef}
            src={blobSrc}
            preload="auto"
            playsInline
            aria-hidden="true"
            className="sr-only"
          />
        )}
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? 'Mettre le vocal en pause' : 'Écouter le message vocal'}
          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
            isMine
              ? 'bg-[#FDE68A] text-[#082B20] hover:bg-[#F6D365]'
              : 'bg-lk-primary text-white hover:bg-lk-primary-hover'
          }`}
        >
          {loading && !playing ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : playing ? (
            <Pause className="w-4 h-4" aria-hidden="true" />
          ) : (
            <Play className="w-4 h-4 ml-0.5" aria-hidden="true" />
          )}
        </button>
        <div className="flex-1 min-w-0 space-y-1.5">
          <div
            className={`h-1.5 w-full rounded-full overflow-hidden ${
              isMine ? 'bg-white/25' : 'bg-lk-border'
            }`}
          >
            <div
              className={`h-full rounded-full transition-all duration-150 ${
                isMine ? 'bg-[#FDE68A]' : 'bg-lk-accent'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div
            className={`flex items-center justify-between text-[10px] font-mono tabular-nums ${
              isMine ? 'text-white/80' : 'text-lk-ink-muted'
            }`}
          >
            <span className="inline-flex items-center gap-1 font-sans">
              <Mic className="w-3 h-3" aria-hidden="true" />
              <span>Vocal</span>
            </span>
            <span>
              {playing
                ? formatDurationSec(currentTime)
                : formatDurationSec(totalDuration || durationSec || 0)}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => triggerChatMediaDownload(src, safeDownloadName)}
          title="Télécharger le vocal"
          aria-label="Télécharger le message vocal"
          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
            isMine
              ? 'bg-white/15 hover:bg-white/25 text-white'
              : 'bg-lk-track hover:bg-lk-track-hover text-lk-accent'
          }`}
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      {audioError && (
        <p
          className={`text-[10px] leading-snug ${
            isMine ? 'text-[#FDE68A]' : 'text-lk-danger-text'
          }`}
        >
          {audioError}
        </p>
      )}
    </div>
  );
}

function ChatVideoBubble({
  src,
  mediaName,
}: {
  src: string;
  mediaName?: string;
}) {
  const [blobSrc, setBlobSrc] = useState<string>('');
  const [videoError, setVideoError] = useState(false);

  useEffect(() => {
    setVideoError(false);
    if (!src) {
      setBlobSrc('');
      return;
    }
    if (src.startsWith('data:')) {
      const converted = dataUrlToBlobUrl(src);
      if (converted) {
        setBlobSrc(converted.url);
        return () => {
          URL.revokeObjectURL(converted.url);
        };
      }
    }
    setBlobSrc(src);
  }, [src]);

  return (
    <div className="space-y-1.5 max-w-[270px]">
      {blobSrc && (
        <video
          src={blobSrc}
          controls
          playsInline
          preload="auto"
          onError={() => setVideoError(true)}
          className="w-full max-h-[240px] rounded-xl bg-black"
        />
      )}
      {videoError && (
        <p className="px-1.5 text-[10px] opacity-90">
          Vidéo non lue ici : appuyez sur Enregistrer pour l’ouvrir sur le téléphone.
        </p>
      )}
      <div className="px-1.5 pb-0.5 flex items-center justify-between gap-2 text-[11px]">
        <span className="truncate opacity-85">{mediaName || 'Vidéo'}</span>
        <button
          type="button"
          onClick={() => triggerChatMediaDownload(src, mediaName || 'video.mp4')}
          className="inline-flex items-center gap-1 font-semibold underline cursor-pointer shrink-0"
        >
          <Download className="w-3 h-3" aria-hidden="true" />
          <span>Enregistrer</span>
        </button>
      </div>
    </div>
  );
}

export function DirectChatSection({
  user,
  userProfile,
  isAdmin,
  conversations,
  userConversation,
  conversationReady = true,
  rooms = [],
  appUrl = '',
  contextRoom,
  contextRequestKey = null,
  adminTargetOwner = null,
  onClearContextRoom,
  onClearAdminTargetOwner,
  onInspectRoom,
  onBackToHome,
  onOpenPublisherProfile,
  onStartVoiceCall,
}: DirectChatSectionProps) {
  const [selectedUserId, setSelectedUserId] = useState<string | null>(() =>
    isAdmin ? null : user.uid
  );
  const [neighborhoodFilter, setNeighborhoodFilter] = useState<string>('all');
  const [collapsedNeighborhoods, setCollapsedNeighborhoods] = useState<Record<string, boolean>>({});
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showStickerPicker, setShowStickerPicker] = useState(false);
  const [showTemplatesPicker, setShowTemplatesPicker] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; name: string } | null>(null);
  const [cameraModalMode, setCameraModalMode] = useState<CameraCaptureMode | null>(null);

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartedAtRef = useRef<number>(0);
  const discardRecordingRef = useRef<boolean>(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const cameraPhotoFallbackRef = useRef<HTMLInputElement | null>(null);
  const cameraVideoFallbackRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const readReceiptSentRef = useRef<Set<string>>(new Set());
  const autoSentRequestKeysRef = useRef<Set<string>>(new Set());

  const roomsById = useMemo(() => {
    const map = new Map<string, Room>();
    for (const r of rooms) {
      map.set(r.id, r);
    }
    return map;
  }, [rooms]);

  const cleanupRecordingResources = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    setIsRecording(false);
    setRecordingSec(0);
  };

  useEffect(() => {
    return () => {
      discardRecordingRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore stop errors on unmount
        }
      }
      cleanupRecordingResources();
    };
  }, []);

  // Handle Android Back press inside chat before leaving the chat view
  useEffect(() => {
    const onBackPress = (event: Event) => {
      if (cameraModalMode) {
        event.preventDefault();
        setCameraModalMode(null);
        return;
      }
      if (lightboxImage) {
        event.preventDefault();
        setLightboxImage(null);
        return;
      }
      if (showStickerPicker) {
        event.preventDefault();
        setShowStickerPicker(false);
        return;
      }
      if (showAttachMenu) {
        event.preventDefault();
        setShowAttachMenu(false);
        return;
      }
      if (
        isAdmin &&
        selectedUserId &&
        typeof window !== 'undefined' &&
        window.innerWidth < 1024
      ) {
        event.preventDefault();
        setSelectedUserId(null);
      }
    };
    window.addEventListener('lk-back-press', onBackPress);
    return () => window.removeEventListener('lk-back-press', onBackPress);
  }, [cameraModalMode, lightboxImage, showStickerPicker, showAttachMenu, isAdmin, selectedUserId]);

  // When admin jumps from a listing to chat directly with its creator/owner, select that thread immediately.
  useEffect(() => {
    if (!isAdmin || !adminTargetOwner?.ownerUid) return;
    setSelectedUserId(adminTargetOwner.ownerUid);
  }, [isAdmin, adminTargetOwner?.ownerUid, contextRequestKey]);

  // Sync active thread when switching role or receiving admin list on desktop
  useEffect(() => {
    if (!isAdmin) {
      setSelectedUserId(user.uid);
      return;
    }
    if (adminTargetOwner?.ownerUid && selectedUserId === adminTargetOwner.ownerUid) {
      return;
    }
    if (
      selectedUserId &&
      conversations.some((c) => c.userUid === selectedUserId)
    ) {
      return;
    }
    if (
      typeof window !== 'undefined' &&
      window.innerWidth >= 1024 &&
      conversations.length > 0 &&
      !adminTargetOwner?.ownerUid
    ) {
      setSelectedUserId(conversations[0].userUid);
    }
  }, [isAdmin, user.uid, conversations, selectedUserId, adminTargetOwner?.ownerUid]);

  const activeConversationId = isAdmin ? selectedUserId : user.uid;

  const activeConversation = useMemo(() => {
    if (!activeConversationId) return null;
    if (!isAdmin) return userConversation;
    return conversations.find((c) => c.userUid === activeConversationId) ?? null;
  }, [isAdmin, activeConversationId, conversations, userConversation]);

  // Real-time messages listener for the active conversation
  useEffect(() => {
    if (!activeConversationId || !VALID_ID_REGEX.test(activeConversationId)) {
      setMessages([]);
      setMessagesLoading(false);
      return;
    }
    setMessagesLoading(true);
    setErrorMsg(null);
    const path = `conversations/${activeConversationId}/messages`;
    const q = query(
      collection(db, 'conversations', activeConversationId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(100)
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: ChatMessage[] = snap.docs.map((d) => {
          const data = d.data();
          const createdTs = data.createdAt as Timestamp | undefined;
          return {
            id: d.id,
            conversationId: String(data.conversationId ?? activeConversationId),
            senderUid: String(data.senderUid ?? ''),
            senderRole: data.senderRole === 'admin' ? 'admin' : 'user',
            senderName: String(data.senderName ?? ''),
            text: String(data.text ?? ''),
            roomId: String(data.roomId ?? ''),
            roomTitle: String(data.roomTitle ?? ''),
            messageType: (data.messageType as ChatMessageType) || 'text',
            stickerId: data.stickerId ? String(data.stickerId) : undefined,
            mediaUrl: data.mediaUrl ? String(data.mediaUrl) : undefined,
            mediaName: data.mediaName ? String(data.mediaName) : undefined,
            mediaSizeBytes:
              typeof data.mediaSizeBytes === 'number' ? data.mediaSizeBytes : undefined,
            mediaDurationSec:
              typeof data.mediaDurationSec === 'number' ? data.mediaDurationSec : undefined,
            createdAtMs: createdTs ? createdTs.toMillis() : Date.now(),
            isPending: !createdTs,
          };
        });
        setMessages(list);
        setMessagesLoading(false);
      },
      (error) => {
        setMessagesLoading(false);
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code: unknown }).code)
            : '';
        if (code === 'permission-denied') {
          setErrorMsg('Accès à cette discussion refusé. Veuillez vous reconnecter.');
        } else if (code === 'resource-exhausted') {
          setErrorMsg('Limite quotidienne de la base atteinte. Réessayez demain.');
        } else if (code === 'unavailable') {
          setErrorMsg('Connexion instable. Vérifiez votre réseau internet.');
        } else {
          setErrorMsg('Impossible de charger les messages pour le moment.');
        }
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
    return unsubscribe;
  }, [activeConversationId]);

  // Auto-mark unread messages as read (with server timestamps) when viewing this active thread
  useEffect(() => {
    if (!activeConversation || !activeConversationId) return;
    if (isAdmin) {
      const needsAdminRead =
        activeConversation.unreadForAdmin > 0 ||
        (activeConversation.lastSenderRole === 'user' &&
          activeConversation.lastMessageAtMs > 0 &&
          activeConversation.lastMessageAtMs > (activeConversation.adminReadAtMs ?? 0));
      if (!needsAdminRead) return;
      const key = `admin:${activeConversationId}:${activeConversation.lastMessageAtMs}:${activeConversation.unreadForAdmin}`;
      if (readReceiptSentRef.current.has(key)) return;
      readReceiptSentRef.current.add(key);
      updateDoc(doc(db, 'conversations', activeConversationId), {
        unreadForAdmin: 0,
        adminDeliveredAt: serverTimestamp(),
        adminReadAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {
        readReceiptSentRef.current.delete(key);
      });
    } else {
      const needsUserRead =
        activeConversation.unreadForUser > 0 ||
        (activeConversation.lastSenderRole === 'admin' &&
          activeConversation.lastMessageAtMs > 0 &&
          activeConversation.lastMessageAtMs > (activeConversation.userReadAtMs ?? 0));
      if (!needsUserRead) return;
      const key = `user:${activeConversationId}:${activeConversation.lastMessageAtMs}:${activeConversation.unreadForUser}`;
      if (readReceiptSentRef.current.has(key)) return;
      readReceiptSentRef.current.add(key);
      updateDoc(doc(db, 'conversations', activeConversationId), {
        unreadForUser: 0,
        userDeliveredAt: serverTimestamp(),
        userReadAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {
        readReceiptSentRef.current.delete(key);
      });
    }
  }, [
    isAdmin,
    activeConversationId,
    activeConversation?.unreadForAdmin,
    activeConversation?.unreadForUser,
    activeConversation?.lastSenderRole,
    activeConversation?.lastMessageAtMs,
    activeConversation?.adminReadAtMs,
    activeConversation?.userReadAtMs,
  ]);

  // Smooth scroll to newest message
  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, activeConversationId]);

  const currentUserDisplayName = useMemo(() => {
    if (isAdmin) return 'Gestionnaire Labyrinthe';
    const full = [userProfile?.firstName, userProfile?.lastName]
      .filter(Boolean)
      .join(' ')
      .trim();
    return (full || user.displayName || 'Membre Kolda').slice(0, 80);
  }, [isAdmin, userProfile, user.displayName]);

  const commitChatMessage = async (payload: {
    text: string;
    messageType?: ChatMessageType;
    stickerId?: string;
    mediaUrl?: string;
    mediaName?: string;
    mediaSizeBytes?: number;
    mediaDurationSec?: number;
  }): Promise<boolean> => {
    const trimmed = payload.text.trim().slice(0, 1000);
    if (!trimmed || !activeConversationId || sending) return false;
    if (!VALID_ID_REGEX.test(activeConversationId)) return false;

    setErrorMsg(null);
    setSending(true);
    const msgRef = doc(collection(db, 'conversations', activeConversationId, 'messages'));
    const convRef = doc(db, 'conversations', activeConversationId);
    const preview = trimmed.slice(0, 200);
    const roomId = contextRoom ? sanitizeRoomId(contextRoom.id) : '';
    const roomTitle = (contextRoom ? contextRoom.title : '').slice(0, 120);
    const senderRole: 'admin' | 'user' = isAdmin ? 'admin' : 'user';
    const userNeighborhood = (userProfile?.neighborhood || 'Kolda').slice(0, 80);

    try {
      const batch = writeBatch(db);

      if (isAdmin) {
        if (!activeConversation) {
          if (adminTargetOwner?.ownerUid === activeConversationId) {
            const targetName = (adminTargetOwner.ownerName || 'Propriétaire').trim().slice(0, 80) || 'Propriétaire';
            const targetNeighborhood = (
              adminTargetOwner.neighborhood ||
              contextRoom?.neighborhood ||
              'Kolda'
            )
              .trim()
              .slice(0, 80);
            batch.set(convRef, {
              userUid: activeConversationId,
              userName: targetName,
              userNeighborhood: targetNeighborhood,
              lastRoomId: roomId,
              lastRoomTitle: roomTitle,
              lastMessageText: preview,
              lastSenderRole: 'admin',
              unreadForAdmin: 0,
              unreadForUser: 1,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
              lastMessageAt: serverTimestamp(),
            });
          } else {
            setErrorMsg('Sélectionnez une conversation ouverte par un membre.');
            setSending(false);
            return false;
          }
        } else {
          batch.update(convRef, {
            lastRoomId: roomId,
            lastRoomTitle: roomTitle,
            lastMessageText: preview,
            lastSenderRole: 'admin',
            unreadForUser: increment(1),
            lastMessageAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } else if (!userConversation) {
        batch.set(convRef, {
          userUid: user.uid,
          userName: currentUserDisplayName,
          userNeighborhood,
          lastRoomId: roomId,
          lastRoomTitle: roomTitle,
          lastMessageText: preview,
          lastSenderRole: 'user',
          unreadForAdmin: 1,
          unreadForUser: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          lastMessageAt: serverTimestamp(),
        });
      } else {
        batch.update(convRef, {
          userName: currentUserDisplayName,
          userNeighborhood,
          lastRoomId: roomId,
          lastRoomTitle: roomTitle,
          lastMessageText: preview,
          lastSenderRole: 'user',
          unreadForAdmin: increment(1),
          lastMessageAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const msgDoc: Record<string, unknown> = {
        conversationId: activeConversationId,
        senderUid: user.uid,
        senderRole,
        senderName: currentUserDisplayName,
        text: trimmed,
        roomId,
        roomTitle,
        messageType: payload.messageType || 'text',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (payload.stickerId) msgDoc.stickerId = payload.stickerId.slice(0, 40);
      if (payload.mediaUrl) msgDoc.mediaUrl = payload.mediaUrl;
      if (payload.mediaName) msgDoc.mediaName = payload.mediaName.slice(0, 120);
      if (typeof payload.mediaSizeBytes === 'number') {
        msgDoc.mediaSizeBytes = Math.min(560000, Math.max(0, Math.round(payload.mediaSizeBytes)));
      }
      if (typeof payload.mediaDurationSec === 'number') {
        msgDoc.mediaDurationSec = Math.min(60, Math.max(0, Math.round(payload.mediaDurationSec)));
      }

      batch.set(msgRef, msgDoc);

      await batch.commit();
      if (!isAdmin && contextRoom) {
        onClearContextRoom();
      } else if (isAdmin && contextRoom) {
        onClearContextRoom();
      }
      return true;
    } catch (error) {
      setErrorMsg('Message non envoyé. Vérifiez votre connexion puis réessayez.');
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `conversations/${activeConversationId}`
      );
      return false;
    } finally {
      setSending(false);
    }
  };

  // Automatically send the ENTIRE listing content whenever an interested member clicks "Chat direct"
  // on a listing (works for the first listing AND every future listing they click).
  useEffect(() => {
    if (isAdmin || !conversationReady || !contextRoom || !contextRequestKey) return;
    if (autoSentRequestKeysRef.current.has(contextRequestKey)) return;
    if (sending) return;

    autoSentRequestKeysRef.current.add(contextRequestKey);
    const fullListingText = buildFullListingMessage(contextRoom, appUrl, {
      header: 'Bonjour Le Labyrinthe Kolda, je suis intéressé(e) par cette annonce :',
      footer: 'Merci de me confirmer la disponibilité pour une visite.',
      maxLen: 980,
    });
    void commitChatMessage({
      text: fullListingText,
      messageType: 'text',
    }).then((ok) => {
      if (!ok) {
        autoSentRequestKeysRef.current.delete(contextRequestKey);
      }
    });
  }, [isAdmin, conversationReady, contextRoom, contextRequestKey, appUrl, sending]);

  // Automatically send the ENTIRE listing content when Admin jumps directly from a listing
  // into the chat thread of the listing creator/owner.
  useEffect(() => {
    if (!isAdmin || !adminTargetOwner?.ownerUid || !contextRoom || !contextRequestKey) return;
    if (activeConversationId !== adminTargetOwner.ownerUid) return;
    if (autoSentRequestKeysRef.current.has(contextRequestKey)) return;
    if (sending) return;

    autoSentRequestKeysRef.current.add(contextRequestKey);
    const fullListingText = buildAdminToLandlordChatMessage(contextRoom, appUrl);
    void commitChatMessage({
      text: fullListingText,
      messageType: 'text',
    }).then((ok) => {
      if (!ok) {
        autoSentRequestKeysRef.current.delete(contextRequestKey);
      }
    });
  }, [
    isAdmin,
    adminTargetOwner,
    activeConversationId,
    contextRoom,
    contextRequestKey,
    appUrl,
    sending,
  ]);

  const sendMessageText = async (rawText: string) => {
    const ok = await commitChatMessage({ text: rawText, messageType: 'text' });
    if (ok) {
      setDraft('');
      inputRef.current?.focus();
    }
  };

  const handleSendSticker = async (stickerId: string, label: string, emoji: string) => {
    setShowStickerPicker(false);
    setShowAttachMenu(false);
    setShowTemplatesPicker(false);
    await commitChatMessage({
      text: `${emoji} ${label}`,
      messageType: 'sticker',
      stickerId,
    });
  };

  const sendCompressedPhotoFile = async (file: File) => {
    setErrorMsg(null);
    setSending(true);
    try {
      const dataUrl = await compressImageFile(file, 920, 320000);
      if (dataUrl.length > MAX_CHAT_MEDIA_DATA_URL_LENGTH) {
        setErrorMsg('Photo trop volumineuse après compression. Essayez une autre photo.');
        setSending(false);
        return;
      }
      setSending(false);
      await commitChatMessage({
        text: '📷 Photo',
        messageType: 'image',
        mediaUrl: dataUrl,
        mediaName: (file.name || 'photo.jpg').slice(0, 120),
        mediaSizeBytes: Math.round((dataUrl.length * 3) / 4),
      });
    } catch (err) {
      setSending(false);
      setErrorMsg(err instanceof Error ? err.message : "Impossible d'envoyer la photo.");
    }
  };

  const handlePhotoSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setShowAttachMenu(false);
    if (!file) return;
    await sendCompressedPhotoFile(file);
  };

  const handleCameraVideoCaptured = async (
    blob: Blob,
    durationSec: number,
    mimeType: string
  ) => {
    setErrorMsg(null);
    if (blob.size > MAX_CHAT_RAW_FILE_BYTES) {
      setErrorMsg(
        `Vidéo trop volumineuse (${formatFileSize(blob.size)}). Limite actuelle : 520 Ko. Enregistrez un clip plus court ou partagez sur WhatsApp au ${COORDINATOR_WHATSAPP_DISPLAY}.`
      );
      return;
    }
    try {
      const dataUrl = await blobToNormalizedDataUrl(blob, mimeType || 'video/webm');
      if (dataUrl.length > MAX_CHAT_MEDIA_DATA_URL_LENGTH) {
        setErrorMsg('Vidéo trop lourde pour le chat direct (max 520 Ko).');
        return;
      }
      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      await commitChatMessage({
        text: `🎬 Vidéo (${formatDurationSec(durationSec)})`,
        messageType: 'video',
        mediaUrl: dataUrl,
        mediaName: `video-camera-${durationSec}s.${ext}`,
        mediaSizeBytes: blob.size,
        mediaDurationSec: durationSec,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Impossible d'envoyer la vidéo.");
    }
  };

  const handleDocumentSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setShowAttachMenu(false);
    if (!file) return;
    setErrorMsg(null);

    const safeMime = resolveSafeFileMime(file, 'document');
    if (!safeMime) {
      setErrorMsg('Format non supporté. Envoyez un fichier PDF, Word, Excel ou TXT.');
      return;
    }
    if (file.size > MAX_CHAT_RAW_FILE_BYTES) {
      setErrorMsg(
        `Document trop lourd (${formatFileSize(file.size)}). Limite actuelle : 520 Ko pour l’envoi direct.`
      );
      return;
    }

    try {
      const dataUrl = await blobToNormalizedDataUrl(file, safeMime);
      if (dataUrl.length > MAX_CHAT_MEDIA_DATA_URL_LENGTH) {
        setErrorMsg('Document trop volumineux pour le chat direct (max 520 Ko).');
        return;
      }
      await commitChatMessage({
        text: `📄 ${file.name || 'Document'}`.slice(0, 200),
        messageType: 'document',
        mediaUrl: dataUrl,
        mediaName: (file.name || 'document').slice(0, 120),
        mediaSizeBytes: file.size,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Impossible d'envoyer ce document.");
    }
  };

  const handleVideoSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setShowAttachMenu(false);
    if (!file) return;
    setErrorMsg(null);

    const safeMime = resolveSafeFileMime(file, 'video');
    if (!safeMime) {
      setErrorMsg('Format vidéo non supporté. Utilisez MP4, WebM ou MOV.');
      return;
    }
    if (file.size > MAX_CHAT_RAW_FILE_BYTES) {
      setErrorMsg(
        `Vidéo trop volumineuse (${formatFileSize(file.size)}). Limite actuelle en direct : 520 Ko (très courte vidéo). Bientôt vous pourrez envoyer des vidéos complètes ! En attendant, envoyez des photos, un vocal, ou partagez la vidéo sur WhatsApp au ${COORDINATOR_WHATSAPP_DISPLAY}.`
      );
      return;
    }

    try {
      const dataUrl = await blobToNormalizedDataUrl(file, safeMime);
      if (dataUrl.length > MAX_CHAT_MEDIA_DATA_URL_LENGTH) {
        setErrorMsg('Vidéo trop lourde pour le chat direct (max 520 Ko).');
        return;
      }
      await commitChatMessage({
        text: `🎬 Vidéo (${file.name || 'clip'})`.slice(0, 200),
        messageType: 'video',
        mediaUrl: dataUrl,
        mediaName: (file.name || 'video.mp4').slice(0, 120),
        mediaSizeBytes: file.size,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Impossible d'envoyer la vidéo.");
    }
  };

  const startVoiceRecording = async () => {
    if (isRecording || sending) return;
    setErrorMsg(null);
    setShowAttachMenu(false);
    setShowStickerPicker(false);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorMsg("L'enregistrement vocal n'est pas disponible sur ce navigateur.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = pickSupportedAudioMimeType();
      let recorder: MediaRecorder;
      try {
        recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 24000 })
          : new MediaRecorder(stream, { audioBitsPerSecond: 24000 });
      } catch {
        try {
          recorder = preferredMime
            ? new MediaRecorder(stream, { mimeType: preferredMime })
            : new MediaRecorder(stream);
        } catch {
          recorder = new MediaRecorder(stream);
        }
      }

      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      discardRecordingRef.current = false;
      recordStartedAtRef.current = Date.now();
      setRecordingSec(0);
      setIsRecording(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const shouldDiscard = discardRecordingRef.current;
        const durationSec = Math.max(
          1,
          Math.min(MAX_VOICE_SECONDS, Math.round((Date.now() - recordStartedAtRef.current) / 1000))
        );
        const chunks = [...audioChunksRef.current];
        const detectedChunkMime = chunks.find((c) => c.type)?.type || '';
        const fallbackMime =
          detectedChunkMime || recorder.mimeType || preferredMime || 'audio/webm';
        cleanupRecordingResources();

        if (shouldDiscard || chunks.length === 0) return;

        const blob = new Blob(chunks, { type: fallbackMime });
        if (blob.size < 300) {
          setErrorMsg('Vocal trop court, maintenez quelques secondes puis renvoyez.');
          return;
        }
        if (blob.size > MAX_CHAT_RAW_FILE_BYTES) {
          setErrorMsg('Vocal trop long pour le chat direct (max 45 s).');
          return;
        }

        try {
          const dataUrl = await blobToNormalizedDataUrl(blob, fallbackMime);
          if (dataUrl.length > MAX_CHAT_MEDIA_DATA_URL_LENGTH) {
            setErrorMsg('Vocal trop volumineux. Essayez un message plus court.');
            return;
          }
          await commitChatMessage({
            text: `🎤 Message vocal (${formatDurationSec(durationSec)})`,
            messageType: 'voice',
            mediaUrl: dataUrl,
            mediaName: `vocal-${durationSec}s`,
            mediaSizeBytes: blob.size,
            mediaDurationSec: durationSec,
          });
        } catch {
          setErrorMsg("Impossible de préparer le message vocal.");
        }
      };

      recorder.start(250);
      recordTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordStartedAtRef.current) / 1000);
        setRecordingSec(elapsed);
        if (elapsed >= MAX_VOICE_SECONDS) {
          if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
            mediaRecorderRef.current.stop();
          }
        }
      }, 250);
    } catch {
      cleanupRecordingResources();
      setErrorMsg('Accès au micro refusé. Autorisez le microphone pour envoyer un vocal.');
    }
  };

  const stopVoiceRecording = (discard: boolean) => {
    discardRecordingRef.current = discard;
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        cleanupRecordingResources();
      }
    } else {
      cleanupRecordingResources();
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await sendMessageText(draft);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (draft.trim()) {
        void sendMessageText(draft);
      }
    }
  };

  const totalAdminUnread = useMemo(
    () => conversations.reduce((sum, c) => sum + c.unreadForAdmin, 0),
    [conversations]
  );

  const groupedNeighborhoods = useMemo(() => {
    const map = new Map<
      string,
      {
        neighborhood: string;
        items: ChatConversation[];
        unreadCount: number;
        latestAtMs: number;
      }
    >();
    for (const conv of conversations) {
      const neighborhood = getGroupNeighborhood(conv.userNeighborhood);
      const existing = map.get(neighborhood);
      if (existing) {
        existing.items.push(conv);
        existing.unreadCount += conv.unreadForAdmin;
        if (conv.lastMessageAtMs > existing.latestAtMs) {
          existing.latestAtMs = conv.lastMessageAtMs;
        }
      } else {
        map.set(neighborhood, {
          neighborhood,
          items: [conv],
          unreadCount: conv.unreadForAdmin,
          latestAtMs: conv.lastMessageAtMs,
        });
      }
    }
    const groups = Array.from(map.values());
    for (const group of groups) {
      group.items.sort((a, b) => b.lastMessageAtMs - a.lastMessageAtMs);
    }
    groups.sort((a, b) => {
      if (a.unreadCount > 0 && b.unreadCount === 0) return -1;
      if (b.unreadCount > 0 && a.unreadCount === 0) return 1;
      if (b.latestAtMs !== a.latestAtMs) return b.latestAtMs - a.latestAtMs;
      return a.neighborhood.localeCompare(b.neighborhood, 'fr');
    });
    return groups;
  }, [conversations]);

  const neighborhoodOptions = useMemo(
    () =>
      [...groupedNeighborhoods].sort((a, b) =>
        a.neighborhood.localeCompare(b.neighborhood, 'fr')
      ),
    [groupedNeighborhoods]
  );

  useEffect(() => {
    if (
      neighborhoodFilter !== 'all' &&
      !groupedNeighborhoods.some((g) => g.neighborhood === neighborhoodFilter)
    ) {
      setNeighborhoodFilter('all');
    }
  }, [neighborhoodFilter, groupedNeighborhoods]);

  const visibleGroups = useMemo(() => {
    if (neighborhoodFilter === 'all') return groupedNeighborhoods;
    return groupedNeighborhoods.filter((g) => g.neighborhood === neighborhoodFilter);
  }, [groupedNeighborhoods, neighborhoodFilter]);

  const toggleNeighborhoodGroup = (neighborhood: string) => {
    setCollapsedNeighborhoods((prev) => ({
      ...prev,
      [neighborhood]: !prev[neighborhood],
    }));
  };

  const showConversationListOnMobile = isAdmin && !selectedUserId;
  const showChatPaneOnMobile = !isAdmin || Boolean(selectedUserId);

  return (
    <section className="fixed inset-x-0 top-16 bottom-0 z-30 flex flex-col bg-lk-canvas lg:static lg:inset-auto lg:z-auto lg:max-w-6xl lg:mx-auto lg:px-6 lg:py-4 lg:bg-transparent">
      <div className="hidden lg:flex mb-3 flex-wrap items-end justify-between gap-3 shrink-0">
        <div>
          <p className="text-xs font-medium text-lk-accent mb-0.5">
            Messagerie privée en direct
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-lk-ink tracking-[-0.02em]">
            {isAdmin ? (
              <>
                Messages <em className="italic font-medium text-lk-accent">reçus</em>
                {totalAdminUnread > 0 && (
                  <span className="ml-2 font-mono text-base font-semibold text-lk-accent tabular-nums">
                    ({totalAdminUnread} non {totalAdminUnread > 1 ? 'lus' : 'lu'})
                  </span>
                )}
              </>
            ) : (
              <>
                Chat <em className="italic font-medium text-lk-accent">direct</em>
              </>
            )}
          </h1>
          <p className="text-xs text-lk-ink-muted mt-0.5">
            {isAdmin
              ? 'Répondez directement aux chercheurs et propriétaires depuis l’application.'
              : `Échangez en direct avec le gestionnaire Le Labyrinthe Kolda (${COORDINATOR_WHATSAPP_DISPLAY}) pour organiser vos visites.`}
          </p>
        </div>

        {!isAdmin && (
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={buildCoordinatorContactUrl(contextRoom ?? undefined, appUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 bg-[#15803D] hover:bg-[#116430] text-white text-xs font-semibold rounded-xl transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>WhatsApp</span>
            </a>
            <a
              href={buildTelHref(COORDINATOR_WHATSAPP_LOCAL)}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 bg-lk-surface border border-lk-border hover:border-lk-accent-line text-lk-ink text-xs font-semibold rounded-xl transition-colors whitespace-nowrap tabular-nums"
            >
              <Phone className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
              <span>{COORDINATOR_WHATSAPP_DISPLAY}</span>
            </a>
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 bg-lk-surface lg:border lg:border-lk-border lg:rounded-2xl overflow-hidden lg:shadow-sm flex flex-col lg:grid lg:grid-cols-12 lg:h-[calc(100dvh-164px)] lg:min-h-[480px] lg:max-h-[760px]">
        {/* Admin Conversations Sidebar */}
        {isAdmin && (
          <aside
            className={`flex-1 lg:col-span-4 lg:border-r border-lk-border flex-col min-h-0 ${
              showConversationListOnMobile ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <div className="px-4 py-3 border-b border-lk-border bg-lk-canvas-alt space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-lk-ink">
                  Discussions ({conversations.length})
                </span>
                <span className="text-[11px] font-mono text-lk-ink-muted tabular-nums">
                  {groupedNeighborhoods.length}{' '}
                  {groupedNeighborhoods.length > 1 ? 'quartiers' : 'quartier'}
                </span>
              </div>
              {neighborhoodOptions.length > 1 && (
                <div className="relative">
                  <MapPin
                    className="w-3.5 h-3.5 text-lk-accent absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <select
                    value={neighborhoodFilter}
                    onChange={(e) => setNeighborhoodFilter(e.target.value)}
                    aria-label="Filtrer les discussions par quartier"
                    className="w-full h-9 pl-8 pr-3 rounded-lg border border-lk-border bg-lk-surface-soft text-xs font-medium text-lk-ink focus:outline-none focus:ring-2 focus:ring-lk-accent-line/30 focus:border-lk-accent-line cursor-pointer"
                  >
                    <option value="all">
                      Tous les quartiers ({conversations.length})
                    </option>
                    {neighborhoodOptions.map((group) => (
                      <option key={group.neighborhood} value={group.neighborhood}>
                        {group.neighborhood} ({group.items.length}
                        {group.unreadCount > 0 ? ` · ${group.unreadCount} non lu` : ''})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {conversations.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-lk-ink-muted">
                <MessageSquare className="w-8 h-8 mb-2 text-lk-ink-subtle" aria-hidden="true" />
                <p className="text-sm font-medium text-lk-ink">
                  Aucun message pour le moment
                </p>
                <p className="text-xs mt-1 max-w-[240px]">
                  Dès qu’un visiteur ou locataire vous écrit depuis l’application, sa discussion apparaîtra ici en direct.
                </p>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto">
                {visibleGroups.map((group) => {
                  const isCollapsed =
                    neighborhoodFilter === 'all' &&
                    Boolean(collapsedNeighborhoods[group.neighborhood]);
                  return (
                    <div key={group.neighborhood} className="border-b border-lk-border last:border-b-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (neighborhoodFilter === 'all') {
                            toggleNeighborhoodGroup(group.neighborhood);
                          }
                        }}
                        className={`sticky top-0 z-10 w-full px-4 py-2 bg-lk-track border-b border-lk-border flex items-center justify-between gap-2 text-left ${
                          neighborhoodFilter === 'all'
                            ? 'hover:bg-lk-track-hover cursor-pointer'
                            : 'cursor-default'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          {neighborhoodFilter === 'all' &&
                            (isCollapsed ? (
                              <ChevronRight
                                className="w-3.5 h-3.5 text-lk-ink-muted shrink-0"
                                aria-hidden="true"
                              />
                            ) : (
                              <ChevronDown
                                className="w-3.5 h-3.5 text-lk-ink-muted shrink-0"
                                aria-hidden="true"
                              />
                            ))}
                          <MapPin
                            className="w-3.5 h-3.5 text-lk-accent shrink-0"
                            aria-hidden="true"
                          />
                          <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-lk-accent truncate">
                            {group.neighborhood}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {group.unreadCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-lk-primary text-white text-[10px] font-mono font-bold tabular-nums">
                              {group.unreadCount}
                            </span>
                          )}
                          <span className="text-[10px] font-mono text-lk-ink-muted tabular-nums">
                            {group.items.length}
                          </span>
                        </div>
                      </button>

                      {!isCollapsed && (
                        <div className="divide-y divide-lk-border">
                          {group.items.map((conv) => {
                            const isActive = conv.userUid === selectedUserId;
                            return (
                              <div
                                key={conv.id}
                                className={`w-full px-4 py-3 flex items-start gap-3 transition-colors ${
                                  isActive
                                    ? 'bg-lk-accent-tint/12'
                                    : 'hover:bg-lk-surface-soft'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (onOpenPublisherProfile) {
                                      onOpenPublisherProfile(conv.userUid, conv.userName || 'Membre');
                                    } else {
                                      if (adminTargetOwner && conv.userUid !== adminTargetOwner.ownerUid) {
                                        onClearAdminTargetOwner?.();
                                      }
                                      setSelectedUserId(conv.userUid);
                                    }
                                  }}
                                  aria-label={`Voir la page de ${conv.userName || 'ce membre'}`}
                                  title="Voir la page"
                                  className="w-10 h-10 rounded-full bg-lk-primary hover:bg-lk-primary-hover text-white flex items-center justify-center text-xs font-semibold shrink-0 cursor-pointer ring-offset-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lk-accent-line transition-transform active:scale-95"
                                >
                                  {getInitials(conv.userName)}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (adminTargetOwner && conv.userUid !== adminTargetOwner.ownerUid) {
                                      onClearAdminTargetOwner?.();
                                    }
                                    setSelectedUserId(conv.userUid);
                                  }}
                                  className="flex-1 min-w-0 text-left cursor-pointer"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-sm font-semibold text-lk-ink truncate">
                                      {conv.userName}
                                    </span>
                                    <span className="text-[10px] font-mono text-lk-ink-subtle shrink-0 tabular-nums">
                                      {formatMessageTime(conv.lastMessageAtMs)}
                                    </span>
                                  </div>
                                  {conv.lastRoomTitle && (
                                    <div className="text-[11px] text-lk-accent truncate">
                                      {conv.lastRoomTitle}
                                    </div>
                                  )}
                                  <div className="mt-0.5 flex items-center justify-between gap-2">
                                    <span className="text-xs text-lk-ink-muted truncate inline-flex items-center gap-1 min-w-0">
                                      {conv.lastSenderRole === 'admin' && (
                                        <MessageReceiptIndicator
                                          status={getConversationPreviewReceipt(conv)}
                                          showReadLabel={false}
                                        />
                                      )}
                                      <span
                                        className={`truncate ${
                                          conv.lastMessageText.startsWith('📞 Appel vocal manqué') ||
                                          conv.lastMessageText.startsWith('📞 Appel vocal refusé')
                                            ? 'text-lk-danger-text font-semibold'
                                            : ''
                                        }`}
                                      >
                                        {conv.lastSenderRole === 'admin' ? 'Vous : ' : ''}
                                        {conv.lastMessageText}
                                      </span>
                                    </span>
                                    {conv.unreadForAdmin > 0 && (
                                      <span className="px-1.5 py-0.5 rounded-full bg-lk-primary text-white text-[10px] font-mono font-bold tabular-nums shrink-0">
                                        {conv.unreadForAdmin}
                                      </span>
                                    )}
                                  </div>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        )}

        {/* Active Chat Thread Pane */}
        <div
          className={`flex-1 ${
            isAdmin ? 'lg:col-span-8' : 'lg:col-span-12'
          } flex-col min-h-0 ${
            showChatPaneOnMobile ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!activeConversationId ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-lk-ink-muted bg-lk-canvas-alt">
              <MessageSquare className="w-10 h-10 mb-3 text-lk-accent/60" aria-hidden="true" />
              <p className="text-sm font-semibold text-lk-ink">
                Sélectionnez une discussion
              </p>
              <p className="text-xs mt-1 max-w-xs">
                Choisissez un interlocuteur à gauche pour consulter ses messages et lui répondre instantanément.
              </p>
            </div>
          ) : (
            <>
              {/* Pinned Thread Header */}
              <div className="shrink-0 px-3 sm:px-4 py-2.5 sm:py-3 border-b border-lk-border bg-lk-canvas-alt flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  {isAdmin ? (
                    <button
                      type="button"
                      onClick={() => setSelectedUserId(null)}
                      aria-label="Retour aux discussions"
                      className="lg:hidden p-1.5 -ml-1 rounded-lg text-lk-ink-muted hover:text-lk-ink hover:bg-lk-track cursor-pointer shrink-0"
                    >
                      <ArrowLeft className="w-5 h-5" aria-hidden="true" />
                    </button>
                  ) : (
                    onBackToHome && (
                      <button
                        type="button"
                        onClick={onBackToHome}
                        aria-label="Retour à l’accueil"
                        className="lg:hidden p-1.5 -ml-1 rounded-lg text-lk-ink-muted hover:text-lk-ink hover:bg-lk-track cursor-pointer shrink-0"
                      >
                        <ArrowLeft className="w-5 h-5" aria-hidden="true" />
                      </button>
                    )
                  )}
                  {(() => {
                    const correspondentUid = isAdmin ? activeConversationId : '';
                    const correspondentName = isAdmin
                      ? activeConversation?.userName ||
                        (adminTargetOwner?.ownerUid === activeConversationId
                          ? adminTargetOwner.ownerName
                          : '') ||
                        'Membre'
                      : 'Le Labyrinthe Kolda';
                    const handleOpenCorrespondent = () => {
                      onOpenPublisherProfile?.(correspondentUid, correspondentName);
                    };
                    const subtitle = isAdmin
                      ? `${
                          activeConversation?.userNeighborhood ||
                          (adminTargetOwner?.ownerUid === activeConversationId
                            ? adminTargetOwner.neighborhood
                            : '') ||
                          'Kolda'
                        }${
                          activeConversation?.lastRoomTitle || contextRoom?.title
                            ? ` · Sujet : ${activeConversation?.lastRoomTitle || contextRoom?.title}`
                            : ''
                        }`
                      : `Liaison officielle (${COORDINATOR_WHATSAPP_DISPLAY}) · Échange sécurisé`;

                    return (
                      <button
                        type="button"
                        onClick={handleOpenCorrespondent}
                        disabled={!onOpenPublisherProfile}
                        aria-label={`Voir la page de ${correspondentName}`}
                        title={`Voir la page de ${correspondentName}`}
                        className="flex items-center gap-2.5 min-w-0 text-left rounded-xl pr-2 py-0.5 transition-colors hover:bg-lk-surface-soft active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lk-accent-line cursor-pointer disabled:cursor-default disabled:hover:bg-transparent group"
                      >
                        <div className="w-9 h-9 rounded-full overflow-hidden bg-lk-primary text-white flex items-center justify-center text-xs font-semibold shrink-0 border border-lk-accent-line/30 group-hover:ring-2 group-hover:ring-lk-accent-line/30 transition-all">
                          {!isAdmin ? (
                            <img
                              src="/logo-labyrinthe-kolda.png"
                              alt="Le Labyrinthe Kolda"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span>{getInitials(correspondentName || 'M')}</span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-semibold text-lk-ink group-hover:text-lk-accent truncate transition-colors">
                              {isAdmin ? correspondentName : 'Gestionnaire · Le Labyrinthe Kolda'}
                            </span>
                            {!isAdmin && (
                              <ShieldCheck
                                className="w-3.5 h-3.5 text-lk-accent shrink-0"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          <p className="text-[11px] text-lk-ink-muted truncate">{subtitle}</p>
                        </div>
                      </button>
                    );
                  })()}
                </div>

                {onStartVoiceCall && activeConversationId && (
                  <button
                    type="button"
                    onClick={() =>
                      onStartVoiceCall({
                        memberUid: activeConversationId,
                        calleeName: isAdmin
                          ? activeConversation?.userName ||
                            (adminTargetOwner?.ownerUid === activeConversationId
                              ? adminTargetOwner.ownerName
                              : '') ||
                            'Membre'
                          : 'Le Labyrinthe Kolda',
                        roomTitle:
                          activeConversation?.lastRoomTitle ||
                          contextRoom?.title ||
                          undefined,
                        neighborhood:
                          activeConversation?.userNeighborhood ||
                          adminTargetOwner?.neighborhood ||
                          userProfile?.neighborhood ||
                          'Kolda',
                      })
                    }
                    aria-label="Lancer un appel vocal dans Le Labyrinthe Kolda"
                    title="Appel vocal direct"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-lk-primary hover:bg-lk-primary-hover border border-lk-accent-line/25 active:scale-95 text-white text-xs font-semibold shadow-sm transition shrink-0 cursor-pointer"
                  >
                    <Phone className="w-3.5 h-3.5 text-[#FDE68A]" aria-hidden="true" />
                    <span className="hidden sm:inline">Appeler</span>
                  </button>
                )}
              </div>

              {/* Optional Room Context Bar (when user clicked "Chat direct" on a room) */}
              {!isAdmin && contextRoom && (
                <div className="px-4 py-2.5 bg-lk-accent-tint/10 border-b border-lk-accent-line/25 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={contextRoom.imageUrl}
                      alt={contextRoom.title}
                      className="w-10 h-10 rounded-lg object-cover shrink-0 bg-lk-track"
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-lk-accent">
                        À propos de ce logement :
                      </div>
                      <div className="text-xs font-semibold text-lk-ink truncate">
                        {contextRoom.title} · {contextRoom.neighborhood} ·{' '}
                        <span className="font-mono tabular-nums">
                          {formatFcfa(contextRoom.priceMonthFcfa)}/mois
                        </span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onClearContextRoom}
                    aria-label="Retirer ce logement du message"
                    className="p-1 text-lk-ink-muted hover:text-lk-ink cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Scrollable Messages List (header & composer stay pinned) */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 sm:px-5 py-3.5 space-y-2.5 bg-lk-canvas-alt">
                {messagesLoading ? (
                  <div className="py-10 text-center text-xs text-lk-ink-muted">
                    Chargement des messages...
                  </div>
                ) : messages.length === 0 ? (
                  <div className="py-8 px-4 text-center space-y-3 max-w-sm mx-auto">
                    <div className="w-12 h-12 rounded-2xl bg-lk-accent-tint/15 text-lk-accent flex items-center justify-center mx-auto">
                      <MessageSquare className="w-6 h-6" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-semibold text-lk-ink">
                      Démarrez la discussion
                    </p>
                    <p className="text-xs text-lk-ink-muted leading-relaxed">
                      Posez votre question ici : le gestionnaire vous répondra en direct pour confirmer la disponibilité et organiser une visite.
                    </p>
                    {!isAdmin && (
                      <div className="flex flex-col gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            void sendMessageText(
                              contextRoom
                                ? `Bonjour, je suis intéressé(e) par « ${contextRoom.title} » à ${contextRoom.neighborhood} (${formatFcfa(contextRoom.priceMonthFcfa)}/mois). Est-il toujours disponible pour une visite ?`
                                : 'Bonjour, je recherche une chambre ou une maison disponible à Kolda.'
                            )
                          }
                          disabled={sending}
                          className="w-full px-3.5 py-2.5 bg-lk-surface-soft border border-lk-accent-line/35 hover:border-lk-accent-line text-lk-accent text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                        >
                          {contextRoom
                            ? 'Demander la disponibilité de ce logement'
                            : 'Envoyer : « Je cherche un logement à Kolda »'}
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMine = isAdmin
                      ? msg.senderRole === 'admin'
                      : msg.senderRole === 'user';
                    const msgType = msg.messageType || 'text';
                    const sticker = msgType === 'sticker' ? getStickerById(msg.stickerId) : undefined;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        {(() => {
                          const lowerText = (msg.text || '').toLowerCase();
                          const lowerTitle = (msg.roomTitle || '').trim().toLowerCase();
                          const isDerivedFromListing =
                            msgType === 'text' &&
                            Boolean(msg.roomTitle || msg.roomId) &&
                            (msg.text.includes('📢') ||
                              lowerText.includes('intéressé(e) par') ||
                              lowerText.includes('interesse(e) par') ||
                              (lowerText.includes('quartier :') &&
                                lowerText.includes('prix :')) ||
                              (lowerTitle.length >= 4 && lowerText.includes(lowerTitle)));
                          if (!isDerivedFromListing) return null;
                          const linkedRoom = msg.roomId ? roomsById.get(msg.roomId) : undefined;
                          const canOpen = Boolean(msg.roomId && onInspectRoom && linkedRoom);
                          if (linkedRoom) {
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  if (onInspectRoom) onInspectRoom(linkedRoom.id);
                                }}
                                className="mb-1.5 w-full max-w-[280px] p-2 rounded-xl border text-left flex items-center gap-2.5 transition-colors cursor-pointer bg-lk-surface-soft border-lk-border hover:border-lk-accent-line shadow-xs"
                              >
                                {linkedRoom.imageUrl ? (
                                  <img
                                    src={linkedRoom.imageUrl}
                                    alt={linkedRoom.title}
                                    className="w-12 h-12 rounded-lg object-cover shrink-0 bg-lk-track"
                                  />
                                ) : (
                                  <div className="w-12 h-12 rounded-lg bg-lk-accent-tint/15 text-lk-accent flex items-center justify-center shrink-0">
                                    <Home className="w-5 h-5" aria-hidden="true" />
                                  </div>
                                )}
                                <div className="flex-1 min-w-0">
                                  <div className="text-[11px] font-bold text-lk-ink truncate">
                                    {linkedRoom.title}
                                  </div>
                                  <div className="text-[10px] text-lk-ink-muted truncate">
                                    {linkedRoom.neighborhood} ·{' '}
                                    <span className="font-mono font-semibold text-lk-accent tabular-nums">
                                      {formatFcfa(linkedRoom.priceMonthFcfa)}/mois
                                    </span>
                                  </div>
                                  <div className="mt-0.5 text-[10px] font-semibold text-lk-info">
                                    {isAdmin ? 'Ouvrir la pub (contacter bailleur) →' : 'Voir l’annonce →'}
                                  </div>
                                </div>
                              </button>
                            );
                          }
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                if (canOpen && onInspectRoom) onInspectRoom(msg.roomId);
                              }}
                              className={`mb-1 inline-flex items-center gap-1 text-[10px] font-medium hover:underline cursor-pointer ${
                                isMine ? 'text-lk-accent' : 'text-lk-ink-muted'
                              }`}
                            >
                              <Home className="w-3 h-3" aria-hidden="true" />
                              <span>{msg.roomTitle}</span>
                            </button>
                          );
                        })()}
                        {msgType === 'sticker' && sticker ? (
                          <div
                            className={`px-4 py-3 rounded-2xl border shadow-xs flex flex-col items-center gap-1 min-w-[116px] ${sticker.accentClass}`}
                          >
                            <span className="text-4xl leading-none" aria-hidden="true">
                              {sticker.emoji}
                            </span>
                            <span className="text-xs font-bold tracking-tight">
                              {sticker.label}
                            </span>
                          </div>
                        ) : (
                          <div
                            className={`max-w-[85%] sm:max-w-[75%] rounded-2xl text-sm leading-relaxed whitespace-pre-wrap break-words shadow-xs ${
                              msgType === 'image' || msgType === 'video' ? 'p-1.5' : 'px-3.5 py-2.5'
                            } ${
                              isMine
                                ? 'bg-lk-primary text-white rounded-br-sm'
                                : 'bg-lk-surface-soft border border-lk-border text-lk-ink rounded-bl-sm'
                            }`}
                          >
                            {msgType === 'voice' && msg.mediaUrl ? (
                              <VoiceMessageBubble
                                src={msg.mediaUrl}
                                mediaName={msg.mediaName}
                                durationSec={msg.mediaDurationSec}
                                isMine={isMine}
                              />
                            ) : msgType === 'image' && msg.mediaUrl ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setLightboxImage({
                                    url: msg.mediaUrl!,
                                    name: msg.mediaName || 'photo-chat.jpg',
                                  })
                                }
                                className="block rounded-xl overflow-hidden cursor-pointer max-w-[260px]"
                              >
                                <img
                                  src={msg.mediaUrl}
                                  alt={msg.mediaName || 'Photo partagée'}
                                  className="w-full max-h-[260px] object-cover rounded-xl"
                                />
                              </button>
                            ) : msgType === 'video' && msg.mediaUrl ? (
                              <ChatVideoBubble
                                src={msg.mediaUrl}
                                mediaName={msg.mediaName}
                              />
                            ) : msgType === 'document' && msg.mediaUrl ? (
                              <div className="flex items-center gap-3 min-w-[210px] max-w-[270px]">
                                <div
                                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                    isMine
                                      ? 'bg-white/15 text-[#FDE68A]'
                                      : 'bg-lk-accent-tint/15 text-lk-accent'
                                  }`}
                                >
                                  <FileText className="w-5 h-5" aria-hidden="true" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="text-xs font-semibold truncate">
                                    {msg.mediaName || 'Document'}
                                  </div>
                                  <div
                                    className={`text-[10px] font-mono tabular-nums ${
                                      isMine ? 'text-white/75' : 'text-lk-ink-muted'
                                    }`}
                                  >
                                    {formatFileSize(msg.mediaSizeBytes) || 'Fichier'}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    triggerChatMediaDownload(
                                      msg.mediaUrl!,
                                      msg.mediaName || 'document'
                                    )
                                  }
                                  aria-label={`Télécharger ${msg.mediaName || 'le document'}`}
                                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 cursor-pointer ${
                                    isMine
                                      ? 'bg-[#FDE68A] text-[#082B20] hover:bg-[#F6D365]'
                                      : 'bg-lk-track text-lk-accent hover:bg-lk-track-hover'
                                  }`}
                                >
                                  <Download className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </div>
                            ) : msgType === 'text' && msg.text.startsWith('📞 Appel vocal') ? (
                              (() => {
                                const isMissedOrDeclined =
                                  msg.text.includes('manqué') || msg.text.includes('refusé');
                                const displayLabel = msg.text.replace(/^📞\s*/, '');
                                return (
                                  <div className="flex items-center gap-2.5 min-w-[205px]">
                                    <div
                                      className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                                        isMissedOrDeclined
                                          ? isMine
                                            ? 'bg-white/15 text-[#FCA5A5]'
                                            : 'bg-lk-danger-bg/80 text-lk-danger-text'
                                          : isMine
                                          ? 'bg-white/15 text-[#FDE68A]'
                                          : 'bg-lk-accent-tint/15 text-lk-accent'
                                      }`}
                                    >
                                      {isMissedOrDeclined ? (
                                        <PhoneMissed className="w-4 h-4" aria-hidden="true" />
                                      ) : (
                                        <PhoneCall className="w-4 h-4" aria-hidden="true" />
                                      )}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <div
                                        className={`text-xs font-semibold truncate ${
                                          isMissedOrDeclined && !isMine ? 'text-lk-danger-text' : ''
                                        }`}
                                      >
                                        {displayLabel}
                                      </div>
                                      <div
                                        className={`text-[10px] ${
                                          isMine ? 'text-white/75' : 'text-lk-ink-muted'
                                        }`}
                                      >
                                        {isMissedOrDeclined
                                          ? 'Touchez pour rappeler'
                                          : 'Appel vocal intégré'}
                                      </div>
                                    </div>
                                    {onStartVoiceCall && activeConversationId && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onStartVoiceCall({
                                            memberUid: activeConversationId,
                                            calleeName: isAdmin
                                              ? activeConversation?.userName ||
                                                (adminTargetOwner?.ownerUid ===
                                                activeConversationId
                                                  ? adminTargetOwner.ownerName
                                                  : '') ||
                                                'Membre'
                                              : 'Le Labyrinthe Kolda',
                                            roomTitle:
                                              msg.roomTitle ||
                                              activeConversation?.lastRoomTitle ||
                                              contextRoom?.title ||
                                              undefined,
                                            neighborhood:
                                              activeConversation?.userNeighborhood ||
                                              adminTargetOwner?.neighborhood ||
                                              userProfile?.neighborhood ||
                                              'Kolda',
                                          })
                                        }
                                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer transition-colors ${
                                          isMine
                                            ? 'bg-[#FDE68A] text-[#0B3A2C] hover:bg-[#FEF08A]'
                                            : 'bg-lk-primary text-white hover:bg-lk-primary-hover'
                                        }`}
                                      >
                                        Rappeler
                                      </button>
                                    )}
                                  </div>
                                );
                              })()
                            ) : (
                              msg.text
                            )}
                          </div>
                        )}
                        <div className="mt-1 px-1 flex items-center gap-1.5 text-[10px] font-mono text-lk-ink-subtle tabular-nums">
                          <span>
                            {isMine ? 'Vous' : msg.senderName} ·{' '}
                            {formatMessageTime(msg.createdAtMs)}
                          </span>
                          {isMine && (
                            <MessageReceiptIndicator
                              status={getMessageReceiptStatus(
                                msg,
                                isAdmin,
                                activeConversation
                              )}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {errorMsg && (
                <p
                  className="px-4 py-2 bg-lk-danger-bg/80 text-xs font-medium text-lk-danger-text border-t border-lk-danger-border/35"
                  role="alert"
                >
                  {errorMsg}
                </p>
              )}

              {/* Hidden file inputs for phone storage and native camera fallback */}
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoSelected}
                className="hidden"
              />
              <input
                ref={cameraPhotoFallbackRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoSelected}
                className="hidden"
              />
              <input
                ref={cameraVideoFallbackRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/3gpp,video/*"
                capture="environment"
                onChange={handleVideoSelected}
                className="hidden"
              />
              <input
                ref={docInputRef}
                type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/plain"
                onChange={handleDocumentSelected}
                className="hidden"
              />
              <input
                ref={videoInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/3gpp,video/*"
                onChange={handleVideoSelected}
                className="hidden"
              />

              {/* Admin-only Landlord Quick Message Templates Tray */}
              {isAdmin && showTemplatesPicker && (() => {
                const targetOwnerName =
                  activeConversation?.userName ||
                  (adminTargetOwner?.ownerUid === activeConversationId
                    ? adminTargetOwner.ownerName
                    : '');
                const targetRoomTitle =
                  activeConversation?.lastRoomTitle || contextRoom?.title || '';
                const templates = buildAdminLandlordTemplates(
                  targetOwnerName,
                  targetRoomTitle
                );
                return (
                  <div className="p-2.5 border-t border-lk-border bg-lk-surface-soft">
                    <div className="flex items-center justify-between px-1 mb-2">
                      <span className="text-[11px] font-semibold text-lk-ink inline-flex items-center gap-1.5">
                        <MessageSquareText className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                        <span>Modèles rapides (bailleurs)</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowTemplatesPicker(false)}
                        aria-label="Fermer les modèles"
                        className="p-0.5 text-lk-ink-muted hover:text-lk-ink cursor-pointer"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                      {templates.map((tpl) => (
                        <div
                          key={tpl.id}
                          className="p-2.5 rounded-xl border border-lk-border bg-lk-surface space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-lk-accent">
                              {tpl.label}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={sending}
                                onClick={() => {
                                  setDraft(tpl.text);
                                  setShowTemplatesPicker(false);
                                  window.setTimeout(() => inputRef.current?.focus(), 20);
                                }}
                                className="min-h-[28px] px-2.5 rounded-lg bg-lk-track hover:bg-lk-track-hover border border-lk-border text-[11px] font-semibold text-lk-ink cursor-pointer"
                              >
                                Modifier
                              </button>
                              <button
                                type="button"
                                disabled={sending}
                                onClick={() => {
                                  setShowTemplatesPicker(false);
                                  void sendMessageText(tpl.text);
                                }}
                                className="min-h-[28px] px-2.5 rounded-lg bg-lk-primary hover:bg-lk-primary-hover text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <Send className="w-3 h-3" aria-hidden="true" />
                                <span>Envoyer</span>
                              </button>
                            </div>
                          </div>
                          <p className="text-[11.5px] text-lk-ink-muted leading-snug">
                            {tpl.text}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Sticker Picker Tray */}
              {showStickerPicker && (
                <div className="p-2.5 border-t border-lk-border bg-lk-surface-soft">
                  <div className="flex items-center justify-between px-1 mb-2">
                    <span className="text-[11px] font-semibold text-lk-ink">
                      Stickers rapides
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowStickerPicker(false)}
                      aria-label="Fermer les stickers"
                      className="p-0.5 text-lk-ink-muted hover:text-lk-ink cursor-pointer"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5 max-h-40 overflow-y-auto">
                    {CHAT_STICKERS.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        disabled={sending}
                        onClick={() => void handleSendSticker(st.id, st.label, st.emoji)}
                        className={`p-2 rounded-xl border flex flex-col items-center gap-0.5 hover:scale-[1.03] active:scale-[0.98] transition-transform cursor-pointer ${st.accentClass}`}
                      >
                        <span className="text-xl leading-none" aria-hidden="true">
                          {st.emoji}
                        </span>
                        <span className="text-[10px] font-semibold leading-tight text-center truncate w-full">
                          {st.label}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Attachment Menu Tray */}
              {showAttachMenu && (
                <div className="px-3 py-2.5 border-t border-lk-border bg-lk-surface-soft grid grid-cols-3 sm:grid-cols-5 gap-2">
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => {
                      setShowAttachMenu(false);
                      setCameraModalMode('photo');
                    }}
                    className="py-2.5 px-2 bg-lk-accent-tint/15 border border-lk-accent-line/30 hover:border-lk-accent-line rounded-xl flex flex-col items-center gap-1 text-[11px] font-semibold text-lk-accent cursor-pointer"
                  >
                    <Camera className="w-5 h-5 text-lk-accent" aria-hidden="true" />
                    <span>Prendre photo</span>
                  </button>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => {
                      setShowAttachMenu(false);
                      setCameraModalMode('video');
                    }}
                    className="py-2.5 px-2 bg-lk-danger-bg/75 border border-lk-danger-border/35 hover:border-lk-danger-border rounded-xl flex flex-col items-center gap-1 text-[11px] font-semibold text-lk-danger-text cursor-pointer"
                  >
                    <Video className="w-5 h-5 text-lk-danger-text" aria-hidden="true" />
                    <span>Filmer vidéo</span>
                  </button>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => photoInputRef.current?.click()}
                    className="py-2.5 px-2 bg-lk-surface border border-lk-border hover:border-lk-accent-line rounded-xl flex flex-col items-center gap-1 text-[11px] font-semibold text-lk-ink cursor-pointer"
                  >
                    <ImageIcon className="w-5 h-5 text-lk-accent" aria-hidden="true" />
                    <span>Galerie</span>
                  </button>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => docInputRef.current?.click()}
                    className="py-2.5 px-2 bg-lk-surface border border-lk-border hover:border-lk-accent-line rounded-xl flex flex-col items-center gap-1 text-[11px] font-semibold text-lk-ink cursor-pointer"
                  >
                    <FileText className="w-5 h-5 text-[#60A5FA]" aria-hidden="true" />
                    <span>Document</span>
                  </button>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => videoInputRef.current?.click()}
                    className="py-2.5 px-2 bg-lk-surface border border-lk-border hover:border-lk-accent-line rounded-xl flex flex-col items-center gap-1 text-[11px] font-semibold text-lk-ink cursor-pointer"
                  >
                    <Film className="w-5 h-5 text-lk-warn-strong" aria-hidden="true" />
                    <span>Vidéo fichier</span>
                  </button>
                </div>
              )}

              {/* Always-Pinned Bottom Composer */}
              {isRecording ? (
                <div className="shrink-0 p-2.5 sm:p-3 pb-[max(0.625rem,env(safe-area-inset-bottom))] border-t border-lk-border bg-lk-danger-bg flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-lk-danger-border animate-pulse shrink-0" />
                    <span className="text-xs font-semibold text-lk-danger-text truncate">
                      Vocal en cours...
                    </span>
                    <span className="text-xs font-mono font-bold text-lk-danger-text tabular-nums shrink-0">
                      {formatDurationSec(recordingSec)} / {formatDurationSec(MAX_VOICE_SECONDS)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => stopVoiceRecording(true)}
                      aria-label="Annuler le vocal"
                      className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl bg-lk-surface border border-lk-danger-border/40 text-lk-danger-text hover:bg-lk-danger-hover cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => stopVoiceRecording(false)}
                      aria-label="Envoyer le vocal"
                      className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl bg-lk-primary hover:bg-lk-primary-hover text-white cursor-pointer"
                    >
                      <Send className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleSubmit}
                  className="shrink-0 p-2 sm:p-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-lk-border bg-lk-canvas-alt flex items-end gap-1.5 sm:gap-2"
                >
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => {
                      setShowStickerPicker(false);
                      setShowTemplatesPicker(false);
                      setShowAttachMenu((v) => !v);
                    }}
                    aria-label="Joindre une photo, document ou vidéo"
                    title="Photo / Document / Vidéo"
                    className={`min-w-[40px] min-h-[44px] inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer shrink-0 ${
                      showAttachMenu
                        ? 'bg-lk-accent-tint/15 border-lk-accent-line/40 text-lk-accent'
                        : 'bg-lk-surface-soft border-lk-border text-lk-ink-muted hover:text-lk-ink'
                    }`}
                  >
                    <Paperclip className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => {
                      setShowAttachMenu(false);
                      setShowTemplatesPicker(false);
                      setShowStickerPicker((v) => !v);
                    }}
                    aria-label="Choisir un sticker"
                    title="Stickers"
                    className={`min-w-[40px] min-h-[44px] inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer shrink-0 ${
                      showStickerPicker
                        ? 'bg-lk-accent-tint/15 border-lk-accent-line/40 text-lk-accent'
                        : 'bg-lk-surface-soft border-lk-border text-lk-ink-muted hover:text-lk-ink'
                    }`}
                  >
                    <Smile className="w-4 h-4" aria-hidden="true" />
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => {
                        setShowAttachMenu(false);
                        setShowStickerPicker(false);
                        setShowTemplatesPicker((v) => !v);
                      }}
                      aria-label="Modèles de messages rapides pour bailleurs"
                      title="Modèles de messages"
                      className={`min-w-[40px] min-h-[44px] inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer shrink-0 ${
                        showTemplatesPicker
                          ? 'bg-lk-accent-tint/15 border-lk-accent-line/40 text-lk-accent'
                          : 'bg-lk-surface-soft border-lk-border text-lk-ink-muted hover:text-lk-ink'
                      }`}
                    >
                      <MessageSquareText className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                  <textarea
                    ref={inputRef}
                    rows={1}
                    maxLength={1000}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={
                      isAdmin
                        ? 'Écrire votre réponse...'
                        : 'Message, vocal ou photo...'
                    }
                    className="flex-1 min-w-0 max-h-28 px-3 py-2.5 bg-lk-surface-soft border border-lk-border rounded-xl text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line resize-none"
                  />
                  {draft.trim() ? (
                    <button
                      type="submit"
                      disabled={sending}
                      aria-label="Envoyer le message"
                      className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl bg-lk-primary hover:bg-lk-primary-hover disabled:opacity-50 text-white transition-colors cursor-pointer shrink-0"
                    >
                      <Send className="w-4 h-4" aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => void startVoiceRecording()}
                      aria-label="Enregistrer un message vocal"
                      title="Message vocal (max 45 s)"
                      className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl bg-lk-primary hover:bg-lk-primary-hover disabled:opacity-50 text-white transition-colors cursor-pointer shrink-0"
                    >
                      <Mic className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </form>
              )}
            </>
          )}
        </div>
      </div>

      {/* Fullscreen Photo Lightbox */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Aperçu de la photo"
          className="fixed inset-0 z-50 bg-black/88 flex flex-col items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="w-full max-w-2xl flex items-center justify-between gap-3 mb-3 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-xs font-medium truncate">{lightboxImage.name}</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  triggerChatMediaDownload(lightboxImage.url, lightboxImage.name)
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-lk-primary hover:bg-lk-primary-hover text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Télécharger</span>
              </button>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                aria-label="Fermer l'aperçu"
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          </div>
          <img
            src={lightboxImage.url}
            alt={lightboxImage.name}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[82vh] rounded-xl object-contain shadow-2xl"
          />
        </div>
      )}

      {/* Direct Camera Capture Modal (Photo + Compact Video) */}
      {cameraModalMode && (
        <ChatCameraModal
          initialMode={cameraModalMode}
          onClose={() => setCameraModalMode(null)}
          onCapturePhoto={sendCompressedPhotoFile}
          onCaptureVideo={handleCameraVideoCaptured}
          onFallbackNativeCamera={(fallbackMode) => {
            if (fallbackMode === 'photo') {
              cameraPhotoFallbackRef.current?.click();
            } else {
              cameraVideoFallbackRef.current?.click();
            }
          }}
        />
      )}
    </section>
  );
}
