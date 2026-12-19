import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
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
  ChevronDown,
  ChevronRight,
  Home,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  COORDINATOR_WHATSAPP_DISPLAY,
  COORDINATOR_WHATSAPP_LOCAL,
  type ChatConversation,
  type ChatMessage,
  type Room,
  type UserProfile,
} from '../types';
import {
  buildCoordinatorContactUrl,
  buildTelHref,
  formatFcfa,
} from '../utils/whatsapp';

interface DirectChatSectionProps {
  user: User;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  conversations: ChatConversation[];
  userConversation: ChatConversation | null;
  contextRoom: Room | null;
  onClearContextRoom: () => void;
  onInspectRoom?: (roomId: string) => void;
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

export function DirectChatSection({
  user,
  userProfile,
  isAdmin,
  conversations,
  userConversation,
  contextRoom,
  onClearContextRoom,
  onInspectRoom,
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
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // Sync active thread when switching role or receiving admin list on desktop
  useEffect(() => {
    if (!isAdmin) {
      setSelectedUserId(user.uid);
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
      conversations.length > 0
    ) {
      setSelectedUserId(conversations[0].userUid);
    }
  }, [isAdmin, user.uid, conversations, selectedUserId]);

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
            createdAtMs: createdTs ? createdTs.toMillis() : Date.now(),
          };
        });
        setMessages(list);
        setMessagesLoading(false);
      },
      (error) => {
        setMessagesLoading(false);
        setErrorMsg('Impossible de charger les messages pour le moment.');
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
    return unsubscribe;
  }, [activeConversationId]);

  // Auto-mark unread messages as read when the user/admin views this active thread
  useEffect(() => {
    if (!activeConversation || !activeConversationId) return;
    if (isAdmin && activeConversation.unreadForAdmin > 0) {
      updateDoc(doc(db, 'conversations', activeConversationId), {
        unreadForAdmin: 0,
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Non-critical read receipt update
      });
    } else if (!isAdmin && activeConversation.unreadForUser > 0) {
      updateDoc(doc(db, 'conversations', activeConversationId), {
        unreadForUser: 0,
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Non-critical read receipt update
      });
    }
  }, [
    isAdmin,
    activeConversationId,
    activeConversation?.unreadForAdmin,
    activeConversation?.unreadForUser,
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

  const sendMessageText = async (rawText: string) => {
    const trimmed = rawText.trim().slice(0, 1000);
    if (!trimmed || !activeConversationId || sending) return;
    if (!VALID_ID_REGEX.test(activeConversationId)) return;

    setErrorMsg(null);
    setSending(true);
    const msgRef = doc(collection(db, 'conversations', activeConversationId, 'messages'));
    const convRef = doc(db, 'conversations', activeConversationId);
    const preview = trimmed.slice(0, 200);
    const roomId = contextRoom ? sanitizeRoomId(contextRoom.id) : activeConversation?.lastRoomId || '';
    const roomTitle = (contextRoom ? contextRoom.title : activeConversation?.lastRoomTitle || '').slice(0, 120);
    const senderRole: 'admin' | 'user' = isAdmin ? 'admin' : 'user';
    const userNeighborhood = (userProfile?.neighborhood || 'Kolda').slice(0, 80);

    try {
      const batch = writeBatch(db);

      if (isAdmin) {
        if (!activeConversation) {
          setErrorMsg('Sélectionnez une conversation ouverte par un membre.');
          setSending(false);
          return;
        }
        batch.update(convRef, {
          lastRoomId: roomId,
          lastRoomTitle: roomTitle,
          lastMessageText: preview,
          lastSenderRole: 'admin',
          unreadForUser: increment(1),
          lastMessageAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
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

      batch.set(msgRef, {
        conversationId: activeConversationId,
        senderUid: user.uid,
        senderRole,
        senderName: currentUserDisplayName,
        text: trimmed,
        roomId,
        roomTitle,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      setDraft('');
      if (!isAdmin && contextRoom) {
        onClearContextRoom();
      }
      inputRef.current?.focus();
    } catch (error) {
      setErrorMsg('Message non envoyé. Vérifiez votre connexion puis réessayez.');
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `conversations/${activeConversationId}`
      );
    } finally {
      setSending(false);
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
    <section className="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#0F4C3A] mb-0.5">
            Messagerie privée en direct
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#14171A] tracking-[-0.02em]">
            {isAdmin ? (
              <>
                Messages <em className="italic font-medium text-[#0F4C3A]">reçus</em>
                {totalAdminUnread > 0 && (
                  <span className="ml-2 font-mono text-base font-semibold text-[#0F4C3A] tabular-nums">
                    ({totalAdminUnread} non {totalAdminUnread > 1 ? 'lus' : 'lu'})
                  </span>
                )}
              </>
            ) : (
              <>
                Chat <em className="italic font-medium text-[#0F4C3A]">direct</em>
              </>
            )}
          </h1>
          <p className="text-xs text-[#525C58] mt-0.5">
            {isAdmin
              ? 'Répondez directement aux chercheurs et propriétaires depuis l’application.'
              : `Échangez en direct avec le gestionnaire Le Labyrinthe Kolda (${COORDINATOR_WHATSAPP_DISPLAY}) pour organiser vos visites.`}
          </p>
        </div>

        {!isAdmin && (
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={buildCoordinatorContactUrl(contextRoom ?? undefined)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 bg-[#15803D] hover:bg-[#116430] text-white text-xs font-semibold rounded-xl transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>WhatsApp</span>
            </a>
            <a
              href={buildTelHref(COORDINATOR_WHATSAPP_LOCAL)}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 bg-white border border-[#E4E7E5] hover:border-[#0F4C3A] text-[#14171A] text-xs font-semibold rounded-xl transition-colors whitespace-nowrap tabular-nums"
            >
              <Phone className="w-3.5 h-3.5 text-[#0F4C3A]" aria-hidden="true" />
              <span>{COORDINATOR_WHATSAPP_DISPLAY}</span>
            </a>
          </div>
        )}
      </div>

      <div className="bg-white border border-[#E4E7E5] rounded-2xl overflow-hidden shadow-sm grid grid-cols-1 lg:grid-cols-12 h-[calc(100dvh-235px)] min-h-[440px] max-h-[720px]">
        {/* Admin Conversations Sidebar */}
        {isAdmin && (
          <aside
            className={`lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[#E4E7E5] flex flex-col min-h-0 ${
              showConversationListOnMobile ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <div className="px-4 py-3 border-b border-[#E4E7E5] bg-[#F7F8F7] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#14171A]">
                  Discussions ({conversations.length})
                </span>
                <span className="text-[11px] font-mono text-[#525C58] tabular-nums">
                  {groupedNeighborhoods.length}{' '}
                  {groupedNeighborhoods.length > 1 ? 'quartiers' : 'quartier'}
                </span>
              </div>
              {neighborhoodOptions.length > 1 && (
                <div className="relative">
                  <MapPin
                    className="w-3.5 h-3.5 text-[#0F4C3A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <select
                    value={neighborhoodFilter}
                    onChange={(e) => setNeighborhoodFilter(e.target.value)}
                    aria-label="Filtrer les discussions par quartier"
                    className="w-full h-9 pl-8 pr-3 rounded-lg border border-[#D4DDD8] bg-white text-xs font-medium text-[#14171A] focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]/30 focus:border-[#0F4C3A] cursor-pointer"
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
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-[#525C58]">
                <MessageSquare className="w-8 h-8 mb-2 text-[#8A9490]" aria-hidden="true" />
                <p className="text-sm font-medium text-[#14171A]">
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
                    <div key={group.neighborhood} className="border-b border-[#E4E7E5] last:border-b-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (neighborhoodFilter === 'all') {
                            toggleNeighborhoodGroup(group.neighborhood);
                          }
                        }}
                        className={`sticky top-0 z-10 w-full px-4 py-2 bg-[#EEF3F0] border-b border-[#DCE4E0] flex items-center justify-between gap-2 text-left ${
                          neighborhoodFilter === 'all'
                            ? 'hover:bg-[#E4ECE8] cursor-pointer'
                            : 'cursor-default'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          {neighborhoodFilter === 'all' &&
                            (isCollapsed ? (
                              <ChevronRight
                                className="w-3.5 h-3.5 text-[#525C58] shrink-0"
                                aria-hidden="true"
                              />
                            ) : (
                              <ChevronDown
                                className="w-3.5 h-3.5 text-[#525C58] shrink-0"
                                aria-hidden="true"
                              />
                            ))}
                          <MapPin
                            className="w-3.5 h-3.5 text-[#0F4C3A] shrink-0"
                            aria-hidden="true"
                          />
                          <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#0B3A2C] truncate">
                            {group.neighborhood}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {group.unreadCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#0F4C3A] text-white text-[10px] font-mono font-bold tabular-nums">
                              {group.unreadCount}
                            </span>
                          )}
                          <span className="text-[10px] font-mono text-[#525C58] tabular-nums">
                            {group.items.length}
                          </span>
                        </div>
                      </button>

                      {!isCollapsed && (
                        <div className="divide-y divide-[#F1F3F2]">
                          {group.items.map((conv) => {
                            const isActive = conv.userUid === selectedUserId;
                            return (
                              <button
                                key={conv.id}
                                type="button"
                                onClick={() => setSelectedUserId(conv.userUid)}
                                className={`w-full px-4 py-3 text-left flex items-start gap-3 transition-colors cursor-pointer ${
                                  isActive
                                    ? 'bg-[#0F4C3A]/[0.08]'
                                    : 'hover:bg-[#F7F8F7]'
                                }`}
                              >
                                <div className="w-10 h-10 rounded-full bg-[#0F4C3A] text-white flex items-center justify-center text-xs font-semibold shrink-0">
                                  {getInitials(conv.userName)}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-sm font-semibold text-[#14171A] truncate">
                                      {conv.userName}
                                    </span>
                                    <span className="text-[10px] font-mono text-[#525C58] shrink-0 tabular-nums">
                                      {formatMessageTime(conv.lastMessageAtMs)}
                                    </span>
                                  </div>
                                  {conv.lastRoomTitle && (
                                    <div className="text-[11px] text-[#0F4C3A] truncate">
                                      {conv.lastRoomTitle}
                                    </div>
                                  )}
                                  <div className="mt-0.5 flex items-center justify-between gap-2">
                                    <span className="text-xs text-[#525C58] truncate">
                                      {conv.lastSenderRole === 'admin' ? 'Vous : ' : ''}
                                      {conv.lastMessageText}
                                    </span>
                                    {conv.unreadForAdmin > 0 && (
                                      <span className="px-1.5 py-0.5 rounded-full bg-[#0F4C3A] text-white text-[10px] font-mono font-bold tabular-nums shrink-0">
                                        {conv.unreadForAdmin}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </button>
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
          className={`${
            isAdmin ? 'lg:col-span-8' : 'lg:col-span-12'
          } flex flex-col min-h-0 ${
            showChatPaneOnMobile ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!activeConversationId ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-[#525C58] bg-[#F7F8F7]">
              <MessageSquare className="w-10 h-10 mb-3 text-[#0F4C3A]/60" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#14171A]">
                Sélectionnez une discussion
              </p>
              <p className="text-xs mt-1 max-w-xs">
                Choisissez un interlocuteur à gauche pour consulter ses messages et lui répondre instantanément.
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="px-4 py-3 border-b border-[#E4E7E5] bg-[#F7F8F7] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setSelectedUserId(null)}
                      aria-label="Retour aux discussions"
                      className="lg:hidden p-1.5 -ml-1.5 rounded-lg text-[#525C58] hover:text-[#14171A] hover:bg-white cursor-pointer"
                    >
                      <ArrowLeft className="w-5 h-5" aria-hidden="true" />
                    </button>
                  )}
                  <div className="w-9 h-9 rounded-full overflow-hidden bg-[#0F4C3A] text-white flex items-center justify-center text-xs font-semibold shrink-0 border border-[#0F4C3A]/20">
                    {!isAdmin ? (
                      <img
                        src="/logo-labyrinthe-kolda.png"
                        alt="Le Labyrinthe Kolda"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>{getInitials(activeConversation?.userName || 'M')}</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-[#14171A] truncate">
                        {isAdmin
                          ? activeConversation?.userName || 'Membre'
                          : 'Gestionnaire · Le Labyrinthe Kolda'}
                      </span>
                      {!isAdmin && (
                        <ShieldCheck
                          className="w-3.5 h-3.5 text-[#0F4C3A] shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <p className="text-[11px] text-[#525C58] truncate">
                      {isAdmin
                        ? `${activeConversation?.userNeighborhood || 'Kolda'}${
                            activeConversation?.lastRoomTitle
                              ? ` · Sujet : ${activeConversation.lastRoomTitle}`
                              : ''
                          }`
                        : `Liaison officielle (${COORDINATOR_WHATSAPP_DISPLAY}) · Échange sécurisé`}
                    </p>
                  </div>
                </div>
              </div>

              {/* Optional Room Context Bar (when user clicked "Chat direct" on a room) */}
              {!isAdmin && contextRoom && (
                <div className="px-4 py-2.5 bg-[#0F4C3A]/[0.06] border-b border-[#0F4C3A]/15 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={contextRoom.imageUrl}
                      alt={contextRoom.title}
                      className="w-10 h-10 rounded-lg object-cover shrink-0 bg-[#E4E7E5]"
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-[#0F4C3A]">
                        À propos de ce logement :
                      </div>
                      <div className="text-xs font-semibold text-[#14171A] truncate">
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
                    className="p-1 text-[#525C58] hover:text-[#14171A] cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Messages List */}
              <div className="flex-1 overflow-y-auto px-3.5 sm:px-5 py-4 space-y-3 bg-[#F4F6F5]">
                {messagesLoading ? (
                  <div className="py-10 text-center text-xs text-[#525C58]">
                    Chargement des messages...
                  </div>
                ) : messages.length === 0 ? (
                  <div className="py-8 px-4 text-center space-y-3 max-w-sm mx-auto">
                    <div className="w-12 h-12 rounded-2xl bg-[#0F4C3A]/10 text-[#0F4C3A] flex items-center justify-center mx-auto">
                      <MessageSquare className="w-6 h-6" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-semibold text-[#14171A]">
                      Démarrez la discussion
                    </p>
                    <p className="text-xs text-[#525C58] leading-relaxed">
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
                          className="w-full px-3.5 py-2.5 bg-white border border-[#0F4C3A]/30 hover:border-[#0F4C3A] text-[#0F4C3A] text-xs font-semibold rounded-xl transition-colors cursor-pointer"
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
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        {msg.roomTitle && (
                          <button
                            type="button"
                            onClick={() => {
                              if (msg.roomId && onInspectRoom) {
                                onInspectRoom(msg.roomId);
                              }
                            }}
                            className={`mb-1 inline-flex items-center gap-1 text-[10px] font-medium hover:underline cursor-pointer ${
                              isMine ? 'text-[#0F4C3A]' : 'text-[#525C58]'
                            }`}
                          >
                            <Home className="w-3 h-3" aria-hidden="true" />
                            <span>{msg.roomTitle}</span>
                          </button>
                        )}
                        <div
                          className={`max-w-[85%] sm:max-w-[75%] px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap break-words shadow-xs ${
                            isMine
                              ? 'bg-[#0F4C3A] text-white rounded-br-sm'
                              : 'bg-white border border-[#E4E7E5] text-[#14171A] rounded-bl-sm'
                          }`}
                        >
                          {msg.text}
                        </div>
                        <span className="mt-1 px-1 text-[10px] font-mono text-[#6B7672] tabular-nums">
                          {isMine ? 'Vous' : msg.senderName} ·{' '}
                          {formatMessageTime(msg.createdAtMs)}
                        </span>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {errorMsg && (
                <p
                  className="px-4 py-2 bg-[#FEF2F2] text-xs font-medium text-[#B91C1C] border-t border-[#FECACA]"
                  role="alert"
                >
                  {errorMsg}
                </p>
              )}

              {/* Composer */}
              <form
                onSubmit={handleSubmit}
                className="p-2.5 sm:p-3 border-t border-[#E4E7E5] bg-white flex items-end gap-2"
              >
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
                      : 'Écrivez votre message au gestionnaire...'
                  }
                  className="flex-1 min-w-0 max-h-28 px-3.5 py-2.5 bg-[#F7F8F7] border border-[#E4E7E5] rounded-xl text-sm text-[#14171A] placeholder:text-[#8A9490] focus:outline-none focus:border-[#0F4C3A] resize-none"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim()}
                  aria-label="Envoyer le message"
                  className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl bg-[#0F4C3A] hover:bg-[#0B3A2C] disabled:opacity-50 text-white transition-colors cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
