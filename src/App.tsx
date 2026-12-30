import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type TouchEvent as ReactTouchEvent } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type Timestamp,
} from 'firebase/firestore';
import {
  ArrowRight,
  ArrowUp,
  BadgeCheck,
  Bell,
  Building2,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Film,
  Home,
  MapPin,
  Menu,
  MessageCircle,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { FacebookFeedPost } from './components/FacebookFeedPost';
import { FollowOwnerButton } from './components/FollowOwnerButton';
import { NavigationDrawer, type AppView } from './components/NavigationDrawer';
import { PublisherAvatar } from './components/PublisherAvatar';
import { RoomCard } from './components/RoomCard';
import { StorySegmentedRing } from './components/StorySegmentedRing';
import type { StoryAuthorGroup } from './components/StoryViewerModal';
import type { UserSpaceTab } from './components/UserSpaceModal';
import {
  WelcomeGate,
  type ProfileRegistrationPayload,
} from './components/WelcomeGate';

const AdminRoomModal = lazy(() =>
  import('./components/AdminRoomModal').then((m) => ({ default: m.AdminRoomModal }))
);
const DirectChatSection = lazy(() =>
  import('./components/DirectChatSection').then((m) => ({ default: m.DirectChatSection }))
);
const InquiryFormSection = lazy(() =>
  import('./components/InquiryFormSection').then((m) => ({ default: m.InquiryFormSection }))
);
const PrivacyPolicyModal = lazy(() =>
  import('./components/PrivacyPolicyModal').then((m) => ({ default: m.PrivacyPolicyModal }))
);
const PublisherProfileModal = lazy(() =>
  import('./components/PublisherProfileModal').then((m) => ({ default: m.PublisherProfileModal }))
);
const RentersDirectorySection = lazy(() =>
  import('./components/RentersDirectorySection').then((m) => ({
    default: m.RentersDirectorySection,
  }))
);
const RoomDetailModal = lazy(() =>
  import('./components/RoomDetailModal').then((m) => ({ default: m.RoomDetailModal }))
);
const SavedRoomsSection = lazy(() =>
  import('./components/SavedRoomsSection').then((m) => ({ default: m.SavedRoomsSection }))
);
const ShareAppSection = lazy(() =>
  import('./components/ShareAppSection').then((m) => ({ default: m.ShareAppSection }))
);
const StoryCreatorModal = lazy(() =>
  import('./components/StoryCreatorModal').then((m) => ({ default: m.StoryCreatorModal }))
);
const StoryViewerModal = lazy(() =>
  import('./components/StoryViewerModal').then((m) => ({ default: m.StoryViewerModal }))
);
const UserSpaceModal = lazy(() =>
  import('./components/UserSpaceModal').then((m) => ({ default: m.UserSpaceModal }))
);
import { DEFAULT_ROOMS } from './data/defaultRooms';
import {
  auth,
  db,
  formatFirebaseAuthError,
  getPublicDisplayEmail,
  handleFirestoreError,
  isUserVerified,
  OperationType,
  reloadCurrentUser,
  resendCurrentUserVerificationEmail,
  signInWithGooglePopup,
  signOutUser,
} from './firebase';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useVoiceCall } from './hooks/useVoiceCall';
import { VoiceCallModal } from './components/VoiceCallModal';
import {
  QuickChatReplyBubble,
  type QuickReplyTarget,
} from './components/QuickChatReplyBubble';
import {
  ADMIN_EMAIL,
  COORDINATOR_WHATSAPP_DISPLAY,
  COORDINATOR_WHATSAPP_LOCAL,
  HERO_IMAGE_PATH,
  KOLDA_QUARTIERS,
  ROOM_CATEGORY_LABELS,
  STORY_BG_STYLES,
  type ChatConversation,
  type InquiryStatus,
  type RentalDuration,
  type RentalInquiry,
  type Room,
  type RoomCategory,
  type RoomPrivateContact,
  type RoomShareChannel,
  type Story,
  type StoryBgStyle,
  type StoryLike,
  type StoryMusicStyle,
  type StoryShare,
  type StoryTextEffect,
  type StoryTextFont,
  type StoryType,
  type StoryView,
  type UserAuthMethod,
  type UserNotification,
  type UserProfile,
  type UserRole,
} from './types';
import {
  normalizeSearchText,
  rankRoomsByQuery,
  rankUsersByQuery,
  type SearchableUserEntry,
} from './utils/search';
import {
  evaluateRoomProximity,
  type GeoPoint,
  type RoomProximityMeta,
} from './utils/location';
import {
  buildCoordinatorContactUrl,
  buildTelHref,
  formatFcfa,
  formatPhoneDisplay,
  isValidPhone,
} from './utils/whatsapp';
import {
  buildSmartSuggestions,
  clearUserHabits,
  createEmptyHabits,
  getHabitInsightSummary,
  loadUserHabits,
  rankRoomsForUser,
  recordAppSectionActivity,
  recordCategoryFilter,
  recordRoomContact,
  recordRoomDwell,
  recordRoomView,
  recordSearchFilters,
  recordSearchQuery,
  saveUserHabits,
  setSmartSuggestionsEnabled,
  toggleFollowOwner,
  toggleLikeRoom,
  type FeedMode,
  type RankedRoomEntry,
  type SuggestionTrack,
  type UserHabitsData,
} from './utils/userHabits';
import { clampToMaxDigits, MAX_ALLOWED_DIGITS } from './utils/textGuard';

const LOCAL_INQUIRIES_KEY = 'le_labyrinthe_kolda_local_inquiries_v1';

function readLocalInquiries(): RentalInquiry[] {
  try {
    const raw = localStorage.getItem(LOCAL_INQUIRIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalInquiries(list: RentalInquiry[]): void {
  try {
    localStorage.setItem(LOCAL_INQUIRIES_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {
    // Ignore storage quota errors
  }
}

const NOTIF_PROMPT_DISMISSED_KEY = 'le_labyrinthe_kolda_notif_prompt_dismissed_at';
const NOTIF_PROMPT_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

function shouldOfferNotifPrompt(): boolean {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return false;
  if (Notification.permission !== 'default') return false;
  try {
    const raw = localStorage.getItem(NOTIF_PROMPT_DISMISSED_KEY);
    if (!raw) return true;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return true;
    return Date.now() - ts > NOTIF_PROMPT_COOLDOWN_MS;
  } catch {
    return true;
  }
}

interface DeviceNotificationData {
  chatConversationId?: string;
  senderName?: string;
  senderNeighborhood?: string;
  senderIsAdmin?: boolean;
}

function sendDeviceNotification(
  title: string,
  body: string,
  tag: string,
  extraData?: DeviceNotificationData
): void {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;
  const origin = window.location?.origin || '';
  const baseOptions: NotificationOptions = {
    body,
    icon: origin ? `${origin}/notif-icon-192.png` : '/notif-icon-192.png',
    badge: origin ? `${origin}/notif-badge-96.png` : '/notif-badge-96.png',
    tag,
  };
  const swOptions = {
    ...baseOptions,
    renotify: true,
    vibrate: [200, 100, 200],
    data: {
      url: extraData?.chatConversationId
        ? `/?openChat=${encodeURIComponent(extraData.chatConversationId)}`
        : '/',
      ...(extraData || {}),
    },
  } as NotificationOptions;
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then((reg) => reg.showNotification(title, swOptions))
      .catch(() => {
        try {
          new Notification(title, baseOptions);
        } catch {
          // Ignore browser restrictions
        }
      });
    return;
  }
  try {
    new Notification(title, baseOptions);
  } catch {
    // Ignore browser restrictions
  }
}

const LAST_SEEN_PUBS_KEY = 'le_labyrinthe_kolda_last_seen_pubs_at';

function readInitialLastSeenPubsAtMs(): number {
  if (typeof window === 'undefined') return Date.now();
  try {
    const raw = window.localStorage.getItem(LAST_SEEN_PUBS_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    const now = Date.now();
    window.localStorage.setItem(LAST_SEEN_PUBS_KEY, String(now));
    return now;
  } catch {
    return Date.now();
  }
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [firestoreRooms, setFirestoreRooms] = useState<Room[]>([]);
  const [privateContacts, setPrivateContacts] = useState<Record<string, RoomPrivateContact>>({});
  const [inquiries, setInquiries] = useState<RentalInquiry[]>([]);
  const [inquiriesLoading, setInquiriesLoading] = useState(false);
  const [localInquiries, setLocalInquiries] = useState<RentalInquiry[]>(() =>
    readLocalInquiries()
  );

  const [categoryFilter, setCategoryFilter] = useState<'all' | RoomCategory>('all');
  const [searchMode, setSearchMode] = useState<'users' | 'rooms'>('rooms');
  const [searchRoomQuery, setSearchRoomQuery] = useState('');
  const [roomNeighborhoodFilter, setRoomNeighborhoodFilter] = useState<string>('all');
  const [roomMinPrice, setRoomMinPrice] = useState<string>('');
  const [roomMaxPrice, setRoomMaxPrice] = useState<string>('');
  const [roomMinCapacity, setRoomMinCapacity] = useState<number>(0);
  const [roomMinSurface, setRoomMinSurface] = useState<number>(0);
  const [roomOnlyVerified, setRoomOnlyVerified] = useState<boolean>(false);
  const [roomDailyOnly, setRoomDailyOnly] = useState<boolean>(false);
  const [roomVideoOnly, setRoomVideoOnly] = useState<boolean>(false);
  const [roomSelectedAmenities, setRoomSelectedAmenities] = useState<string[]>([]);
  const [showMoreRoomFilters, setShowMoreRoomFilters] = useState<boolean>(false);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | 'bailleur' | 'locataire'>('all');
  const [userNeighborhoodFilter, setUserNeighborhoodFilter] = useState<string>('all');
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [syncingPublicDirectory, setSyncingPublicDirectory] = useState(false);
  const [priceSort, setPriceSort] = useState<'recent' | 'nearby' | 'price_asc' | 'price_desc'>('recent');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [userCoords, setUserCoords] = useState<GeoPoint | null>(null);
  const [locatingUser, setLocatingUser] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [userHabits, setUserHabits] = useState<UserHabitsData>(() => createEmptyHabits());
  const [savedRoomEntries, setSavedRoomEntries] = useState<Array<{ id: string; savedAtMs: number }>>(() => {
    try {
      const rawV2 = localStorage.getItem('lk-saved-rooms-v2');
      if (rawV2) {
        const parsed = JSON.parse(rawV2);
        if (Array.isArray(parsed)) {
          const seen = new Set<string>();
          const valid: Array<{ id: string; savedAtMs: number }> = [];
          for (const item of parsed) {
            if (
              item &&
              typeof item === 'object' &&
              typeof item.id === 'string' &&
              typeof item.savedAtMs === 'number' &&
              Number.isFinite(item.savedAtMs) &&
              !seen.has(item.id)
            ) {
              seen.add(item.id);
              valid.push({ id: item.id, savedAtMs: item.savedAtMs });
            }
          }
          return valid.sort((a, b) => b.savedAtMs - a.savedAtMs);
        }
      }
      const raw = localStorage.getItem('lk-saved-rooms');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const baseMs = Date.now();
      const seen = new Set<string>();
      const migrated: Array<{ id: string; savedAtMs: number }> = [];
      for (let i = 0; i < parsed.length; i += 1) {
        const id = parsed[i];
        if (typeof id === 'string' && !seen.has(id)) {
          seen.add(id);
          migrated.push({ id, savedAtMs: baseMs - i });
        }
      }
      return migrated;
    } catch {
      return [];
    }
  });
  const [feedMode, setFeedMode] = useState<FeedMode>('for_you');
  const [suggestionTrack, setSuggestionTrack] = useState<SuggestionTrack>('all');
  const [feedRefreshNonce, setFeedRefreshNonce] = useState(0);
  const [isRefreshingFeed, setIsRefreshingFeed] = useState(false);
  const [feedPullDistance, setFeedPullDistance] = useState(0);
  const [feedVisibleCount, setFeedVisibleCount] = useState(10);
  const [feedScrolledDown, setFeedScrolledDown] = useState(false);
  const [showKoldaOverview, setShowKoldaOverview] = useState(false);
  const homeFeedScrollRef = useRef<HTMLDivElement | null>(null);
  const secondaryScrollRef = useRef<HTMLDivElement | null>(null);
  const feedPullStartYRef = useRef<number | null>(null);
  const feedPullArmedRef = useRef(false);

  const [activeView, setActiveView] = useState<AppView>('home');
  const [showNavDrawer, setShowNavDrawer] = useState(false);

  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [userConversation, setUserConversation] = useState<ChatConversation | null>(null);
  const [userConversationReady, setUserConversationReady] = useState(false);
  const [chatContextRoom, setChatContextRoom] = useState<Room | null>(null);
  const [chatContextRequestKey, setChatContextRequestKey] = useState<string | null>(null);
  const [adminChatTargetOwner, setAdminChatTargetOwner] = useState<{
    ownerUid: string;
    ownerName: string;
    neighborhood?: string;
  } | null>(null);
  const [publisherProfileTarget, setPublisherProfileTarget] = useState<{
    ownerUid: string;
    ownerName: string;
    isOfficialManager?: boolean;
  } | null>(null);
  const [heroSearchFocused, setHeroSearchFocused] = useState(false);
  const [showMobileSearchMenu, setShowMobileSearchMenu] = useState(false);
  const heroSearchContainerRef = useRef<HTMLDivElement | null>(null);
  const heroSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [firestoreFollowDocs, setFirestoreFollowDocs] = useState<
    Array<{ id: string; followerUid: string; targetUid: string }>
  >([]);
  const [followDocsReady, setFollowDocsReady] = useState(false);
  const [firestoreLikeDocs, setFirestoreLikeDocs] = useState<
    Array<{ id: string; roomId: string; roomOwnerUid: string; userUid: string }>
  >([]);
  const [likeDocsReady, setLikeDocsReady] = useState(false);
  const [firestoreShareDocs, setFirestoreShareDocs] = useState<
    Array<{ id: string; roomId: string; roomOwnerUid: string; sharerUid: string }>
  >([]);
  const lastRoomShareAtRef = useRef<Record<string, number>>({});
  const lastStoryShareAtRef = useRef<Record<string, number>>({});
  const [publicDirectoryProfiles, setPublicDirectoryProfiles] = useState<
    Array<{
      uid: string;
      displayName: string;
      neighborhood: string;
      region: string;
      role: 'locataire' | 'bailleur';
      photoUrl: string;
      isOfficialManager?: boolean;
    }>
  >([]);
  const [publicDirectoryLoaded, setPublicDirectoryLoaded] = useState(false);
  const publicProfileSyncSignatureRef = useRef<string | null>(null);
  const autoBackfillSignatureRef = useRef<string | null>(null);
  const [adminDirectoryUsers, setAdminDirectoryUsers] = useState<
    Array<{
      uid: string;
      name: string;
      email?: string;
      neighborhood: string;
      region: string;
      role: 'locataire' | 'bailleur';
      photoUrl: string;
    }>
  >([]);
  const adminDirectoryFetchedRef = useRef(false);
  const [editingRoom, setEditingRoom] = useState<Room | null>(null);
  const [showUserSpace, setShowUserSpace] = useState(false);
  const [userSpaceTab, setUserSpaceTab] = useState<UserSpaceTab>('menu');

  const [inspectedRoom, setInspectedRoom] = useState<Room | null>(null);
  const [selectedRoomForForm, setSelectedRoomForForm] = useState<Room | null>(null);
  const [showAddRoomModal, setShowAddRoomModal] = useState(false);
  const [firestoreStories, setFirestoreStories] = useState<Story[]>([]);
  const [firestoreStoryViews, setFirestoreStoryViews] = useState<StoryView[]>([]);
  const [firestoreStoryLikes, setFirestoreStoryLikes] = useState<StoryLike[]>([]);
  const [firestoreStoryShares, setFirestoreStoryShares] = useState<StoryShare[]>([]);
  const [showStoryCreator, setShowStoryCreator] = useState(false);
  const [storyViewerAuthorUid, setStoryViewerAuthorUid] = useState<string | null>(null);
  const recordedStoryViewIdsRef = useRef<Set<string>>(new Set());
  const [showPrivacyModal, setShowPrivacyModal] = useState(() =>
    typeof window !== 'undefined' && window.location.hash === '#confidentialite'
  );
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [pendingSwUpdate, setPendingSwUpdate] = useState<(() => void) | null>(null);
  const [actionPreview, setActionPreview] = useState<{
    id: number;
    label: string;
    anchorX: number;
    anchorY: number;
    placement: 'above' | 'below';
  } | null>(null);
  const [liveToast, setLiveToast] = useState<{
    id: number;
    title: string;
    body: string;
    target: 'notifications' | 'chat' | 'room' | 'update';
    room?: Room;
  } | null>(null);
  const [quickReplyPopup, setQuickReplyPopup] = useState<QuickReplyTarget | null>(null);
  const [showNotifPromptBanner, setShowNotifPromptBanner] = useState<boolean>(() =>
    shouldOfferNotifPrompt()
  );
  const [lastSeenPubsAtMs, setLastSeenPubsAtMs] = useState<number>(() =>
    readInitialLastSeenPubsAtMs()
  );
  const [exitHint, setExitHint] = useState<string | null>(null);
  const previewTimerRef = useRef<number | null>(null);
  const previewElRef = useRef<HTMLDivElement | null>(null);
  const previewArrowRef = useRef<HTMLSpanElement | null>(null);
  const lastPressedRectRef = useRef<{ rect: DOMRect; ts: number } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const activeViewRef = useRef<AppView>(activeView);
  const viewHistoryRef = useRef<AppView[]>([]);
  const historyDepthRef = useRef<number>(0);
  const guardUserActivatedRef = useRef<boolean>(false);
  const ignoreNextPopRef = useRef<boolean>(false);
  const lastHomeBackAtRef = useRef<number>(0);
  const exitResetTimerRef = useRef<number | null>(null);
  const pushNavHistoryRef = useRef<((kind: 'guard' | 'nav' | 'modal') => void) | null>(null);
  const overlayRef = useRef({
    quickReplyPopup: false,
    showStoryCreator: false,
    storyViewerAuthorUid: null as string | null,
    showPrivacyModal: false,
    showAddRoomModal: false,
    publisherProfileTarget: null as { ownerUid: string; ownerName: string; isOfficialManager?: boolean } | null,
    inspectedRoom: null as Room | null,
    showUserSpace: false,
    showNavDrawer: false,
    heroSearchFocused: false,
    showKoldaOverview: false,
  });
  const userUidRef = useRef<string | null>(null);
  const notifInitForUidRef = useRef<string | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const chatInitForKeyRef = useRef<string | null>(null);
  const prevChatMaxAtRef = useRef<number>(0);
  const deliveredStampRef = useRef<Set<string>>(new Set());
  const roomsInitRef = useRef<boolean>(false);
  const seenRoomIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    activeViewRef.current = activeView;
  }, [activeView]);

  const prevOverlayCountRef = useRef<number>(0);

  useEffect(() => {
    const nextOverlayCount =
      (quickReplyPopup ? 1 : 0) +
      (showStoryCreator ? 1 : 0) +
      (storyViewerAuthorUid ? 1 : 0) +
      (showPrivacyModal ? 1 : 0) +
      (showAddRoomModal ? 1 : 0) +
      (inspectedRoom ? 1 : 0) +
      (publisherProfileTarget ? 1 : 0) +
      (showUserSpace ? 1 : 0) +
      (showNavDrawer ? 1 : 0) +
      (heroSearchFocused ? 1 : 0) +
      (showKoldaOverview ? 1 : 0);

    overlayRef.current = {
      quickReplyPopup: Boolean(quickReplyPopup),
      showStoryCreator,
      storyViewerAuthorUid,
      showPrivacyModal,
      showAddRoomModal,
      publisherProfileTarget,
      inspectedRoom,
      showUserSpace,
      showNavDrawer,
      heroSearchFocused,
      showKoldaOverview,
    };

    if (nextOverlayCount > prevOverlayCountRef.current) {
      pushNavHistoryRef.current?.('modal');
    }
    prevOverlayCountRef.current = nextOverlayCount;
  }, [
    quickReplyPopup,
    showStoryCreator,
    storyViewerAuthorUid,
    showPrivacyModal,
    showAddRoomModal,
    publisherProfileTarget,
    inspectedRoom,
    showUserSpace,
    showNavDrawer,
    heroSearchFocused,
    showKoldaOverview,
  ]);

  useEffect(() => {
    userUidRef.current = user?.uid ?? null;
  }, [user]);

  const hasOpenOverlay = Boolean(
    quickReplyPopup ||
      showStoryCreator ||
      storyViewerAuthorUid ||
      showPrivacyModal ||
      showAddRoomModal ||
      inspectedRoom ||
      publisherProfileTarget ||
      showUserSpace ||
      showNavDrawer ||
      heroSearchFocused ||
      showKoldaOverview
  );

  // Clear pending exit-tap warning whenever user navigates or opens a modal
  useEffect(() => {
    if (hasOpenOverlay || activeView !== 'home') {
      if (exitResetTimerRef.current !== null) {
        window.clearTimeout(exitResetTimerRef.current);
        exitResetTimerRef.current = null;
      }
      lastHomeBackAtRef.current = 0;
      setExitHint(null);
    }
  }, [hasOpenOverlay, activeView]);

  // Native-like Android Back stack (Facebook / TikTok / Instagram behavior inside Chrome & TWA APK)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const EXIT_CONFIRM_WINDOW_MS = 2500;
    const MAX_HISTORY_DEPTH = 20;

    // Establish lkBase at depth 0 if not already tagged
    const initialState = window.history.state as Record<string, unknown> | null;
    if (!initialState || (initialState.lkBase !== true && initialState.lkGuard !== true)) {
      try {
        window.history.replaceState(
          { ...(initialState || {}), lkBase: true, lkDepth: 0 },
          '',
          window.location.href
        );
      } catch {
        // Ignore restricted history environments
      }
      historyDepthRef.current = 0;
      guardUserActivatedRef.current = false;
    } else if (typeof initialState.lkDepth === 'number') {
      historyDepthRef.current = Math.max(0, Math.min(MAX_HISTORY_DEPTH, initialState.lkDepth));
      guardUserActivatedRef.current = initialState.lkGuard === true;
    } else {
      historyDepthRef.current = initialState.lkGuard === true ? 1 : 0;
      guardUserActivatedRef.current = false;
    }

    const pushLayer = (kind: 'guard' | 'nav' | 'modal', fromUserGesture = false) => {
      if (ignoreNextPopRef.current) return;
      const curState = window.history.state as Record<string, unknown> | null;
      const curDepth =
        curState && typeof curState.lkDepth === 'number'
          ? Math.max(0, curState.lkDepth)
          : historyDepthRef.current;

      // Never let history stack grow unbounded
      if (curDepth >= MAX_HISTORY_DEPTH && kind !== 'guard') {
        try {
          window.history.replaceState(
            { lkGuard: true, lkKind: kind, lkDepth: curDepth, lkUser: fromUserGesture },
            '',
            window.location.href
          );
          historyDepthRef.current = curDepth;
          if (fromUserGesture) guardUserActivatedRef.current = true;
        } catch {
          // Ignore restricted history environments
        }
        return;
      }

      const nextDepth = Math.min(MAX_HISTORY_DEPTH, curDepth + 1);
      try {
        window.history.pushState(
          { lkGuard: true, lkKind: kind, lkDepth: nextDepth, lkUser: fromUserGesture },
          '',
          window.location.href
        );
        historyDepthRef.current = nextDepth;
        guardUserActivatedRef.current = fromUserGesture;
      } catch {
        // Ignore restricted history environments
      }
    };

    pushNavHistoryRef.current = (kind) => {
      const hasActivation =
        typeof navigator !== 'undefined' && navigator.userActivation
          ? navigator.userActivation.isActive
          : true;
      if (kind === 'guard') {
        if (historyDepthRef.current === 0 || (!guardUserActivatedRef.current && hasActivation)) {
          pushLayer('guard', hasActivation);
        }
        return;
      }
      pushLayer(kind, hasActivation);
    };

    const ensureUserActivatedGuard = () => {
      if (ignoreNextPopRef.current) return;
      const hasActivation =
        typeof navigator !== 'undefined' && navigator.userActivation
          ? navigator.userActivation.isActive
          : true;
      if (!hasActivation) return;
      if (historyDepthRef.current === 0 || !guardUserActivatedRef.current) {
        pushLayer('guard', true);
      }
    };

    const resetExitPrompt = () => {
      if (exitResetTimerRef.current !== null) {
        window.clearTimeout(exitResetTimerRef.current);
        exitResetTimerRef.current = null;
      }
      lastHomeBackAtRef.current = 0;
      setExitHint(null);
    };

    const rearmGuardAfterPop = () => {
      if (historyDepthRef.current === 0) {
        pushLayer('guard', false);
      }
    };

    const onPopState = (event: PopStateEvent) => {
      const state = event.state as Record<string, unknown> | null;
      if (typeof state?.lkDepth === 'number') {
        historyDepthRef.current = Math.max(0, state.lkDepth);
      } else if (state?.lkBase === true) {
        historyDepthRef.current = 0;
      } else {
        historyDepthRef.current = Math.max(0, historyDepthRef.current - 1);
      }
      guardUserActivatedRef.current = Boolean(state?.lkGuard === true && state?.lkUser === true);

      if (ignoreNextPopRef.current) {
        ignoreNextPopRef.current = false;
        return;
      }

      // 1) Nested layers first (PhotoEditorModal, ChatCameraModal, Lightbox, Stickers, Admin chat thread, Profile sub-tab)
      const backEvent = new CustomEvent('lk-back-press', { cancelable: true });
      window.dispatchEvent(backEvent);
      if (backEvent.defaultPrevented) {
        resetExitPrompt();
        rearmGuardAfterPop();
        return;
      }

      // 2) Active modals & overlays in strict top-to-bottom priority
      const ov = overlayRef.current;
      let closedOverlay = false;

      if (ov.quickReplyPopup) {
        closedOverlay = true;
        setQuickReplyPopup(null);
      } else if (ov.showStoryCreator) {
        closedOverlay = true;
        setShowStoryCreator(false);
      } else if (ov.storyViewerAuthorUid) {
        closedOverlay = true;
        setStoryViewerAuthorUid(null);
      } else if (ov.showPrivacyModal) {
        closedOverlay = true;
        setShowPrivacyModal(false);
        if (window.location.hash === '#confidentialite') {
          window.history.replaceState(
            window.history.state,
            '',
            window.location.pathname + window.location.search
          );
        }
      } else if (ov.showAddRoomModal) {
        closedOverlay = true;
        setShowAddRoomModal(false);
        setEditingRoom(null);
      } else if (ov.inspectedRoom) {
        closedOverlay = true;
        setInspectedRoom(null);
      } else if (ov.publisherProfileTarget) {
        closedOverlay = true;
        setPublisherProfileTarget(null);
      } else if (ov.showUserSpace) {
        closedOverlay = true;
        setShowUserSpace(false);
      } else if (ov.showNavDrawer) {
        closedOverlay = true;
        setShowNavDrawer(false);
      } else if (ov.heroSearchFocused) {
        closedOverlay = true;
        setHeroSearchFocused(false);
      } else if (ov.showKoldaOverview) {
        closedOverlay = true;
        setShowKoldaOverview(false);
      }

      if (closedOverlay) {
        resetExitPrompt();
        rearmGuardAfterPop();
        return;
      }

      // 3) In-app navigation stack (Search / Chat / Demandes / Share -> previous view -> Home)
      const prevView = viewHistoryRef.current.pop();
      if (prevView) {
        resetExitPrompt();
        setActiveView(prevView);
        homeFeedScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        secondaryScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        rearmGuardAfterPop();
        return;
      }
      if (activeViewRef.current !== 'home') {
        resetExitPrompt();
        setActiveView('home');
        homeFeedScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        secondaryScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        rearmGuardAfterPop();
        return;
      }

      // 4) On Home feed with nothing open: first scroll smoothly back to top if scrolled down
      const feedEl = homeFeedScrollRef.current;
      if (feedEl && feedEl.scrollTop > 180) {
        resetExitPrompt();
        feedEl.scrollTo({ top: 0, behavior: 'smooth' });
        try {
          navigator.vibrate?.(15);
        } catch {
          // Ignore vibrate restrictions
        }
        rearmGuardAfterPop();
        return;
      }

      // 5) At the top of Home: require 2 consecutive Back presses within 2.5s to close the APK
      const now = Date.now();
      const isSecondPress =
        lastHomeBackAtRef.current > 0 &&
        now - lastHomeBackAtRef.current <= EXIT_CONFIRM_WINDOW_MS;

      if (!isSecondPress) {
        if (exitResetTimerRef.current !== null) {
          window.clearTimeout(exitResetTimerRef.current);
        }
        lastHomeBackAtRef.current = now;
        setExitHint('Appuyez encore une fois pour quitter');
        try {
          navigator.vibrate?.(35);
        } catch {
          // Ignore vibrate restrictions
        }
        rearmGuardAfterPop();
        exitResetTimerRef.current = window.setTimeout(() => {
          lastHomeBackAtRef.current = 0;
          setExitHint(null);
          exitResetTimerRef.current = null;
        }, EXIT_CONFIRM_WINDOW_MS);
        return;
      }

      // Exact 2nd consecutive press: jump cleanly past lkBase and exit the APK
      resetExitPrompt();
      ignoreNextPopRef.current = true;
      const stepsBack = Math.min(
        historyDepthRef.current + 1,
        Math.max(1, window.history.length - 1)
      );
      try {
        window.history.go(-stepsBack);
      } catch {
        window.history.back();
      }
    };

    // Listen on true user-activation events (click / touchend / pointerup / keydown)
    // so Chrome Android / TWA marks the guard entry as non-skippable.
    window.addEventListener('pointerup', ensureUserActivatedGuard, {
      capture: true,
      passive: true,
    });
    window.addEventListener('touchend', ensureUserActivatedGuard, {
      capture: true,
      passive: true,
    });
    window.addEventListener('click', ensureUserActivatedGuard, {
      capture: true,
      passive: true,
    });
    window.addEventListener('keydown', ensureUserActivatedGuard, {
      capture: true,
      passive: true,
    });
    window.addEventListener('popstate', onPopState);
    return () => {
      pushNavHistoryRef.current = null;
      window.removeEventListener('pointerup', ensureUserActivatedGuard, true);
      window.removeEventListener('touchend', ensureUserActivatedGuard, true);
      window.removeEventListener('click', ensureUserActivatedGuard, true);
      window.removeEventListener('keydown', ensureUserActivatedGuard, true);
      window.removeEventListener('popstate', onPopState);
      if (exitResetTimerRef.current !== null) {
        window.clearTimeout(exitResetTimerRef.current);
        exitResetTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const capturePressedRect = (event: Event) => {
      const target = event.target as HTMLElement | null;
      const control = target?.closest?.('button, a, [role="button"]') as HTMLElement | null;
      if (!control) return;
      const rect = control.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        lastPressedRectRef.current = { rect, ts: Date.now() };
      }
    };
    document.addEventListener('pointerdown', capturePressedRect, true);
    document.addEventListener('click', capturePressedRect, true);
    return () => {
      document.removeEventListener('pointerdown', capturePressedRect, true);
      document.removeEventListener('click', capturePressedRect, true);
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current);
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useLayoutEffect(() => {
    const el = previewElRef.current;
    if (!actionPreview || !el || typeof window === 'undefined') return;
    const vw = window.innerWidth;
    const pillW = el.offsetWidth || 96;
    const margin = 12;
    const clampedX = Math.max(
      margin + pillW / 2,
      Math.min(vw - margin - pillW / 2, actionPreview.anchorX)
    );
    el.style.left = `${Math.round(clampedX)}px`;
    el.style.top = `${Math.round(actionPreview.anchorY)}px`;
    if (previewArrowRef.current) {
      const maxOffset = Math.max(0, pillW / 2 - 14);
      const rawOffset = actionPreview.anchorX - clampedX;
      const arrowOffset = Math.max(-maxOffset, Math.min(maxOffset, rawOffset));
      previewArrowRef.current.style.left = `calc(50% + ${Math.round(arrowOffset)}px)`;
    }
  }, [actionPreview]);

  const showLiveAlert = (
    title: string,
    body: string,
    target: 'notifications' | 'chat' | 'room' | 'update',
    tag: string,
    showInAppBanner = true,
    room?: Room
  ) => {
    sendDeviceNotification(title, body, tag);
    if (!showInAppBanner || typeof window === 'undefined') return;
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setLiveToast({ id: Date.now(), title, body, target, room });
    toastTimerRef.current = window.setTimeout(() => {
      setLiveToast(null);
      toastTimerRef.current = null;
    }, 6500);
  };

  const handleEnablePhoneNotifications = async () => {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') {
      setShowNotifPromptBanner(false);
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setShowNotifPromptBanner(false);
      if (result === 'granted') {
        sendDeviceNotification(
          'Alertes activées — Le Labyrinthe Kolda',
          'Vous recevrez les nouveaux messages, nouvelles chambres et mises à jour de l’application.',
          'notif-enabled-confirmation'
        );
      }
    } catch {
      setShowNotifPromptBanner(false);
    }
  };

  const handleDismissNotifPrompt = () => {
    setShowNotifPromptBanner(false);
    try {
      localStorage.setItem(NOTIF_PROMPT_DISMISSED_KEY, String(Date.now()));
    } catch {
      // Ignore storage quota errors
    }
  };

  const showActionPreview = (label: string) => {
    if (typeof window === 'undefined') return;
    if (activeViewRef.current !== 'home') return;
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
    }

    let rect: DOMRect | null = null;
    const last = lastPressedRectRef.current;
    if (last && Date.now() - last.ts < 800) {
      rect = last.rect;
    } else {
      const active = document.activeElement as HTMLElement | null;
      const activeBtn = active?.closest?.('button, a, [role="button"]') as HTMLElement | null;
      if (activeBtn) {
        const activeRect = activeBtn.getBoundingClientRect();
        if (activeRect.width > 0 && activeRect.height > 0) {
          rect = activeRect;
        }
      }
    }

    let anchorX = window.innerWidth / 2;
    let anchorY = 72;
    let placement: 'above' | 'below' = 'below';
    if (rect) {
      anchorX = rect.left + rect.width / 2;
      if (rect.top >= 52) {
        placement = 'above';
        anchorY = rect.top - 8;
      } else {
        placement = 'below';
        anchorY = rect.bottom + 8;
      }
    }

    setActionPreview({ id: Date.now(), label, anchorX, anchorY, placement });
    previewTimerRef.current = window.setTimeout(() => {
      setActionPreview(null);
      previewTimerRef.current = null;
    }, 1050);
  };

  useEffect(() => {
    const onSwUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ applyUpdate?: () => void }>).detail;
      if (detail && typeof detail.applyUpdate === 'function') {
        setPendingSwUpdate(() => detail.applyUpdate!);
        sendDeviceNotification(
          'Nouvelle mise à jour disponible',
          'Une nouvelle version de Le Labyrinthe Kolda est prête. Ouvrez l’appli pour actualiser.',
          'sw-update-available'
        );
      }
    };
    window.addEventListener('sw-update-available', onSwUpdate);
    return () => window.removeEventListener('sw-update-available', onSwUpdate);
  }, []);

  const appUrl = useMemo(() => {
    if (typeof window !== 'undefined') {
      return window.location.origin;
    }
    return 'https://le-labyrinthe-kolda.vercel.app';
  }, []);

  const [isAdminDoc, setIsAdminDoc] = useState(false);

  const isAdmin = Boolean(
    user &&
      (
        (user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL) ||
        (isUserVerified(user) && isAdminDoc)
      )
  );

  useEffect(() => {
    if (!authReady || !user || !isUserVerified(user)) {
      setIsAdminDoc(false);
      return;
    }
    if (user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL) {
      setIsAdminDoc(true);
      return;
    }
    let active = true;
    getDoc(doc(db, 'admins', user.uid))
      .then((snap) => {
        if (active) setIsAdminDoc(snap.exists());
      })
      .catch(() => {
        if (active) setIsAdminDoc(false);
      });
    return () => {
      active = false;
    };
  }, [authReady, user]);

  const voiceCall = useVoiceCall({
    user,
    userProfile,
    isAdmin,
    authReady,
  });

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setIsAdminDoc(false);
        publicProfileSyncSignatureRef.current = null;
        autoBackfillSignatureRef.current = null;
        adminDirectoryFetchedRef.current = false;
        setAdminDirectoryUsers([]);
        setUserProfile(null);
        setProfileLoaded(true);
        setNotifications([]);
        setConversations([]);
        setUserConversation(null);
        setUserConversationReady(false);
        setChatContextRoom(null);
        setChatContextRequestKey(null);
        setAdminChatTargetOwner(null);
        setPublisherProfileTarget(null);
        setInspectedRoom(null);
        setEditingRoom(null);
        setSelectedRoomForForm(null);
        setShowAddRoomModal(false);
        setShowNavDrawer(false);
        setShowUserSpace(false);
        setQuickReplyPopup(null);
        viewHistoryRef.current = [];
        activeViewRef.current = 'home';
        setActiveView('home');
      } else {
        setProfileLoaded(false);
      }
    });
    return unsubscribe;
  }, []);

  // Unique personal profile listener (/users/{uid})
  useEffect(() => {
    if (!authReady || !user) return;
    const profileRef = doc(db, 'users', user.uid);
    const unsubscribe = onSnapshot(
      profileRef,
      (snap) => {
        if (!snap.exists()) {
          setUserProfile(null);
        } else {
          const data = snap.data();
          const createdTs = data.createdAt as Timestamp | undefined;
          const updatedTs = data.updatedAt as Timestamp | undefined;
          setUserProfile({
            uid: String(data.uid ?? user.uid),
            firstName: String(data.firstName ?? ''),
            lastName: String(data.lastName ?? ''),
            region: String(data.region ?? 'Kolda'),
            neighborhood: String(data.neighborhood ?? ''),
            birthDate: String(data.birthDate ?? ''),
            birthPlace: String(data.birthPlace ?? ''),
            phone: String(data.phone ?? ''),
            email: String(data.email ?? ''),
            authMethod: (data.authMethod as UserAuthMethod) || 'whatsapp',
            phoneVerified: Boolean(data.phoneVerified),
            photoUrl: String(data.photoUrl ?? ''),
            role: (data.role as UserRole) || 'locataire',
            createdAtMs: createdTs ? createdTs.toMillis() : undefined,
            updatedAtMs: updatedTs ? updatedTs.toMillis() : undefined,
          });
        }
        setProfileLoaded(true);
      },
      (error) => {
        console.error('Erreur chargement profil personnel:', error);
        setProfileLoaded(true);
      }
    );
    return unsubscribe;
  }, [authReady, user]);

  // Personal Space notifications listener (/userNotifications)
  useEffect(() => {
    if (!authReady || !user) {
      setNotifications([]);
      notifInitForUidRef.current = null;
      seenNotifIdsRef.current = new Set();
      return;
    }
    const uid = user.uid;
    const q = query(
      collection(db, 'userNotifications'),
      where('targetUid', '==', uid),
      limit(30)
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: UserNotification[] = snap.docs
          .map((d) => {
            const data = d.data();
            const createdTs = data.createdAt as Timestamp | undefined;
            return {
              id: d.id,
              targetUid: String(data.targetUid ?? ''),
              roomId: String(data.roomId ?? ''),
              roomTitle: String(data.roomTitle ?? ''),
              renterFirstName: String(data.renterFirstName ?? ''),
              rentalDuration:
                (data.rentalDuration as UserNotification['rentalDuration']) || 'info',
              message: String(data.message ?? ''),
              type: (data.type as UserNotification['type']) || 'account_notice',
              read: Boolean(data.read),
              createdAtMs: createdTs ? createdTs.toMillis() : Date.now(),
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);

        if (notifInitForUidRef.current !== uid) {
          seenNotifIdsRef.current = new Set(list.map((n) => n.id));
          notifInitForUidRef.current = uid;
        } else {
          const newestUnread = list.find(
            (n) => !n.read && !seenNotifIdsRef.current.has(n.id)
          );
          list.forEach((n) => seenNotifIdsRef.current.add(n.id));
          if (newestUnread) {
            showLiveAlert(
              newestUnread.roomTitle || 'Nouvelle notification',
              newestUnread.message,
              'notifications',
              `notif-${newestUnread.id}`
            );
          }
        }
        setNotifications(list);
      },
      (error) => {
        console.error('Erreur chargement notifications personnelles:', error);
      }
    );
    return unsubscribe;
  }, [authReady, user]);

  // Real-time direct chat listener: admin lists all conversations; member listens only to their own doc
  useEffect(() => {
    if (!authReady || !user) {
      setConversations([]);
      setUserConversation(null);
      setUserConversationReady(false);
      chatInitForKeyRef.current = null;
      prevChatMaxAtRef.current = 0;
      deliveredStampRef.current = new Set();
      return;
    }

    const listenerKey = `${user.uid}:${isAdmin ? 'admin' : 'user'}`;

    const toConversation = (id: string, data: Record<string, unknown>): ChatConversation => {
      const createdTs = data.createdAt as Timestamp | undefined;
      const updatedTs = data.updatedAt as Timestamp | undefined;
      const lastTs = data.lastMessageAt as Timestamp | undefined;
      const adminDeliveredTs = data.adminDeliveredAt as Timestamp | undefined;
      const adminReadTs = data.adminReadAt as Timestamp | undefined;
      const userDeliveredTs = data.userDeliveredAt as Timestamp | undefined;
      const userReadTs = data.userReadAt as Timestamp | undefined;
      return {
        id,
        userUid: String(data.userUid ?? id),
        userName: String(data.userName ?? 'Membre'),
        userNeighborhood: String(data.userNeighborhood ?? 'Kolda'),
        lastRoomId: String(data.lastRoomId ?? ''),
        lastRoomTitle: String(data.lastRoomTitle ?? ''),
        lastMessageText: String(data.lastMessageText ?? ''),
        lastSenderRole: data.lastSenderRole === 'admin' ? 'admin' : 'user',
        unreadForAdmin: Number(data.unreadForAdmin ?? 0),
        unreadForUser: Number(data.unreadForUser ?? 0),
        createdAtMs: createdTs ? createdTs.toMillis() : 0,
        updatedAtMs: updatedTs ? updatedTs.toMillis() : 0,
        lastMessageAtMs: lastTs ? lastTs.toMillis() : 0,
        adminDeliveredAtMs: adminDeliveredTs ? adminDeliveredTs.toMillis() : 0,
        adminReadAtMs: adminReadTs ? adminReadTs.toMillis() : 0,
        userDeliveredAtMs: userDeliveredTs ? userDeliveredTs.toMillis() : 0,
        userReadAtMs: userReadTs ? userReadTs.toMillis() : 0,
      };
    };

    if (isAdmin) {
      const q = query(
        collection(db, 'conversations'),
        orderBy('lastMessageAt', 'desc'),
        limit(50)
      );
      const unsubscribe = onSnapshot(
        q,
        (snap) => {
          const list = snap.docs.map((d) => toConversation(d.id, d.data()));
          const maxAt = list.reduce((m, c) => Math.max(m, c.lastMessageAtMs), 0);
          if (chatInitForKeyRef.current !== listenerKey) {
            chatInitForKeyRef.current = listenerKey;
            prevChatMaxAtRef.current = maxAt;
          } else if (maxAt > prevChatMaxAtRef.current) {
            const incoming = list.find(
              (c) =>
                c.lastMessageAtMs > prevChatMaxAtRef.current &&
                c.lastSenderRole === 'user' &&
                c.unreadForAdmin > 0
            );
            prevChatMaxAtRef.current = maxAt;
            if (incoming) {
              const notOnChat = activeViewRef.current !== 'chat';
              const isHidden = typeof document !== 'undefined' && document.hidden;
              if (notOnChat || isHidden) {
                const isMissedCallAlert =
                  incoming.lastMessageText.startsWith('📞 Appel vocal manqué') ||
                  incoming.lastMessageText.startsWith('📞 Appel vocal refusé');
                const notifTitle = isMissedCallAlert
                  ? `Appel manqué — ${incoming.userName}`
                  : `Chat — ${incoming.userName}`;
                const notifBody = isMissedCallAlert
                  ? `${incoming.lastMessageText.replace(/^📞\s*/, '')} · Touchez pour rappeler.`
                  : incoming.lastMessageText || 'Nouveau message reçu.';
                sendDeviceNotification(
                  notifTitle,
                  notifBody,
                  `chat-${incoming.id}-${incoming.lastMessageAtMs}`,
                  {
                    chatConversationId: incoming.id,
                    senderName: incoming.userName || 'Membre',
                    senderNeighborhood: incoming.userNeighborhood || 'Kolda',
                    senderIsAdmin: false,
                  }
                );
                if (notOnChat) {
                  setQuickReplyPopup({
                    id: Date.now(),
                    conversationId: incoming.id,
                    senderName: incoming.userName || 'Membre',
                    senderIsAdmin: false,
                    senderNeighborhood: incoming.userNeighborhood || 'Kolda',
                    previewText: isMissedCallAlert
                      ? incoming.lastMessageText.replace(/^📞\s*/, '')
                      : incoming.lastMessageText || 'Nouveau message reçu.',
                    roomId: incoming.lastRoomId || '',
                    roomTitle: incoming.lastRoomTitle || '',
                    isMissedCall: isMissedCallAlert,
                  });
                }
              }
            }
          }
          setConversations(list);
          // Acknowledge delivery once per conversation/message timestamp (admin device received SMS)
          list.forEach((conv) => {
            if (
              conv.lastSenderRole === 'user' &&
              conv.unreadForAdmin > 0 &&
              conv.lastMessageAtMs > 0 &&
              conv.lastMessageAtMs > (conv.adminDeliveredAtMs ?? 0)
            ) {
              const stampKey = `admin:${conv.id}:${conv.lastMessageAtMs}`;
              if (!deliveredStampRef.current.has(stampKey)) {
                deliveredStampRef.current.add(stampKey);
                updateDoc(doc(db, 'conversations', conv.id), {
                  adminDeliveredAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                }).catch(() => {
                  deliveredStampRef.current.delete(stampKey);
                });
              }
            }
          });
        },
        (error) => {
          console.error('Erreur chargement discussions chat:', error);
        }
      );
      return unsubscribe;
    }

    const unsubscribe = onSnapshot(
      doc(db, 'conversations', user.uid),
      (snap) => {
        if (!snap.exists()) {
          if (chatInitForKeyRef.current !== listenerKey) {
            chatInitForKeyRef.current = listenerKey;
            prevChatMaxAtRef.current = 0;
          }
          setUserConversation(null);
          setUserConversationReady(true);
        } else {
          const conv = toConversation(snap.id, snap.data());
          if (chatInitForKeyRef.current !== listenerKey) {
            chatInitForKeyRef.current = listenerKey;
            prevChatMaxAtRef.current = conv.lastMessageAtMs;
          } else if (conv.lastMessageAtMs > prevChatMaxAtRef.current) {
            const isIncoming = conv.lastSenderRole === 'admin' && conv.unreadForUser > 0;
            prevChatMaxAtRef.current = conv.lastMessageAtMs;
            if (isIncoming) {
              const notOnChat = activeViewRef.current !== 'chat';
              const isHidden = typeof document !== 'undefined' && document.hidden;
              if (notOnChat || isHidden) {
                const isMissedCallAlert =
                  conv.lastMessageText.startsWith('📞 Appel vocal manqué') ||
                  conv.lastMessageText.startsWith('📞 Appel vocal refusé');
                const notifTitle = isMissedCallAlert
                  ? 'Appel manqué du gestionnaire'
                  : 'Réponse du gestionnaire';
                const notifBody = isMissedCallAlert
                  ? `${conv.lastMessageText.replace(/^📞\s*/, '')} · Touchez pour rappeler.`
                  : conv.lastMessageText || 'Nouveau message dans le Chat direct.';
                sendDeviceNotification(
                  notifTitle,
                  notifBody,
                  `chat-admin-${conv.lastMessageAtMs}`,
                  {
                    chatConversationId: conv.id,
                    senderName: 'Le Labyrinthe Kolda',
                    senderNeighborhood: conv.userNeighborhood || 'Kolda',
                    senderIsAdmin: true,
                  }
                );
                if (notOnChat) {
                  setQuickReplyPopup({
                    id: Date.now(),
                    conversationId: conv.id,
                    senderName: 'Le Labyrinthe Kolda',
                    senderIsAdmin: true,
                    senderNeighborhood: conv.userNeighborhood || 'Kolda',
                    previewText: isMissedCallAlert
                      ? conv.lastMessageText.replace(/^📞\s*/, '')
                      : conv.lastMessageText || 'Nouveau message reçu.',
                    roomId: conv.lastRoomId || '',
                    roomTitle: conv.lastRoomTitle || '',
                    isMissedCall: isMissedCallAlert,
                  });
                }
              }
            }
          }
          setUserConversation(conv);
          setUserConversationReady(true);
          // Acknowledge delivery once per message timestamp (member device received admin SMS)
          if (
            conv.lastSenderRole === 'admin' &&
            conv.unreadForUser > 0 &&
            conv.lastMessageAtMs > 0 &&
            conv.lastMessageAtMs > (conv.userDeliveredAtMs ?? 0)
          ) {
            const stampKey = `user:${conv.id}:${conv.lastMessageAtMs}`;
            if (!deliveredStampRef.current.has(stampKey)) {
              deliveredStampRef.current.add(stampKey);
              updateDoc(doc(db, 'conversations', conv.id), {
                userDeliveredAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              }).catch(() => {
                deliveredStampRef.current.delete(stampKey);
              });
            }
          }
        }
      },
      (error) => {
        console.error('Erreur chargement conversation personnelle:', error);
      }
    );
    return unsubscribe;
  }, [authReady, user, isAdmin]);

  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash === '#confidentialite') {
        setShowPrivacyModal(true);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Real-time dynamic listener for public rooms & houses catalog
  useEffect(() => {
    const path = 'rooms';
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(50)
    );

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: Room[] = snap.docs.map((d) => {
          const data = d.data();
          const createdTs = data.createdAt as Timestamp | undefined;
          return {
            id: d.id,
            title: String(data.title ?? ''),
            category: (data.category as RoomCategory) || 'chambre_climatisee',
            neighborhood: String(data.neighborhood ?? 'Kolda'),
            locationDetails: String(data.locationDetails ?? ''),
            locationCoords: String(data.locationCoords ?? ''),
            priceMonthFcfa: Number(data.priceMonthFcfa ?? 0),
            priceNightFcfa: Number(data.priceNightFcfa ?? 0),
            surfaceM2: Number(data.surfaceM2 ?? 18),
            capacity: Number(data.capacity ?? 2),
            description: String(data.description ?? ''),
            amenities: Array.isArray(data.amenities) ? data.amenities.map(String) : [],
            imageUrl: String(data.imageUrl ?? ''),
            galleryUrls: Array.isArray(data.galleryUrls) ? data.galleryUrls.map(String) : [],
            videoUrl: String(data.videoUrl ?? ''),
            videoDurationSec: Math.max(
              0,
              Math.min(300, Math.round(Number(data.videoDurationSec ?? 0)))
            ),
            videoMuted: Boolean(data.videoMuted),
            youtubeVideoId: String(data.youtubeVideoId ?? ''),
            youtubeTitle: String(data.youtubeTitle ?? ''),
            youtubeStartSec: Math.max(
              0,
              Math.min(1800, Math.round(Number(data.youtubeStartSec ?? 0)))
            ),
            youtubeDurationSec: Math.max(
              0,
              Math.min(60, Math.round(Number(data.youtubeDurationSec ?? 0)))
            ),
            available: Boolean(data.available),
            verifiedOnSite: Boolean(data.verifiedOnSite),
            contactName: String(data.contactName ?? ''),
            contactPhone: String(data.contactPhone ?? ''),
            ownerUid: String(data.ownerUid ?? ''),
            ownerName: String(data.ownerName ?? ''),
            inFirestore: true,
            createdAtMs: createdTs ? createdTs.toMillis() : undefined,
          };
        });
        if (!roomsInitRef.current) {
          seenRoomIdsRef.current = new Set(list.map((r) => r.id));
          roomsInitRef.current = true;
        } else {
          const newestRoom = list.find(
            (r) =>
              !seenRoomIdsRef.current.has(r.id) &&
              r.available &&
              r.ownerUid !== userUidRef.current
          );
          list.forEach((r) => seenRoomIdsRef.current.add(r.id));
          if (newestRoom && userUidRef.current) {
            showLiveAlert(
              `Nouvelle publication — ${newestRoom.neighborhood}`,
              `${newestRoom.title} · ${formatFcfa(newestRoom.priceMonthFcfa)}/mois`,
              'room',
              `new-room-${newestRoom.id}`,
              true,
              newestRoom
            );
          }
        }
        setFirestoreRooms(list);
      },
      (error) => {
        console.error('Erreur synchronisation dynamique des logements:', error);
      }
    );

    return unsubscribe;
  }, []);

  // Isolated PII listener: landlord names & phone numbers ONLY visible to verified admin or listing owner
  useEffect(() => {
    if (!authReady || !user || !isUserVerified(user)) {
      setPrivateContacts({});
      return;
    }

    const path = 'roomPrivateContacts';
    const q = isAdmin
      ? query(collection(db, path), limit(100))
      : query(collection(db, path), where('ownerUid', '==', user.uid), limit(50));

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const next: Record<string, RoomPrivateContact> = {};
        snap.docs.forEach((d) => {
          const data = d.data();
          next[d.id] = {
            roomId: String(data.roomId ?? d.id),
            ownerUid: String(data.ownerUid ?? ''),
            contactName: String(data.contactName ?? ''),
            contactPhone: String(data.contactPhone ?? ''),
          };
        });
        setPrivateContacts(next);
      },
      (error) => {
        console.error('Erreur synchronisation contacts bailleurs:', error);
      }
    );

    return unsubscribe;
  }, [authReady, user, isAdmin]);

  // Bounded one-time reads for social counters (optimistically updated on user actions)
  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    const path = 'userFollows';
    const q = query(collection(db, path), limit(250));
    getDocs(q)
      .then((snap) => {
        if (cancelled) return;
        setFirestoreFollowDocs(
          snap.docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              followerUid: String(data.followerUid ?? ''),
              targetUid: String(data.targetUid ?? ''),
            };
          })
        );
        setFollowDocsReady(true);
      })
      .catch((error) => {
        if (!cancelled) setFollowDocsReady(true);
        console.error('Erreur chargement suivis:', error);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady]);

  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    const path = 'roomLikes';
    const q = query(collection(db, path), limit(400));
    getDocs(q)
      .then((snap) => {
        if (cancelled) return;
        setFirestoreLikeDocs(
          snap.docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              roomId: String(data.roomId ?? ''),
              roomOwnerUid: String(data.roomOwnerUid ?? ''),
              userUid: String(data.userUid ?? ''),
            };
          })
        );
        setLikeDocsReady(true);
      })
      .catch((error) => {
        if (!cancelled) setLikeDocsReady(true);
        console.error('Erreur chargement mentions J’aime:', error);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady]);

  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    const path = 'roomShares';
    const q = query(collection(db, path), limit(400));
    getDocs(q)
      .then((snap) => {
        if (cancelled) return;
        setFirestoreShareDocs(
          snap.docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              roomId: String(data.roomId ?? ''),
              roomOwnerUid: String(data.roomOwnerUid ?? ''),
              sharerUid: String(data.sharerUid ?? ''),
            };
          })
        );
      })
      .catch((error) => {
        console.error('Erreur chargement partages:', error);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady]);

  // Real-time TikTok-style Stories listener (active 24h stories)
  useEffect(() => {
    if (!authReady) return;
    const path = 'stories';
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(60));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const now = Date.now();
        const list: Story[] = snap.docs
          .map((d) => {
            const data = d.data() as Record<string, unknown>;
            const createdTs = data.createdAt as Timestamp | undefined;
            const createdAtMs = createdTs ? createdTs.toMillis() : now;
            const rawExpires = Number(data.expiresAtMs ?? 0);
            const expiresAtMs =
              Number.isFinite(rawExpires) && rawExpires > 0
                ? rawExpires
                : createdAtMs + 24 * 60 * 60 * 1000;
            const bgRaw = String(data.bgStyle ?? 'emerald');
            const bgStyle: StoryBgStyle =
              bgRaw in STORY_BG_STYLES ? (bgRaw as StoryBgStyle) : 'emerald';
            const typeRaw = String(data.storyType ?? 'photo');
            const storyType: StoryType =
              typeRaw === 'video' || typeRaw === 'text' ? typeRaw : 'photo';
            const musicStyleRaw = String(data.musicStyle ?? '');
            const musicStyle: StoryMusicStyle | undefined =
              musicStyleRaw === 'card' ||
              musicStyleRaw === 'vinyl' ||
              musicStyleRaw === 'lyrics' ||
              musicStyleRaw === 'minimal'
                ? musicStyleRaw
                : undefined;
            const textFontRaw = String(data.textFont ?? '');
            const textFont: StoryTextFont | undefined =
              textFontRaw === 'modern' ||
              textFontRaw === 'classic' ||
              textFontRaw === 'script' ||
              textFontRaw === 'mono' ||
              textFontRaw === 'poster'
                ? textFontRaw
                : undefined;
            const textEffectRaw = String(data.textEffect ?? '');
            const textEffect: StoryTextEffect | undefined =
              textEffectRaw === 'none' ||
              textEffectRaw === 'glow' ||
              textEffectRaw === 'box' ||
              textEffectRaw === 'translucent' ||
              textEffectRaw === 'outline'
                ? textEffectRaw
                : undefined;
            const textColorRaw = String(data.textColor ?? '');
            const textColor = /^#[0-9A-Fa-f]{6}$/.test(textColorRaw)
              ? textColorRaw
              : undefined;

            return {
              id: d.id,
              authorUid: String(data.authorUid ?? ''),
              authorName: String(data.authorName ?? 'Membre'),
              authorPhotoUrl: String(data.authorPhotoUrl ?? ''),
              isOfficialManager: data.isOfficialManager === true,
              storyType,
              caption: String(data.caption ?? ''),
              bgStyle,
              mediaUrl: String(data.mediaUrl ?? ''),
              mediaDurationSec: Number(data.mediaDurationSec ?? 0),
              musicLabel: String(data.musicLabel ?? ''),
              youtubeVideoId: String(data.youtubeVideoId ?? ''),
              youtubeTitle: String(data.youtubeTitle ?? ''),
              youtubeStartSec: Math.max(
                0,
                Math.min(1800, Math.round(Number(data.youtubeStartSec ?? 0)))
              ),
              ...(musicStyle ? { musicStyle } : {}),
              ...(typeof data.musicPosX === 'number'
                ? { musicPosX: Math.max(0.05, Math.min(0.95, data.musicPosX)) }
                : {}),
              ...(typeof data.musicPosY === 'number'
                ? { musicPosY: Math.max(0.08, Math.min(0.92, data.musicPosY)) }
                : {}),
              ...(textFont ? { textFont } : {}),
              ...(textEffect ? { textEffect } : {}),
              ...(textColor ? { textColor } : {}),
              ...(typeof data.textScale === 'number'
                ? { textScale: Math.max(0.65, Math.min(1.85, data.textScale)) }
                : {}),
              ...(typeof data.textPosX === 'number'
                ? { textPosX: Math.max(0.05, Math.min(0.95, data.textPosX)) }
                : {}),
              ...(typeof data.textPosY === 'number'
                ? { textPosY: Math.max(0.08, Math.min(0.92, data.textPosY)) }
                : {}),
              roomId: String(data.roomId ?? ''),
              roomTitle: String(data.roomTitle ?? ''),
              expiresAtMs,
              createdAtMs,
            };
          })
          .filter((s) => Boolean(s.authorUid) && s.expiresAtMs > now);
        setFirestoreStories(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
    return unsubscribe;
  }, [authReady]);

  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    const path = 'storyViews';
    const q = query(collection(db, path), limit(250));
    getDocs(q)
      .then((snap) => {
        if (cancelled) return;
        const list: StoryView[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const createdTs = data.createdAt as Timestamp | undefined;
          return {
            id: d.id,
            storyId: String(data.storyId ?? ''),
            storyAuthorUid: String(data.storyAuthorUid ?? ''),
            viewerUid: String(data.viewerUid ?? ''),
            viewerName: String(data.viewerName ?? 'Membre'),
            viewerPhotoUrl: String(data.viewerPhotoUrl ?? ''),
            createdAtMs: createdTs ? createdTs.toMillis() : Date.now(),
          };
        });
        setFirestoreStoryViews(list);
      })
      .catch((error) => {
        console.error('Erreur chargement vues stories:', error);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady]);

  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    const path = 'storyLikes';
    const q = query(collection(db, path), limit(300));
    getDocs(q)
      .then((snap) => {
        if (cancelled) return;
        const list: StoryLike[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const createdTs = data.createdAt as Timestamp | undefined;
          return {
            id: d.id,
            storyId: String(data.storyId ?? ''),
            storyAuthorUid: String(data.storyAuthorUid ?? ''),
            userUid: String(data.userUid ?? ''),
            createdAtMs: createdTs ? createdTs.toMillis() : Date.now(),
          };
        });
        setFirestoreStoryLikes(list);
      })
      .catch((error) => {
        console.error('Erreur chargement likes stories:', error);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady]);

  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    const path = 'storyShares';
    const q = query(collection(db, path), limit(300));
    getDocs(q)
      .then((snap) => {
        if (cancelled) return;
        const list: StoryShare[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const createdTs = data.createdAt as Timestamp | undefined;
          return {
            id: d.id,
            storyId: String(data.storyId ?? ''),
            storyAuthorUid: String(data.storyAuthorUid ?? ''),
            sharerUid: String(data.sharerUid ?? ''),
            createdAtMs: createdTs ? createdTs.toMillis() : Date.now(),
          };
        });
        setFirestoreStoryShares(list);
      })
      .catch((error) => {
        console.error('Erreur chargement partages stories:', error);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady]);

  // Live listener for renter inquiries ONLY when authenticated as verified Admin
  useEffect(() => {
    if (!authReady || !isAdmin) {
      setInquiries([]);
      setInquiriesLoading(false);
      return;
    }

    setInquiriesLoading(true);
    const path = 'rentalInquiries';
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(50)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: RentalInquiry[] = snapshot.docs.map((d) => {
          const data = d.data();
          const createdTs = data.createdAt as Timestamp | undefined;
          return {
            id: d.id,
            renterName: String(data.renterName ?? ''),
            renterPhone: String(data.renterPhone ?? ''),
            roomId: String(data.roomId ?? 'general'),
            roomTitle: String(data.roomTitle ?? ''),
            rentalDuration: (data.rentalDuration as RentalDuration) || 'mensuel',
            moveInNote: String(data.moveInNote ?? ''),
            status: (data.status as InquiryStatus) || 'nouveau',
            authorUid: String(data.authorUid ?? ''),
            createdAtMs: createdTs ? createdTs.toMillis() : Date.now(),
          };
        });
        setInquiries(list);
        setInquiriesLoading(false);
      },
      (error) => {
        setInquiriesLoading(false);
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return unsubscribe;
  }, [authReady, isAdmin]);

  const firestoreRoomsWithContacts: Room[] = useMemo(() => {
    return firestoreRooms.map((room) => {
      const priv = privateContacts[room.id];
      if (!priv) return room;
      return {
        ...room,
        contactName: priv.contactName || room.contactName,
        contactPhone: priv.contactPhone || room.contactPhone,
      };
    });
  }, [firestoreRooms, privateContacts]);

  const rooms: Room[] =
    firestoreRoomsWithContacts.length > 0 ? firestoreRoomsWithContacts : DEFAULT_ROOMS;

  const myRooms: Room[] = useMemo(() => {
    if (!user) return [];
    return firestoreRoomsWithContacts.filter((r) => r.ownerUid === user.uid);
  }, [firestoreRoomsWithContacts, user]);

  const activeInspectedRoom = useMemo(() => {
    if (!inspectedRoom) return null;
    return rooms.find((r) => r.id === inspectedRoom.id) ?? inspectedRoom;
  }, [inspectedRoom, rooms]);

  const roomProximityMap = useMemo(() => {
    const map: Record<string, RoomProximityMeta> = {};
    rooms.forEach((r) => {
      map[r.id] = evaluateRoomProximity(r, userCoords, userProfile?.neighborhood);
    });
    return map;
  }, [rooms, userCoords, userProfile?.neighborhood]);

  const handleLocateUser = () => {
    setLocationNotice(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationNotice(
        userProfile?.neighborhood
          ? `GPS indisponible. Suggestions basées sur ${userProfile.neighborhood}.`
          : 'GPS indisponible sur cet appareil.'
      );
      return;
    }
    setLocatingUser(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setPriceSort('nearby');
        setLocationNotice('Position activée : chambres disponibles les plus proches en premier.');
        setLocatingUser(false);
      },
      () => {
        setLocationNotice(
          userProfile?.neighborhood
            ? `Position refusée. Suggestions basées sur votre quartier (${userProfile.neighborhood}).`
            : 'Position refusée. Vous pouvez rechercher par quartier.'
        );
        setLocatingUser(false);
      },
      { enableHighAccuracy: false, timeout: 10000 }
    );
  };

  const fetchAllCollectionDocs = async (collectionName: string, pageSize = 250) => {
    const allDocs: QueryDocumentSnapshot<DocumentData>[] = [];
    let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
    for (let page = 0; page < 12; page++) {
      const q: Query<DocumentData> = cursor
        ? query(collection(db, collectionName), orderBy(documentId()), startAfter(cursor), limit(pageSize))
        : query(collection(db, collectionName), orderBy(documentId()), limit(pageSize));
      const snap: QuerySnapshot<DocumentData> = await getDocs(q);
      if (snap.empty) break;
      allDocs.push(...snap.docs);
      if (snap.docs.length < pageSize) break;
      cursor = snap.docs[snap.docs.length - 1];
    }
    return allDocs;
  };

  const sanitizePublicPhotoUrl = (rawUrl: string): string => {
    const clean = rawUrl.trim();
    if (!clean || clean.length > 195000) return '';
    if (
      clean.startsWith('/src/assets/') ||
      clean.startsWith('https://') ||
      /^data:image\/(jpeg|png|webp);base64,/.test(clean)
    ) {
      return clean;
    }
    return '';
  };

  const loadFullUserDirectory = async (force = false) => {
    setDirectoryLoading(true);
    try {
      if (force || !publicDirectoryLoaded) {
        try {
          const docs = await fetchAllCollectionDocs('publicProfiles');
          const list = docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              uid: String(data.uid ?? d.id),
              displayName: String(data.displayName ?? 'Membre').trim(),
              neighborhood: String(data.neighborhood ?? '').trim(),
              region: String(data.region ?? 'Kolda').trim(),
              role: (data.role === 'bailleur' ? 'bailleur' : 'locataire') as 'locataire' | 'bailleur',
              photoUrl: String(data.photoUrl ?? '').trim(),
              isOfficialManager: Boolean(data.isOfficialManager),
            };
          });
          setPublicDirectoryProfiles(list);
          setPublicDirectoryLoaded(true);
        } catch {
          // Keep live snapshot fallback
        }
      }

      if (isAdmin && user && (force || !adminDirectoryFetchedRef.current)) {
        adminDirectoryFetchedRef.current = true;
        try {
          const docs = await fetchAllCollectionDocs('users');
          const list = docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            const first = String(data.firstName ?? '').trim();
            const last = String(data.lastName ?? '').trim();
            const fullName = `${first} ${last}`.trim() || 'Membre';
            return {
              uid: String(data.uid ?? d.id),
              name: fullName,
              email: String(data.email ?? '').trim(),
              neighborhood: String(data.neighborhood ?? '').trim(),
              region: String(data.region ?? '').trim(),
              role: (data.role === 'bailleur' ? 'bailleur' : 'locataire') as 'locataire' | 'bailleur',
              photoUrl: String(data.photoUrl ?? '').trim(),
            };
          });
          setAdminDirectoryUsers(list);
        } catch {
          adminDirectoryFetchedRef.current = false;
        }
      }
    } finally {
      setDirectoryLoading(false);
    }
  };

  // One-time bounded fetch of publicProfiles on startup (avoids permanent real-time push traffic)
  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    setDirectoryLoading(true);
    const q = query(collection(db, 'publicProfiles'), limit(200));
    getDocs(q)
      .then((snap) => {
        if (cancelled) return;
        const list = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            uid: String(data.uid ?? d.id),
            displayName: String(data.displayName ?? 'Membre').trim(),
            neighborhood: String(data.neighborhood ?? '').trim(),
            region: String(data.region ?? 'Kolda').trim(),
            role: (data.role === 'bailleur' ? 'bailleur' : 'locataire') as 'locataire' | 'bailleur',
            photoUrl: String(data.photoUrl ?? '').trim(),
            isOfficialManager: Boolean(data.isOfficialManager),
          };
        });
        setPublicDirectoryProfiles(list);
        setPublicDirectoryLoaded(true);
        setDirectoryLoading(false);
      })
      .catch(() => {
        if (!cancelled) setDirectoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady]);

  // Load full member directory (including admin /users backfill pool) only when user searches members
  useEffect(() => {
    const wantsUsers =
      (activeView === 'search' && searchMode === 'users') ||
      heroSearchFocused ||
      userSearchQuery.trim().length > 0;
    if (!wantsUsers) return;
    void loadFullUserDirectory(false);
  }, [activeView, searchMode, heroSearchFocused, userSearchQuery, isAdmin, user?.uid]);

  // Close Home quick-search dropdown & mobile filter popover cleanly when tapping outside
  useEffect(() => {
    if (!heroSearchFocused && !showMobileSearchMenu) return;
    const handlePointerDown = (event: PointerEvent) => {
      const targetNode = event.target as Node | null;
      if (
        heroSearchContainerRef.current &&
        targetNode &&
        !heroSearchContainerRef.current.contains(targetNode)
      ) {
        setHeroSearchFocused(false);
        setShowMobileSearchMenu(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [heroSearchFocused, showMobileSearchMenu]);

  // Automatic sync of the signed-in member's own zero-PII public directory card
  useEffect(() => {
    if (!authReady || !user) return;
    const isManagerAccount = Boolean(
      isAdmin || (user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL)
    );
    const sig = `${user.uid}:${userProfile?.updatedAtMs ?? 0}:${userProfile?.firstName ?? ''}:${userProfile?.lastName ?? ''}:${userProfile?.neighborhood ?? ''}:${userProfile?.role ?? ''}:${isManagerAccount}`;
    if (publicProfileSyncSignatureRef.current === sig) return;
    if (!userProfile && !isManagerAccount) return;
    publicProfileSyncSignatureRef.current = sig;

    const rawName = userProfile
      ? `${userProfile.firstName || ''} ${userProfile.lastName || ''}`.trim()
      : user.displayName || (isManagerAccount ? 'Le Labyrinthe Kolda' : '');
    const displayName = clampToMaxDigits(
      rawName || (isManagerAccount ? 'Le Labyrinthe Kolda' : 'Membre Kolda'),
      MAX_ALLOWED_DIGITS
    )
      .trim()
      .slice(0, 80);
    const neighborhood = clampToMaxDigits(
      (userProfile?.neighborhood || (isManagerAccount ? 'Kolda' : '')).trim(),
      MAX_ALLOWED_DIGITS
    )
      .trim()
      .slice(0, 80);
    const region = (userProfile?.region || 'Kolda').trim().slice(0, 60);
    const role: UserRole = isManagerAccount
      ? 'bailleur'
      : userProfile?.role === 'bailleur'
        ? 'bailleur'
        : 'locataire';
    const photoUrl = sanitizePublicPhotoUrl(userProfile?.photoUrl || user.photoURL || '');

    if (!displayName) return;
    const cachedPublic = publicDirectoryProfiles.find((p) => p.uid === user.uid);
    if (
      cachedPublic &&
      cachedPublic.displayName === displayName &&
      cachedPublic.neighborhood === neighborhood &&
      cachedPublic.region === region &&
      cachedPublic.role === role &&
      cachedPublic.photoUrl === photoUrl &&
      Boolean(cachedPublic.isOfficialManager) === isManagerAccount
    ) {
      return;
    }
    const pubRef = doc(db, 'publicProfiles', user.uid);
    getDoc(pubRef)
      .then((snap) => {
        if (snap.exists()) {
          const cur = snap.data() as Record<string, unknown>;
          if (
            String(cur.displayName ?? '') === displayName &&
            String(cur.neighborhood ?? '') === neighborhood &&
            String(cur.region ?? '') === region &&
            String(cur.role ?? '') === role &&
            String(cur.photoUrl ?? '') === photoUrl &&
            Boolean(cur.isOfficialManager) === isManagerAccount
          ) {
            return;
          }
        }
        const docPayload: Record<string, unknown> = {
          uid: user.uid,
          displayName,
          neighborhood,
          region,
          role,
          photoUrl,
          updatedAt: serverTimestamp(),
        };
        if (isManagerAccount) {
          docPayload.isOfficialManager = true;
        }
        return setDoc(pubRef, docPayload).then(() => {
          setPublicDirectoryProfiles((prev) => {
            const nextEntry = {
              uid: user.uid,
              displayName,
              neighborhood,
              region,
              role,
              photoUrl,
              isOfficialManager: isManagerAccount,
            };
            const idx = prev.findIndex((p) => p.uid === user.uid);
            if (idx >= 0) {
              const copy = [...prev];
              copy[idx] = nextEntry;
              return copy;
            }
            return [nextEntry, ...prev];
          });
        });
      })
      .catch(() => {
        publicProfileSyncSignatureRef.current = null;
      });
  }, [authReady, user, userProfile, isAdmin]);

  const missingPublicDirectoryCount = useMemo(() => {
    if (!isAdmin || adminDirectoryUsers.length === 0) return 0;
    const pubMap = new Map(publicDirectoryProfiles.map((p) => [p.uid, p]));
    return adminDirectoryUsers.filter((u) => {
      if (!u.uid) return false;
      const pub = pubMap.get(u.uid);
      if (!pub) return true;
      if (u.email?.toLowerCase() === ADMIN_EMAIL && !pub.isOfficialManager) return true;
      return false;
    }).length;
  }, [isAdmin, adminDirectoryUsers, publicDirectoryProfiles]);

  const handleSyncMissingPublicProfiles = async (silent = false) => {
    if (!isAdmin || syncingPublicDirectory) return;
    const pubMap = new Map(publicDirectoryProfiles.map((p) => [p.uid, p]));

    // Combine /users + any older /conversations members so every account is searchable
    const sourceCandidates = new Map<
      string,
      {
        uid: string;
        name: string;
        email: string;
        neighborhood: string;
        region: string;
        role: UserRole;
        photoUrl: string;
      }
    >();
    for (const u of adminDirectoryUsers) {
      if (!u.uid) continue;
      sourceCandidates.set(u.uid, {
        uid: u.uid,
        name: u.name,
        email: u.email || '',
        neighborhood: u.neighborhood,
        region: u.region,
        role: u.role,
        photoUrl: u.photoUrl,
      });
    }
    for (const conv of conversations) {
      if (!conv.userUid || sourceCandidates.has(conv.userUid)) continue;
      sourceCandidates.set(conv.userUid, {
        uid: conv.userUid,
        name: conv.userName || 'Membre Kolda',
        email: '',
        neighborhood: conv.userNeighborhood || '',
        region: 'Kolda',
        role: 'locataire',
        photoUrl: '',
      });
    }

    const toSync = Array.from(sourceCandidates.values()).filter((u) => {
      const pub = pubMap.get(u.uid);
      if (!pub) return true;
      if (u.email.toLowerCase() === ADMIN_EMAIL && !pub.isOfficialManager) return true;
      return false;
    });
    if (toSync.length === 0) return;

    setSyncingPublicDirectory(true);
    try {
      const synced: typeof publicDirectoryProfiles = [];
      for (let i = 0; i < toSync.length; i += 200) {
        const chunk = toSync.slice(i, i + 200);
        const batch = writeBatch(db);
        for (const u of chunk) {
          const isManagerAcc = u.email.toLowerCase() === ADMIN_EMAIL;
          const displayName = clampToMaxDigits(
            (u.name || (isManagerAcc ? 'Le Labyrinthe Kolda' : 'Membre Kolda')).trim(),
            MAX_ALLOWED_DIGITS
          )
            .trim()
            .slice(0, 80);
          const neighborhood = clampToMaxDigits(
            (u.neighborhood || '').trim(),
            MAX_ALLOWED_DIGITS
          )
            .trim()
            .slice(0, 80);
          const region = (u.region || 'Kolda').trim().slice(0, 60);
          const role: UserRole = isManagerAcc
            ? 'bailleur'
            : u.role === 'bailleur'
              ? 'bailleur'
              : 'locataire';
          const photoUrl = sanitizePublicPhotoUrl(u.photoUrl || '');
          if (!displayName) continue;
          const payload: Record<string, unknown> = {
            uid: u.uid,
            displayName,
            neighborhood,
            region,
            role,
            photoUrl,
            updatedAt: serverTimestamp(),
          };
          if (isManagerAcc) {
            payload.isOfficialManager = true;
          }
          batch.set(doc(db, 'publicProfiles', u.uid), payload);
          synced.push({
            uid: u.uid,
            displayName,
            neighborhood,
            region,
            role,
            photoUrl,
            isOfficialManager: isManagerAcc,
          });
        }
        await batch.commit();
      }
      if (synced.length > 0) {
        setPublicDirectoryProfiles((prev) => {
          const map = new Map(prev.map((p) => [p.uid, p]));
          for (const item of synced) map.set(item.uid, item);
          return Array.from(map.values());
        });
        if (!silent) {
          showBriefToast(
            'Annuaire synchronisé',
            `${synced.length} utilisateur(s) rendu(s) visible(s) dans la recherche.`,
            2000
          );
        }
      }
    } catch {
      if (!silent) {
        showBriefToast('Erreur', 'Impossible de synchroniser l’annuaire.', 2000);
      }
    } finally {
      setSyncingPublicDirectory(false);
    }
  };

  // Automatic background backfill whenever the manager opens the app
  useEffect(() => {
    if (!isAdmin || !authReady || !user || !publicDirectoryLoaded) return;
    if (missingPublicDirectoryCount <= 0) return;
    const sig = `${user.uid}:${missingPublicDirectoryCount}`;
    if (autoBackfillSignatureRef.current === sig) return;
    autoBackfillSignatureRef.current = sig;
    void handleSyncMissingPublicProfiles(true);
  }, [isAdmin, authReady, user, publicDirectoryLoaded, missingPublicDirectoryCount]);

  // Always-resolved Official Manager entry (medzaa98@gmail.com) pinned at top of User Search
  const pinnedManagerUser = useMemo<SearchableUserEntry>(() => {
    const publicManager = publicDirectoryProfiles.find((p) => p.isOfficialManager);
    const adminDirManager = adminDirectoryUsers.find(
      (u) => u.email?.toLowerCase() === ADMIN_EMAIL
    );
    const currentIsManager = Boolean(
      isAdmin && user && (user.email?.toLowerCase() === ADMIN_EMAIL || userProfile?.email?.toLowerCase() === ADMIN_EMAIL)
    );
    const managerUid =
      publicManager?.uid ||
      adminDirManager?.uid ||
      (currentIsManager && user ? user.uid : '') ||
      '__official_manager__';

    const managerRooms = rooms.filter((r) =>
      managerUid !== '__official_manager__'
        ? r.ownerUid === managerUid || !r.ownerUid || r.ownerName?.trim() === 'Le Labyrinthe Kolda'
        : !r.ownerUid || r.ownerName?.trim() === 'Le Labyrinthe Kolda'
    );
    const managerNeighborhoods = Array.from(
      new Set(
        [
          publicManager?.neighborhood,
          adminDirManager?.neighborhood,
          currentIsManager ? userProfile?.neighborhood : '',
          ...managerRooms.map((r) => (r.neighborhood || '').split(',')[0].trim()),
        ]
          .map((s) => (s || '').trim())
          .filter(Boolean)
      )
    );
    const rawName =
      publicManager?.displayName ||
      adminDirManager?.name ||
      (currentIsManager && userProfile
        ? `${userProfile.firstName || ''} ${userProfile.lastName || ''}`.trim()
        : '') ||
      (currentIsManager && user?.displayName ? user.displayName.trim() : '') ||
      'Le Labyrinthe Kolda';
    const resolvedPhoto =
      publicManager?.photoUrl ||
      adminDirManager?.photoUrl ||
      (currentIsManager ? userProfile?.photoUrl || user?.photoURL || '' : '') ||
      '/logo-labyrinthe-kolda.png';

    return {
      key: `manager:${managerUid}`,
      uid: managerUid,
      name: rawName,
      neighborhoods: managerNeighborhoods.length > 0 ? managerNeighborhoods : ['Kolda'],
      region: publicManager?.region || adminDirManager?.region || 'Kolda',
      role: 'bailleur',
      roleLabel: `Gestionnaire officiel · ${ADMIN_EMAIL}`,
      photoUrl: resolvedPhoto,
      totalRooms: managerRooms.length,
      availableRooms: managerRooms.filter((r) => r.available).length,
      hasVerified: true,
      isOfficialBrand: true,
      isOfficialManager: true,
      searchAliases: [
        ADMIN_EMAIL,
        'medzaa98',
        'gestionnaire',
        'administrateur',
        'admin',
        'le labyrinthe kolda',
        'labyrinthe',
        'kolda',
      ],
    };
  }, [publicDirectoryProfiles, adminDirectoryUsers, isAdmin, user, userProfile, rooms]);

  // All registered/known users across the entire database (excluding self & separately pinned manager)
  const searchableOtherUsers = useMemo(() => {
    const map = new Map<string, SearchableUserEntry>();
    const currentUid = user?.uid ?? '';
    const managerUid = pinnedManagerUser.uid;

    for (const r of rooms) {
      const uid = (r.ownerUid || '').trim();
      if (!uid || uid === currentUid || uid === managerUid) continue;
      const rawName = (r.ownerName || '').trim();
      const name = rawName || 'Publieur Kolda';
      const key = `uid:${uid}`;
      const area = (r.neighborhood || '').split(',')[0].trim();

      const existing = map.get(key);
      if (existing) {
        existing.totalRooms += 1;
        if (r.available) existing.availableRooms += 1;
        if (r.verifiedOnSite) existing.hasVerified = true;
        if (area && !existing.neighborhoods.includes(area)) {
          existing.neighborhoods.push(area);
        }
        if (existing.name === 'Publieur Kolda' && rawName) {
          existing.name = rawName;
        }
      } else {
        map.set(key, {
          key,
          uid,
          name,
          neighborhoods: area ? [area] : [],
          region: 'Kolda',
          role: 'bailleur',
          roleLabel: 'Bailleur',
          photoUrl: '',
          totalRooms: 1,
          availableRooms: r.available ? 1 : 0,
          hasVerified: Boolean(r.verifiedOnSite),
          isOfficialBrand: false,
        });
      }
    }

    for (const p of publicDirectoryProfiles) {
      if (!p.uid || p.uid === currentUid || p.uid === managerUid || p.isOfficialManager) continue;
      const key = `uid:${p.uid}`;
      const area = p.neighborhood.split(',')[0].trim();
      const roleLabel = p.role === 'bailleur' ? 'Bailleur' : 'Locataire';
      const existing = map.get(key);
      if (existing) {
        if (p.photoUrl) existing.photoUrl = p.photoUrl;
        if (p.region) existing.region = p.region;
        existing.role = p.role;
        existing.roleLabel = roleLabel;
        if (area && !existing.neighborhoods.includes(area)) {
          existing.neighborhoods.push(area);
        }
        if (p.displayName && (!existing.name || existing.name === 'Membre' || existing.name === 'Publieur Kolda')) {
          existing.name = p.displayName;
        }
      } else {
        map.set(key, {
          key,
          uid: p.uid,
          name: p.displayName || 'Membre',
          neighborhoods: area ? [area] : [],
          region: p.region || 'Kolda',
          role: p.role,
          roleLabel,
          photoUrl: p.photoUrl,
          totalRooms: 0,
          availableRooms: 0,
          hasVerified: false,
          isOfficialBrand: false,
        });
      }
    }

    if (isAdmin) {
      for (const conv of conversations) {
        const uid = (conv.userUid || '').trim();
        if (!uid || uid === currentUid || uid === managerUid) continue;
        const key = `uid:${uid}`;
        const area = (conv.userNeighborhood || '').split(',')[0].trim();
        const existing = map.get(key);
        if (existing) {
          if (area && !existing.neighborhoods.includes(area)) {
            existing.neighborhoods.push(area);
          }
          if ((!existing.name || existing.name === 'Membre') && conv.userName) {
            existing.name = conv.userName.trim();
          }
        } else {
          map.set(key, {
            key,
            uid,
            name: (conv.userName || 'Membre').trim(),
            neighborhoods: area ? [area] : [],
            region: 'Kolda',
            role: 'other',
            roleLabel: 'Membre',
            photoUrl: '',
            totalRooms: 0,
            availableRooms: 0,
            hasVerified: false,
            isOfficialBrand: false,
          });
        }
      }

      for (const u of adminDirectoryUsers) {
        if (!u.uid || u.uid === currentUid || u.uid === managerUid) continue;
        if (u.email?.toLowerCase() === ADMIN_EMAIL) continue;
        const key = `uid:${u.uid}`;
        const area = u.neighborhood.split(',')[0].trim();
        const roleLabel = u.role === 'bailleur' ? 'Bailleur' : 'Locataire';
        const existing = map.get(key);
        if (existing) {
          if (u.photoUrl) existing.photoUrl = u.photoUrl;
          if (u.region) existing.region = u.region;
          existing.role = u.role;
          existing.roleLabel = roleLabel;
          if (area && !existing.neighborhoods.includes(area)) {
            existing.neighborhoods.push(area);
          }
          if (u.name && (!existing.name || existing.name === 'Membre' || existing.name === 'Publieur Kolda')) {
            existing.name = u.name;
          }
        } else {
          map.set(key, {
            key,
            uid: u.uid,
            name: u.name,
            neighborhoods: area ? [area] : [],
            region: u.region || 'Kolda',
            role: u.role,
            roleLabel,
            photoUrl: u.photoUrl,
            totalRooms: 0,
            availableRooms: 0,
            hasVerified: false,
            isOfficialBrand: false,
          });
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }, [rooms, publicDirectoryProfiles, isAdmin, conversations, adminDirectoryUsers, user?.uid, pinnedManagerUser.uid]);

  const userDirectoryNeighborhoods = useMemo(() => {
    const set = new Set<string>();
    for (const u of searchableOtherUsers) {
      for (const n of u.neighborhoods) {
        if (n.trim()) set.add(n.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [searchableOtherUsers]);

  const filteredDirectoryUsersPool = useMemo(() => {
    return searchableOtherUsers.filter((u) => {
      if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
      if (userNeighborhoodFilter !== 'all') {
        const targetNorm = normalizeSearchText(userNeighborhoodFilter);
        const matchesArea = u.neighborhoods.some((n) =>
          normalizeSearchText(n).includes(targetNorm)
        );
        if (!matchesArea) return false;
      }
      return true;
    });
  }, [searchableOtherUsers, userRoleFilter, userNeighborhoodFilter]);

  const userSearchResults = useMemo(() => {
    const trimmed = userSearchQuery.trim();
    if (!trimmed) {
      return {
        exactMatches: filteredDirectoryUsersPool.map((entry) => ({
          entry,
          matchType: 'exact' as const,
          score: 100,
        })),
        fuzzyMatches: [] as Array<{
          entry: SearchableUserEntry;
          matchType: 'exact' | 'suggestion';
          score: number;
        }>,
        spellingSuggestions: [] as string[],
      };
    }
    return rankUsersByQuery(trimmed, filteredDirectoryUsersPool);
  }, [userSearchQuery, filteredDirectoryUsersPool]);

  const availableRoomNeighborhoods = useMemo(() => {
    const map = new Map<string, string>();
    for (const q of KOLDA_QUARTIERS) {
      if (q === 'Autre quartier') continue;
      const base = q.split(',')[0].trim();
      const norm = normalizeSearchText(base);
      if (norm && !map.has(norm)) map.set(norm, base);
    }
    for (const r of rooms) {
      const base = (r.neighborhood || '').split(',')[0].trim();
      const norm = normalizeSearchText(base);
      if (norm && !map.has(norm)) map.set(norm, base);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [rooms]);

  const availableAmenitiesList = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rooms) {
      for (const am of r.amenities || []) {
        const clean = am.trim();
        if (!clean) continue;
        counts.set(clean, (counts.get(clean) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'))
      .slice(0, 14)
      .map(([name]) => name);
  }, [rooms]);

  const activeExtraRoomFilterCount = useMemo(() => {
    let count = 0;
    if (onlyAvailable) count += 1;
    if (roomOnlyVerified) count += 1;
    if (roomDailyOnly) count += 1;
    if (roomVideoOnly) count += 1;
    if (roomMinCapacity > 0) count += 1;
    if (roomMinSurface > 0) count += 1;
    count += roomSelectedAmenities.length;
    return count;
  }, [
    onlyAvailable,
    roomOnlyVerified,
    roomDailyOnly,
    roomVideoOnly,
    roomMinCapacity,
    roomMinSurface,
    roomSelectedAmenities,
  ]);

  const hasAnyRoomFilterActive = useMemo(() => {
    return (
      categoryFilter !== 'all' ||
      searchRoomQuery.trim().length > 0 ||
      roomNeighborhoodFilter !== 'all' ||
      roomMinPrice.trim().length > 0 ||
      roomMaxPrice.trim().length > 0 ||
      activeExtraRoomFilterCount > 0
    );
  }, [
    categoryFilter,
    searchRoomQuery,
    roomNeighborhoodFilter,
    roomMinPrice,
    roomMaxPrice,
    activeExtraRoomFilterCount,
  ]);

  const handleResetAllRoomFilters = () => {
    setCategoryFilter('all');
    setSearchRoomQuery('');
    setRoomNeighborhoodFilter('all');
    setRoomMinPrice('');
    setRoomMaxPrice('');
    setRoomMinCapacity(0);
    setRoomMinSurface(0);
    setRoomOnlyVerified(false);
    setRoomDailyOnly(false);
    setRoomVideoOnly(false);
    setRoomSelectedAmenities([]);
    setOnlyAvailable(false);
    setPriceSort('recent');
  };

  const roomSearchRanking = useMemo(() => {
    const trimmed = searchRoomQuery.trim();
    if (!trimmed) {
      return {
        exactIds: new Set<string>(),
        fuzzyMatches: [] as Array<{ item: Room & { categoryLabel: string }; score: number }>,
        spellingSuggestions: [] as string[],
      };
    }
    const items = rooms.map((r) => ({
      ...r,
      categoryLabel: ROOM_CATEGORY_LABELS[r.category] || '',
    }));
    return rankRoomsByQuery(
      trimmed,
      items,
      ROOM_CATEGORY_LABELS,
      availableRoomNeighborhoods
    );
  }, [rooms, searchRoomQuery, availableRoomNeighborhoods]);

  const sortRoomsList = useCallback(
    (list: Room[]) => {
      if (priceSort === 'nearby') {
        return [...list].sort((a, b) => {
          if (a.available !== b.available) return a.available ? -1 : 1;
          const scoreA = roomProximityMap[a.id]?.score ?? 0;
          const scoreB = roomProximityMap[b.id]?.score ?? 0;
          if (scoreB !== scoreA) return scoreB - scoreA;
          return (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0);
        });
      }
      if (priceSort === 'price_asc') {
        return [...list].sort((a, b) => a.priceMonthFcfa - b.priceMonthFcfa);
      }
      if (priceSort === 'price_desc') {
        return [...list].sort((a, b) => b.priceMonthFcfa - a.priceMonthFcfa);
      }
      return [...list].sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
    },
    [priceSort, roomProximityMap]
  );

  const filteredRooms = useMemo(() => {
    const q = searchRoomQuery.trim();
    const minP = roomMinPrice.trim() ? Number(roomMinPrice.trim()) : 0;
    const maxP = roomMaxPrice.trim() ? Number(roomMaxPrice.trim()) : 0;
    const areaFilterNorm =
      roomNeighborhoodFilter !== 'all' ? normalizeSearchText(roomNeighborhoodFilter) : '';

    const list = rooms.filter((r) => {
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
      if (onlyAvailable && !r.available) return false;
      if (roomOnlyVerified && !r.verifiedOnSite) return false;
      if (roomDailyOnly && !(r.priceNightFcfa > 0)) return false;
      if (roomVideoOnly && !(r.videoUrl && r.videoUrl.trim().length > 0)) return false;
      if (roomMinCapacity > 0 && r.capacity < roomMinCapacity) return false;
      if (roomMinSurface > 0 && r.surfaceM2 < roomMinSurface) return false;
      if (Number.isFinite(minP) && minP > 0 && r.priceMonthFcfa < minP) return false;
      if (Number.isFinite(maxP) && maxP > 0 && r.priceMonthFcfa > maxP) return false;

      if (areaFilterNorm) {
        const roomAreaNorm = normalizeSearchText(`${r.neighborhood} ${r.locationDetails}`);
        if (!roomAreaNorm.includes(areaFilterNorm)) return false;
      }

      if (roomSelectedAmenities.length > 0) {
        const roomAmNorm = (r.amenities || []).map((a) => normalizeSearchText(a));
        const hasAll = roomSelectedAmenities.every((reqAm) => {
          const reqNorm = normalizeSearchText(reqAm);
          return roomAmNorm.some((a) => a.includes(reqNorm));
        });
        if (!hasAll) return false;
      }

      if (q && !roomSearchRanking.exactIds.has(r.id)) {
        return false;
      }

      return true;
    });

    return sortRoomsList(list);
  }, [
    rooms,
    categoryFilter,
    onlyAvailable,
    roomOnlyVerified,
    roomDailyOnly,
    roomVideoOnly,
    roomMinCapacity,
    roomMinSurface,
    roomMinPrice,
    roomMaxPrice,
    roomNeighborhoodFilter,
    roomSelectedAmenities,
    searchRoomQuery,
    roomSearchRanking.exactIds,
    sortRoomsList,
  ]);

  const fuzzySuggestionRooms = useMemo(() => {
    if (!searchRoomQuery.trim() || filteredRooms.length > 0) return [];
    const byId = new Map(rooms.map((r) => [r.id, r]));
    return roomSearchRanking.fuzzyMatches
      .map((m) => byId.get(m.item.id))
      .filter((r): r is Room => Boolean(r))
      .slice(0, 6);
  }, [searchRoomQuery, filteredRooms.length, rooms, roomSearchRanking.fuzzyMatches]);

  const availableCount = useMemo(
    () => rooms.filter((r) => r.available).length,
    [rooms]
  );

  const minPriceFcfa = useMemo(() => {
    if (rooms.length === 0) return 30000;
    return Math.min(...rooms.map((r) => r.priceMonthFcfa));
  }, [rooms]);

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const chatUnreadCount = useMemo(() => {
    if (isAdmin) {
      return conversations.reduce((sum, c) => sum + c.unreadForAdmin, 0);
    }
    return userConversation?.unreadForUser ?? 0;
  }, [isAdmin, conversations, userConversation]);

  const availableRooms: Room[] = useMemo(() => {
    return rooms
      .filter((r) => r.available)
      .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
  }, [rooms]);

  const unseenPublicationsCount = useMemo(() => {
    if (!user) return 0;
    return availableRooms.filter(
      (r) =>
        r.ownerUid !== user.uid &&
        Boolean(r.createdAtMs && r.createdAtMs > lastSeenPubsAtMs)
    ).length;
  }, [availableRooms, user, lastSeenPubsAtMs]);

  const handleMarkPublicationsSeen = () => {
    const now = Date.now();
    setLastSeenPubsAtMs(now);
    try {
      window.localStorage.setItem(LAST_SEEN_PUBS_KEY, String(now));
    } catch {
      // Ignore storage quota errors
    }
  };

  const totalUnreadBadge =
    unreadNotificationsCount + chatUnreadCount + unseenPublicationsCount;

  useEffect(() => {
    setUserHabits(loadUserHabits(user?.uid));
  }, [user?.uid]);

  useEffect(() => {
    const trimmed = searchRoomQuery.trim();
    if (!user?.uid || trimmed.length < 3) return;
    const uid = user.uid;
    const timer = window.setTimeout(() => {
      setUserHabits((prev) => {
        const next = recordSearchQuery(prev, trimmed);
        if (next === prev) return prev;
        saveUserHabits(uid, next);
        return next;
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [searchRoomQuery, user?.uid]);

  useEffect(() => {
    const minP = roomMinPrice.trim() ? Number(roomMinPrice.trim()) : 0;
    const maxP = roomMaxPrice.trim() ? Number(roomMaxPrice.trim()) : 0;
    if (
      !user?.uid ||
      (categoryFilter === 'all' &&
        roomNeighborhoodFilter === 'all' &&
        !(Number.isFinite(minP) && minP > 0) &&
        !(Number.isFinite(maxP) && maxP > 0))
    ) {
      return;
    }
    const uid = user.uid;
    const timer = window.setTimeout(() => {
      setUserHabits((prev) => {
        const next = recordSearchFilters(prev, {
          category: categoryFilter,
          neighborhood: roomNeighborhoodFilter,
          minPrice: Number.isFinite(minP) ? minP : undefined,
          maxPrice: Number.isFinite(maxP) ? maxP : undefined,
        });
        if (next === prev) return prev;
        saveUserHabits(uid, next);
        return next;
      });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [categoryFilter, roomNeighborhoodFilter, roomMinPrice, roomMaxPrice, user?.uid]);

  const updateUserHabits = useCallback((updater: (prev: UserHabitsData) => UserHabitsData) => {
    const uid = userUidRef.current;
    if (!uid) return;
    setUserHabits((prev) => {
      const next = updater(prev);
      if (next !== prev) {
        saveUserHabits(uid, next);
      }
      return next;
    });
  }, []);

  const handleInspectRoom = (room: Room) => {
    setInspectedRoom(room);
    updateUserHabits((prev) => recordRoomView(prev, room));
  };

  const handleTrackContact = (room: Room) => {
    updateUserHabits((prev) => recordRoomContact(prev, room));
  };

  const handleRoomDwell = useCallback(
    (room: Room, durationMs: number, source: 'feed' | 'modal' = 'feed') => {
      updateUserHabits((prev) => recordRoomDwell(prev, room, durationMs, source));
    },
    [updateUserHabits]
  );

  const handleToggleLikeRoom = (room: Room) => {
    const uid = user?.uid || '';
    if (!uid) {
      showBriefToast(
        'Connexion requise',
        "Connectez-vous pour enregistrer votre J'aime sur cette publication.",
        1800
      );
      handleOpenEntryPage();
      return;
    }

    const wasLiked = likeDocsReady
      ? firestoreLikeDocs.some((d) => d.roomId === room.id && d.userUid === uid)
      : userHabits.likedRoomIds.includes(room.id);
    const nowLiked = !wasLiked;

    updateUserHabits((prev) => {
      const has = prev.likedRoomIds.includes(room.id);
      if (has === nowLiked) return prev;
      return toggleLikeRoom(prev, room).habits;
    });

    const likeId = `${room.id}_${uid}`;
    const roomOwnerUid = room.inFirestore ? room.ownerUid || '' : '';
    if (
      /^[a-zA-Z0-9_-]{1,128}$/.test(likeId) &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(room.id) &&
      roomOwnerUid.length <= 128
    ) {
      setFirestoreLikeDocs((prev) => {
        const filtered = prev.filter((d) => d.id !== likeId);
        return nowLiked
          ? [...filtered, { id: likeId, roomId: room.id, roomOwnerUid, userUid: uid }]
          : filtered;
      });

      const ref = doc(db, 'roomLikes', likeId);
      if (nowLiked) {
        void setDoc(ref, {
          roomId: room.id,
          roomOwnerUid,
          userUid: uid,
          createdAt: serverTimestamp(),
        }).catch(() => undefined);
      } else {
        void deleteDoc(ref).catch(() => undefined);
      }
    }

    showBriefToast(
      nowLiked ? "Mention J'aime ajoutée" : 'Mention retirée',
      nowLiked
        ? 'Comptabilisé en direct sur la publication et sur la page du publieur.'
        : 'Compteur mis à jour.',
      1200
    );
  };

  const persistSavedEntries = useCallback(
    (entries: Array<{ id: string; savedAtMs: number }>) => {
      try {
        localStorage.setItem('lk-saved-rooms-v2', JSON.stringify(entries));
        localStorage.setItem(
          'lk-saved-rooms',
          JSON.stringify(entries.map((entry) => entry.id))
        );
      } catch {
        // Ignore storage quota issues
      }
    },
    []
  );

  const handleToggleSaveRoom = useCallback(
    (room: Room) => {
      setSavedRoomEntries((prev) => {
        const exists = prev.some((entry) => entry.id === room.id);
        let next: Array<{ id: string; savedAtMs: number }>;
        if (exists) {
          next = prev.filter((entry) => entry.id !== room.id);
        } else {
          const maxExistingTs = prev.reduce((max, item) => Math.max(max, item.savedAtMs), 0);
          const nextSavedAtMs = Math.max(Date.now(), maxExistingTs + 1);
          next = [
            { id: room.id, savedAtMs: nextSavedAtMs },
            ...prev.filter((entry) => entry.id !== room.id),
          ];
        }
        persistSavedEntries(next);
        showBriefToast(
          exists ? 'Retirée des favoris' : 'Annonce enregistrée',
          exists
            ? `${room.title} a été retirée de vos annonces enregistrées.`
            : `${room.title} a été enregistrée en tête de vos annonces enregistrées.`,
          1400
        );
        return next;
      });
    },
    [persistSavedEntries]
  );

  const handleClearAllSavedRooms = useCallback(() => {
    setSavedRoomEntries([]);
    persistSavedEntries([]);
    showBriefToast(
      'Liste vidée',
      'Toutes vos annonces enregistrées ont été retirées.',
      1400
    );
  }, [persistSavedEntries]);

  const handleShareRoom = useCallback(
    (room: Room, channel: RoomShareChannel = 'whatsapp') => {
      const uid = user?.uid || '';
      if (!uid || !room.id || !/^[a-zA-Z0-9_-]{1,128}$/.test(room.id)) return;

      const now = Date.now();
      const prevAt = lastRoomShareAtRef.current[room.id] ?? 0;
      if (now - prevAt < 2000) return;
      lastRoomShareAtRef.current[room.id] = now;

      const roomOwnerUid = room.inFirestore ? room.ownerUid || '' : '';
      if (roomOwnerUid.length > 128) return;

      const tempId = `local_share_${room.id}_${now}`;
      setFirestoreShareDocs((prev) => [
        ...prev,
        { id: tempId, roomId: room.id, roomOwnerUid, sharerUid: uid },
      ]);

      void addDoc(collection(db, 'roomShares'), {
        roomId: room.id,
        roomOwnerUid,
        sharerUid: uid,
        channel,
        createdAt: serverTimestamp(),
      }).catch(() => {
        setFirestoreShareDocs((prev) => prev.filter((item) => item.id !== tempId));
      });
    },
    [user?.uid]
  );

  const handleToggleSmartSuggestions = () => {
    let nextEnabled = true;
    updateUserHabits((prev) => {
      nextEnabled = !prev.smartSuggestionsEnabled;
      return setSmartSuggestionsEnabled(prev, nextEnabled);
    });
    showBriefToast(
      nextEnabled ? 'Suggestions intelligentes activées' : 'Suggestions en pause',
      nextEnabled
        ? 'Recommandations actives selon votre comportement, secteur, activité et suivis.'
        : 'Vous pouvez les réactiver à tout moment.',
      1500
    );
  };

  const showBriefToast = (title: string, body: string, durationMs = 1400) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setLiveToast({
      id: Date.now(),
      title,
      body,
      target: 'notifications',
    });
    toastTimerRef.current = window.setTimeout(() => {
      setLiveToast(null);
      toastTimerRef.current = null;
    }, durationMs);
  };

  const handleToggleFollowOwner = (ownerUid: string, ownerName?: string) => {
    if (!ownerUid || !user?.uid || ownerUid === user.uid) return;
    const uid = user.uid;
    const wasFollowing = followDocsReady
      ? firestoreFollowDocs.some((d) => d.followerUid === uid && d.targetUid === ownerUid)
      : userHabits.followedOwnerUids.includes(ownerUid);
    const nowFollowing = !wasFollowing;

    setUserHabits((prev) => {
      const has = prev.followedOwnerUids.includes(ownerUid);
      if (has === nowFollowing) return prev;
      const result = toggleFollowOwner(prev, ownerUid);
      saveUserHabits(uid, result.habits);
      return result.habits;
    });

    const followId = `${uid}_${ownerUid}`;
    if (
      /^[a-zA-Z0-9_-]{1,128}$/.test(followId) &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(ownerUid)
    ) {
      setFirestoreFollowDocs((prev) => {
        const filtered = prev.filter((d) => d.id !== followId);
        return nowFollowing
          ? [...filtered, { id: followId, followerUid: uid, targetUid: ownerUid }]
          : filtered;
      });
      const ref = doc(db, 'userFollows', followId);
      if (nowFollowing) {
        void setDoc(ref, {
          followerUid: uid,
          targetUid: ownerUid,
          createdAt: serverTimestamp(),
        }).catch(() => undefined);
      } else {
        void deleteDoc(ref).catch(() => undefined);
      }
    }

    const label = (ownerName || '').trim();
    showBriefToast(
      nowFollowing
        ? label
          ? `Suivi activé : ${label}`
          : 'Suivi activé'
        : label
          ? `Vous ne suivez plus ${label}`
          : 'Suivi retiré',
      nowFollowing
        ? 'Ses annonces et son compteur de suivis sont mis à jour.'
        : 'Ne plus suivre confirmé.',
      1400
    );
  };

  const handleResetHabits = () => {
    setUserHabits(clearUserHabits(user?.uid));
    setFeedMode('for_you');
    showBriefToast(
      'Préférences réinitialisées',
      'Votre fil dynamique repart à zéro sur cet appareil.',
      2000
    );
  };

  const handleOpenPublisherProfile = (
    ownerUid: string,
    ownerName: string,
    isOfficialManager = false
  ) => {
    setPublisherProfileTarget({
      ownerUid,
      ownerName: ownerName || 'Le Labyrinthe Kolda',
      isOfficialManager: isOfficialManager || ownerUid === pinnedManagerUser.uid,
    });
  };

  const handleOpenOwnProfilePage = () => {
    if (!user) return;
    const ownName =
      [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ').trim() ||
      user.displayName ||
      (isAdmin ? 'Le Labyrinthe Kolda' : 'Mon profil');
    setShowUserSpace(false);
    setShowNavDrawer(false);
    handleOpenPublisherProfile(user.uid, ownName, isAdmin);
  };

  const handleAdminChatOwner = (ownerUid: string, ownerName: string, room?: Room) => {
    if (!isAdmin || !ownerUid) return;
    setAdminChatTargetOwner({
      ownerUid,
      ownerName: ownerName || 'Propriétaire',
      neighborhood: room?.neighborhood || 'Kolda',
    });
    if (room) {
      setChatContextRoom(room);
      setChatContextRequestKey(`admin:${room.id}:${ownerUid}:${Date.now()}`);
    } else {
      setChatContextRoom(null);
      setChatContextRequestKey(null);
    }
    navigateToView('chat');
  };

  const handleEditRoom = (room: Room) => {
    if (!user || !room.inFirestore) return;
    if (!(isAdmin || room.ownerUid === user.uid)) return;
    setEditingRoom(room);
    setShowAddRoomModal(true);
  };

  const handleSelectCategoryFilter = (cat: 'all' | RoomCategory) => {
    setCategoryFilter(cat);
    if (cat !== 'all') {
      updateUserHabits((prev) => recordCategoryFilter(prev, cat));
    }
  };

  const openDirectChat = (room?: Room) => {
    setQuickReplyPopup(null);
    setAdminChatTargetOwner(null);
    if (room) {
      updateUserHabits((prev) => recordRoomContact(prev, room));
      setChatContextRoom(room);
      setChatContextRequestKey(`${room.id}:${Date.now()}`);
    } else {
      setChatContextRoom(null);
      setChatContextRequestKey(null);
    }
    navigateToView('chat');
  };

  const handleOpenChatFromBubble = (target: QuickReplyTarget) => {
    setQuickReplyPopup(null);
    setShowNavDrawer(false);
    setShowUserSpace(false);
    setStoryViewerAuthorUid(null);
    setShowStoryCreator(false);
    setPublisherProfileTarget(null);
    setInspectedRoom(null);
    setShowAddRoomModal(false);
    setEditingRoom(null);
    setSelectedRoomForForm(null);
    setChatContextRoom(null);

    if (isAdmin && !target.senderIsAdmin && target.conversationId) {
      setAdminChatTargetOwner({
        ownerUid: target.conversationId,
        ownerName: target.senderName || 'Membre',
        neighborhood: target.senderNeighborhood || 'Kolda',
      });
      setChatContextRequestKey(`bubble:${target.conversationId}:${Date.now()}`);
    } else {
      setAdminChatTargetOwner(null);
      setChatContextRequestKey(null);
    }
    navigateToView('chat');
  };

  const openChatFromBubbleRef = useRef(handleOpenChatFromBubble);
  openChatFromBubbleRef.current = handleOpenChatFromBubble;

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const payload = event.data as Record<string, unknown> | null;
      if (!payload || payload.type !== 'OPEN_CHAT_CONVERSATION') return;
      const conversationId =
        typeof payload.conversationId === 'string' ? payload.conversationId : '';
      if (!conversationId) return;
      openChatFromBubbleRef.current({
        id: Date.now(),
        conversationId,
        senderName:
          typeof payload.senderName === 'string' && payload.senderName
            ? payload.senderName
            : 'Membre',
        senderIsAdmin: Boolean(payload.senderIsAdmin),
        senderNeighborhood:
          typeof payload.senderNeighborhood === 'string'
            ? payload.senderNeighborhood
            : 'Kolda',
        previewText: '',
      });
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    };
  }, []);

  useEffect(() => {
    if (!authReady || !user || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const openChatId = params.get('openChat');
    if (!openChatId) return;
    const matched = conversations.find((c) => c.userUid === openChatId);
    if (isAdmin && !matched && conversations.length === 0) return;

    params.delete('openChat');
    const nextSearch = params.toString();
    const cleanedUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', cleanedUrl);

    openChatFromBubbleRef.current({
      id: Date.now(),
      conversationId: openChatId,
      senderName: isAdmin
        ? matched?.userName || 'Membre'
        : 'Le Labyrinthe Kolda',
      senderIsAdmin: !isAdmin,
      senderNeighborhood: matched?.userNeighborhood || 'Kolda',
      previewText: '',
    });
  }, [authReady, user, isAdmin, conversations]);

  const handleSendQuickReply = async (target: QuickReplyTarget, rawText: string) => {
    if (!user) {
      throw new Error('Connexion requise.');
    }
    const conversationId = target.conversationId.trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(conversationId)) {
      throw new Error('Conversation invalide.');
    }
    const trimmed = rawText.trim().slice(0, 1000);
    if (!trimmed) return;

    const preview = trimmed.slice(0, 200);
    const safeRoomId = '';
    const safeRoomTitle = '';
    const senderRole: 'admin' | 'user' = isAdmin ? 'admin' : 'user';
    const senderName = isAdmin
      ? 'Le Labyrinthe Kolda'
      : (userProfile
          ? `${userProfile.firstName} ${userProfile.lastName}`.trim()
          : user.displayName || 'Membre'
        ).slice(0, 80) || 'Membre';
    const userNeighborhood = (userProfile?.neighborhood || 'Kolda').slice(0, 80);

    const convRef = doc(db, 'conversations', conversationId);
    const msgRef = doc(collection(db, 'conversations', conversationId, 'messages'));
    const batch = writeBatch(db);

    if (isAdmin) {
      batch.update(convRef, {
        lastRoomId: safeRoomId,
        lastRoomTitle: safeRoomTitle,
        lastMessageText: preview,
        lastSenderRole: 'admin',
        unreadForUser: increment(1),
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(convRef, {
        userName: senderName,
        userNeighborhood,
        lastRoomId: safeRoomId,
        lastRoomTitle: safeRoomTitle,
        lastMessageText: preview,
        lastSenderRole: 'user',
        unreadForAdmin: increment(1),
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(msgRef, {
      conversationId,
      senderUid: user.uid,
      senderRole,
      senderName,
      text: trimmed,
      roomId: safeRoomId,
      roomTitle: safeRoomTitle,
      messageType: 'text',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    // Clear our own unread counter cleanly using the exact rule-allowed keys
    updateDoc(
      convRef,
      isAdmin
        ? {
            unreadForAdmin: 0,
            adminDeliveredAt: serverTimestamp(),
            adminReadAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }
        : {
            unreadForUser: 0,
            userDeliveredAt: serverTimestamp(),
            userReadAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }
    ).catch(() => undefined);
  };

  const recentRooms = useMemo(() => {
    const avail = rooms.filter((r) => r.available);
    const source = avail.length > 0 ? avail : rooms;
    return [...source]
      .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0))
      .slice(0, 6);
  }, [rooms]);

  const nearbyRooms = useMemo(() => {
    const avail = rooms.filter((r) => r.available);
    const source = avail.length > 0 ? avail : rooms;
    return [...source]
      .sort((a, b) => {
        const scoreA = roomProximityMap[a.id]?.score ?? 0;
        const scoreB = roomProximityMap[b.id]?.score ?? 0;
        if (scoreB !== scoreA) return scoreB - scoreA;
        return (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0);
      })
      .slice(0, 6);
  }, [rooms, roomProximityMap]);

  const hasProximityMatch = useMemo(
    () => nearbyRooms.some((r) => (roomProximityMap[r.id]?.score ?? 0) > 0),
    [nearbyRooms, roomProximityMap]
  );

  const recentIdsSet = useMemo(
    () => new Set(recentRooms.slice(0, 3).map((r) => r.id)),
    [recentRooms]
  );

  const proximityScoresMap = useMemo(() => {
    const map: Record<string, number> = {};
    Object.entries(roomProximityMap).forEach(([id, meta]) => {
      map[id] = meta.score ?? 0;
    });
    return map;
  }, [roomProximityMap]);

  const ownerPhotoMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const u of searchableOtherUsers) {
      if (u.uid && u.photoUrl) {
        map[u.uid] = u.photoUrl;
      }
    }
    if (user?.uid && userProfile?.photoUrl) {
      map[user.uid] = userProfile.photoUrl;
    }
    return map;
  }, [searchableOtherUsers, user?.uid, userProfile?.photoUrl]);

  const ownerNeighborhoodMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of publicDirectoryProfiles) {
      const area = (p.neighborhood || '').trim();
      if (p.uid && area) {
        map[p.uid] = area;
      }
    }
    for (const u of adminDirectoryUsers) {
      const area = (u.neighborhood || '').trim();
      if (u.uid && area && !map[u.uid]) {
        map[u.uid] = area;
      }
    }
    if (user?.uid && userProfile?.neighborhood?.trim()) {
      map[user.uid] = userProfile.neighborhood.trim();
    }
    return map;
  }, [publicDirectoryProfiles, adminDirectoryUsers, user?.uid, userProfile?.neighborhood]);

  const rankedRoomEntries = useMemo(
    () =>
      rankRoomsForUser({
        rooms,
        habits: userHabits,
        userProfile,
        proximityScores: proximityScoresMap,
        feedNonce: feedRefreshNonce,
      }),
    [rooms, userHabits, userProfile, proximityScoresMap, feedRefreshNonce]
  );

  const socialStats = useMemo(() => {
    const followersCountByUid: Record<string, number> = {};
    const followingCountByUid: Record<string, number> = {};
    const likesCountByRoomId: Record<string, number> = {};
    const likesCountByOwnerUid: Record<string, number> = {};
    const sharesCountByRoomId: Record<string, number> = {};
    const sharesCountByOwnerUid: Record<string, number> = {};
    const myFirestoreFollowedUids: string[] = [];
    const myFirestoreLikedRoomIds: string[] = [];
    const currentUid = user?.uid ?? '';

    for (const f of firestoreFollowDocs) {
      if (f.followerUid) {
        followingCountByUid[f.followerUid] = (followingCountByUid[f.followerUid] ?? 0) + 1;
      }
      if (f.targetUid) {
        followersCountByUid[f.targetUid] = (followersCountByUid[f.targetUid] ?? 0) + 1;
      }
      if (currentUid && f.followerUid === currentUid && f.targetUid) {
        myFirestoreFollowedUids.push(f.targetUid);
      }
    }

    const roomOwnerById = new Map<string, string>();
    for (const r of rooms) {
      if (r.id) roomOwnerById.set(r.id, r.ownerUid || '');
    }

    for (const l of firestoreLikeDocs) {
      if (!l.roomId) continue;
      likesCountByRoomId[l.roomId] = (likesCountByRoomId[l.roomId] ?? 0) + 1;
      const resolvedOwnerUid = l.roomOwnerUid || roomOwnerById.get(l.roomId) || '';
      if (resolvedOwnerUid) {
        likesCountByOwnerUid[resolvedOwnerUid] = (likesCountByOwnerUid[resolvedOwnerUid] ?? 0) + 1;
      }
      if (currentUid && l.userUid === currentUid) {
        myFirestoreLikedRoomIds.push(l.roomId);
      }
    }

    for (const s of firestoreShareDocs) {
      if (!s.roomId) continue;
      sharesCountByRoomId[s.roomId] = (sharesCountByRoomId[s.roomId] ?? 0) + 1;
      const resolvedOwnerUid = s.roomOwnerUid || roomOwnerById.get(s.roomId) || '';
      if (resolvedOwnerUid) {
        sharesCountByOwnerUid[resolvedOwnerUid] =
          (sharesCountByOwnerUid[resolvedOwnerUid] ?? 0) + 1;
      }
    }

    return {
      followersCountByUid,
      followingCountByUid,
      likesCountByRoomId,
      likesCountByOwnerUid,
      sharesCountByRoomId,
      sharesCountByOwnerUid,
      myFirestoreFollowedUids,
      myFirestoreLikedRoomIds,
    };
  }, [firestoreFollowDocs, firestoreLikeDocs, firestoreShareDocs, rooms, user?.uid]);

  const followedOwnerSet = useMemo(
    () =>
      followDocsReady && user?.uid
        ? new Set(socialStats.myFirestoreFollowedUids)
        : new Set(userHabits.followedOwnerUids),
    [followDocsReady, user?.uid, socialStats.myFirestoreFollowedUids, userHabits.followedOwnerUids]
  );

  const likedRoomSet = useMemo(
    () =>
      likeDocsReady && user?.uid
        ? new Set(socialStats.myFirestoreLikedRoomIds)
        : new Set(userHabits.likedRoomIds),
    [likeDocsReady, user?.uid, socialStats.myFirestoreLikedRoomIds, userHabits.likedRoomIds]
  );

  const savedRoomSet = useMemo(
    () => new Set(savedRoomEntries.map((entry) => entry.id)),
    [savedRoomEntries]
  );

  const savedRoomsOrdered = useMemo(() => {
    if (savedRoomEntries.length === 0) return [];
    const roomById = new Map(rooms.map((r) => [r.id, r]));
    const sorted = [...savedRoomEntries].sort((a, b) => b.savedAtMs - a.savedAtMs);
    const result: Array<{ room: Room; savedAtMs: number }> = [];
    for (const entry of sorted) {
      const found = roomById.get(entry.id);
      if (found) {
        result.push({ room: found, savedAtMs: entry.savedAtMs });
      }
    }
    return result;
  }, [savedRoomEntries, rooms]);

  const storyLikesSummary = useMemo(() => {
    const counts: Record<string, number> = {};
    const likedSet = new Set<string>();
    const currentUid = user?.uid ?? '';
    for (const l of firestoreStoryLikes) {
      if (!l.storyId) continue;
      counts[l.storyId] = (counts[l.storyId] ?? 0) + 1;
      if (currentUid && l.userUid === currentUid) {
        likedSet.add(l.storyId);
      }
    }
    return { counts, likedSet };
  }, [firestoreStoryLikes, user?.uid]);

  const storySharesSummary = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of firestoreStoryShares) {
      if (!s.storyId) continue;
      counts[s.storyId] = (counts[s.storyId] ?? 0) + 1;
    }
    return { counts };
  }, [firestoreStoryShares]);

  const storyViewsSummary = useMemo(() => {
    const byStoryId: Record<string, StoryView[]> = {};
    const viewedByMeSet = new Set<string>();
    const currentUid = user?.uid ?? '';
    for (const v of firestoreStoryViews) {
      if (!v.storyId) continue;
      if (v.viewerUid && v.storyAuthorUid && v.viewerUid === v.storyAuthorUid) {
        continue;
      }
      if (!byStoryId[v.storyId]) byStoryId[v.storyId] = [];
      byStoryId[v.storyId].push(v);
      if (currentUid && v.viewerUid === currentUid) {
        viewedByMeSet.add(v.storyId);
      }
    }
    for (const arr of Object.values(byStoryId)) {
      arr.sort((a, b) => b.createdAtMs - a.createdAtMs);
    }
    return { byStoryId, viewedByMeSet };
  }, [firestoreStoryViews, user?.uid]);

  const { storyGroups, storiesByAuthorUid, myActiveStories } = useMemo(() => {
    const now = Date.now();
    const active = firestoreStories.filter((s) => s.expiresAtMs > now);
    const byAuthor: Record<string, Story[]> = {};
    for (const st of active) {
      if (!st.authorUid) continue;
      if (!byAuthor[st.authorUid]) byAuthor[st.authorUid] = [];
      byAuthor[st.authorUid].push(st);
    }
    const groups: StoryAuthorGroup[] = Object.entries(byAuthor).map(([authorUid, list]) => {
      // Oldest -> newest within a creator's story sequence (WhatsApp Status order)
      const chronological = [...list].sort((a, b) => a.createdAtMs - b.createdAtMs);
      const latest = chronological[chronological.length - 1];
      const hasUnseen = chronological.some(
        (s) => !storyViewsSummary.viewedByMeSet.has(s.id)
      );
      return {
        authorUid,
        authorName: latest.authorName,
        authorPhotoUrl: latest.authorPhotoUrl,
        isOfficialManager: Boolean(latest.isOfficialManager),
        stories: chronological,
        hasUnseen,
        latestCreatedAtMs: latest.createdAtMs,
      };
    });

    const currentUid = user?.uid ?? '';
    groups.sort((a, b) => {
      // WhatsApp-style order: current user's status first, then unseen statuses (official/followed/recent), then seen statuses
      if (currentUid) {
        if (a.authorUid === currentUid && b.authorUid !== currentUid) return -1;
        if (b.authorUid === currentUid && a.authorUid !== currentUid) return 1;
      }
      if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
      if (a.isOfficialManager !== b.isOfficialManager) return a.isOfficialManager ? -1 : 1;
      const aFollowed = followedOwnerSet.has(a.authorUid);
      const bFollowed = followedOwnerSet.has(b.authorUid);
      if (aFollowed !== bFollowed) return aFollowed ? -1 : 1;
      return b.latestCreatedAtMs - a.latestCreatedAtMs;
    });

    return {
      storyGroups: groups,
      storiesByAuthorUid: byAuthor,
      myActiveStories: currentUid ? (byAuthor[currentUid] ?? []) : [],
    };
  }, [firestoreStories, storyViewsSummary.viewedByMeSet, user?.uid, followedOwnerSet]);

  const followingFeedEntries = useMemo<RankedRoomEntry[]>(
    () =>
      rankedRoomEntries.filter((entry) =>
        Boolean(entry.room.ownerUid && followedOwnerSet.has(entry.room.ownerUid))
      ),
    [rankedRoomEntries, followedOwnerSet]
  );

  const habitInsights = useMemo(
    () => getHabitInsightSummary(userHabits, userProfile),
    [userHabits, userProfile]
  );

  const smartSuggestions = useMemo(
    () =>
      buildSmartSuggestions({
        rooms,
        users: searchableOtherUsers,
        habits: userHabits,
        userProfile,
        proximityScores: proximityScoresMap,
        currentUserUid: user?.uid,
        feedNonce: feedRefreshNonce,
      }),
    [rooms, searchableOtherUsers, userHabits, userProfile, proximityScoresMap, user?.uid, feedRefreshNonce]
  );

  const activeSuggestionRooms = useMemo(() => {
    if (suggestionTrack === 'behavior') return smartSuggestions.behaviorRooms;
    if (suggestionTrack === 'sector') return smartSuggestions.sectorRooms;
    if (suggestionTrack === 'friends') return smartSuggestions.friendsRooms;
    if (suggestionTrack === 'apk') return smartSuggestions.apkRooms;
    return smartSuggestions.allRooms;
  }, [suggestionTrack, smartSuggestions]);

  const activeHomeFeedEntries = useMemo<RankedRoomEntry[]>(() => {
    if (feedMode === 'following') return followingFeedEntries;
    if (feedMode === 'nearby') {
      const avail = rooms.filter((r) => r.available);
      const source = avail.length > 0 ? avail : rooms;
      return [...source]
        .sort((a, b) => {
          const scoreA = roomProximityMap[a.id]?.score ?? 0;
          const scoreB = roomProximityMap[b.id]?.score ?? 0;
          if (scoreB !== scoreA) return scoreB - scoreA;
          return (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0);
        })
        .map((room) => ({
          room,
          score: roomProximityMap[room.id]?.score ?? 0,
          reason:
            (roomProximityMap[room.id]?.score ?? 0) > 0
              ? roomProximityMap[room.id]?.proximityLabel || 'Dans votre secteur'
              : null,
        }));
    }
    if (feedMode === 'recent') {
      const avail = rooms.filter((r) => r.available);
      const source = avail.length > 0 ? avail : rooms;
      return [...source]
        .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0))
        .map((room) => ({
          room,
          score: room.createdAtMs ?? 0,
          reason: 'Publié récemment à Kolda',
        }));
    }
    return rankedRoomEntries;
  }, [feedMode, followingFeedEntries, rooms, rankedRoomEntries, roomProximityMap]);

  const handleRefreshHomeFeed = async () => {
    if (isRefreshingFeed) return;
    setIsRefreshingFeed(true);
    setFeedPullDistance(0);
    try {
      const snap = await getDocs(
        query(collection(db, 'rooms'), orderBy('createdAt', 'desc'), limit(50))
      );
      const freshList: Room[] = snap.docs.map((d) => {
        const data = d.data();
        const createdTs = data.createdAt as Timestamp | undefined;
        return {
          id: d.id,
          title: String(data.title ?? ''),
          category: (data.category as RoomCategory) || 'chambre_climatisee',
          neighborhood: String(data.neighborhood ?? 'Kolda'),
          locationDetails: String(data.locationDetails ?? ''),
          locationCoords: String(data.locationCoords ?? ''),
          priceMonthFcfa: Number(data.priceMonthFcfa ?? 0),
          priceNightFcfa: Number(data.priceNightFcfa ?? 0),
          surfaceM2: Number(data.surfaceM2 ?? 18),
          capacity: Number(data.capacity ?? 2),
          description: String(data.description ?? ''),
          amenities: Array.isArray(data.amenities) ? data.amenities.map(String) : [],
          imageUrl: String(data.imageUrl ?? ''),
          galleryUrls: Array.isArray(data.galleryUrls) ? data.galleryUrls.map(String) : [],
          videoUrl: String(data.videoUrl ?? ''),
          videoDurationSec: Math.max(
            0,
            Math.min(300, Math.round(Number(data.videoDurationSec ?? 0)))
          ),
          videoMuted: Boolean(data.videoMuted),
          youtubeVideoId: String(data.youtubeVideoId ?? ''),
          youtubeTitle: String(data.youtubeTitle ?? ''),
          youtubeStartSec: Math.max(
            0,
            Math.min(1800, Math.round(Number(data.youtubeStartSec ?? 0)))
          ),
          youtubeDurationSec: Math.max(
            0,
            Math.min(60, Math.round(Number(data.youtubeDurationSec ?? 0)))
          ),
          available: Boolean(data.available),
          verifiedOnSite: Boolean(data.verifiedOnSite),
          contactName: String(data.contactName ?? ''),
          contactPhone: String(data.contactPhone ?? ''),
          ownerUid: String(data.ownerUid ?? ''),
          ownerName: String(data.ownerName ?? ''),
          inFirestore: true,
          createdAtMs: createdTs ? createdTs.toMillis() : undefined,
        };
      });
      if (freshList.length > 0) {
        setFirestoreRooms(freshList);
      }
      await loadFullUserDirectory(true);
      setFeedRefreshNonce((n) => n + 1);
      setFeedVisibleCount(10);
      homeFeedScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      showBriefToast(
        'Fil d’actualité actualisé',
        'Annonces et suggestions recalculées selon votre activité et vos suivis.',
        1800
      );
    } catch {
      setFeedRefreshNonce((n) => n + 1);
      showBriefToast('Fil actualisé', 'Suggestions recalculées.', 1400);
    } finally {
      setIsRefreshingFeed(false);
    }
  };

  const scrollHomeFeedToTop = (behavior: ScrollBehavior = 'smooth') => {
    homeFeedScrollRef.current?.scrollTo({ top: 0, behavior });
  };

  const isAtTopOrFirstFeedPost = () => {
    const feedEl = homeFeedScrollRef.current;
    if (feedEl) {
      if (feedEl.scrollTop <= 18) return true;
      const firstPost = document.getElementById('first-feed-post');
      if (firstPost) {
        const postRect = firstPost.getBoundingClientRect();
        const containerRect = feedEl.getBoundingClientRect();
        if (
          postRect.top >= containerRect.top - 16 &&
          postRect.top <= containerRect.top + containerRect.height * 0.72
        ) {
          return true;
        }
      }
      return false;
    }
    if (typeof window === 'undefined') return false;
    return window.scrollY <= 24;
  };

  const handleFeedTouchStart = (e: ReactTouchEvent<HTMLElement>) => {
    if (isRefreshingFeed || e.touches.length !== 1) return;
    if (isAtTopOrFirstFeedPost()) {
      feedPullStartYRef.current = e.touches[0].clientY;
      feedPullArmedRef.current = true;
    } else {
      feedPullStartYRef.current = null;
      feedPullArmedRef.current = false;
    }
  };

  const handleFeedTouchMove = (e: ReactTouchEvent<HTMLElement>) => {
    if (!feedPullArmedRef.current || feedPullStartYRef.current === null || isRefreshingFeed) {
      return;
    }
    const dy = e.touches[0].clientY - feedPullStartYRef.current;
    if (dy > 14 && isAtTopOrFirstFeedPost()) {
      setFeedPullDistance(Math.min(92, Math.round(dy * 0.55)));
    } else if (dy <= 0) {
      setFeedPullDistance(0);
    }
  };

  const handleFeedTouchEnd = () => {
    const shouldRefresh = feedPullDistance >= 54;
    feedPullStartYRef.current = null;
    feedPullArmedRef.current = false;
    setFeedPullDistance(0);
    if (shouldRefresh && !isRefreshingFeed) {
      void handleRefreshHomeFeed();
    }
  };

  const habitInsightParts = useMemo(() => {
    const parts: string[] = [];
    if (habitInsights.totalDwellSeconds >= 3) {
      const secs = habitInsights.totalDwellSeconds;
      parts.push(
        secs >= 60
          ? `${Math.floor(secs / 60)} min ${secs % 60} s d'observation`
          : `${secs} s d'observation`
      );
    }
    if (habitInsights.topCategoryLabel) parts.push(habitInsights.topCategoryLabel);
    if (habitInsights.topNeighborhood) parts.push(habitInsights.topNeighborhood.split(',')[0]);
    if (habitInsights.preferredBudgetFcfa) {
      parts.push(`~${formatFcfa(habitInsights.preferredBudgetFcfa)}`);
    }
    if (habitInsights.followedCount > 0) {
      parts.push(
        `${habitInsights.followedCount} suivi${habitInsights.followedCount > 1 ? 's' : ''}`
      );
    }
    return parts;
  }, [habitInsights]);

  const navigateToView = (view: AppView) => {
    const current = activeViewRef.current;
    if (view !== current) {
      if (view === 'home') {
        viewHistoryRef.current = [];
        pushNavHistoryRef.current?.('guard');
      } else {
        const stack = viewHistoryRef.current;
        if (stack[stack.length - 1] !== current) {
          stack.push(current);
          if (stack.length > 20) stack.shift();
        }
        pushNavHistoryRef.current?.('nav');
      }
    }
    updateUserHabits((prev) => recordAppSectionActivity(prev, view));
    setActiveView(view);
    requestAnimationFrame(() => {
      if (view === 'home') {
        homeFeedScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        secondaryScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  };

  const openPublishModal = () => {
    setShowAddRoomModal(true);
  };

  const handleOpenCreateStory = () => {
    if (!user) {
      handleOpenEntryPage();
      return;
    }
    setShowStoryCreator(true);
  };

  const handleOpenStoriesForAuthor = (authorUid: string) => {
    if (!authorUid) return;
    setStoryViewerAuthorUid(authorUid);
  };

  const handlePublishStory = async (payload: {
    storyType: StoryType;
    caption: string;
    bgStyle: StoryBgStyle;
    mediaUrl: string;
    mediaDurationSec: number;
    musicLabel: string;
    youtubeVideoId: string;
    youtubeTitle: string;
    youtubeStartSec: number;
    musicStyle?: StoryMusicStyle;
    musicPosX?: number;
    musicPosY?: number;
    textFont?: StoryTextFont;
    textEffect?: StoryTextEffect;
    textColor?: string;
    textScale?: number;
    textPosX?: number;
    textPosY?: number;
    roomId: string;
    roomTitle: string;
  }) => {
    if (!user) {
      throw new Error('Connexion requise pour publier une story.');
    }
    const rawName = userProfile
      ? `${userProfile.firstName || ''} ${userProfile.lastName || ''}`.trim()
      : user.displayName || (isAdmin ? 'Le Labyrinthe Kolda' : 'Membre Kolda');
    const authorName = clampToMaxDigits(rawName || 'Membre Kolda', MAX_ALLOWED_DIGITS)
      .trim()
      .slice(0, 80);
    const authorPhotoUrl = sanitizePublicPhotoUrl(
      userProfile?.photoUrl || user.photoURL || ''
    );
    const safeCaption = clampToMaxDigits(payload.caption, MAX_ALLOWED_DIGITS)
      .trim()
      .slice(0, 220);
    const safeRoomTitle = clampToMaxDigits(payload.roomTitle, MAX_ALLOWED_DIGITS)
      .trim()
      .slice(0, 120);
    const safeYoutubeVideoId = /^[a-zA-Z0-9_-]{11}$/.test(payload.youtubeVideoId.trim())
      ? payload.youtubeVideoId.trim()
      : '';
    const safeYoutubeTitle = safeYoutubeVideoId
      ? clampToMaxDigits(payload.youtubeTitle, MAX_ALLOWED_DIGITS).trim().slice(0, 100)
      : '';
    const safeYoutubeStartSec = safeYoutubeVideoId
      ? Math.max(0, Math.min(1800, Math.round(payload.youtubeStartSec || 0)))
      : 0;
    const expiresAtMs = Date.now() + 24 * 60 * 60 * 1000;

    const validMusicStyle =
      payload.musicStyle === 'card' ||
      payload.musicStyle === 'vinyl' ||
      payload.musicStyle === 'lyrics' ||
      payload.musicStyle === 'minimal'
        ? payload.musicStyle
        : undefined;
    const validTextFont =
      payload.textFont === 'modern' ||
      payload.textFont === 'classic' ||
      payload.textFont === 'script' ||
      payload.textFont === 'mono' ||
      payload.textFont === 'poster'
        ? payload.textFont
        : undefined;
    const validTextEffect =
      payload.textEffect === 'none' ||
      payload.textEffect === 'glow' ||
      payload.textEffect === 'box' ||
      payload.textEffect === 'translucent' ||
      payload.textEffect === 'outline'
        ? payload.textEffect
        : undefined;
    const validTextColor =
      typeof payload.textColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(payload.textColor)
        ? payload.textColor
        : undefined;

    await addDoc(collection(db, 'stories'), {
      authorUid: user.uid,
      authorName: authorName || 'Membre Kolda',
      authorPhotoUrl,
      isOfficialManager: Boolean(isAdmin),
      storyType: payload.storyType,
      caption: safeCaption,
      bgStyle: payload.bgStyle,
      mediaUrl: payload.mediaUrl,
      mediaDurationSec: Math.max(
        0,
        Math.min(payload.storyType === 'video' ? 45 : 60, Math.round(payload.mediaDurationSec || 0))
      ),
      musicLabel: payload.musicLabel.trim().slice(0, 60),
      youtubeVideoId: safeYoutubeVideoId,
      youtubeTitle: safeYoutubeTitle,
      youtubeStartSec: safeYoutubeStartSec,
      ...(validMusicStyle ? { musicStyle: validMusicStyle } : {}),
      ...(typeof payload.musicPosX === 'number' && Number.isFinite(payload.musicPosX)
        ? { musicPosX: Math.round(Math.max(0.05, Math.min(0.95, payload.musicPosX)) * 1000) / 1000 }
        : {}),
      ...(typeof payload.musicPosY === 'number' && Number.isFinite(payload.musicPosY)
        ? { musicPosY: Math.round(Math.max(0.08, Math.min(0.92, payload.musicPosY)) * 1000) / 1000 }
        : {}),
      ...(validTextFont ? { textFont: validTextFont } : {}),
      ...(validTextEffect ? { textEffect: validTextEffect } : {}),
      ...(validTextColor ? { textColor: validTextColor } : {}),
      ...(typeof payload.textScale === 'number' && Number.isFinite(payload.textScale)
        ? { textScale: Math.round(Math.max(0.65, Math.min(1.85, payload.textScale)) * 100) / 100 }
        : {}),
      ...(typeof payload.textPosX === 'number' && Number.isFinite(payload.textPosX)
        ? { textPosX: Math.round(Math.max(0.05, Math.min(0.95, payload.textPosX)) * 1000) / 1000 }
        : {}),
      ...(typeof payload.textPosY === 'number' && Number.isFinite(payload.textPosY)
        ? { textPosY: Math.round(Math.max(0.08, Math.min(0.92, payload.textPosY)) * 1000) / 1000 }
        : {}),
      roomId: payload.roomId.trim().slice(0, 128),
      roomTitle: safeRoomTitle,
      expiresAtMs,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    showBriefToast('Story publiée', 'Visible pendant 24 heures dans votre story.', 2200);
  };

  const handleDeleteStory = async (story: Story) => {
    if (!user || !story.id) return;
    if (!(isAdmin || story.authorUid === user.uid)) return;
    try {
      await deleteDoc(doc(db, 'stories', story.id));
      showBriefToast('Story supprimée', 'Elle a été retirée pour tous les membres.', 1800);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `stories/${story.id}`);
    }
  };

  const handleRecordStoryView = useCallback(
    (story: Story) => {
      if (!user || !story.id || !story.authorUid) return;
      if (story.authorUid === user.uid) return;
      const viewId = `${story.id}_${user.uid}`;
      if (
        recordedStoryViewIdsRef.current.has(viewId) ||
        storyViewsSummary.viewedByMeSet.has(story.id)
      ) {
        return;
      }
      recordedStoryViewIdsRef.current.add(viewId);
      const rawName = userProfile
        ? `${userProfile.firstName || ''} ${userProfile.lastName || ''}`.trim()
        : user.displayName || 'Membre';
      const viewerName =
        clampToMaxDigits(rawName || 'Membre', MAX_ALLOWED_DIGITS).trim().slice(0, 80) ||
        'Membre';
      const viewerPhotoUrl = sanitizePublicPhotoUrl(
        userProfile?.photoUrl || user.photoURL || ''
      );
      const now = Date.now();
      setFirestoreStoryViews((prev) => {
        if (prev.some((v) => v.id === viewId)) return prev;
        return [
          ...prev,
          {
            id: viewId,
            storyId: story.id,
            storyAuthorUid: story.authorUid,
            viewerUid: user.uid,
            viewerName,
            viewerPhotoUrl,
            createdAtMs: now,
          },
        ];
      });
      void setDoc(doc(db, 'storyViews', viewId), {
        storyId: story.id,
        storyAuthorUid: story.authorUid,
        viewerUid: user.uid,
        viewerName,
        viewerPhotoUrl,
        createdAt: serverTimestamp(),
      }).catch(() => {
        recordedStoryViewIdsRef.current.delete(viewId);
        setFirestoreStoryViews((prev) => prev.filter((v) => v.id !== viewId));
      });
    },
    [user, userProfile, storyViewsSummary.viewedByMeSet]
  );

  const handleToggleStoryLike = (story: Story) => {
    if (!user) {
      handleOpenEntryPage();
      return;
    }
    if (!story.id || !story.authorUid) return;
    const likeId = `${story.id}_${user.uid}`;
    const alreadyLiked = storyLikesSummary.likedSet.has(story.id);
    if (alreadyLiked) {
      const removedEntry = firestoreStoryLikes.find((l) => l.id === likeId);
      setFirestoreStoryLikes((prev) => prev.filter((l) => l.id !== likeId));
      void deleteDoc(doc(db, 'storyLikes', likeId)).catch((err) => {
        if (removedEntry) {
          setFirestoreStoryLikes((prev) =>
            prev.some((l) => l.id === likeId) ? prev : [...prev, removedEntry]
          );
        }
        console.error('Erreur retrait J’aime story:', err);
      });
    } else {
      const newLike: StoryLike = {
        id: likeId,
        storyId: story.id,
        storyAuthorUid: story.authorUid,
        userUid: user.uid,
        createdAtMs: Date.now(),
      };
      setFirestoreStoryLikes((prev) =>
        prev.some((l) => l.id === likeId) ? prev : [...prev, newLike]
      );
      void setDoc(doc(db, 'storyLikes', likeId), {
        storyId: story.id,
        storyAuthorUid: story.authorUid,
        userUid: user.uid,
        createdAt: serverTimestamp(),
      }).catch((err) => {
        setFirestoreStoryLikes((prev) => prev.filter((l) => l.id !== likeId));
        console.error('Erreur J’aime story:', err);
      });
    }
  };

  const handleShareStory = useCallback(
    (story: Story) => {
      if (!user?.uid || !story.id || !story.authorUid) return;
      const now = Date.now();
      const prevAt = lastStoryShareAtRef.current[story.id] ?? 0;
      if (now - prevAt < 2000) return;
      lastStoryShareAtRef.current[story.id] = now;

      const tempId = `local_story_share_${story.id}_${now}`;
      setFirestoreStoryShares((prev) => [
        ...prev,
        {
          id: tempId,
          storyId: story.id,
          storyAuthorUid: story.authorUid,
          sharerUid: user.uid,
          createdAtMs: now,
        },
      ]);

      void addDoc(collection(db, 'storyShares'), {
        storyId: story.id,
        storyAuthorUid: story.authorUid,
        sharerUid: user.uid,
        createdAt: serverTimestamp(),
      }).catch(() => {
        setFirestoreStoryShares((prev) => prev.filter((item) => item.id !== tempId));
      });
    },
    [user?.uid]
  );

  const handleOpenMenuDrawer = () => {
    setShowNavDrawer(true);
  };

  const handleOpenEntryPage = () => {
    setUserSpaceTab('menu');
    setShowUserSpace(true);
  };

  const openProfileTab = (tab: UserSpaceTab = 'menu') => {
    setUserSpaceTab(tab);
    setShowUserSpace(true);
  };

  const resetToHomeView = () => {
    setChatContextRoom(null);
    setChatContextRequestKey(null);
    setAdminChatTargetOwner(null);
    setPublisherProfileTarget(null);
    setInspectedRoom(null);
    setEditingRoom(null);
    setSelectedRoomForForm(null);
    setShowStoryCreator(false);
    setStoryViewerAuthorUid(null);
    setShowNavDrawer(false);
    setShowUserSpace(false);
    setQuickReplyPopup(null);
    viewHistoryRef.current = [];
    activeViewRef.current = 'home';
    setActiveView('home');
    requestAnimationFrame(() => {
      homeFeedScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      secondaryScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    });
  };

  const handleSignIn = async (intent?: UserRole) => {
    setAuthError(null);
    try {
      await signInWithGooglePopup();
      resetToHomeView();
      if (intent === 'bailleur') {
        setShowAddRoomModal(true);
      }
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err));
    }
  };

  const syncPublicProfile = async (payload: {
    uid: string;
    firstName: string;
    lastName: string;
    region: string;
    neighborhood: string;
    role: UserRole;
    photoUrl: string;
  }) => {
    const displayName = clampToMaxDigits(
      `${payload.firstName || ''} ${payload.lastName || ''}`.trim() || 'Membre Kolda',
      MAX_ALLOWED_DIGITS
    )
      .trim()
      .slice(0, 80);
    const neighborhood = clampToMaxDigits(
      (payload.neighborhood || '').trim(),
      MAX_ALLOWED_DIGITS
    )
      .trim()
      .slice(0, 80);
    const region = (payload.region || 'Kolda').trim().slice(0, 60);
    const role: UserRole = payload.role === 'bailleur' ? 'bailleur' : 'locataire';
    const photoUrl = sanitizePublicPhotoUrl(payload.photoUrl || '');
    const isManagerAccount = isAdmin;
    if (!payload.uid || !displayName) return;

    try {
      const docPayload: Record<string, unknown> = {
        uid: payload.uid,
        displayName,
        neighborhood,
        region,
        role,
        photoUrl,
        updatedAt: serverTimestamp(),
      };
      if (isManagerAccount) {
        docPayload.isOfficialManager = true;
      }
      await setDoc(doc(db, 'publicProfiles', payload.uid), docPayload);
      setPublicDirectoryProfiles((prev) => {
        const nextEntry = {
          uid: payload.uid,
          displayName,
          neighborhood,
          region,
          role,
          photoUrl,
          isOfficialManager: isManagerAccount,
        };
        const idx = prev.findIndex((p) => p.uid === payload.uid);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = nextEntry;
          return copy;
        }
        return [nextEntry, ...prev];
      });
    } catch {
      // Non-critical public directory sync
    }
  };

  const handleCompleteRegistration = async (
    signedUser: User,
    profilePayload: ProfileRegistrationPayload
  ) => {
    const userRef = doc(db, 'users', signedUser.uid);
    await setDoc(userRef, {
      uid: signedUser.uid,
      firstName: profilePayload.firstName,
      lastName: profilePayload.lastName,
      region: profilePayload.region,
      neighborhood: profilePayload.neighborhood,
      birthDate: profilePayload.birthDate,
      birthPlace: profilePayload.birthPlace,
      phone: profilePayload.phone,
      email: profilePayload.email,
      authMethod: profilePayload.authMethod,
      phoneVerified: isAdmin ? profilePayload.phoneVerified : false,
      photoUrl: profilePayload.photoUrl,
      role: profilePayload.role,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    void syncPublicProfile({
      uid: signedUser.uid,
      firstName: profilePayload.firstName,
      lastName: profilePayload.lastName,
      region: profilePayload.region,
      neighborhood: profilePayload.neighborhood,
      role: profilePayload.role,
      photoUrl: profilePayload.photoUrl,
    });

    try {
      await addDoc(collection(db, 'userNotifications'), {
        targetUid: signedUser.uid,
        roomId: 'system',
        roomTitle: 'Bienvenue sur Le Labyrinthe Kolda',
        renterFirstName: profilePayload.firstName,
        rentalDuration: 'info',
        message: `Votre profil unique est actif. Toutes vos alertes de visite arrivent ici sans divulguer de numéros directs, en passant par la liaison ${COORDINATOR_WHATSAPP_DISPLAY}.`,
        type: 'account_notice',
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-critical welcome notice
    }
  };

  const handleUpdateProfile = async (updates: {
    firstName: string;
    lastName: string;
    region: string;
    neighborhood: string;
    birthDate: string;
    birthPlace: string;
    phone: string;
    email: string;
    phoneVerified: boolean;
    photoUrl: string;
    role: UserRole;
  }) => {
    if (!user) return;
    const userRef = doc(db, 'users', user.uid);
    const safePhoneVerified = isAdmin
      ? updates.phoneVerified
      : Boolean(userProfile?.phoneVerified && updates.phone === userProfile.phone);
    const safeUpdates = { ...updates, phoneVerified: safePhoneVerified };
    if (!userProfile) {
      await setDoc(userRef, {
        uid: user.uid,
        ...safeUpdates,
        phoneVerified: isAdmin ? updates.phoneVerified : false,
        authMethod: getPublicDisplayEmail(user) ? 'google' : 'whatsapp',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        ...safeUpdates,
        updatedAt: serverTimestamp(),
      });
    }
    void syncPublicProfile({
      uid: user.uid,
      firstName: updates.firstName,
      lastName: updates.lastName,
      region: updates.region,
      neighborhood: updates.neighborhood,
      role: updates.role,
      photoUrl: updates.photoUrl,
    });
  };

  const handleMarkNotificationRead = async (notifId: string) => {
    if (!user) return;
    try {
      await updateDoc(doc(db, 'userNotifications', notifId), {
        read: true,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `userNotifications/${notifId}`);
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    if (!user) return;
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    try {
      const batch = writeBatch(db);
      unread.forEach((n) => {
        batch.update(doc(db, 'userNotifications', n.id), {
          read: true,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'userNotifications');
    }
  };

  const handleDeleteNotification = async (notifId: string) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'userNotifications', notifId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `userNotifications/${notifId}`);
    }
  };

  const handleAuthSuccess = (signedUser: User) => {
    setAuthError(null);
    resetToHomeView();
    setShowAddRoomModal(false);
    setUser(signedUser);
  };

  const handleReloadUser = async () => {
    const updated = await reloadCurrentUser();
    if (updated) {
      setUser({ ...updated } as User);
    }
  };

  const handleSignOut = async () => {
    resetToHomeView();
    setShowAddRoomModal(false);
    setConversations([]);
    setUserConversation(null);
    setUserConversationReady(false);
    await signOutUser();
  };

  const handleCreateRoom = async (roomInput: Omit<Room, 'id' | 'inFirestore'>) => {
    if (!user) return;
    const path = 'rooms';
    try {
      const batch = writeBatch(db);
      const roomRef = doc(collection(db, path));
      const privRef = doc(db, 'roomPrivateContacts', roomRef.id);

      const publicOwnerName = clampToMaxDigits(
        (userProfile ? `${userProfile.firstName} ${userProfile.lastName}`.trim() : '') ||
          user.displayName ||
          roomInput.ownerName ||
          'Publieur Kolda',
        MAX_ALLOWED_DIGITS
      )
        .trim()
        .slice(0, 80);

      batch.set(roomRef, {
        title: roomInput.title,
        category: roomInput.category,
        neighborhood: roomInput.neighborhood,
        locationDetails: roomInput.locationDetails,
        locationCoords: roomInput.locationCoords,
        priceMonthFcfa: Math.round(roomInput.priceMonthFcfa),
        priceNightFcfa: Math.round(roomInput.priceNightFcfa),
        surfaceM2: Math.round(roomInput.surfaceM2),
        capacity: Math.round(roomInput.capacity),
        description: roomInput.description,
        amenities: roomInput.amenities,
        imageUrl: roomInput.imageUrl,
        galleryUrls: roomInput.galleryUrls.slice(0, 9),
        videoUrl: (roomInput.videoUrl || '').trim(),
        videoDurationSec: (roomInput.videoUrl || '').trim()
          ? Math.max(0, Math.min(300, Math.round(roomInput.videoDurationSec || 0)))
          : 0,
        videoMuted: Boolean((roomInput.videoUrl || '').trim() && roomInput.videoMuted),
        youtubeVideoId: /^[a-zA-Z0-9_-]{11}$/.test((roomInput.youtubeVideoId || '').trim())
          ? (roomInput.youtubeVideoId || '').trim()
          : '',
        youtubeTitle:
          /^[a-zA-Z0-9_-]{11}$/.test((roomInput.youtubeVideoId || '').trim())
            ? clampToMaxDigits(roomInput.youtubeTitle || '', MAX_ALLOWED_DIGITS)
                .trim()
                .slice(0, 100)
            : '',
        youtubeStartSec:
          /^[a-zA-Z0-9_-]{11}$/.test((roomInput.youtubeVideoId || '').trim())
            ? Math.max(0, Math.min(1800, Math.round(roomInput.youtubeStartSec || 0)))
            : 0,
        youtubeDurationSec:
          /^[a-zA-Z0-9_-]{11}$/.test((roomInput.youtubeVideoId || '').trim())
            ? Math.max(10, Math.min(60, Math.round(roomInput.youtubeDurationSec || 20)))
            : 0,
        available: roomInput.available,
        verifiedOnSite: isAdmin ? Boolean(roomInput.verifiedOnSite) : false,
        ownerUid: user.uid,
        ownerName: publicOwnerName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const silentContactName = (
        roomInput.contactName ||
        (userProfile ? `${userProfile.firstName} ${userProfile.lastName}`.trim() : '') ||
        user.displayName ||
        ''
      ).trim().slice(0, 80);
      const silentContactPhoneRaw = (
        roomInput.contactPhone ||
        userProfile?.phone ||
        user.phoneNumber ||
        ''
      ).trim();

      if (silentContactName.length >= 2 && isValidPhone(silentContactPhoneRaw)) {
        batch.set(privRef, {
          roomId: roomRef.id,
          ownerUid: user.uid,
          contactName: silentContactName,
          contactPhone: formatPhoneDisplay(silentContactPhoneRaw).slice(0, 20),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  };

  const handleToggleRoomAvailability = async (room: Room) => {
    if (!user || !room.inFirestore) return;
    const canEdit = isAdmin || room.ownerUid === user.uid;
    if (!canEdit) return;
    const path = `rooms/${room.id}`;
    try {
      await updateDoc(doc(db, 'rooms', room.id), {
        available: !room.available,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const handleUpdateRoom = async (
    roomId: string,
    updates: Omit<Room, 'id' | 'inFirestore' | 'ownerUid' | 'verifiedOnSite'>
  ) => {
    if (!user) return;
    const existing = rooms.find((r) => r.id === roomId);
    if (!existing || !existing.inFirestore) return;
    const canEdit = isAdmin || existing.ownerUid === user.uid;
    if (!canEdit) return;
    const path = `rooms/${roomId}`;
    const resolvedOwnerName = clampToMaxDigits(
      existing.ownerName?.trim() ||
        (existing.ownerUid === user.uid && userProfile
          ? `${userProfile.firstName} ${userProfile.lastName}`.trim()
          : '') ||
        (existing.ownerUid === user.uid ? user.displayName || '' : '') ||
        updates.ownerName ||
        '',
      MAX_ALLOWED_DIGITS
    )
      .trim()
      .slice(0, 80);

    try {
      const payload: Record<string, unknown> = {
        title: updates.title,
        category: updates.category,
        neighborhood: updates.neighborhood,
        locationDetails: updates.locationDetails,
        locationCoords: updates.locationCoords,
        priceMonthFcfa: Math.round(updates.priceMonthFcfa),
        priceNightFcfa: Math.round(updates.priceNightFcfa),
        surfaceM2: Math.round(updates.surfaceM2),
        capacity: Math.round(updates.capacity),
        description: updates.description,
        amenities: updates.amenities,
        imageUrl: updates.imageUrl,
        galleryUrls: updates.galleryUrls.slice(0, 9),
        videoUrl: (updates.videoUrl || '').trim(),
        videoDurationSec: (updates.videoUrl || '').trim()
          ? Math.max(0, Math.min(300, Math.round(updates.videoDurationSec || 0)))
          : 0,
        videoMuted: Boolean((updates.videoUrl || '').trim() && updates.videoMuted),
        available: updates.available,
        updatedAt: serverTimestamp(),
      };
        const safeYtId = /^[a-zA-Z0-9_-]{11}$/.test((updates.youtubeVideoId || '').trim())
          ? (updates.youtubeVideoId || '').trim()
          : '';
        payload.youtubeVideoId = safeYtId;
        payload.youtubeTitle = safeYtId
          ? clampToMaxDigits(updates.youtubeTitle || '', MAX_ALLOWED_DIGITS)
              .trim()
              .slice(0, 100)
          : '';
        payload.youtubeStartSec = safeYtId
          ? Math.max(0, Math.min(1800, Math.round(updates.youtubeStartSec || 0)))
          : 0;
        payload.youtubeDurationSec = safeYtId
          ? Math.max(10, Math.min(60, Math.round(updates.youtubeDurationSec || 20)))
          : 0;
      if (resolvedOwnerName) {
        payload.ownerName = resolvedOwnerName;
      }
      await updateDoc(doc(db, 'rooms', roomId), payload);
      showBriefToast(
        'Annonce mise à jour',
        `« ${updates.title} » a bien été enregistrée.`,
        2000
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const handleToggleRoomVerified = async (room: Room) => {
    if (!isAdmin || !room.inFirestore) return;
    const path = `rooms/${room.id}`;
    try {
      await updateDoc(doc(db, 'rooms', room.id), {
        verifiedOnSite: !room.verifiedOnSite,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const handleDeleteRoom = async (room: Room) => {
    if (!user || !room.inFirestore) return;
    const canEdit = isAdmin || room.ownerUid === user.uid;
    if (!canEdit) return;
    const path = `rooms/${room.id}`;
    try {
      await deleteDoc(doc(db, 'rooms', room.id));
      if (privateContacts[room.id]) {
        await deleteDoc(doc(db, 'roomPrivateContacts', room.id));
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const handleSubmitInquiry = async (payload: {
    renterName: string;
    renterPhone: string;
    roomId: string;
    roomTitle: string;
    rentalDuration: RentalDuration;
    moveInNote: string;
  }): Promise<RentalInquiry> => {
    const path = 'rentalInquiries';
    if (!user) {
      throw new Error('Veuillez vous connecter pour envoyer une demande.');
    }
    const authorUid = user.uid;
    try {
      const docRef = await addDoc(collection(db, path), {
        renterName: payload.renterName,
        renterPhone: payload.renterPhone,
        roomId: payload.roomId,
        roomTitle: payload.roomTitle,
        rentalDuration: payload.rentalDuration,
        moveInNote: payload.moveInNote,
        status: 'nouveau',
        authorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const created: RentalInquiry = {
        id: docRef.id,
        renterName: payload.renterName,
        renterPhone: payload.renterPhone,
        roomId: payload.roomId,
        roomTitle: payload.roomTitle,
        rentalDuration: payload.rentalDuration,
        moveInNote: payload.moveInNote,
        status: 'nouveau',
        authorUid,
        createdAtMs: Date.now(),
      };

      const nextLocal = [created, ...localInquiries];
      setLocalInquiries(nextLocal);
      saveLocalInquiries(nextLocal);

      const renterFirstName = (
        payload.renterName.trim().split(/\s+/)[0] || 'Client'
      ).slice(0, 60);
      const safeRoomId = /^[a-zA-Z0-9_-]{1,128}$/.test(payload.roomId)
        ? payload.roomId
        : 'general';
      const safeRoomTitle = (payload.roomTitle || 'Demande de visite').trim().slice(0, 120);

      // Confirm request inside the renter's own notification bell
      try {
        await addDoc(collection(db, 'userNotifications'), {
          targetUid: authorUid,
          roomId: safeRoomId,
          roomTitle: safeRoomTitle,
          renterFirstName,
          rentalDuration: payload.rentalDuration,
          message: `Votre demande pour « ${safeRoomTitle} » est bien enregistrée. Le responsable (${COORDINATOR_WHATSAPP_DISPLAY}) vous contactera rapidement pour organiser la visite.`.slice(0, 400),
          type: 'account_notice',
          read: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Do not block inquiry confirmation if notification fails
      }

      // Notify the room provider inside their Personal Space WITHOUT exposing renter phone PII
      if (user && payload.roomId !== 'general') {
        const matchedRoom = rooms.find((r) => r.id === payload.roomId);
        if (matchedRoom?.inFirestore && matchedRoom.ownerUid && matchedRoom.ownerUid !== authorUid) {
          try {
            await addDoc(collection(db, 'userNotifications'), {
              targetUid: matchedRoom.ownerUid,
              roomId: matchedRoom.id,
              roomTitle: matchedRoom.title.slice(0, 120),
              renterFirstName,
              rentalDuration: payload.rentalDuration,
              message: `${renterFirstName} est intéressé(e) par « ${matchedRoom.title} ». Répondez via la liaison Le Labyrinthe Kolda (${COORDINATOR_WHATSAPP_DISPLAY}) — aucun contact direct n’est partagé.`.slice(0, 400),
              type: 'inquiry_interest',
              read: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Do not block inquiry confirmation if notification fails
          }
        }
      }

      return created;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  };

  const handleUpdateInquiryStatus = async (
    inquiryId: string,
    status: InquiryStatus
  ) => {
    if (!isAdmin) return;
    const path = `rentalInquiries/${inquiryId}`;
    try {
      await updateDoc(doc(db, 'rentalInquiries', inquiryId), {
        status,
        updatedAt: serverTimestamp(),
      });

      const targetInquiry = inquiries.find((inq) => inq.id === inquiryId);
      const statusMessages: Partial<Record<InquiryStatus, string>> = {
        contacte: `Votre demande pour « ${targetInquiry?.roomTitle || 'le logement'} » a été prise en charge. Notre équipe (${COORDINATOR_WHATSAPP_DISPLAY}) vous accompagne.`,
        visite_prevue: `Bonne nouvelle ! Une visite est en cours de planification pour « ${targetInquiry?.roomTitle || 'le logement'} ». Restez joignable au ${COORDINATOR_WHATSAPP_DISPLAY}.`,
        loue: `Mise à jour : la demande pour « ${targetInquiry?.roomTitle || 'le logement'} » est marquée comme louée. Merci d’avoir utilisé Le Labyrinthe Kolda !`,
      };
      const noticeBody = statusMessages[status];
      if (targetInquiry?.authorUid && noticeBody) {
        const safeRoomId = /^[a-zA-Z0-9_-]{1,128}$/.test(targetInquiry.roomId)
          ? targetInquiry.roomId
          : 'general';
        const renterFirstName = (
          targetInquiry.renterName.trim().split(/\s+/)[0] || 'Membre'
        ).slice(0, 60);
        try {
          await addDoc(collection(db, 'userNotifications'), {
            targetUid: targetInquiry.authorUid,
            roomId: safeRoomId,
            roomTitle: (targetInquiry.roomTitle || 'Suivi de demande').slice(0, 120),
            renterFirstName,
            rentalDuration: targetInquiry.rentalDuration || 'info',
            message: noticeBody.slice(0, 400),
            type: 'account_notice',
            read: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Do not block status update if renter notification fails
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const handleDeleteInquiry = async (inquiryId: string) => {
    if (!isAdmin) return;
    const path = `rentalInquiries/${inquiryId}`;
    try {
      await deleteDoc(doc(db, 'rentalInquiries', inquiryId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const scrollToInquiryForm = (room: Room) => {
    updateUserHabits((prev) => recordRoomContact(prev, room));
    setSelectedRoomForForm(room);
    setActiveView('demandes');
    requestAnimationFrame(() => {
      setTimeout(() => {
        const el = document.getElementById('louer');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth' });
        } else {
          secondaryScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }, 60);
    });
  };

  const needsProfileCompletion = Boolean(
    user && isUserVerified(user) && profileLoaded && !userProfile && !isAdmin
  );

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-lk-canvas text-lk-ink p-6">
        <div className="text-center space-y-2">
          <div className="font-display text-2xl font-bold text-lk-accent">
            Le Labyrinthe Kolda
          </div>
          <p className="text-xs text-lk-ink-muted">Chargement de votre espace...</p>
        </div>
      </div>
    );
  }

  const showWelcomeGate =
    !user || !isUserVerified(user) || needsProfileCompletion;

  const swUpdateBanner = pendingSwUpdate ? (
    <div
      role="status"
      className="fixed bottom-[76px] md:bottom-6 right-4 z-[95] flex items-center gap-3 rounded-xl bg-[#0F4C3A] px-4 py-2.5 text-xs font-medium text-white shadow-xl border border-[#FDE68A]/35"
    >
      <span>Mise à jour disponible</span>
      <button
        type="button"
        onClick={() => {
          const fn = pendingSwUpdate;
          setPendingSwUpdate(null);
          fn();
        }}
        className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#FDE68A] text-[#082B20] font-semibold rounded-lg hover:bg-[#F6D365] cursor-pointer whitespace-nowrap"
      >
        <RefreshCw className="w-3 h-3" aria-hidden="true" />
        <span>Actualiser</span>
      </button>
      <button
        type="button"
        onClick={() => setPendingSwUpdate(null)}
        aria-label="Ignorer la mise à jour pour le moment"
        className="p-0.5 text-white/75 hover:text-white cursor-pointer"
      >
        <X className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  ) : null;

  if (showWelcomeGate) {
    return (
      <>
        <WelcomeGate
          user={user}
          needsProfileCompletion={needsProfileCompletion}
          availableCount={availableCount}
          minPriceFcfa={minPriceFcfa}
          appUrl={appUrl}
          authError={authError}
          onSignInGoogle={handleSignIn}
          onCompleteRegistration={handleCompleteRegistration}
          onAuthSuccess={handleAuthSuccess}
          onSignOut={handleSignOut}
          onOpenPrivacy={() => setShowPrivacyModal(true)}
        />
        {swUpdateBanner}
        <Suspense fallback={null}>
          {showPrivacyModal && (
            <PrivacyPolicyModal
              open={showPrivacyModal}
              onClose={() => {
                setShowPrivacyModal(false);
                if (
                  typeof window !== 'undefined' &&
                  window.location.hash === '#confidentialite'
                ) {
                  window.history.replaceState(
                    null,
                    '',
                    window.location.pathname + window.location.search
                  );
                }
              }}
            />
          )}
        </Suspense>
      </>
    );
  }

  const profileDisplayName =
    [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ').trim() ||
    user.displayName ||
    'Mon profil';

  const profileInitials =
    profileDisplayName
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('') || 'LK';

  const profileSubtitle = userProfile?.phone
    ? userProfile.phone
    : getPublicDisplayEmail(user) || 'Compte vérifié';

  return (
    <div className="h-[100dvh] flex flex-col overflow-hidden bg-lk-canvas text-lk-ink">
      {/* HAUT DE PAGE FIXE : Header principal (jamais entraîné par le défilement du fil) */}
      <header className="shrink-0 relative z-40 overflow-hidden bg-[#0B3A2C] border-b border-[#FDE68A]/25 shadow-sm">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <img
            src="/logo-labyrinthe-kolda.png"
            alt=""
            className="w-full h-full object-cover object-[50%_42%] scale-125 blur-[4px] brightness-95 saturate-125 select-none"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#062118]/72 via-[#0F4C3A]/50 to-[#062118]/72" />
        </div>

        <div className="relative z-10 max-w-6xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
          {/* Left Zone: Profile Avatar + Brand Name + Notification Bell */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                showActionPreview('Ma page');
                handleOpenOwnProfilePage();
              }}
              aria-label="Ouvrir ma page personnelle"
              title="Ma page"
              className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-full overflow-hidden border-2 border-[#FDE68A]/80 shadow-md bg-[#0F4C3A] text-white flex items-center justify-center shrink-0 hover:scale-105 transition-transform cursor-pointer"
            >
              {userProfile?.photoUrl ? (
                <img
                  src={userProfile.photoUrl}
                  alt={profileDisplayName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="font-display text-xs font-semibold">{profileInitials}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => navigateToView('home')}
              title="Accueil"
              className="text-left min-w-0 cursor-pointer"
            >
              <span className="block font-display text-[1.02rem] sm:text-[1.32rem] font-bold tracking-[-0.025em] text-white leading-tight whitespace-nowrap truncate drop-shadow-[0_1px_4px_rgba(0,0,0,0.55)]">
                <em className="italic font-semibold text-[#FDE68A]">Le Labyrinthe</em>{' '}
                <span>Kolda</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                showActionPreview('Notifications');
                openProfileTab(
                  unseenPublicationsCount > 0 &&
                    unreadNotificationsCount + chatUnreadCount === 0
                    ? 'publications'
                    : 'messages'
                );
              }}
              aria-label={
                totalUnreadBadge > 0
                  ? `Notifications (${totalUnreadBadge} non lues)`
                  : 'Notifications'
              }
              title="Notifications"
              className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <Bell className="w-4 h-4 text-[#FDE68A]" aria-hidden="true" />
              {totalUnreadBadge > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#B91C1C] text-white text-[10px] font-mono font-bold flex items-center justify-center tabular-nums shadow-sm">
                  {totalUnreadBadge > 9 ? '9+' : totalUnreadBadge}
                </span>
              )}
            </button>
          </div>

          {/* Center Zone: Clean Desktop Navigation */}
          <nav
            aria-label="Navigation principale"
            className="hidden md:flex items-center gap-1 p-1 bg-black/28 backdrop-blur-sm border border-white/20 rounded-xl"
          >
            <button
              type="button"
              onClick={() => navigateToView('home')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                activeView === 'home'
                  ? 'bg-white text-[#0F4C3A] shadow-sm'
                  : 'text-white/90 hover:text-white hover:bg-white/10'
              }`}
            >
              Accueil
            </button>
            <button
              type="button"
              onClick={() => navigateToView('search')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                activeView === 'search'
                  ? 'bg-white text-[#0F4C3A] shadow-sm'
                  : 'text-white/90 hover:text-white hover:bg-white/10'
              }`}
            >
              Chercher
            </button>
            <button
              type="button"
              onClick={openPublishModal}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium rounded-lg text-[#FDE68A] hover:bg-white/12 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Publier</span>
            </button>
            <button
              type="button"
              onClick={() => openDirectChat()}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                activeView === 'chat'
                  ? 'bg-white text-[#0F4C3A] shadow-sm'
                  : 'text-white/90 hover:text-white hover:bg-white/10'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Chat</span>
              {chatUnreadCount > 0 && (
                <span className="font-mono text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-full bg-[#FDE68A] text-[#082B20]">
                  {chatUnreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => navigateToView('share')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                activeView === 'share'
                  ? 'bg-white text-[#0F4C3A] shadow-sm'
                  : 'text-white/90 hover:text-white hover:bg-white/10'
              }`}
            >
              Partager
            </button>
          </nav>

          {/* Right Zone: Single Menu Button */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => {
                showActionPreview('Menu');
                handleOpenMenuDrawer();
              }}
              aria-label="Ouvrir le menu"
              title="Menu"
              className="inline-flex items-center gap-2 min-h-[40px] px-2.5 sm:px-3.5 py-2 bg-white/92 hover:bg-white text-[#0F4C3A] text-xs font-semibold rounded-xl shadow-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              <Menu className="w-4 h-4 text-[#0F4C3A]" aria-hidden="true" />
              <span className="hidden sm:inline">Menu</span>
              {totalUnreadBadge > 0 && (
                <span className="font-mono text-[11px] font-bold text-[#0F4C3A] tabular-nums">
                  ({totalUnreadBadge})
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* BARRE D'ACCUEIL FIXE (séparée du fil d'actualité) */}
      {activeView === 'home' && (
        <section
          aria-label="Barre d'accueil et recherche rapide"
          className="shrink-0 relative z-30 bg-lk-surface border-b border-lk-border shadow-[0_4px_18px_rgba(0,0,0,0.35)]"
        >
          <div className="max-w-6xl mx-auto px-3 sm:px-6 py-1.5 sm:py-2">
            <div
              ref={heroSearchContainerRef}
              className="relative flex items-center gap-2"
            >
              {/* Search Pill (full-width single line on mobile, center flex-1 on desktop) */}
              <div className="flex items-center gap-2 flex-1 sm:order-2 min-w-0">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setHeroSearchFocused(false);
                    setShowMobileSearchMenu(false);
                    navigateToView('search');
                  }}
                  className="flex-1 min-w-0 flex items-center gap-1 bg-lk-surface-soft border border-lk-border focus-within:border-lk-accent-line focus-within:bg-lk-surface rounded-full px-1.5 sm:px-2 py-0.5 sm:py-1 transition-colors"
                >
                  <div className="relative flex-1 min-w-0">
                    <Search
                      className="w-3.5 h-3.5 text-lk-ink-subtle absolute left-2.5 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      ref={heroSearchInputRef}
                      type="search"
                      value={searchMode === 'users' ? userSearchQuery : searchRoomQuery}
                      onFocus={() => {
                        setHeroSearchFocused(true);
                        setShowMobileSearchMenu(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setHeroSearchFocused(false);
                          setShowMobileSearchMenu(false);
                        }
                      }}
                      onChange={(e) => {
                        if (searchMode === 'users') {
                          setUserSearchQuery(e.target.value);
                        } else {
                          setSearchRoomQuery(e.target.value);
                        }
                        setHeroSearchFocused(true);
                      }}
                      placeholder={
                        searchMode === 'users'
                          ? 'Rechercher un membre...'
                          : `Que recherchez-vous à Kolda, ${userProfile?.firstName || 'membre'} ?`
                      }
                      className="w-full pl-8 pr-7 py-1.5 bg-transparent text-xs sm:text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none"
                    />
                    {(searchMode === 'users' ? userSearchQuery : searchRoomQuery).length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (searchMode === 'users') setUserSearchQuery('');
                          else setSearchRoomQuery('');
                        }}
                        aria-label="Effacer la recherche"
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-lk-ink-subtle hover:text-lk-ink rounded-full cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <button
                    type="submit"
                    aria-label="Lancer la recherche"
                    className="min-h-[30px] sm:min-h-[32px] px-2 sm:px-3 py-1 bg-lk-primary hover:bg-lk-primary-hover border border-lk-accent-line/25 text-white text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center justify-center"
                  >
                    <Search className="w-3.5 h-3.5 sm:hidden" aria-hidden="true" />
                    <span className="hidden sm:inline">Chercher</span>
                  </button>
                </form>

                {/* Mobile Single-Line Filter & Map Trigger */}
                <button
                  type="button"
                  onClick={() => {
                    setHeroSearchFocused(false);
                    setShowMobileSearchMenu((prev) => !prev);
                  }}
                  aria-expanded={showMobileSearchMenu}
                  aria-label="Options de recherche et carte de Kolda"
                  className={`sm:hidden shrink-0 w-9 h-9 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                    showMobileSearchMenu || showKoldaOverview || searchMode === 'users'
                      ? 'bg-lk-primary border-lk-accent-line text-white'
                      : 'bg-lk-surface-soft border-lk-border text-lk-ink-muted hover:text-lk-ink'
                  }`}
                >
                  <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* Desktop Inline Scope Switch */}
              <div
                className="hidden sm:inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-lk-track border border-lk-border shrink-0 sm:order-1"
                role="tablist"
                aria-label="Type de recherche"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={searchMode === 'users'}
                  onClick={() => {
                    setSearchMode('users');
                    setHeroSearchFocused(true);
                    window.requestAnimationFrame(() => {
                      heroSearchInputRef.current?.focus({ preventScroll: true });
                    });
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    searchMode === 'users'
                      ? 'bg-lk-primary text-white border border-lk-accent-line/25 shadow-xs'
                      : 'text-lk-ink-muted hover:text-lk-ink'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Utilisateurs</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={searchMode === 'rooms'}
                  onClick={() => {
                    setSearchMode('rooms');
                    setHeroSearchFocused(true);
                    window.requestAnimationFrame(() => {
                      heroSearchInputRef.current?.focus({ preventScroll: true });
                    });
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    searchMode === 'rooms'
                      ? 'bg-lk-primary text-white border border-lk-accent-line/25 shadow-xs'
                      : 'text-lk-ink-muted hover:text-lk-ink'
                  }`}
                >
                  <Home className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Annonces</span>
                </button>
              </div>

              {/* Desktop Compact Kolda Map & Stats Toggle */}
              <button
                type="button"
                onClick={() => setShowKoldaOverview((v) => !v)}
                aria-expanded={showKoldaOverview}
                className={`hidden sm:inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer sm:order-3 ${
                  showKoldaOverview
                    ? 'bg-lk-primary border-lk-accent-line text-white'
                    : 'bg-lk-surface-soft border-lk-border hover:border-lk-accent-line text-lk-accent'
                }`}
                title="Afficher la carte et les informations de Kolda"
              >
                <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Carte & Infos</span>
                <span className="font-mono text-[11px] tabular-nums">
                  ({availableCount})
                </span>
                {showKoldaOverview ? (
                  <ChevronUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
              </button>

              {/* Mobile Compact Options Popover (Mode switch + Carte & Infos) */}
              {showMobileSearchMenu && (
                <div
                  role="dialog"
                  aria-label="Options de recherche"
                  className="sm:hidden absolute right-0 top-[calc(100%+6px)] z-50 w-64 bg-lk-surface border border-lk-border rounded-2xl shadow-2xl p-2.5 space-y-2"
                >
                  <div
                    className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-lk-track border border-lk-border"
                    role="tablist"
                    aria-label="Type de recherche"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={searchMode === 'rooms'}
                      onClick={() => {
                        setSearchMode('rooms');
                        setShowMobileSearchMenu(false);
                        setHeroSearchFocused(true);
                        window.requestAnimationFrame(() => {
                          heroSearchInputRef.current?.focus({ preventScroll: true });
                        });
                      }}
                      className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        searchMode === 'rooms'
                          ? 'bg-lk-primary text-white shadow-xs'
                          : 'text-lk-ink-muted hover:text-lk-ink'
                      }`}
                    >
                      <Home className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Annonces</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={searchMode === 'users'}
                      onClick={() => {
                        setSearchMode('users');
                        setShowMobileSearchMenu(false);
                        setHeroSearchFocused(true);
                        window.requestAnimationFrame(() => {
                          heroSearchInputRef.current?.focus({ preventScroll: true });
                        });
                      }}
                      className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        searchMode === 'users'
                          ? 'bg-lk-primary text-white shadow-xs'
                          : 'text-lk-ink-muted hover:text-lk-ink'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Utilisateurs</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setShowMobileSearchMenu(false);
                      setShowKoldaOverview((v) => !v);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                      showKoldaOverview
                        ? 'bg-lk-primary border-lk-accent-line text-white'
                        : 'bg-lk-surface-soft border-lk-border text-lk-ink'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-lk-accent shrink-0" aria-hidden="true" />
                      <span>Carte & Infos Kolda</span>
                    </span>
                    <span className="font-mono text-[11px] text-lk-accent tabular-nums">
                      ({availableCount})
                    </span>
                  </button>
                </div>
              )}

              {/* Floating Search Suggestions Dropdown (floats cleanly above the gliding feed) */}
              {heroSearchFocused && searchMode === 'users' && (
                <div
                  className="absolute left-0 right-0 top-full mt-2 z-50 bg-lk-surface border border-lk-border rounded-2xl shadow-2xl overflow-hidden text-left max-h-[64dvh] overflow-y-auto feed-glide-scroll"
                  role="listbox"
                  aria-label="Suggestions d'utilisateurs"
                >
                  {/* Always-Pinned Official Manager Account (medzaa98@gmail.com) */}
                  <div className="p-2 bg-lk-accent-tint/12 border-b border-lk-accent-line/25">
                    <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-lk-accent flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>Épinglé · Compte gestionnaire</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setHeroSearchFocused(false);
                        handleOpenPublisherProfile(
                          pinnedManagerUser.uid,
                          pinnedManagerUser.name,
                          true
                        );
                      }}
                      className="w-full px-2 py-2 rounded-xl bg-lk-surface-soft hover:bg-lk-track border border-lk-accent-line/25 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                    >
                      <PublisherAvatar
                        name={pinnedManagerUser.name}
                        size="sm"
                        photoUrl={pinnedManagerUser.photoUrl}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-sm font-bold text-lk-ink truncate">
                            {pinnedManagerUser.name}
                          </span>
                          <BadgeCheck
                            className="w-3.5 h-3.5 text-lk-info shrink-0"
                            aria-hidden="true"
                          />
                          <span className="px-1.5 py-0.5 rounded bg-lk-primary text-[#FDE68A] text-[9px] font-semibold shrink-0">
                            Gestionnaire
                          </span>
                        </div>
                        <p className="text-[11px] text-lk-accent font-medium truncate">
                          {ADMIN_EMAIL}
                          {pinnedManagerUser.totalRooms > 0
                            ? ` · ${pinnedManagerUser.totalRooms} ${pinnedManagerUser.totalRooms > 1 ? 'annonces' : 'annonce'}`
                            : ''}
                        </p>
                      </div>
                      <ArrowRight className="w-4 h-4 text-lk-accent shrink-0" aria-hidden="true" />
                    </button>
                  </div>

                  {userSearchResults.spellingSuggestions.length > 0 && (
                    <div className="px-3 py-2 bg-lk-surface-soft border-b border-lk-border flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.05em] text-lk-ink-muted">
                        Suggestions :
                      </span>
                      {userSearchResults.spellingSuggestions.slice(0, 4).map((sug) => (
                        <button
                          key={`hero-sug-${sug}`}
                          type="button"
                          onClick={() => setUserSearchQuery(sug)}
                          className="px-2 py-0.5 rounded-md bg-lk-surface border border-lk-accent-line/30 text-[11px] font-semibold text-lk-accent hover:bg-lk-primary hover:text-white transition-colors cursor-pointer"
                        >
                          {sug}
                        </button>
                      ))}
                    </div>
                  )}

                  {directoryLoading && searchableOtherUsers.length === 0 ? (
                    <div className="px-4 py-4 text-center text-xs text-lk-ink-muted">
                      Chargement des autres membres inscrits...
                    </div>
                  ) : userSearchResults.exactMatches.length === 0 &&
                    userSearchResults.fuzzyMatches.length === 0 ? (
                    <div className="px-4 py-4 text-center text-xs text-lk-ink-muted">
                      {userSearchQuery.trim()
                        ? `Aucun autre utilisateur trouvé pour « ${userSearchQuery.trim()} ».`
                        : 'Aucun autre membre inscrit pour le moment.'}
                    </div>
                  ) : (
                    <div className="p-2 space-y-0.5">
                      <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-lk-ink-muted">
                        {userSearchQuery.trim()
                          ? `Membres trouvés (${
                              userSearchResults.exactMatches.length +
                              userSearchResults.fuzzyMatches.length
                            })`
                          : `Tous les membres (${searchableOtherUsers.length}, sauf vous)`}
                      </p>
                      {[...userSearchResults.exactMatches, ...userSearchResults.fuzzyMatches]
                        .slice(0, 6)
                        .map(({ entry, matchType }) => (
                          <button
                            key={`hero-user-${entry.key}`}
                            type="button"
                            onClick={() => {
                              const trimmed = userSearchQuery.trim();
                              if (trimmed) {
                                updateUserHabits((prev) => recordSearchQuery(prev, trimmed));
                              }
                              setHeroSearchFocused(false);
                              handleOpenPublisherProfile(entry.uid, entry.name);
                            }}
                            className="w-full px-2 py-2 rounded-xl hover:bg-lk-surface-soft flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                          >
                            <PublisherAvatar
                              name={entry.name}
                              size="sm"
                              photoUrl={entry.photoUrl}
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-sm font-semibold text-lk-ink truncate">
                                  {entry.name}
                                </span>
                                {entry.hasVerified && (
                                  <BadgeCheck
                                    className="w-3.5 h-3.5 text-lk-info shrink-0"
                                    aria-hidden="true"
                                  />
                                )}
                                {matchType === 'suggestion' && (
                                  <span className="px-1.5 py-0.5 rounded bg-lk-warn-bg/80 border border-lk-warn-border/35 text-lk-warn-text text-[9px] font-semibold shrink-0">
                                    Proche
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-lk-ink-muted truncate">
                                {entry.roleLabel}
                                {entry.totalRooms > 0
                                  ? ` · ${entry.totalRooms} ${entry.totalRooms > 1 ? 'logements' : 'logement'}`
                                  : ''}
                                {entry.neighborhoods.length > 0
                                  ? ` · ${entry.neighborhoods.slice(0, 2).join(', ')}`
                                  : ''}
                              </p>
                            </div>
                          </button>
                        ))}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setHeroSearchFocused(false);
                      setSearchMode('users');
                      navigateToView('search');
                    }}
                    className="w-full px-4 py-2.5 bg-lk-surface-soft hover:bg-lk-track border-t border-lk-border text-xs font-semibold text-lk-accent text-center cursor-pointer transition-colors"
                  >
                    Ouvrir la recherche complète des utilisateurs ({searchableOtherUsers.length + 1})
                  </button>
                </div>
              )}

              {heroSearchFocused && searchMode === 'rooms' && (
                <div
                  className="absolute left-0 right-0 top-full mt-2 z-50 bg-lk-surface border border-lk-border rounded-2xl shadow-2xl overflow-hidden text-left max-h-[62dvh] overflow-y-auto feed-glide-scroll"
                  role="listbox"
                  aria-label="Suggestions et résultats d'annonces"
                >
                  {searchRoomQuery.trim().length === 0 ? (
                    <div className="p-3 space-y-2.5">
                      <p className="text-[11px] font-semibold text-lk-ink-muted">
                        Recherches rapides à Kolda :
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          'Sikilo',
                          'Doumassou',
                          'Chambre climatisée',
                          'Chambre ventilée',
                          'Studio meublé',
                          'Wifi',
                        ].map((chip) => (
                          <button
                            key={`quick-chip-${chip}`}
                            type="button"
                            onClick={() => setSearchRoomQuery(chip)}
                            className="px-2.5 py-1.5 rounded-lg bg-lk-surface-soft hover:bg-lk-primary border border-lk-border hover:border-lk-accent-line text-xs font-medium text-lk-ink hover:text-white transition-colors cursor-pointer"
                          >
                            {chip}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <>
                      {roomSearchRanking.spellingSuggestions.length > 0 && (
                        <div className="px-3 py-2 bg-lk-surface-soft border-b border-lk-border flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-semibold uppercase tracking-[0.05em] text-lk-ink-muted">
                            Suggestions selon l’orthographe :
                          </span>
                          {roomSearchRanking.spellingSuggestions.slice(0, 5).map((sug) => (
                            <button
                              key={`hero-room-sug-${sug}`}
                              type="button"
                              onClick={() => setSearchRoomQuery(sug)}
                              className="px-2.5 py-1 rounded-lg bg-lk-surface border border-lk-accent-line/30 text-[11px] font-semibold text-lk-accent hover:bg-lk-primary hover:text-white transition-colors cursor-pointer"
                            >
                              {sug}
                            </button>
                          ))}
                        </div>
                      )}

                      {filteredRooms.length > 0 ? (
                        <div className="p-2 space-y-0.5">
                          <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-lk-ink-muted">
                            Annonces ({filteredRooms.length})
                          </p>
                          {filteredRooms.slice(0, 5).map((room) => (
                            <button
                              key={`quick-room-${room.id}`}
                              type="button"
                              onClick={() => {
                                const trimmed = searchRoomQuery.trim();
                                if (trimmed) {
                                  updateUserHabits((prev) => recordSearchQuery(prev, trimmed));
                                }
                                setHeroSearchFocused(false);
                                handleInspectRoom(room);
                              }}
                              className="w-full px-2 py-2 rounded-xl hover:bg-lk-surface-soft flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                            >
                              <img
                                src={room.imageUrl}
                                alt={room.title}
                                referrerPolicy="no-referrer"
                                className="w-10 h-10 rounded-lg object-cover bg-lk-track shrink-0"
                              />
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-semibold text-lk-ink truncate">
                                  {room.title}
                                </p>
                                <p className="text-[11px] text-lk-ink-muted truncate tabular-nums">
                                  {room.neighborhood.split(',')[0]} ·{' '}
                                  <strong className="text-lk-accent font-semibold">
                                    {formatFcfa(room.priceMonthFcfa)}/mois
                                  </strong>
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      ) : fuzzySuggestionRooms.length > 0 ? (
                        <div className="p-2 space-y-0.5">
                          <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#FDE68A]">
                            Annonces proches selon l’orthographe ({fuzzySuggestionRooms.length})
                          </p>
                          {fuzzySuggestionRooms.slice(0, 4).map((room) => (
                            <button
                              key={`quick-fuzzy-room-${room.id}`}
                              type="button"
                              onClick={() => {
                                setHeroSearchFocused(false);
                                handleInspectRoom(room);
                              }}
                              className="w-full px-2 py-2 rounded-xl hover:bg-lk-warn-bg/45 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                            >
                              <img
                                src={room.imageUrl}
                                alt={room.title}
                                referrerPolicy="no-referrer"
                                className="w-10 h-10 rounded-lg object-cover bg-lk-track shrink-0"
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <p className="text-sm font-semibold text-lk-ink truncate">
                                    {room.title}
                                  </p>
                                  <span className="px-1.5 py-0.5 rounded bg-lk-warn-bg/80 border border-lk-warn-border/35 text-lk-warn-text text-[9px] font-semibold shrink-0">
                                    Proche
                                  </span>
                                </div>
                                <p className="text-[11px] text-lk-ink-muted truncate tabular-nums">
                                  {room.neighborhood.split(',')[0]} ·{' '}
                                  <strong className="text-lk-accent font-semibold">
                                    {formatFcfa(room.priceMonthFcfa)}/mois
                                  </strong>
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="px-4 py-4 text-center space-y-2">
                          <p className="text-xs text-lk-ink-muted">
                            Aucune annonce trouvée pour « {searchRoomQuery.trim()} ».
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setUserSearchQuery(searchRoomQuery);
                              setSearchMode('users');
                              setHeroSearchFocused(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-lk-accent-tint/12 hover:bg-lk-primary border border-lk-accent-line/25 text-lk-accent hover:text-white text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <Users className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Rechercher « {searchRoomQuery.trim()} » dans les utilisateurs</span>
                          </button>
                        </div>
                      )}
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setHeroSearchFocused(false);
                      setSearchMode('rooms');
                      navigateToView('search');
                    }}
                    className="w-full px-4 py-2.5 bg-lk-surface-soft hover:bg-lk-track border-t border-lk-border text-xs font-semibold text-lk-accent text-center cursor-pointer transition-colors"
                  >
                    Ouvrir la recherche complète ({filteredRooms.length})
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Collapsible Kolda Overview & Liaison Drawer (opens smoothly on demand without shifting feed chrome) */}
          {showKoldaOverview && (
            <div className="border-t border-lk-border bg-lk-canvas-alt max-h-[58dvh] overflow-y-auto feed-glide-scroll">
              <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 space-y-3">
                <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#082B20] via-[#0F4C3A] to-[#135E48] border border-[#1E6E56] text-white p-4 sm:p-5 shadow-sm">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                    <div className="md:col-span-7 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-medium tracking-[0.04em] text-[#A7F3D0]">
                          Bonjour {userProfile?.firstName || 'bienvenue'} · Kolda
                        </p>
                        <button
                          type="button"
                          onClick={() => setShowKoldaOverview(false)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Fermer</span>
                        </button>
                      </div>
                      <h1 className="font-display text-xl sm:text-2xl font-semibold leading-tight text-white text-balance">
                        Trouvez ou publiez un logement à{' '}
                        <em className="italic font-medium text-[#FDE68A]">Kolda</em>
                      </h1>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setShowKoldaOverview(false);
                            openPublishModal();
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 bg-[#FDE68A] hover:bg-[#F6D365] text-[#082B20] text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                        >
                          <Plus className="w-4 h-4" aria-hidden="true" />
                          <span>Publier un logement</span>
                        </button>
                        <a
                          href={buildCoordinatorContactUrl()}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 bg-[#15803D] hover:bg-[#116430] text-white text-xs font-semibold rounded-xl transition-colors tabular-nums"
                        >
                          <MessageCircle className="w-4 h-4" aria-hidden="true" />
                          <span>WhatsApp {COORDINATOR_WHATSAPP_DISPLAY}</span>
                        </a>
                        <a
                          href={buildTelHref(COORDINATOR_WHATSAPP_LOCAL)}
                          className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 bg-white/15 hover:bg-white/25 text-white text-xs font-semibold rounded-xl transition-colors tabular-nums"
                        >
                          <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Appeler</span>
                        </a>
                      </div>
                    </div>

                    <div className="md:col-span-5">
                      <div className="rounded-xl overflow-hidden border border-[#FDE68A]/35 bg-[#0B3A2C]">
                        {!heroImgFailed ? (
                          <div className="aspect-video w-full bg-[#F4EED6] p-1.5">
                            <img
                              src={HERO_IMAGE_PATH}
                              alt="Carte de la région de Kolda : Médina Yoro Foula, Kolda et Vélingara"
                              referrerPolicy="no-referrer"
                              onError={() => setHeroImgFailed(true)}
                              className="w-full h-full object-contain"
                            />
                          </div>
                        ) : (
                          <div className="aspect-video w-full flex flex-col items-center justify-center p-4 text-white/80">
                            <Building2 className="w-7 h-7 mb-1 text-[#FDE68A]" />
                            <span className="font-display text-sm">Le Labyrinthe Kolda</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Tight 4-Column KPI Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 border border-lk-border rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-lk-border bg-lk-surface overflow-hidden">
                  <div className="px-4 py-3">
                    <div className="text-[11px] text-lk-ink-muted">Disponibles</div>
                    <div className="mt-0.5 font-mono text-base font-semibold text-lk-ink tabular-nums">
                      {availableCount} / {rooms.length}
                    </div>
                  </div>
                  <div className="px-4 py-3">
                    <div className="text-[11px] text-lk-ink-muted">Loyer dès</div>
                    <div className="mt-0.5 font-mono text-base font-semibold text-lk-ink tabular-nums">
                      {formatFcfa(minPriceFcfa)}
                    </div>
                  </div>
                  <div className="px-4 py-3">
                    <div className="text-[11px] text-lk-ink-muted">Zone</div>
                    <div className="mt-0.5 text-sm font-semibold text-lk-ink">
                      Kolda · Casamance
                    </div>
                  </div>
                  <div className="px-4 py-3">
                    <div className="text-[11px] text-lk-ink-muted">Liaison WhatsApp</div>
                    <a
                      href={buildCoordinatorContactUrl()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-0.5 inline-block font-mono text-sm font-semibold text-lk-accent hover:underline tabular-nums"
                    >
                      {COORDINATOR_WHATSAPP_DISPLAY}
                    </a>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ZONE CENTRALE : FIL D'ACTUALITÉ INDÉPENDANT (défile sans jamais déplacer le haut ni le bas) */}
      <main id="top" className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {activeView === 'home' && (
          <section
            id="home-news-feed"
            className="flex-1 min-h-0 max-w-7xl w-full mx-auto px-2.5 sm:px-6 grid grid-cols-1 lg:grid-cols-12 lg:gap-7 overflow-hidden"
          >
            {/* Colonne Principale : Défilement Indépendant du Fil d'Actualité */}
            <div className="lg:col-span-8 relative h-full min-h-0">
              <div
                ref={homeFeedScrollRef}
                onScroll={(e) => {
                  const top = e.currentTarget.scrollTop;
                  setFeedScrolledDown((prev) => (top > 360 ? true : top < 160 ? false : prev));
                }}
                onTouchStart={handleFeedTouchStart}
                onTouchMove={handleFeedTouchMove}
                onTouchEnd={handleFeedTouchEnd}
                className="h-full min-h-0 overflow-y-auto overflow-x-hidden feed-glide-scroll py-2.5 sm:py-4 lg:pr-1 space-y-3.5"
              >
                {/* Pull-to-Refresh Bar right above the News Feed / First Post */}
                {(feedPullDistance > 0 || isRefreshingFeed) && (
                  <div
                    role="status"
                    aria-live="polite"
                    style={{
                      transform:
                        feedPullDistance > 0
                          ? `translate3d(0, ${Math.min(18, Math.round(feedPullDistance * 0.25))}px, 0)`
                          : undefined,
                    }}
                    className="rounded-2xl bg-lk-primary border border-lk-accent-line/25 text-white px-4 py-3 flex items-center justify-center gap-2.5 text-xs font-semibold shadow-md transition-transform"
                  >
                    <RefreshCw
                      className={`w-4 h-4 text-[#FDE68A] ${isRefreshingFeed ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>
                      {isRefreshingFeed
                        ? 'Actualisation du fil et recalcul des suggestions...'
                        : feedPullDistance >= 54
                          ? 'Relâchez pour actualiser le fil d’actualité'
                          : 'Tirez vers le bas pour actualiser le fil'}
                    </span>
                  </div>
                )}

                {/* Borderless Instagram-style Stories Tray */}
                <section
                  aria-label="Stories des membres"
                  className="-mx-2.5 sm:mx-0 px-3 sm:px-0.5 pb-3 border-b border-lk-border"
                >
                    <div className="flex items-center justify-between gap-2 mb-2 px-0.5">
                      <div className="flex items-center gap-1.5">
                        <Film className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                        <h3 className="text-xs font-bold text-lk-ink">
                          Stories 24 h
                        </h3>
                        {storyGroups.length > 0 && (
                          <span className="text-[11px] font-semibold text-lk-accent tabular-nums">
                            · {storyGroups.length}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={handleOpenCreateStory}
                        className="text-[11px] font-semibold text-lk-accent hover:underline cursor-pointer"
                      >
                        + Ajouter une story
                      </button>
                    </div>

                    <div className="flex items-start gap-3 overflow-x-auto pb-1 no-scrollbar scroll-smooth">
                      {/* Own Story / Create Story Tile (WhatsApp Mon statut style) */}
                      <div className="flex flex-col items-center gap-1.5 shrink-0 w-[68px]">
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => {
                              if (myActiveStories.length > 0 && user) {
                                handleOpenStoriesForAuthor(user.uid);
                              } else {
                                handleOpenCreateStory();
                              }
                            }}
                            className="transition-transform active:scale-95 cursor-pointer flex items-center justify-center rounded-full"
                            aria-label={
                              myActiveStories.length > 0
                                ? `Voir mon statut (${myActiveStories.length})`
                                : 'Créer une story'
                            }
                          >
                            <StorySegmentedRing
                              stories={myActiveStories}
                              viewedByMeSet={storyViewsSummary.viewedByMeSet}
                              isOwn
                            >
                              {userProfile?.photoUrl || user?.photoURL ? (
                                <img
                                  src={userProfile?.photoUrl || user?.photoURL || ''}
                                  alt={profileDisplayName}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full rounded-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full rounded-full bg-lk-accent-tint/15 text-lk-accent flex items-center justify-center">
                                  <Plus className="w-5 h-5" aria-hidden="true" />
                                </div>
                              )}
                            </StorySegmentedRing>
                          </button>
                          <button
                            type="button"
                            onClick={handleOpenCreateStory}
                            aria-label="Publier une nouvelle story"
                            className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-lk-primary hover:bg-lk-primary-hover text-white border-2 border-lk-surface flex items-center justify-center shadow cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        <span className="text-[11px] font-medium text-lk-ink truncate w-full text-center">
                          {myActiveStories.length > 0 ? 'Mon statut' : 'Créer'}
                        </span>
                      </div>

                      {/* Active Creator Story Rings (strictly ONE block per person, WhatsApp segmented ring) */}
                      {storyGroups
                        .filter((g) => !user || g.authorUid !== user.uid)
                        .map((group) => (
                          <button
                            key={`story-ring-${group.authorUid}`}
                            type="button"
                            onClick={() => handleOpenStoriesForAuthor(group.authorUid)}
                            className="flex flex-col items-center gap-1.5 shrink-0 w-[68px] group cursor-pointer"
                            aria-label={`Voir ${
                              group.stories.length > 1
                                ? `les ${group.stories.length} stories`
                                : 'la story'
                            } de ${group.authorName}`}
                          >
                            <div className="transition-transform group-hover:scale-[1.03] group-active:scale-95">
                              <StorySegmentedRing
                                stories={group.stories}
                                viewedByMeSet={storyViewsSummary.viewedByMeSet}
                              >
                                <PublisherAvatar
                                  name={group.authorName}
                                  size="md"
                                  photoUrl={group.authorPhotoUrl}
                                />
                              </StorySegmentedRing>
                            </div>
                            <span
                              className={`text-[11px] truncate w-full text-center ${
                                group.hasUnseen
                                  ? 'font-semibold text-lk-ink'
                                  : 'font-normal text-lk-ink-muted'
                              }`}
                            >
                              {group.authorName.split(/\s+/)[0] || group.authorName}
                            </span>
                          </button>
                        ))}
                    </div>
                  </section>

                  {/* Instagram-style Underline Feed Mode Switcher */}
                  <div
                    className="-mx-2.5 sm:mx-0 px-2 sm:px-0 flex items-center justify-between sm:justify-start sm:gap-5 border-b border-lk-border overflow-x-auto no-scrollbar"
                    role="tablist"
                    aria-label="Filtrer le fil d’actualité"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={feedMode === 'for_you'}
                      onClick={() => {
                        setFeedMode('for_you');
                        setFeedVisibleCount(10);
                        scrollHomeFeedToTop('smooth');
                      }}
                      className={`inline-flex items-center gap-1.5 px-2 sm:px-1 pb-2.5 pt-1 text-xs font-semibold border-b-2 -mb-px transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        feedMode === 'for_you'
                          ? 'text-lk-ink border-lk-accent'
                          : 'text-lk-ink-muted border-transparent hover:text-lk-ink'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Pour vous</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={feedMode === 'following'}
                      onClick={() => {
                        setFeedMode('following');
                        setFeedVisibleCount(10);
                        scrollHomeFeedToTop('smooth');
                      }}
                      className={`inline-flex items-center gap-1.5 px-2 sm:px-1 pb-2.5 pt-1 text-xs font-semibold border-b-2 -mb-px transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        feedMode === 'following'
                          ? 'text-lk-ink border-lk-accent'
                          : 'text-lk-ink-muted border-transparent hover:text-lk-ink'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        Suivis
                        {habitInsights.followedCount > 0 ? ` (${habitInsights.followedCount})` : ''}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={feedMode === 'nearby'}
                      onClick={() => {
                        setFeedMode('nearby');
                        if (!userCoords && !locatingUser) {
                          handleLocateUser();
                        }
                        setFeedVisibleCount(10);
                        scrollHomeFeedToTop('smooth');
                      }}
                      className={`inline-flex items-center gap-1.5 px-2 sm:px-1 pb-2.5 pt-1 text-xs font-semibold border-b-2 -mb-px transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        feedMode === 'nearby'
                          ? 'text-lk-ink border-lk-accent'
                          : 'text-lk-ink-muted border-transparent hover:text-lk-ink'
                      }`}
                    >
                      <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{locatingUser ? 'Secteur…' : 'Mon secteur'}</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={feedMode === 'recent'}
                      onClick={() => {
                        setFeedMode('recent');
                        setFeedVisibleCount(10);
                        scrollHomeFeedToTop('smooth');
                      }}
                      className={`inline-flex items-center gap-1.5 px-2 sm:px-1 pb-2.5 pt-1 text-xs font-semibold border-b-2 -mb-px transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        feedMode === 'recent'
                          ? 'text-lk-ink border-lk-accent'
                          : 'text-lk-ink-muted border-transparent hover:text-lk-ink'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Récents</span>
                    </button>
                  </div>

                  {locationNotice && (
                    <p className="text-xs text-lk-accent font-medium" role="status">
                      {locationNotice}
                    </p>
                  )}

                  {/* Instagram News Feed Stream */}
                  {feedMode === 'following' && activeHomeFeedEntries.length === 0 ? (
                    <div className="p-8 text-center bg-lk-surface border border-lk-border rounded-2xl">
                      <div className="w-11 h-11 mx-auto mb-3 rounded-xl bg-lk-accent-tint/15 text-lk-accent flex items-center justify-center">
                        <Users className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <p className="text-sm font-semibold text-lk-ink">
                        Aucune publication de vos suivis pour le moment
                      </p>
                      <p className="text-xs text-lk-ink-muted mt-1 max-w-md mx-auto">
                        Appuyez sur <span className="font-semibold text-lk-ink">Suivre</span> sur un membre ou un propriétaire pour voir ses publications et activités ici.
                      </p>
                      <button
                        type="button"
                        onClick={() => setFeedMode('for_you')}
                        className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 bg-lk-primary hover:bg-lk-primary-hover border border-lk-accent-line/25 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Revenir à Pour vous</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3 sm:space-y-5">
                      {activeHomeFeedEntries.slice(0, feedVisibleCount).map(({ room, reason }, idx) => {
                        const canManage = Boolean(
                          user && room.inFirestore && (isAdmin || room.ownerUid === user.uid)
                        );
                        const canFollowOwner = Boolean(
                          user && room.ownerUid && room.ownerUid !== user.uid
                        );
                        return (
                          <div key={`feed-wrap-${feedMode}-${room.id}`} className="space-y-3 sm:space-y-5">
                            <FacebookFeedPost
                              room={room}
                              appUrl={appUrl}
                              isAdmin={isAdmin}
                              canManage={canManage}
                              currentUserUid={user?.uid}
                              publisherPhotoUrl={ownerPhotoMap[room.ownerUid || '']}
                              publisherNeighborhood={ownerNeighborhoodMap[room.ownerUid || '']}
                              proximityLabel={roomProximityMap[room.id]?.proximityLabel}
                              recommendationReason={reason}
                              isRecent={recentIdsSet.has(room.id)}
                              isFirstPost={idx === 0}
                              isLiked={likedRoomSet.has(room.id)}
                              isSaved={savedRoomSet.has(room.id)}
                              hasActiveStory={Boolean(
                                room.ownerUid && storiesByAuthorUid[room.ownerUid]?.length
                              )}
                              likeCount={socialStats.likesCountByRoomId[room.id] ?? 0}
                              shareCount={socialStats.sharesCountByRoomId[room.id] ?? 0}
                              isFollowingOwner={Boolean(
                                room.ownerUid && followedOwnerSet.has(room.ownerUid)
                              )}
                              canFollowOwner={canFollowOwner}
                              onToggleFollowOwner={handleToggleFollowOwner}
                              onOpenPublisherProfile={handleOpenPublisherProfile}
                              onOpenAuthorStory={handleOpenStoriesForAuthor}
                              onAdminChatOwner={handleAdminChatOwner}
                              onEdit={handleEditRoom}
                              onContactTrack={handleTrackContact}
                              onToggleLike={handleToggleLikeRoom}
                              onToggleSave={handleToggleSaveRoom}
                              onShare={handleShareRoom}
                              onDwell={(r, ms) => handleRoomDwell(r, ms, 'feed')}
                              onInspect={handleInspectRoom}
                              onRentRequest={scrollToInquiryForm}
                              onOpenChat={openDirectChat}
                              onToggleAvailability={handleToggleRoomAvailability}
                              onToggleVerified={isAdmin ? handleToggleRoomVerified : undefined}
                              onDelete={handleDeleteRoom}
                            />

                            {/* Mobile inline Instagram-style Suggestions reel after 1st feed post */}
                            {idx === 0 && (
                              <div className="lg:hidden -mx-2.5 px-3.5 py-3.5 bg-lk-surface-soft/55 border-y border-lk-border space-y-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <Compass className="w-4 h-4 text-lk-accent shrink-0" aria-hidden="true" />
                                    <h3 className="text-xs font-bold text-lk-ink truncate">
                                      Suggestions pour vous
                                    </h3>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={handleToggleSmartSuggestions}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                                      userHabits.smartSuggestionsEnabled
                                        ? 'bg-lk-primary border border-lk-accent-line/25 text-white'
                                        : 'bg-lk-track text-lk-ink-muted'
                                    }`}
                                  >
                                    {userHabits.smartSuggestionsEnabled ? 'Activées' : 'Activer'}
                                  </button>
                                </div>

                                {userHabits.smartSuggestionsEnabled && (
                                  <>
                                    <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                                      {(
                                        [
                                          { id: 'all', label: 'Tout' },
                                          { id: 'behavior', label: 'Comportement' },
                                          { id: 'sector', label: 'Secteur' },
                                          { id: 'friends', label: 'Amis & suivis' },
                                          { id: 'apk', label: 'Activité APK' },
                                        ] as const
                                      ).map((t) => (
                                        <button
                                          key={`mob-sug-tab-${t.id}`}
                                          type="button"
                                          onClick={() => setSuggestionTrack(t.id)}
                                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                                            suggestionTrack === t.id
                                              ? 'bg-lk-accent-tint/15 text-lk-accent'
                                              : 'text-lk-ink-muted hover:bg-lk-surface-soft'
                                          }`}
                                        >
                                          {t.label}
                                        </button>
                                      ))}
                                    </div>

                                    {activeSuggestionRooms.length > 0 ? (
                                      <div className="flex gap-3 overflow-x-auto pb-1">
                                        {activeSuggestionRooms.slice(0, 5).map(({ room: sugRoom, reason: sugReason }) => (
                                          <button
                                            key={`mob-sug-room-${sugRoom.id}`}
                                            type="button"
                                            onClick={() => handleInspectRoom(sugRoom)}
                                            className="w-56 shrink-0 rounded-xl border border-lk-border bg-lk-surface-soft hover:bg-lk-track overflow-hidden text-left transition-colors cursor-pointer"
                                          >
                                            <img
                                              src={sugRoom.imageUrl}
                                              alt={sugRoom.title}
                                              referrerPolicy="no-referrer"
                                              className="w-full h-28 object-cover"
                                            />
                                            <div className="p-2.5 space-y-1">
                                              <p className="text-xs font-bold text-lk-ink truncate">
                                                {sugRoom.title}
                                              </p>
                                              <p className="text-[11px] font-mono font-semibold text-lk-accent tabular-nums">
                                                {formatFcfa(sugRoom.priceMonthFcfa)}/mois
                                              </p>
                                              <p className="text-[10px] text-lk-ink-muted truncate">
                                                {sugReason || sugRoom.neighborhood}
                                              </p>
                                            </div>
                                          </button>
                                        ))}
                                      </div>
                                    ) : (
                                      <p className="text-xs text-lk-ink-muted">
                                        Suivez des membres ou parcourez quelques annonces pour enrichir cet onglet.
                                      </p>
                                    )}

                                    {smartSuggestions.suggestedUsers.length > 0 && (
                                      <div className="pt-2 border-t border-lk-border space-y-2">
                                        <p className="text-[11px] font-semibold text-lk-ink-muted">
                                          Amis & membres dans votre secteur
                                        </p>
                                        <div className="flex gap-2.5 overflow-x-auto pb-1">
                                          {smartSuggestions.suggestedUsers.slice(0, 5).map(({ user: sugUser, reason: uReason }) => (
                                            <div
                                              key={`mob-sug-user-${sugUser.uid}`}
                                              className="w-44 shrink-0 p-2.5 rounded-xl border border-lk-border bg-lk-surface-soft flex flex-col gap-2"
                                            >
                                              <button
                                                type="button"
                                                onClick={() => handleOpenPublisherProfile(sugUser.uid, sugUser.name)}
                                                className="flex items-center gap-2 text-left cursor-pointer"
                                              >
                                                <PublisherAvatar
                                                  name={sugUser.name}
                                                  size="sm"
                                                  photoUrl={sugUser.photoUrl}
                                                />
                                                <div className="min-w-0">
                                                  <p className="text-xs font-bold text-lk-ink truncate">
                                                    {sugUser.name}
                                                  </p>
                                                  <p className="text-[10px] text-lk-ink-muted truncate">
                                                    {uReason}
                                                  </p>
                                                </div>
                                              </button>
                                              <FollowOwnerButton
                                                ownerUid={sugUser.uid}
                                                ownerName={sugUser.name}
                                                isFollowing={followedOwnerSet.has(sugUser.uid)}
                                                onToggle={handleToggleFollowOwner}
                                                size="sm"
                                                fullWidth
                                              />
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    )}
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Behavioral Profile Summary Strip (positioned cleanly below feed posts) */}
                  {habitInsights.hasInsights && habitInsightParts.length > 0 && (
                    <div className="px-3.5 py-2.5 bg-lk-accent-tint/12 border border-lk-accent-line/25 rounded-xl flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-start sm:items-center gap-2 min-w-0">
                        <Sparkles className="w-3.5 h-3.5 text-lk-accent shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                        <p className="text-[11px] sm:text-xs text-lk-ink leading-snug">
                          <span className="font-semibold text-lk-accent">Analyse active :</span>{' '}
                          <span className="text-lk-ink-muted">{habitInsightParts.join(' · ')}</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleResetHabits}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-lk-ink-muted hover:text-lk-accent rounded-lg hover:bg-lk-surface-soft transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        title="Réinitialiser les préférences apprises sur cet appareil"
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        <span>Réinitialiser</span>
                      </button>
                    </div>
                  )}

                  {/* Feed Load More + Full Catalog CTA */}
                  <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                    {activeHomeFeedEntries.length > feedVisibleCount && (
                      <button
                        type="button"
                        onClick={() => setFeedVisibleCount((c) => c + 8)}
                        className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 bg-lk-primary hover:bg-lk-primary-hover border border-lk-accent-line/25 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                      >
                        <span>
                          Afficher plus d’annonces ({activeHomeFeedEntries.length - feedVisibleCount} restantes)
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => navigateToView('search')}
                      className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 bg-lk-surface border border-lk-border hover:border-lk-accent-line text-lk-ink text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                    >
                      <Search className="w-4 h-4 text-lk-accent" aria-hidden="true" />
                      <span>Rechercher utilisateurs & annonces</span>
                    </button>
                  </div>
                </div>

                {/* Bouton discret de retour rapide en haut du fil */}
                {feedScrolledDown && (
                  <button
                    type="button"
                    onClick={() => scrollHomeFeedToTop('smooth')}
                    aria-label="Revenir au début du fil d’actualité"
                    className="absolute bottom-3 right-3 z-20 inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-full bg-lk-primary/95 hover:bg-lk-primary-hover text-white text-xs font-semibold shadow-lg border border-[#FDE68A]/35 backdrop-blur-sm transition-transform cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5 text-[#FDE68A]" aria-hidden="true" />
                    <span>Haut du fil</span>
                  </button>
                )}
              </div>

              {/* Colonne Compagnon Droite (Défilement indépendant sur ordinateur) */}
              <aside className="hidden lg:block lg:col-span-4 h-full min-h-0 overflow-y-auto feed-glide-scroll py-5 pl-1 space-y-4">
                {/* Compact Kolda Map & Liaison Card */}
                <div className="bg-gradient-to-br from-[#082B20] to-[#0F4C3A] border border-[#1E6E56] rounded-2xl p-4 text-white space-y-3 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[10.5px] font-medium text-[#A7F3D0]">
                        Kolda · Casamance
                      </p>
                      <h3 className="font-display text-base font-semibold text-white leading-tight">
                        Logements vérifiés à Kolda
                      </h3>
                    </div>
                    <span className="font-mono text-xs font-bold text-[#FDE68A] tabular-nums">
                      {availableCount}/{rooms.length}
                    </span>
                  </div>

                  {!heroImgFailed && (
                    <div className="aspect-video w-full rounded-xl overflow-hidden bg-[#F4EED6] p-1 border border-[#FDE68A]/30">
                      <img
                        src={HERO_IMAGE_PATH}
                        alt="Carte de Kolda : Médina Yoro Foula, Kolda et Vélingara"
                        referrerPolicy="no-referrer"
                        onError={() => setHeroImgFailed(true)}
                        className="w-full h-full object-contain"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-xl bg-white/10 px-3 py-2">
                      <div className="text-[10px] text-[#A7F3D0]">Loyer dès</div>
                      <div className="font-mono font-semibold text-white tabular-nums">
                        {formatFcfa(minPriceFcfa)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white/10 px-3 py-2">
                      <div className="text-[10px] text-[#A7F3D0]">WhatsApp direct</div>
                      <div className="font-mono font-semibold text-[#FDE68A] tabular-nums">
                        {COORDINATOR_WHATSAPP_DISPLAY}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => openDirectChat()}
                      className="min-h-[36px] px-2 py-1.5 rounded-xl bg-[#FFFFFF] text-[#0F4C3A] hover:bg-[#ECF3EF] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <MessageSquare className="w-3 h-3" aria-hidden="true" />
                      <span>Chat</span>
                    </button>
                    <a
                      href={buildCoordinatorContactUrl()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-2 py-1.5 rounded-xl bg-[#15803D] hover:bg-[#116430] text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1"
                    >
                      <MessageCircle className="w-3 h-3" aria-hidden="true" />
                      <span>WhatsApp</span>
                    </a>
                    <a
                      href={buildTelHref(COORDINATOR_WHATSAPP_LOCAL)}
                      className="min-h-[36px] px-2 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1"
                    >
                      <Phone className="w-3 h-3" aria-hidden="true" />
                      <span>Appeler</span>
                    </a>
                  </div>
                </div>

                <div className="bg-lk-surface border border-lk-border rounded-2xl p-4 space-y-3.5 shadow-[0_2px_14px_rgba(0,0,0,0.3)]">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-lk-ink flex items-center gap-1.5">
                          <Compass className="w-4 h-4 text-lk-accent" aria-hidden="true" />
                          <span>Suggestions intelligentes</span>
                        </h3>
                        <p className="text-[11px] text-lk-ink-muted mt-0.5 leading-snug">
                          Analyse en temps réel de vos recherches, temps d’attention, secteur, activité APK et amis suivis.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleToggleSmartSuggestions}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer transition-colors ${
                          userHabits.smartSuggestionsEnabled
                            ? 'bg-lk-primary border border-lk-accent-line/25 text-white'
                            : 'bg-lk-track text-lk-ink-muted hover:text-lk-ink'
                        }`}
                      >
                        {userHabits.smartSuggestionsEnabled ? 'Activées' : 'Activer'}
                      </button>
                    </div>

                    {userHabits.smartSuggestionsEnabled ? (
                      <>
                        {/* Multi-criteria Recommendation Track Selector */}
                        <div className="flex flex-wrap gap-1 p-1 bg-lk-track rounded-xl border border-lk-border">
                          {(
                            [
                              { id: 'all', label: 'Tout' },
                              { id: 'behavior', label: 'Comportement' },
                              { id: 'sector', label: 'Secteur' },
                              { id: 'friends', label: 'Amis & suivis' },
                              { id: 'apk', label: 'Activité APK' },
                            ] as const
                          ).map((t) => (
                            <button
                              key={`desk-sug-tab-${t.id}`}
                              type="button"
                              onClick={() => setSuggestionTrack(t.id)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                                suggestionTrack === t.id
                                  ? 'bg-lk-surface text-lk-accent border border-lk-accent-line/25 shadow-xs'
                                  : 'text-lk-ink-muted hover:text-lk-ink'
                              }`}
                            >
                              {t.label}
                            </button>
                          ))}
                        </div>

                        {/* Recommended Announcements */}
                        <div className="space-y-2">
                          {activeSuggestionRooms.length === 0 ? (
                            <p className="text-xs text-lk-ink-muted py-3 text-center">
                              Consultez des annonces ou suivez des membres pour affiner cet onglet.
                            </p>
                          ) : (
                            activeSuggestionRooms.slice(0, 4).map(({ room: sugRoom, reason: sugReason }) => (
                              <button
                                key={`desk-sug-room-${sugRoom.id}`}
                                type="button"
                                onClick={() => handleInspectRoom(sugRoom)}
                                className="w-full p-2 rounded-xl border border-lk-border hover:border-lk-accent-line/45 bg-lk-surface-soft hover:bg-lk-track flex items-center gap-2.5 text-left transition-all cursor-pointer"
                              >
                                <img
                                  src={sugRoom.imageUrl}
                                  alt={sugRoom.title}
                                  referrerPolicy="no-referrer"
                                  className="w-12 h-12 rounded-lg object-cover shrink-0 bg-lk-track"
                                />
                                <div className="flex-1 min-w-0">
                                  <p className="text-xs font-bold text-lk-ink truncate">
                                    {sugRoom.title}
                                  </p>
                                  <p className="text-[11px] font-mono font-semibold text-lk-accent tabular-nums">
                                    {formatFcfa(sugRoom.priceMonthFcfa)}/mois · {sugRoom.neighborhood.split(',')[0]}
                                  </p>
                                  <p className="text-[10.5px] text-lk-ink-muted truncate">
                                    {sugReason || 'Sélection pour vous'}
                                  </p>
                                </div>
                              </button>
                            ))
                          )}
                        </div>

                        {/* Suggested Friends & Members to Follow in Sector */}
                        {smartSuggestions.suggestedUsers.length > 0 && (
                          <div className="pt-3 border-t border-lk-border space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-lk-ink">
                                Personnes & amis à suivre
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setSearchMode('users');
                                  navigateToView('search');
                                }}
                                className="text-[11px] font-semibold text-lk-accent hover:underline cursor-pointer"
                              >
                                Voir tout
                              </button>
                            </div>
                            <div className="space-y-2">
                              {smartSuggestions.suggestedUsers.slice(0, 4).map(({ user: sugUser, reason: uReason }) => (
                                <div
                                  key={`desk-sug-user-${sugUser.uid}`}
                                  className="flex items-center justify-between gap-2"
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleOpenPublisherProfile(sugUser.uid, sugUser.name)}
                                    className="flex items-center gap-2 min-w-0 text-left cursor-pointer group/su"
                                  >
                                    <PublisherAvatar
                                      name={sugUser.name}
                                      size="sm"
                                      photoUrl={sugUser.photoUrl}
                                    />
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold text-lk-ink group-hover/su:text-lk-accent truncate">
                                        {sugUser.name}
                                      </p>
                                      <p className="text-[10.5px] text-lk-ink-muted truncate">
                                        {uReason}
                                      </p>
                                    </div>
                                  </button>
                                  <FollowOwnerButton
                                    ownerUid={sugUser.uid}
                                    ownerName={sugUser.name}
                                    isFollowing={followedOwnerSet.has(sugUser.uid)}
                                    onToggle={handleToggleFollowOwner}
                                    size="sm"
                                  />
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <p className="text-xs text-lk-ink-muted py-2">
                        Les suggestions intelligentes sont en pause. Appuyez sur « Activer » pour recevoir des recommandations selon vos recherches et votre secteur.
                      </p>
                    )}
                  </div>

                  {/* Quick 2-Card Shortcut Strip */}
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => navigateToView('demandes')}
                      className="w-full p-4 bg-lk-surface border border-lk-border hover:border-lk-accent-line/45 rounded-2xl text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-lk-accent-tint/15 text-lk-accent flex items-center justify-center shrink-0">
                          <MessageCircle className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-lk-ink">
                            Faire une demande de visite
                          </div>
                          <div className="text-[11px] text-lk-ink-muted truncate">
                            Laissez votre numéro ou suivez vos demandes
                          </div>
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-lk-ink-subtle shrink-0" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => navigateToView('share')}
                      className="w-full p-4 bg-lk-surface border border-lk-border hover:border-lk-accent-line/45 rounded-2xl text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-lk-accent-tint/15 text-lk-accent flex items-center justify-center shrink-0">
                          <Share2 className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-lk-ink">
                            Télécharger & Partager l’appli
                          </div>
                          <div className="text-[11px] text-lk-ink-muted truncate">
                            WhatsApp, Facebook, TikTok, Instagram
                          </div>
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-lk-ink-subtle shrink-0" aria-hidden="true" />
                    </button>
                  </div>
              </aside>
          </section>
        )}

        {(activeView === 'search' ||
          activeView === 'saved' ||
          activeView === 'demandes' ||
          activeView === 'share') && (
          <div
            ref={secondaryScrollRef}
            className="flex-1 min-h-0 overflow-y-auto feed-glide-scroll"
          >
        {activeView === 'search' && (
          <section id="chambres" className="py-6 sm:py-10 bg-lk-canvas min-h-[60vh]">
            <div className="max-w-6xl mx-auto px-4 sm:px-6">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-lk-accent mb-1">
                    Recherche complète · Le Labyrinthe Kolda
                  </p>
                  <h1 className="font-display text-2xl sm:text-3xl font-semibold text-lk-ink tracking-[-0.02em]">
                    {searchMode === 'users' ? (
                      <>
                        Rechercher un <em className="italic font-medium text-lk-accent">utilisateur</em>
                      </>
                    ) : (
                      <>
                        Rechercher une <em className="italic font-medium text-lk-accent">annonce</em>
                      </>
                    )}
                  </h1>
                </div>

                <button
                  type="button"
                  onClick={openPublishModal}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 bg-lk-primary hover:bg-lk-primary-hover border border-lk-accent-line/25 text-white text-xs font-medium rounded-xl transition-colors cursor-pointer whitespace-nowrap self-start md:self-auto"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Publier un logement</span>
                </button>
              </div>

              {authError && (
                <p className="mt-3 text-xs text-lk-danger-text" role="alert">
                  {authError}
                </p>
              )}

              {/* Two Clear Search Options */}
              <div
                role="tablist"
                aria-label="Options de recherche"
                className="mt-5 grid grid-cols-2 gap-2 p-1.5 bg-lk-track rounded-2xl border border-lk-border"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={searchMode === 'users'}
                  onClick={() => setSearchMode('users')}
                  className={`min-h-[46px] px-3 sm:px-4 py-2.5 rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                    searchMode === 'users'
                      ? 'bg-lk-surface text-lk-accent shadow-sm border border-lk-accent-line/25'
                      : 'text-lk-ink-muted hover:text-lk-ink'
                  }`}
                >
                  <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">1 · Utilisateurs</span>
                  <span className="px-1.5 py-0.5 rounded-md bg-lk-accent-tint/15 text-lk-accent font-mono text-[11px] tabular-nums shrink-0">
                    {searchableOtherUsers.length + 1}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={searchMode === 'rooms'}
                  onClick={() => setSearchMode('rooms')}
                  className={`min-h-[46px] px-3 sm:px-4 py-2.5 rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                    searchMode === 'rooms'
                      ? 'bg-lk-surface text-lk-accent shadow-sm border border-lk-accent-line/25'
                      : 'text-lk-ink-muted hover:text-lk-ink'
                  }`}
                >
                  <Home className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">2 · Annonces</span>
                  <span className="px-1.5 py-0.5 rounded-md bg-lk-accent-tint/15 text-lk-accent font-mono text-[11px] tabular-nums shrink-0">
                    {rooms.length}
                  </span>
                </button>
              </div>

              {/* OPTION 1: ALL USERS IN DATABASE + ALWAYS-PINNED MANAGER ACCOUNT */}
              {searchMode === 'users' ? (
                <div className="mt-5 space-y-4">
                  {/* Pinned Official Manager Card (medzaa98@gmail.com) */}
                  <div className="rounded-2xl border border-lk-accent-line/35 bg-gradient-to-r from-lk-accent-tint/15 via-lk-surface to-lk-warn-bg/45 p-4 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-lk-primary text-[#FDE68A] text-[11px] font-semibold tracking-[0.02em]">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Compte gestionnaire épinglé · {ADMIN_EMAIL}</span>
                      </span>
                      <span className="text-[11px] font-medium text-lk-accent">
                        Toujours accessible en haut de la recherche
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          handleOpenPublisherProfile(
                            pinnedManagerUser.uid,
                            pinnedManagerUser.name,
                            true
                          )
                        }
                        className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer group"
                      >
                        <PublisherAvatar
                          name={pinnedManagerUser.name}
                          size="md"
                          photoUrl={pinnedManagerUser.photoUrl}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-sm sm:text-base font-bold text-lk-ink group-hover:text-lk-accent truncate transition-colors">
                              {pinnedManagerUser.name}
                            </span>
                            <BadgeCheck
                              className="w-4 h-4 text-lk-info shrink-0"
                              aria-hidden="true"
                            />
                          </div>
                          <p className="text-xs text-lk-ink-muted truncate">
                            Gestionnaire officiel · {ADMIN_EMAIL}
                            {pinnedManagerUser.totalRooms > 0
                              ? ` · ${pinnedManagerUser.totalRooms} ${pinnedManagerUser.totalRooms > 1 ? 'logements' : 'logement'}`
                              : ''}
                          </p>
                          {pinnedManagerUser.neighborhoods.length > 0 && (
                            <p className="text-[11px] text-lk-accent truncate mt-0.5">
                              {pinnedManagerUser.neighborhoods.slice(0, 3).join(', ')}
                            </p>
                          )}
                        </div>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenPublisherProfile(
                              pinnedManagerUser.uid,
                              pinnedManagerUser.name,
                              true
                            )
                          }
                          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-lk-surface-soft border border-lk-accent-line/30 hover:border-lk-accent-line text-xs font-semibold text-lk-accent inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <span>Voir le profil</span>
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        {!isAdmin && (
                          <button
                            type="button"
                            onClick={() => openDirectChat()}
                            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-lk-primary hover:bg-lk-primary-hover border border-lk-accent-line/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Chat direct</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-lk-border bg-lk-surface p-4 space-y-3 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-lk-ink-muted">
                        Tous les utilisateurs inscrits (<strong className="text-lk-ink">{searchableOtherUsers.length}</strong> membres + gestionnaire épinglé), avec suggestions d’orthographe.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {isAdmin && missingPublicDirectoryCount > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleSyncMissingPublicProfiles(false)}
                            disabled={syncingPublicDirectory}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-lk-primary hover:bg-lk-primary-hover border border-lk-accent-line/25 text-white text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60"
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${syncingPublicDirectory ? 'animate-spin' : ''}`}
                              aria-hidden="true"
                            />
                            <span>
                              {syncingPublicDirectory
                                ? 'Synchronisation...'
                                : `Rendre publics ${missingPublicDirectoryCount} anciens comptes`}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void loadFullUserDirectory(true)}
                          disabled={directoryLoading}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-lk-surface-soft border border-lk-border hover:border-lk-accent-line text-xs font-medium text-lk-ink transition-colors cursor-pointer disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 text-lk-accent ${directoryLoading ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          <span>{directoryLoading ? 'Chargement...' : 'Actualiser'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                      <div className="relative flex-1">
                        <Search
                          className="w-4 h-4 text-lk-ink-subtle absolute left-3 top-1/2 -translate-y-1/2"
                          aria-hidden="true"
                        />
                        <input
                          type="search"
                          value={userSearchQuery}
                          onChange={(e) => setUserSearchQuery(e.target.value)}
                          placeholder="Tapez un nom ou prénom (ex: Mamadou, Diallo, Sidi...)..."
                          className="w-full pl-9 pr-9 py-2.5 bg-lk-surface-soft border border-lk-border rounded-xl text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:bg-lk-surface focus:border-lk-accent-line"
                        />
                        {userSearchQuery.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setUserSearchQuery('')}
                            aria-label="Effacer le nom"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-lk-ink-subtle hover:text-lk-ink cursor-pointer"
                          >
                            <X className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      <select
                        aria-label="Filtrer par profil"
                        value={userRoleFilter}
                        onChange={(e) =>
                          setUserRoleFilter(e.target.value as 'all' | 'bailleur' | 'locataire')
                        }
                        className="px-3.5 py-2.5 bg-lk-surface-soft border border-lk-border rounded-xl text-sm text-lk-ink focus:outline-none focus:border-lk-accent-line"
                      >
                        <option value="all">Tous les profils</option>
                        <option value="bailleur">Bailleurs</option>
                        <option value="locataire">Locataires</option>
                      </select>

                      {userDirectoryNeighborhoods.length > 0 && (
                        <select
                          aria-label="Filtrer par quartier"
                          value={userNeighborhoodFilter}
                          onChange={(e) => setUserNeighborhoodFilter(e.target.value)}
                          className="px-3.5 py-2.5 bg-lk-surface-soft border border-lk-border rounded-xl text-sm text-lk-ink focus:outline-none focus:border-lk-accent-line"
                        >
                          <option value="all">Tous les quartiers</option>
                          {userDirectoryNeighborhoods.map((area) => (
                            <option key={`user-area-${area}`} value={area}>
                              {area}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {userSearchQuery.trim().length > 0 &&
                      userSearchResults.spellingSuggestions.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <span className="text-xs font-medium text-lk-ink-muted">
                            Suggestions selon l’orthographe :
                          </span>
                          {userSearchResults.spellingSuggestions.map((sug) => (
                            <button
                              key={`page-sug-${sug}`}
                              type="button"
                              onClick={() => setUserSearchQuery(sug)}
                              className="px-2.5 py-1 rounded-lg bg-lk-surface-soft border border-lk-accent-line/30 text-xs font-semibold text-lk-accent hover:bg-lk-primary hover:text-white transition-colors cursor-pointer"
                            >
                              {sug}
                            </button>
                          ))}
                        </div>
                      )}
                  </div>

                  {directoryLoading && searchableOtherUsers.length === 0 ? (
                    <div className="p-10 text-center border border-lk-border rounded-2xl bg-lk-surface text-xs text-lk-ink-muted">
                      Chargement de tous les utilisateurs de la base de données...
                    </div>
                  ) : userSearchResults.exactMatches.length === 0 &&
                    userSearchResults.fuzzyMatches.length === 0 ? (
                    <div className="p-10 text-center border border-lk-border rounded-2xl bg-lk-surface">
                      <p className="text-sm font-medium text-lk-ink">
                        Aucun autre utilisateur ne correspond à cette recherche.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setUserSearchQuery('');
                          setUserRoleFilter('all');
                          setUserNeighborhoodFilter('all');
                        }}
                        className="mt-3 px-4 py-2 bg-lk-surface-soft border border-lk-border text-xs font-medium text-lk-ink rounded-lg hover:bg-lk-track cursor-pointer"
                      >
                        Afficher tous les utilisateurs
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-6">
                      {userSearchResults.exactMatches.length > 0 && (
                        <div>
                          <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-lk-accent mb-3 flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              {userSearchQuery.trim()
                                ? `Résultats exacts (${userSearchResults.exactMatches.length})`
                                : `Tous les utilisateurs sauf vous (${userSearchResults.exactMatches.length})`}
                            </span>
                          </h2>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {userSearchResults.exactMatches.map(({ entry }) => (
                              <button
                                key={`user-exact-${entry.key}`}
                                type="button"
                                onClick={() => handleOpenPublisherProfile(entry.uid, entry.name)}
                                className="w-full p-3.5 rounded-2xl border border-lk-border hover:border-lk-accent-line/45 bg-lk-surface hover:bg-lk-surface-soft flex items-center gap-3 text-left transition-all cursor-pointer shadow-xs"
                              >
                                <PublisherAvatar
                                  name={entry.name}
                                  size="md"
                                  photoUrl={entry.photoUrl}
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-sm font-semibold text-lk-ink truncate">
                                      {entry.name}
                                    </span>
                                    {entry.hasVerified && (
                                      <BadgeCheck
                                        className="w-4 h-4 text-lk-info shrink-0"
                                        aria-hidden="true"
                                      />
                                    )}
                                  </div>
                                  <p className="text-xs text-lk-ink-muted truncate">
                                    {entry.roleLabel}
                                    {entry.totalRooms > 0
                                      ? ` · ${entry.totalRooms} ${entry.totalRooms > 1 ? 'logements' : 'logement'}`
                                      : ''}
                                  </p>
                                  {entry.neighborhoods.length > 0 && (
                                    <p className="text-[11px] text-lk-accent truncate mt-0.5">
                                      {entry.neighborhoods.slice(0, 3).join(', ')}
                                    </p>
                                  )}
                                </div>
                                <ArrowRight
                                  className="w-4 h-4 text-lk-ink-subtle shrink-0"
                                  aria-hidden="true"
                                />
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {userSearchResults.fuzzyMatches.length > 0 && (
                        <div>
                          <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-lk-warn-text mb-3 flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              Suggestions proches selon l’orthographe ({userSearchResults.fuzzyMatches.length})
                            </span>
                          </h2>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {userSearchResults.fuzzyMatches.map(({ entry }) => (
                              <button
                                key={`user-fuzzy-${entry.key}`}
                                type="button"
                                onClick={() => handleOpenPublisherProfile(entry.uid, entry.name)}
                                className="w-full p-3.5 rounded-2xl border border-lk-warn-border/35 hover:border-lk-accent-line/45 bg-lk-warn-bg/45 hover:bg-lk-surface-soft flex items-center gap-3 text-left transition-all cursor-pointer shadow-xs"
                              >
                                <PublisherAvatar
                                  name={entry.name}
                                  size="md"
                                  photoUrl={entry.photoUrl}
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-sm font-semibold text-lk-ink truncate">
                                      {entry.name}
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded bg-lk-warn-bg/80 border border-lk-warn-border/35 text-lk-warn-text text-[9px] font-semibold shrink-0">
                                      Proche
                                    </span>
                                  </div>
                                  <p className="text-xs text-lk-ink-muted truncate">
                                    {entry.roleLabel}
                                    {entry.totalRooms > 0
                                      ? ` · ${entry.totalRooms} ${entry.totalRooms > 1 ? 'logements' : 'logement'}`
                                      : ''}
                                  </p>
                                  {entry.neighborhoods.length > 0 && (
                                    <p className="text-[11px] text-lk-accent truncate mt-0.5">
                                      {entry.neighborhoods.slice(0, 3).join(', ')}
                                    </p>
                                  )}
                                </div>
                                <ArrowRight
                                  className="w-4 h-4 text-lk-ink-subtle shrink-0"
                                  aria-hidden="true"
                                />
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                /* OPTION 2: FULL ANNOUNCEMENTS SEARCH (CATEGORY, PRICE, NEIGHBORHOOD & OTHER CRITERIA) */
                <>
                  <div className="mt-5 space-y-3">
                    {/* Text input + GPS + Sort */}
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                      <div className="relative flex-1">
                        <Search
                          className="w-4 h-4 text-lk-ink-subtle absolute left-3 top-1/2 -translate-y-1/2"
                          aria-hidden="true"
                        />
                        <input
                          type="search"
                          value={searchRoomQuery}
                          onChange={(e) => setSearchRoomQuery(e.target.value)}
                          placeholder="Ex: Sikilo, climatisée, studio, 25000..."
                          className="w-full min-h-[44px] pl-9 pr-9 py-2.5 bg-lk-surface border border-lk-border rounded-xl text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                        />
                        {searchRoomQuery.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSearchRoomQuery('')}
                            aria-label="Effacer le texte"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-lk-ink-subtle hover:text-lk-ink cursor-pointer"
                          >
                            <X className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleLocateUser}
                          disabled={locatingUser}
                          className={`flex-1 sm:flex-none min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 border text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
                            priceSort === 'nearby' || userCoords
                              ? 'bg-lk-primary border-lk-accent-line text-white'
                              : 'bg-lk-surface border-lk-border text-lk-accent hover:border-lk-accent-line'
                          }`}
                        >
                          <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{locatingUser ? 'Position...' : 'Près de moi'}</span>
                        </button>

                        <select
                          aria-label="Trier les annonces"
                          value={priceSort}
                          onChange={(e) =>
                            setPriceSort(
                              e.target.value as 'recent' | 'nearby' | 'price_asc' | 'price_desc'
                            )
                          }
                          className="flex-1 sm:flex-none min-h-[44px] px-3.5 py-2.5 bg-lk-surface border border-lk-border rounded-xl text-sm text-lk-ink focus:outline-none focus:border-lk-accent-line"
                        >
                          <option value="recent">Plus récentes</option>
                          <option value="nearby">Près de moi</option>
                          <option value="price_asc">Prix croissant</option>
                          <option value="price_desc">Prix décroissant</option>
                        </select>
                      </div>
                    </div>

                    {/* Real-time Orthographic / Phonetic Spelling Suggestions */}
                    {searchRoomQuery.trim().length > 0 &&
                      roomSearchRanking.spellingSuggestions.length > 0 && (
                        <div className="px-3 py-2 rounded-xl bg-lk-surface-soft border border-lk-border flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-medium text-lk-ink-muted">
                            Suggestions selon l’orthographe :
                          </span>
                          {roomSearchRanking.spellingSuggestions.map((sug) => (
                            <button
                              key={`room-page-sug-${sug}`}
                              type="button"
                              onClick={() => setSearchRoomQuery(sug)}
                              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-lk-surface border border-lk-accent-line/30 text-xs font-semibold text-lk-accent hover:bg-lk-primary hover:text-white transition-colors cursor-pointer"
                            >
                              {sug}
                            </button>
                          ))}
                        </div>
                      )}

                    {/* Category Filter */}
                    <div className="flex items-center gap-1 p-1 bg-lk-track border border-lk-border rounded-xl overflow-x-auto">
                      <button
                        type="button"
                        onClick={() => handleSelectCategoryFilter('all')}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          categoryFilter === 'all'
                            ? 'bg-lk-surface text-lk-accent border border-lk-accent-line/25 shadow-sm'
                            : 'text-lk-ink-muted hover:text-lk-ink'
                        }`}
                      >
                        Toutes ({rooms.length})
                      </button>
                      {(Object.keys(ROOM_CATEGORY_LABELS) as RoomCategory[]).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => handleSelectCategoryFilter(cat)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            categoryFilter === cat
                              ? 'bg-lk-surface text-lk-accent border border-lk-accent-line/25 shadow-sm'
                              : 'text-lk-ink-muted hover:text-lk-ink'
                          }`}
                        >
                          {ROOM_CATEGORY_LABELS[cat]}
                        </button>
                      ))}
                    </div>

                    {/* Essential Criteria Bar: Neighborhood + Quick Budget + Expandable Advanced Options */}
                    <div className="rounded-2xl border border-lk-border bg-lk-surface p-3.5 space-y-2.5 shadow-xs">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                        <div className="sm:w-52 shrink-0">
                          <label htmlFor="filter-room-neighborhood" className="sr-only">
                            Quartier
                          </label>
                          <select
                            id="filter-room-neighborhood"
                            value={roomNeighborhoodFilter}
                            onChange={(e) => setRoomNeighborhoodFilter(e.target.value)}
                            className="w-full min-h-[40px] px-3 py-2 bg-lk-surface-soft border border-lk-border rounded-xl text-xs sm:text-sm text-lk-ink focus:outline-none focus:border-lk-accent-line"
                          >
                            <option value="all">Tous les quartiers</option>
                            {availableRoomNeighborhoods.map((area) => (
                              <option key={`room-area-${area}`} value={area}>
                                {area}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex-1 flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-medium text-lk-ink-muted mr-0.5">
                            Budget :
                          </span>
                          {[
                            { label: 'Tous', min: '', max: '' },
                            { label: '≤ 25 000 F', min: '', max: '25000' },
                            { label: '≤ 45 000 F', min: '', max: '45000' },
                            { label: '45k – 90k F', min: '45000', max: '90000' },
                            { label: '90 000 F+', min: '90000', max: '' },
                          ].map((preset) => {
                            const active =
                              roomMinPrice === preset.min && roomMaxPrice === preset.max;
                            return (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => {
                                  setRoomMinPrice(preset.min);
                                  setRoomMaxPrice(preset.max);
                                }}
                                className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer tabular-nums ${
                                  active
                                    ? 'bg-lk-primary border-lk-accent-line text-white'
                                    : 'bg-lk-surface-soft border-lk-border text-lk-ink hover:border-lk-accent-line'
                                }`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setShowMoreRoomFilters((v) => !v)}
                            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                              showMoreRoomFilters ||
                              activeExtraRoomFilterCount > 0 ||
                              roomMinPrice.trim().length > 0 ||
                              roomMaxPrice.trim().length > 0
                                ? 'bg-lk-accent-tint/15 border-lk-accent-line/40 text-lk-accent'
                                : 'bg-lk-surface-soft border-lk-border text-lk-ink hover:border-lk-accent-line'
                            }`}
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Autres critères</span>
                            {activeExtraRoomFilterCount > 0 && (
                              <span className="px-1.5 py-0.5 rounded-md bg-lk-primary text-white text-[10px] font-mono tabular-nums">
                                {activeExtraRoomFilterCount}
                              </span>
                            )}
                          </button>

                          {hasAnyRoomFilterActive && (
                            <button
                              type="button"
                              onClick={handleResetAllRoomFilters}
                              className="min-h-[40px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-lk-surface-soft border border-lk-border hover:border-lk-danger-border/60 text-xs font-medium text-lk-danger-text cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" aria-hidden="true" />
                              <span>Réinitialiser</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Expandable Extra Criteria (including manual min/max price) */}
                      {showMoreRoomFilters && (
                        <div className="pt-3 border-t border-lk-border space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label
                                htmlFor="filter-room-min-price"
                                className="block text-[11px] font-semibold text-lk-ink-muted mb-1"
                              >
                                Prix minimum (FCFA / mois)
                              </label>
                              <input
                                id="filter-room-min-price"
                                type="number"
                                min={0}
                                step={5000}
                                inputMode="numeric"
                                value={roomMinPrice}
                                onChange={(e) => setRoomMinPrice(e.target.value)}
                                placeholder="Ex: 15000"
                                className="w-full px-3 py-2 bg-lk-surface-soft border border-lk-border rounded-xl text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line tabular-nums"
                              />
                            </div>

                            <div>
                              <label
                                htmlFor="filter-room-max-price"
                                className="block text-[11px] font-semibold text-lk-ink-muted mb-1"
                              >
                                Prix maximum (FCFA / mois)
                              </label>
                              <input
                                id="filter-room-max-price"
                                type="number"
                                min={0}
                                step={5000}
                                inputMode="numeric"
                                value={roomMaxPrice}
                                onChange={(e) => setRoomMaxPrice(e.target.value)}
                                placeholder="Ex: 75000"
                                className="w-full px-3 py-2 bg-lk-surface-soft border border-lk-border rounded-xl text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line tabular-nums"
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-lk-ink cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={onlyAvailable}
                                onChange={(e) => setOnlyAvailable(e.target.checked)}
                                className="w-4 h-4 accent-lk-accent-line rounded"
                              />
                              <span>Disponibles uniquement</span>
                            </label>
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-lk-ink cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={roomOnlyVerified}
                                onChange={(e) => setRoomOnlyVerified(e.target.checked)}
                                className="w-4 h-4 accent-lk-accent-line rounded"
                              />
                              <span>Vérifiés sur place</span>
                            </label>
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-lk-ink cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={roomDailyOnly}
                                onChange={(e) => setRoomDailyOnly(e.target.checked)}
                                className="w-4 h-4 accent-lk-accent-line rounded"
                              />
                              <span>Tarif journalier possible</span>
                            </label>
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-lk-ink cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={roomVideoOnly}
                                onChange={(e) => setRoomVideoOnly(e.target.checked)}
                                className="w-4 h-4 accent-lk-accent-line rounded"
                              />
                              <span>Avec vidéo de visite</span>
                            </label>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label
                                htmlFor="filter-room-capacity"
                                className="block text-[11px] font-semibold text-lk-ink-muted mb-1"
                              >
                                Capacité minimum
                              </label>
                              <select
                                id="filter-room-capacity"
                                value={roomMinCapacity}
                                onChange={(e) => setRoomMinCapacity(Number(e.target.value))}
                                className="w-full px-3 py-2 bg-lk-surface-soft border border-lk-border rounded-xl text-xs text-lk-ink focus:outline-none focus:border-lk-accent-line"
                              >
                                <option value={0}>Indifférente</option>
                                <option value={1}>1+ personne</option>
                                <option value={2}>2+ personnes</option>
                                <option value={3}>3+ personnes</option>
                                <option value={4}>4+ personnes</option>
                              </select>
                            </div>

                            <div>
                              <label
                                htmlFor="filter-room-surface"
                                className="block text-[11px] font-semibold text-lk-ink-muted mb-1"
                              >
                                Surface minimum
                              </label>
                              <select
                                id="filter-room-surface"
                                value={roomMinSurface}
                                onChange={(e) => setRoomMinSurface(Number(e.target.value))}
                                className="w-full px-3 py-2 bg-lk-surface-soft border border-lk-border rounded-xl text-xs text-lk-ink focus:outline-none focus:border-lk-accent-line"
                              >
                                <option value={0}>Indifférente</option>
                                <option value={12}>12 m² et plus</option>
                                <option value={20}>20 m² et plus</option>
                                <option value={35}>35 m² et plus</option>
                                <option value={60}>60 m² et plus</option>
                              </select>
                            </div>
                          </div>

                          {availableAmenitiesList.length > 0 && (
                            <div>
                              <p className="text-[11px] font-semibold text-lk-ink-muted mb-1.5">
                                Équipements souhaités
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {availableAmenitiesList.map((am) => {
                                  const selected = roomSelectedAmenities.includes(am);
                                  return (
                                    <button
                                      key={`am-${am}`}
                                      type="button"
                                      onClick={() =>
                                        setRoomSelectedAmenities((prev) =>
                                          prev.includes(am)
                                            ? prev.filter((item) => item !== am)
                                            : [...prev, am]
                                        )
                                      }
                                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                                        selected
                                          ? 'bg-lk-primary border-lk-accent-line text-white'
                                          : 'bg-lk-surface-soft border-lk-border text-lk-ink hover:border-lk-accent-line'
                                      }`}
                                    >
                                      {am}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {locationNotice && (
                      <p className="text-xs text-lk-accent font-medium" role="status">
                        {locationNotice}
                      </p>
                    )}

                    <div className="rounded-xl border border-lk-accent-line/25 bg-lk-accent-tint/12 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-lk-ink">
                        Si un logement vous arrange, contactez uniquement le{' '}
                        <strong className="font-mono text-lk-accent tabular-nums">
                          {COORDINATOR_WHATSAPP_DISPLAY}
                        </strong>
                        .
                      </span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => openDirectChat()}
                          className="font-semibold text-lk-accent hover:underline cursor-pointer"
                        >
                          Chat direct
                        </button>
                        <a
                          href={buildCoordinatorContactUrl()}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-lk-ok hover:underline"
                        >
                          WhatsApp
                        </a>
                        <a
                          href={buildTelHref(COORDINATOR_WHATSAPP_LOCAL)}
                          className="font-semibold text-lk-accent hover:underline tabular-nums"
                        >
                          Appeler
                        </a>
                      </div>
                    </div>
                  </div>

                  {filteredRooms.length === 0 ? (
                    <div className="mt-7 space-y-6">
                      <div className="p-6 sm:p-8 text-center border border-lk-border rounded-2xl bg-lk-surface space-y-3">
                        <p className="text-sm font-medium text-lk-ink">
                          Aucune annonce exacte ne correspond à « {searchRoomQuery.trim() || 'vos critères'} ».
                        </p>
                        {roomSearchRanking.spellingSuggestions.length > 0 && (
                          <div className="flex flex-wrap items-center justify-center gap-1.5">
                            <span className="text-xs text-lk-ink-muted">Essayez plutôt :</span>
                            {roomSearchRanking.spellingSuggestions.map((sug) => (
                              <button
                                key={`empty-sug-${sug}`}
                                type="button"
                                onClick={() => setSearchRoomQuery(sug)}
                                className="px-2.5 py-1 rounded-lg bg-lk-surface-soft border border-lk-accent-line/30 text-xs font-semibold text-lk-accent hover:bg-lk-primary hover:text-white transition-colors cursor-pointer"
                              >
                                {sug}
                              </button>
                            ))}
                          </div>
                        )}
                        <div>
                          <button
                            type="button"
                            onClick={handleResetAllRoomFilters}
                            className="px-4 py-2 bg-lk-surface-soft border border-lk-border text-xs font-semibold text-lk-ink rounded-lg hover:bg-lk-track cursor-pointer"
                          >
                            Réinitialiser tous les critères
                          </button>
                        </div>
                      </div>

                      {fuzzySuggestionRooms.length > 0 && (
                        <div>
                          <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-lk-warn-text mb-3 flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              Annonces proches selon l’orthographe ({fuzzySuggestionRooms.length})
                            </span>
                          </h2>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-7">
                            {fuzzySuggestionRooms.map((room) => {
                              const canManage = Boolean(
                                user && room.inFirestore && (isAdmin || room.ownerUid === user.uid)
                              );
                              const canFollowOwner = Boolean(
                                user && room.ownerUid && room.ownerUid !== user.uid
                              );
                              return (
                                <RoomCard
                                  key={`fuzzy-${room.id}`}
                                  room={room}
                                  appUrl={appUrl}
                                  isAdmin={isAdmin}
                                  canManage={canManage}
                                  currentUserUid={user?.uid}
                                  publisherPhotoUrl={ownerPhotoMap[room.ownerUid || '']}
                                  publisherNeighborhood={ownerNeighborhoodMap[room.ownerUid || '']}
                                  proximityLabel={roomProximityMap[room.id]?.proximityLabel}
                                  isRecent={recentIdsSet.has(room.id)}
                                  isLiked={likedRoomSet.has(room.id)}
                                  likeCount={socialStats.likesCountByRoomId[room.id] ?? 0}
                                  shareCount={socialStats.sharesCountByRoomId[room.id] ?? 0}
                                  isFollowingOwner={Boolean(
                                    room.ownerUid && followedOwnerSet.has(room.ownerUid)
                                  )}
                                  canFollowOwner={canFollowOwner}
                                  onToggleFollowOwner={handleToggleFollowOwner}
                                  onOpenPublisherProfile={handleOpenPublisherProfile}
                                  onAdminChatOwner={handleAdminChatOwner}
                                  onEdit={handleEditRoom}
                                  onContactTrack={handleTrackContact}
                                  onToggleLike={handleToggleLikeRoom}
                                  onShare={handleShareRoom}
                                  onInspect={handleInspectRoom}
                                  onRentRequest={scrollToInquiryForm}
                                  onOpenChat={openDirectChat}
                                  onToggleAvailability={handleToggleRoomAvailability}
                                  onToggleVerified={isAdmin ? handleToggleRoomVerified : undefined}
                                  onDelete={handleDeleteRoom}
                                />
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-7">
                      <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-lk-ink-muted mb-3 flex items-center gap-1.5">
                        <Home className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                        <span>
                          {filteredRooms.length}{' '}
                          {filteredRooms.length > 1 ? 'annonces trouvées' : 'annonce trouvée'}
                        </span>
                      </h2>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-7">
                        {filteredRooms.map((room) => {
                          const canManage = Boolean(
                            user && room.inFirestore && (isAdmin || room.ownerUid === user.uid)
                          );
                          const canFollowOwner = Boolean(
                            user && room.ownerUid && room.ownerUid !== user.uid
                          );
                          return (
                            <RoomCard
                              key={room.id}
                              room={room}
                              appUrl={appUrl}
                              isAdmin={isAdmin}
                              canManage={canManage}
                              currentUserUid={user?.uid}
                              publisherPhotoUrl={ownerPhotoMap[room.ownerUid || '']}
                              publisherNeighborhood={ownerNeighborhoodMap[room.ownerUid || '']}
                              proximityLabel={roomProximityMap[room.id]?.proximityLabel}
                              isRecent={recentIdsSet.has(room.id)}
                              isLiked={likedRoomSet.has(room.id)}
                              likeCount={socialStats.likesCountByRoomId[room.id] ?? 0}
                              shareCount={socialStats.sharesCountByRoomId[room.id] ?? 0}
                              isFollowingOwner={Boolean(
                                room.ownerUid && followedOwnerSet.has(room.ownerUid)
                              )}
                              canFollowOwner={canFollowOwner}
                              onToggleFollowOwner={handleToggleFollowOwner}
                              onOpenPublisherProfile={handleOpenPublisherProfile}
                              onAdminChatOwner={handleAdminChatOwner}
                              onEdit={handleEditRoom}
                              onContactTrack={handleTrackContact}
                              onToggleLike={handleToggleLikeRoom}
                              onShare={handleShareRoom}
                              onInspect={handleInspectRoom}
                              onRentRequest={scrollToInquiryForm}
                              onOpenChat={openDirectChat}
                              onToggleAvailability={handleToggleRoomAvailability}
                              onToggleVerified={isAdmin ? handleToggleRoomVerified : undefined}
                              onDelete={handleDeleteRoom}
                            />
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        )}

        {activeView === 'demandes' && (
          <Suspense
            fallback={
              <div className="max-w-4xl mx-auto px-4 py-12 text-center text-xs text-lk-ink-muted">
                Chargement de l’espace demandes...
              </div>
            }
          >
            <div>
              <InquiryFormSection
                rooms={rooms}
                selectedRoom={selectedRoomForForm}
                onClearSelectedRoom={() => setSelectedRoomForForm(null)}
                onSubmitInquiry={handleSubmitInquiry}
              />
              <RentersDirectorySection
                user={user}
                isAdmin={isAdmin}
                authReady={authReady}
                inquiries={inquiries}
                localInquiries={localInquiries}
                rooms={rooms}
                loading={inquiriesLoading}
                onSignIn={handleSignIn}
                onSignOut={handleSignOut}
                onUpdateStatus={handleUpdateInquiryStatus}
                onDeleteInquiry={handleDeleteInquiry}
                onAddManualRenter={handleSubmitInquiry}
              />
            </div>
          </Suspense>
        )}

        {activeView === 'saved' && (
          <Suspense
            fallback={
              <div className="max-w-4xl mx-auto px-4 py-12 text-center text-xs text-lk-ink-muted">
                Chargement des annonces enregistrées...
              </div>
            }
          >
            <SavedRoomsSection
              savedItems={savedRoomsOrdered}
              appUrl={appUrl}
              isAdmin={isAdmin}
              currentUserUid={user?.uid}
              ownerPhotoMap={ownerPhotoMap}
              ownerNeighborhoodMap={ownerNeighborhoodMap}
              roomProximityMap={roomProximityMap}
              recentIdsSet={recentIdsSet}
              likedRoomSet={likedRoomSet}
              likesCountByRoomId={socialStats.likesCountByRoomId}
              sharesCountByRoomId={socialStats.sharesCountByRoomId}
              followedOwnerSet={followedOwnerSet}
              storiesByAuthorUid={storiesByAuthorUid}
              onBackToHome={() => navigateToView('home')}
              onBrowseSearch={() => navigateToView('search')}
              onInspectRoom={handleInspectRoom}
              onRentRequest={scrollToInquiryForm}
              onOpenChat={openDirectChat}
              onOpenPublisherProfile={handleOpenPublisherProfile}
              onOpenAuthorStory={handleOpenStoriesForAuthor}
              onAdminChatOwner={handleAdminChatOwner}
              onEditRoom={handleEditRoom}
              onContactTrack={handleTrackContact}
              onToggleLikeRoom={handleToggleLikeRoom}
              onToggleSaveRoom={handleToggleSaveRoom}
              onClearAllSaved={handleClearAllSavedRooms}
              onShareRoom={handleShareRoom}
              onToggleFollowOwner={handleToggleFollowOwner}
              onToggleRoomAvailability={handleToggleRoomAvailability}
              onToggleRoomVerified={isAdmin ? handleToggleRoomVerified : undefined}
              onDeleteRoom={handleDeleteRoom}
            />
          </Suspense>
        )}

        {activeView === 'share' && (
          <Suspense
            fallback={
              <div className="max-w-4xl mx-auto px-4 py-12 text-center text-xs text-lk-ink-muted">
                Chargement du module de partage...
              </div>
            }
          >
            <div className="min-h-[60vh] bg-lk-canvas">
              <ShareAppSection appUrl={appUrl} availableCount={availableCount} />
            </div>
          </Suspense>
        )}
          </div>
        )}

        {activeView === 'chat' && (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <Suspense
              fallback={
                <div className="max-w-4xl mx-auto px-4 py-12 text-center text-xs text-lk-ink-muted">
                  Chargement du chat direct...
                </div>
              }
            >
              <DirectChatSection
                user={user}
                userProfile={userProfile}
                isAdmin={isAdmin}
                conversations={conversations}
                userConversation={userConversation}
                conversationReady={isAdmin ? true : userConversationReady}
                rooms={rooms}
                appUrl={appUrl}
                contextRoom={chatContextRoom}
                contextRequestKey={chatContextRequestKey}
                adminTargetOwner={adminChatTargetOwner}
                onClearContextRoom={() => {
                  setChatContextRoom(null);
                  setChatContextRequestKey(null);
                }}
                onClearAdminTargetOwner={() => setAdminChatTargetOwner(null)}
                onInspectRoom={(roomId) => {
                  const found = rooms.find((r) => r.id === roomId);
                  if (found) handleInspectRoom(found);
                }}
                onBackToHome={() => navigateToView('home')}
                onOpenPublisherProfile={handleOpenPublisherProfile}
                onStartVoiceCall={(target) => {
                  let fallbackPhone: string | undefined;
                  if (isAdmin) {
                    const ownedRoom = rooms.find(
                      (r) =>
                        r.ownerUid === target.memberUid &&
                        r.contactPhone &&
                        r.contactPhone.trim().length >= 8
                    );
                    if (ownedRoom?.contactPhone) {
                      fallbackPhone = ownedRoom.contactPhone;
                    }
                  } else {
                    fallbackPhone = COORDINATOR_WHATSAPP_LOCAL;
                  }
                  void voiceCall.startCall({ ...target, fallbackPhone });
                }}
              />
            </Suspense>
          </div>
        )}
      </main>

      {/* BAS DE PAGE FIXE ORDINATEUR (séparé du fil d'actualité) */}
      {activeView !== 'chat' && (
      <footer className="hidden md:block shrink-0 relative overflow-hidden border-t border-[#FDE68A]/25 bg-[#0B3A2C] py-2.5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <img
            src="/logo-labyrinthe-kolda.png"
            alt=""
            className="w-full h-full object-cover object-[50%_46%] scale-125 blur-[4px] brightness-95 saturate-125 select-none"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#062118]/76 via-[#0F4C3A]/56 to-[#062118]/76" />
        </div>

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-medium text-white/95 drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]">
          <div>
            Le Labyrinthe Kolda · Kolda, Sénégal
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <a
              href={buildCoordinatorContactUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#FDE68A] hover:text-white hover:underline font-mono font-semibold tabular-nums"
            >
              WhatsApp {COORDINATOR_WHATSAPP_DISPLAY}
            </a>
            <a
              href={buildTelHref(COORDINATOR_WHATSAPP_LOCAL)}
              className="text-[#FDE68A] hover:text-white hover:underline font-mono font-semibold tabular-nums"
            >
              Tél {COORDINATOR_WHATSAPP_DISPLAY}
            </a>
            <button
              type="button"
              onClick={() => setShowPrivacyModal(true)}
              className="inline-flex items-center gap-1 text-white hover:text-[#FDE68A] underline underline-offset-4 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#A7F3D0]" aria-hidden="true" />
              <span>Confidentialité</span>
            </button>
            <button
              type="button"
              onClick={handleOpenOwnProfilePage}
              className="text-white hover:text-[#FDE68A] underline underline-offset-4 cursor-pointer"
            >
              Ma page
            </button>
          </div>
        </div>
      </footer>
      )}

      {/* BAS DE PAGE FIXE MOBILE : stylé exactement comme le haut de page (fond émeraude + logo flouté + or) */}
      {activeView !== 'chat' && (
      <nav
        aria-label="Navigation mobile"
        className="md:hidden shrink-0 relative z-40 overflow-hidden bg-[#0B3A2C] border-t border-[#FDE68A]/25 shadow-[0_-4px_18px_rgba(6,33,24,0.22)] pb-[env(safe-area-inset-bottom)]"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <img
            src="/logo-labyrinthe-kolda.png"
            alt=""
            className="w-full h-full object-cover object-[50%_46%] scale-125 blur-[4px] brightness-95 saturate-125 select-none"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#062118]/78 via-[#0F4C3A]/58 to-[#062118]/78" />
        </div>

        <div className="relative z-10 h-15 grid grid-cols-5 items-center px-1.5 gap-1">
          <button
            type="button"
            onClick={() => {
              showActionPreview('Accueil');
              navigateToView('home');
            }}
            className={`min-h-[44px] py-1 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
              activeView === 'home'
                ? 'bg-white text-[#0F4C3A] shadow-sm'
                : 'text-white/90 hover:text-white hover:bg-white/10'
            }`}
          >
            <Home className="w-4 h-4" aria-hidden="true" />
            <span className="truncate max-w-full">Accueil</span>
          </button>

          <button
            type="button"
            onClick={() => {
              showActionPreview('Chercher');
              navigateToView('search');
            }}
            className={`min-h-[44px] py-1 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
              activeView === 'search'
                ? 'bg-white text-[#0F4C3A] shadow-sm'
                : 'text-white/90 hover:text-white hover:bg-white/10'
            }`}
          >
            <Search className="w-4 h-4" aria-hidden="true" />
            <span className="truncate max-w-full">Chercher</span>
          </button>

          <button
            type="button"
            onClick={() => {
              showActionPreview('Publier');
              openPublishModal();
            }}
            className="min-h-[44px] py-1 px-1 rounded-xl bg-[#FDE68A]/18 hover:bg-[#FDE68A]/28 border border-[#FDE68A]/45 text-[#FDE68A] flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span className="truncate max-w-full">Publier</span>
          </button>

          <button
            type="button"
            onClick={() => {
              showActionPreview('Chat');
              openDirectChat();
            }}
            className="relative min-h-[44px] py-1 px-1 rounded-xl text-white/90 hover:text-white hover:bg-white/10 flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer"
          >
            <div className="relative">
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
              {chatUnreadCount > 0 && (
                <span className="absolute -top-1.5 -right-2 min-w-[15px] h-[15px] px-0.5 rounded-full bg-[#FDE68A] text-[#082B20] text-[9px] font-mono font-bold flex items-center justify-center tabular-nums shadow-xs">
                  {chatUnreadCount > 9 ? '9+' : chatUnreadCount}
                </span>
              )}
            </div>
            <span className="truncate max-w-full">Chat</span>
          </button>

          <button
            type="button"
            onClick={() => {
              showActionPreview('Partager');
              navigateToView('share');
            }}
            className={`min-h-[44px] py-1 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
              activeView === 'share'
                ? 'bg-white text-[#0F4C3A] shadow-sm'
                : 'text-white/90 hover:text-white hover:bg-white/10'
            }`}
          >
            <Share2 className="w-4 h-4" aria-hidden="true" />
            <span className="truncate max-w-full">Partager</span>
          </button>
        </div>
      </nav>
      )}

      {/* Offline Connectivity Banner */}
      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-[72px] md:bottom-12 left-4 z-50 flex items-center gap-2 rounded-lg bg-[#14171A] px-3.5 py-2 text-xs font-medium text-white shadow-lg"
        >
          <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Mode hors ligne — Données en cache affichées</span>
        </div>
      )}

      {/* Organized Slide-Over Navigation Drawer */}
      <NavigationDrawer
        open={showNavDrawer}
        activeView={activeView}
        displayName={profileDisplayName}
        subtitle={profileSubtitle}
        photoUrl={userProfile?.photoUrl || ''}
        initials={profileInitials}
        unreadCount={unreadNotificationsCount}
        chatUnreadCount={chatUnreadCount}
        savedCount={savedRoomsOrdered.length}
        onClose={() => setShowNavDrawer(false)}
        onNavigate={navigateToView}
        onOpenPublish={openPublishModal}
        onOpenProfile={openProfileTab}
        onOpenOwnPage={handleOpenOwnProfilePage}
        onOpenPrivacy={() => setShowPrivacyModal(true)}
        onSignOut={handleSignOut}
      />

      {/* Brief floating preview label anchored right above the pressed button */}
      {actionPreview && (
        <div
          ref={previewElRef}
          key={actionPreview.id}
          role="status"
          aria-live="polite"
          className={`fixed left-1/2 top-0 z-[60] pointer-events-none ${
            actionPreview.placement === 'above'
              ? 'animate-brief-preview-above'
              : 'animate-brief-preview-below'
          }`}
        >
          <span className="relative inline-flex items-center px-3.5 py-1.5 rounded-full bg-[#082B20]/95 backdrop-blur-sm border border-[#FDE68A]/45 text-[#FDE68A] text-xs font-semibold tracking-wide shadow-[0_8px_22px_rgba(8,43,32,0.34)] whitespace-nowrap">
            {actionPreview.label}
            <span
              ref={previewArrowRef}
              aria-hidden="true"
              className={`absolute left-1/2 -translate-x-1/2 w-2 h-2 bg-[#082B20]/95 rotate-45 ${
                actionPreview.placement === 'above'
                  ? '-bottom-[5px] border-r border-b border-[#FDE68A]/45'
                  : '-top-[5px] border-l border-t border-[#FDE68A]/45'
              }`}
            />
          </span>
        </div>
      )}

      {/* Real-time clickable notification toast */}
      {liveToast && (
        <div
          key={liveToast.id}
          role="alert"
          aria-live="polite"
          className="fixed top-20 right-4 z-50 max-w-sm w-[calc(100vw-2rem)] bg-[#082B20] text-white border border-[#FDE68A]/40 rounded-2xl shadow-2xl p-3.5 flex items-start gap-3"
        >
          <button
            type="button"
            onClick={() => {
              const target = liveToast.target;
              const targetRoom = liveToast.room;
              setLiveToast(null);
              if (target === 'chat') {
                openDirectChat();
              } else if (target === 'room' && targetRoom) {
                handleInspectRoom(targetRoom);
              } else if (target === 'update' && pendingSwUpdate) {
                const fn = pendingSwUpdate;
                setPendingSwUpdate(null);
                fn();
              } else {
                openProfileTab('messages');
              }
            }}
            className="flex-1 flex items-start gap-2.5 text-left min-w-0 cursor-pointer"
          >
            <div className="w-8 h-8 rounded-xl bg-[#FDE68A]/15 text-[#FDE68A] flex items-center justify-center shrink-0 mt-0.5">
              {liveToast.target === 'chat' ? (
                <MessageSquare className="w-4 h-4" aria-hidden="true" />
              ) : liveToast.target === 'room' ? (
                <Home className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Bell className="w-4 h-4" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#FDE68A] truncate">
                {liveToast.title}
              </div>
              <p className="text-xs text-white/90 line-clamp-2 mt-0.5 leading-snug">
                {liveToast.body}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setLiveToast(null)}
            aria-label="Fermer la notification"
            className="p-1 text-white/65 hover:text-white rounded-lg shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Home Back-Exit Confirmation Toast (2 quick presses required to exit APK) */}
      {exitHint && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[84px] md:bottom-8 left-1/2 -translate-x-1/2 z-[9999] px-4 py-2.5 rounded-full bg-[#082B20] text-white border border-[#FDE68A]/60 shadow-2xl text-xs font-semibold whitespace-nowrap pointer-events-none"
        >
          {exitHint}
        </div>
      )}

      {/* Respectful one-tap phone notification permission prompt */}
      {showNotifPromptBanner &&
        !pendingSwUpdate &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'default' && (
          <div
            role="region"
            aria-label="Activation des notifications"
            className="fixed bottom-[68px] md:bottom-5 inset-x-3 md:inset-x-auto md:right-5 md:max-w-sm z-40 rounded-2xl bg-lk-surface border border-lk-accent-line/35 shadow-[0_12px_32px_rgba(0,0,0,0.45)] p-3.5 flex items-start gap-3"
          >
            <div className="w-9 h-9 rounded-xl bg-lk-accent-tint/15 text-lk-accent flex items-center justify-center shrink-0 mt-0.5">
              <Bell className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="flex-1 min-w-0 space-y-2">
              <div>
                <div className="text-xs font-semibold text-lk-ink">
                  Activez les notifications pour ne rien manquer
                </div>
                <p className="text-[11px] text-lk-ink-muted leading-snug mt-0.5">
                  Recevez sur votre téléphone les nouveaux messages, nouvelles publications et mises à jour de l’APK.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleEnablePhoneNotifications()}
                  className="px-3.5 py-1.5 bg-lk-primary hover:bg-lk-primary-hover border border-lk-accent-line/25 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  Activer
                </button>
                <button
                  type="button"
                  onClick={handleDismissNotifPrompt}
                  className="px-2.5 py-1.5 text-xs font-medium text-lk-ink-muted hover:text-lk-ink cursor-pointer whitespace-nowrap"
                >
                  Plus tard
                </button>
              </div>
            </div>
          </div>
        )}

      {/* Non-disruptive App Update Banner */}
      {swUpdateBanner}

      {/* Lazy-Loaded Modals */}
      <Suspense fallback={null}>
        {publisherProfileTarget && (() => {
          const targetStories =
            publisherProfileTarget.ownerUid === '__official_manager__'
              ? (storiesByAuthorUid[pinnedManagerUser.uid] ?? [])
              : (storiesByAuthorUid[publisherProfileTarget.ownerUid] ?? []);
          const targetHasUnseen = targetStories.some(
            (s) => !storyViewsSummary.viewedByMeSet.has(s.id)
          );
          return (
            <PublisherProfileModal
              target={publisherProfileTarget}
              rooms={rooms}
              appUrl={appUrl}
              currentUserUid={user?.uid}
              ownUserProfile={userProfile}
              ownFallbackDisplayName={profileDisplayName}
              isAdmin={isAdmin}
              isFollowing={Boolean(
                publisherProfileTarget.ownerUid &&
                  followedOwnerSet.has(publisherProfileTarget.ownerUid)
              )}
              followingCount={
                publisherProfileTarget.ownerUid
                  ? (socialStats.followingCountByUid[publisherProfileTarget.ownerUid] ?? 0)
                  : 0
              }
              followersCount={
                publisherProfileTarget.ownerUid
                  ? (socialStats.followersCountByUid[publisherProfileTarget.ownerUid] ?? 0)
                  : 0
              }
              totalLikesCount={
                publisherProfileTarget.ownerUid
                  ? (socialStats.likesCountByOwnerUid[publisherProfileTarget.ownerUid] ?? 0)
                  : 0
              }
              likedRoomIds={likedRoomSet}
              likesCountByRoomId={socialStats.likesCountByRoomId}
              sharesCountByRoomId={socialStats.sharesCountByRoomId}
              proximityMap={Object.fromEntries(
                Object.entries(roomProximityMap).map(([id, meta]) => [id, meta.proximityLabel])
              )}
              onClose={() => setPublisherProfileTarget(null)}
              onToggleFollow={handleToggleFollowOwner}
              onInspectRoom={handleInspectRoom}
              onRentRequest={scrollToInquiryForm}
              onOpenChat={openDirectChat}
              onOpenManagerChat={() => openDirectChat()}
              onAdminChatOwner={handleAdminChatOwner}
              onContactTrack={handleTrackContact}
              onToggleLikeRoom={handleToggleLikeRoom}
              onShareRoom={handleShareRoom}
              onEditRoom={handleEditRoom}
              onToggleAvailability={handleToggleRoomAvailability}
              onToggleVerified={isAdmin ? handleToggleRoomVerified : undefined}
              onDeleteRoom={handleDeleteRoom}
              onOpenPublish={openPublishModal}
              onOpenAccountSettings={() => openProfileTab('menu')}
              authorStories={targetStories}
              hasUnseenStories={targetHasUnseen}
              onOpenStories={handleOpenStoriesForAuthor}
              onOpenCreateStory={handleOpenCreateStory}
            />
          );
        })()}

        {showStoryCreator && (
          <StoryCreatorModal
            open={showStoryCreator}
            user={user}
            myRooms={myRooms}
            allRooms={availableRooms}
            onClose={() => setShowStoryCreator(false)}
            onSwitchToAd={openPublishModal}
            onPublishStory={handlePublishStory}
            onRequireAuth={handleOpenEntryPage}
          />
        )}

        {storyViewerAuthorUid && storyGroups.length > 0 && (
          <StoryViewerModal
            open={Boolean(storyViewerAuthorUid)}
            groups={storyGroups}
            initialAuthorUid={storyViewerAuthorUid}
            currentUserUid={user?.uid}
            isAdmin={isAdmin}
            rooms={rooms}
            followedOwnerSet={followedOwnerSet}
            storyViewsByStoryId={storyViewsSummary.byStoryId}
            storyLikeCountById={storyLikesSummary.counts}
            storyShareCountById={storySharesSummary.counts}
            storyLikedByMeSet={storyLikesSummary.likedSet}
            storyViewedByMeSet={storyViewsSummary.viewedByMeSet}
            appUrl={appUrl}
            onClose={() => setStoryViewerAuthorUid(null)}
            onRecordView={handleRecordStoryView}
            onToggleLike={handleToggleStoryLike}
            onShareStory={handleShareStory}
            onDeleteStory={handleDeleteStory}
            onToggleFollow={handleToggleFollowOwner}
            onOpenAuthorProfile={handleOpenPublisherProfile}
            onOpenRoom={handleInspectRoom}
            onOpenCreateStory={handleOpenCreateStory}
          />
        )}

        {activeInspectedRoom && (
          <RoomDetailModal
            room={activeInspectedRoom}
            appUrl={appUrl}
            isAdmin={isAdmin}
            canManage={Boolean(
              user &&
                activeInspectedRoom.inFirestore &&
                (isAdmin || activeInspectedRoom.ownerUid === user.uid)
            )}
            currentUserUid={user?.uid}
            publisherPhotoUrl={ownerPhotoMap[activeInspectedRoom.ownerUid || '']}
            publisherNeighborhood={ownerNeighborhoodMap[activeInspectedRoom.ownerUid || '']}
            canFollowOwner={Boolean(
              user && activeInspectedRoom.ownerUid && activeInspectedRoom.ownerUid !== user.uid
            )}
            isFollowingOwner={Boolean(
              activeInspectedRoom.ownerUid && followedOwnerSet.has(activeInspectedRoom.ownerUid)
            )}
            isLiked={likedRoomSet.has(activeInspectedRoom.id)}
            isSaved={savedRoomSet.has(activeInspectedRoom.id)}
            likeCount={socialStats.likesCountByRoomId[activeInspectedRoom.id] ?? 0}
            shareCount={socialStats.sharesCountByRoomId[activeInspectedRoom.id] ?? 0}
            onToggleFollowOwner={handleToggleFollowOwner}
            onOpenPublisherProfile={handleOpenPublisherProfile}
            onAdminChatOwner={handleAdminChatOwner}
            onEdit={handleEditRoom}
            onDelete={handleDeleteRoom}
            onContactTrack={handleTrackContact}
            onToggleLike={handleToggleLikeRoom}
            onToggleSave={handleToggleSaveRoom}
            onShare={handleShareRoom}
            onDwell={(r, ms) => handleRoomDwell(r, ms, 'modal')}
            onClose={() => setInspectedRoom(null)}
            onRentRequest={scrollToInquiryForm}
            onOpenChat={openDirectChat}
          />
        )}

        {showAddRoomModal && (
          <AdminRoomModal
            open={showAddRoomModal}
            user={user}
            userProfile={userProfile}
            myRooms={myRooms}
            editingRoom={editingRoom}
            onClose={() => {
              setShowAddRoomModal(false);
              setEditingRoom(null);
            }}
            onSwitchToStory={handleOpenCreateStory}
            onSignIn={handleSignIn}
            onOpenAuthPage={handleOpenEntryPage}
            onReloadUser={handleReloadUser}
            onResendVerification={resendCurrentUserVerificationEmail}
            onCreateRoom={handleCreateRoom}
            onUpdateRoom={handleUpdateRoom}
            onToggleAvailability={handleToggleRoomAvailability}
            onDeleteRoom={handleDeleteRoom}
          />
        )}

        {user && showUserSpace && (
          <UserSpaceModal
            open={showUserSpace}
            initialTab={userSpaceTab}
            user={user}
            profile={userProfile}
            notifications={notifications}
            availableRooms={availableRooms}
            savedRooms={savedRoomsOrdered}
            lastSeenPubsAtMs={lastSeenPubsAtMs}
            unseenPublicationsCount={unseenPublicationsCount}
            onMarkPublicationsSeen={handleMarkPublicationsSeen}
            myRooms={myRooms}
            isAdmin={isAdmin}
            onClose={() => setShowUserSpace(false)}
            onUpdateProfile={handleUpdateProfile}
            onMarkNotificationRead={handleMarkNotificationRead}
            onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
            onDeleteNotification={handleDeleteNotification}
            onToggleRoomAvailability={handleToggleRoomAvailability}
            onDeleteRoom={handleDeleteRoom}
            onToggleSaveRoom={handleToggleSaveRoom}
            onOpenPublishRoom={openPublishModal}
            onOpenShare={() => navigateToView('share')}
            onOpenPrivacy={() => setShowPrivacyModal(true)}
            chatUnreadCount={chatUnreadCount}
            onOpenChat={() => openDirectChat()}
            onInspectRoom={handleInspectRoom}
            onOpenOwnPage={handleOpenOwnProfilePage}
            onSignOut={handleSignOut}
          />
        )}

        {showPrivacyModal && (
          <PrivacyPolicyModal
            open={showPrivacyModal}
            onClose={() => {
              setShowPrivacyModal(false);
              if (
                typeof window !== 'undefined' &&
                window.location.hash === '#confidentialite'
              ) {
                window.history.replaceState(
                  null,
                  '',
                  window.location.pathname + window.location.search
                );
              }
            }}
          />
        )}
      </Suspense>

      <QuickChatReplyBubble
        target={quickReplyPopup}
        onSendQuickReply={handleSendQuickReply}
        onOpenChat={handleOpenChatFromBubble}
        onClose={() => setQuickReplyPopup(null)}
      />

      <VoiceCallModal
        phase={voiceCall.phase}
        incomingExpanded={voiceCall.incomingExpanded}
        peerName={voiceCall.peerName}
        isPeerAdmin={voiceCall.isPeerAdmin}
        roomTitle={voiceCall.roomTitle}
        durationSec={voiceCall.durationSec}
        isMuted={voiceCall.isMuted}
        isSpeakerOn={voiceCall.isSpeakerOn}
        errorMessage={voiceCall.errorMessage}
        fallbackPhone={voiceCall.fallbackPhone}
        canRetry={voiceCall.canRetry}
        onAccept={() => void voiceCall.acceptCall()}
        onDecline={() => void voiceCall.declineCall()}
        onEnd={() => void voiceCall.endCall()}
        onRetry={voiceCall.retryCall}
        onToggleMute={voiceCall.toggleMute}
        onToggleSpeaker={voiceCall.toggleSpeaker}
        onExpandIncoming={voiceCall.expandIncoming}
        onDismissError={voiceCall.dismissError}
      />
    </div>
  );
}
