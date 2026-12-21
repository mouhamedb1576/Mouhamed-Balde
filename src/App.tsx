import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  Building2,
  Clock,
  Home,
  MapPin,
  Menu,
  MessageCircle,
  MessageSquare,
  Navigation,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { NavigationDrawer, type AppView } from './components/NavigationDrawer';
import { PublisherAvatar } from './components/PublisherAvatar';
import { RoomCard } from './components/RoomCard';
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
const ShareAppSection = lazy(() =>
  import('./components/ShareAppSection').then((m) => ({ default: m.ShareAppSection }))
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
  ROOM_CATEGORY_LABELS,
  type ChatConversation,
  type InquiryStatus,
  type RentalDuration,
  type RentalInquiry,
  type Room,
  type RoomCategory,
  type RoomPrivateContact,
  type UserAuthMethod,
  type UserNotification,
  type UserProfile,
  type UserRole,
} from './types';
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
  clearUserHabits,
  createEmptyHabits,
  getHabitInsightSummary,
  loadUserHabits,
  rankRoomsForUser,
  recordCategoryFilter,
  recordRoomContact,
  recordRoomView,
  recordSearchQuery,
  saveUserHabits,
  toggleFollowOwner,
  type FeedMode,
  type RankedRoomEntry,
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

function sendDeviceNotification(title: string, body: string, tag: string): void {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;
  const baseOptions: NotificationOptions = {
    body,
    icon: '/logo-labyrinthe-kolda.png',
    badge: '/logo-labyrinthe-kolda.png',
    tag,
  };
  const swOptions = {
    ...baseOptions,
    renotify: true,
    vibrate: [200, 100, 200],
    data: { url: '/' },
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
  const [searchRoomQuery, setSearchRoomQuery] = useState('');
  const [priceSort, setPriceSort] = useState<'recent' | 'nearby' | 'price_asc' | 'price_desc'>('recent');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [userCoords, setUserCoords] = useState<GeoPoint | null>(null);
  const [locatingUser, setLocatingUser] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [userHabits, setUserHabits] = useState<UserHabitsData>(() => createEmptyHabits());
  const [feedMode, setFeedMode] = useState<FeedMode>('for_you');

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
  } | null>(null);
  const [heroSearchFocused, setHeroSearchFocused] = useState(false);
  const [publicDirectoryProfiles, setPublicDirectoryProfiles] = useState<
    Array<{
      uid: string;
      displayName: string;
      neighborhood: string;
      region: string;
      role: 'locataire' | 'bailleur';
      photoUrl: string;
    }>
  >([]);
  const publicDirectoryFetchedRef = useRef(false);
  const publicProfileSyncedUidRef = useRef<string | null>(null);
  const [adminDirectoryUsers, setAdminDirectoryUsers] = useState<
    Array<{
      uid: string;
      name: string;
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
  const guardActiveRef = useRef<boolean>(false);
  const ignoreNextPopRef = useRef<boolean>(false);
  const exitTapCountRef = useRef<number>(0);
  const exitResetTimerRef = useRef<number | null>(null);
  const overlayRef = useRef({
    showPrivacyModal: false,
    showAddRoomModal: false,
    publisherProfileTarget: null as { ownerUid: string; ownerName: string } | null,
    inspectedRoom: null as Room | null,
    showUserSpace: false,
    showNavDrawer: false,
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

  useEffect(() => {
    overlayRef.current = {
      showPrivacyModal,
      showAddRoomModal,
      publisherProfileTarget,
      inspectedRoom,
      showUserSpace,
      showNavDrawer,
    };
  }, [showPrivacyModal, showAddRoomModal, publisherProfileTarget, inspectedRoom, showUserSpace, showNavDrawer]);

  useEffect(() => {
    userUidRef.current = user?.uid ?? null;
  }, [user]);

  const hasOpenOverlay = Boolean(
    showPrivacyModal ||
      showAddRoomModal ||
      inspectedRoom ||
      showUserSpace ||
      showNavDrawer
  );

  // Clear pending exit-tap warning whenever user navigates or opens a modal
  useEffect(() => {
    if (hasOpenOverlay || activeView !== 'home') {
      if (exitResetTimerRef.current !== null) {
        window.clearTimeout(exitResetTimerRef.current);
        exitResetTimerRef.current = null;
      }
      exitTapCountRef.current = 0;
      setExitHint(null);
    }
  }, [hasOpenOverlay, activeView]);

  // Arm a user-activated guard entry above base so Chrome Android / TWA cannot skip it via History Manipulation Intervention
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!window.history.state?.lkBase && !window.history.state?.lkGuard) {
      window.history.replaceState(
        { ...(window.history.state || {}), lkBase: true },
        '',
        window.location.href
      );
    }

    const ensureUserActivatedGuard = () => {
      if (ignoreNextPopRef.current) return;
      if (!guardActiveRef.current && !window.history.state?.lkGuard) {
        try {
          window.history.pushState({ lkGuard: true }, '', window.location.href);
          guardActiveRef.current = true;
        } catch {
          // Ignore restricted history environments
        }
      } else {
        guardActiveRef.current = Boolean(window.history.state?.lkGuard);
      }
    };

    // Sync guard state if browser already restored a guard entry on reload
    guardActiveRef.current = Boolean(window.history.state?.lkGuard);

    const resetExitCounter = () => {
      if (exitResetTimerRef.current !== null) {
        window.clearTimeout(exitResetTimerRef.current);
        exitResetTimerRef.current = null;
      }
      exitTapCountRef.current = 0;
      setExitHint(null);
    };

    const rearmGuard = () => {
      if (!guardActiveRef.current && !window.history.state?.lkGuard) {
        try {
          window.history.pushState({ lkGuard: true }, '', window.location.href);
          guardActiveRef.current = true;
        } catch {
          // Ignore restricted history environments
        }
      }
    };

    const onPopState = () => {
      if (ignoreNextPopRef.current) {
        ignoreNextPopRef.current = false;
        guardActiveRef.current = Boolean(window.history.state?.lkGuard);
        return;
      }

      guardActiveRef.current = Boolean(window.history.state?.lkGuard);

      // Give nested layers (camera modal, photo lightbox, mobile chat thread, profile sub-tab) first chance
      const backEvent = new CustomEvent('lk-back-press', { cancelable: true });
      window.dispatchEvent(backEvent);
      if (backEvent.defaultPrevented) {
        resetExitCounter();
        rearmGuard();
        return;
      }

      const ov = overlayRef.current;
      let closedOverlay = false;

      if (ov.showPrivacyModal) {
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
      }

      if (closedOverlay) {
        resetExitCounter();
        rearmGuard();
        return;
      }

      // No overlays open: step back through previous in-app views
      const prevView = viewHistoryRef.current.pop();
      if (prevView) {
        resetExitCounter();
        setActiveView(prevView);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        rearmGuard();
        return;
      }
      if (activeViewRef.current !== 'home') {
        resetExitCounter();
        setActiveView('home');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        rearmGuard();
        return;
      }

      // On home screen with nothing open: require 2 quick Back presses within 3s to close the APK
      if (exitResetTimerRef.current !== null) {
        window.clearTimeout(exitResetTimerRef.current);
        exitResetTimerRef.current = null;
      }
      exitTapCountRef.current += 1;

      if (exitTapCountRef.current < 2) {
        setExitHint('Appuyez encore une fois pour quitter');
        try {
          navigator.vibrate?.(35);
        } catch {
          // Ignore vibrate restrictions
        }
        rearmGuard();
        exitResetTimerRef.current = window.setTimeout(() => {
          exitTapCountRef.current = 0;
          setExitHint(null);
          exitResetTimerRef.current = null;
        }, 3000);
        return;
      }

      resetExitCounter();
      ignoreNextPopRef.current = true;
      window.history.back();
    };

    window.addEventListener('pointerdown', ensureUserActivatedGuard, {
      capture: true,
      passive: true,
    });
    window.addEventListener('touchstart', ensureUserActivatedGuard, {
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
      window.removeEventListener('pointerdown', ensureUserActivatedGuard, true);
      window.removeEventListener('touchstart', ensureUserActivatedGuard, true);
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
      limit(50)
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
                  `chat-${incoming.id}-${incoming.lastMessageAtMs}`
                );
                if (notOnChat) {
                  setQuickReplyPopup({
                    id: Date.now(),
                    conversationId: incoming.id,
                    senderName: incoming.userName || 'Membre',
                    senderIsAdmin: false,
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
                  `chat-admin-${conv.lastMessageAtMs}`
                );
                if (notOnChat) {
                  setQuickReplyPopup({
                    id: Date.now(),
                    conversationId: conv.id,
                    senderName: 'Le Labyrinthe Kolda',
                    senderIsAdmin: true,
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
      limit(100)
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

  // Lazy one-time fetch of public, zero-PII member directory when searching
  useEffect(() => {
    if (!searchRoomQuery.trim() || publicDirectoryFetchedRef.current) return;
    publicDirectoryFetchedRef.current = true;
    getDocs(query(collection(db, 'publicProfiles'), limit(150)))
      .then((snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            uid: String(data.uid ?? d.id),
            displayName: String(data.displayName ?? 'Membre').trim(),
            neighborhood: String(data.neighborhood ?? '').trim(),
            region: String(data.region ?? 'Kolda').trim(),
            role: (data.role === 'bailleur' ? 'bailleur' : 'locataire') as 'locataire' | 'bailleur',
            photoUrl: String(data.photoUrl ?? '').trim(),
          };
        });
        setPublicDirectoryProfiles(list);
      })
      .catch(() => {
        publicDirectoryFetchedRef.current = false;
      });
  }, [searchRoomQuery]);

  // One-time sync of the signed-in member's own zero-PII public directory card
  useEffect(() => {
    if (!authReady || !user || !userProfile) return;
    if (publicProfileSyncedUidRef.current === user.uid) return;
    publicProfileSyncedUidRef.current = user.uid;

    const displayName = clampToMaxDigits(
      `${userProfile.firstName || ''} ${userProfile.lastName || ''}`.trim() ||
        user.displayName ||
        'Membre Kolda',
      MAX_ALLOWED_DIGITS
    )
      .trim()
      .slice(0, 80);
    const neighborhood = clampToMaxDigits(
      (userProfile.neighborhood || '').trim(),
      MAX_ALLOWED_DIGITS
    )
      .trim()
      .slice(0, 80);
    const region = (userProfile.region || 'Kolda').trim().slice(0, 60);
    const role: UserRole = userProfile.role === 'bailleur' ? 'bailleur' : 'locataire';
    const photoUrl = (userProfile.photoUrl || '').trim();

    if (!displayName) return;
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
            String(cur.photoUrl ?? '') === photoUrl
          ) {
            return;
          }
        }
        return setDoc(pubRef, {
          uid: user.uid,
          displayName,
          neighborhood,
          region,
          role,
          photoUrl,
          updatedAt: serverTimestamp(),
        }).then(() => {
          setPublicDirectoryProfiles((prev) => {
            const nextEntry = { uid: user.uid, displayName, neighborhood, region, role, photoUrl };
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
        // Non-critical directory sync
      });
  }, [authReady, user, userProfile]);

  useEffect(() => {
    if (!isAdmin || !user) {
      adminDirectoryFetchedRef.current = false;
      setAdminDirectoryUsers([]);
      return;
    }
    if (!searchRoomQuery.trim() || adminDirectoryFetchedRef.current) return;
    adminDirectoryFetchedRef.current = true;
    getDocs(query(collection(db, 'users'), limit(100)))
      .then((snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const first = String(data.firstName ?? '').trim();
          const last = String(data.lastName ?? '').trim();
          const fullName = `${first} ${last}`.trim() || 'Membre';
          return {
            uid: String(data.uid ?? d.id),
            name: fullName,
            neighborhood: String(data.neighborhood ?? '').trim(),
            region: String(data.region ?? '').trim(),
            role: (data.role === 'bailleur' ? 'bailleur' : 'locataire') as 'locataire' | 'bailleur',
            photoUrl: String(data.photoUrl ?? '').trim(),
          };
        });
        setAdminDirectoryUsers(list);
      })
      .catch(() => {
        adminDirectoryFetchedRef.current = false;
      });
  }, [isAdmin, user, searchRoomQuery]);

  const directoryEntries = useMemo(() => {
    interface DirectoryEntry {
      key: string;
      uid: string;
      name: string;
      neighborhoods: string[];
      region: string;
      roleLabel: string;
      photoUrl: string;
      totalRooms: number;
      availableRooms: number;
      hasVerified: boolean;
      isOfficialBrand: boolean;
    }

    const map = new Map<string, DirectoryEntry>();

    for (const r of rooms) {
      const uid = (r.ownerUid || '').trim();
      const rawName = (r.ownerName || '').trim();
      const name = rawName || 'Le Labyrinthe Kolda';
      const key = uid ? `uid:${uid}` : 'brand:official';
      const area = (r.neighborhood || '').split(',')[0].trim();

      const existing = map.get(key);
      if (existing) {
        existing.totalRooms += 1;
        if (r.available) existing.availableRooms += 1;
        if (r.verifiedOnSite) existing.hasVerified = true;
        if (area && !existing.neighborhoods.includes(area)) {
          existing.neighborhoods.push(area);
        }
        if (existing.name === 'Le Labyrinthe Kolda' && rawName) {
          existing.name = rawName;
        }
      } else {
        map.set(key, {
          key,
          uid,
          name,
          neighborhoods: area ? [area] : [],
          region: 'Kolda',
          roleLabel: !uid || name === 'Le Labyrinthe Kolda' ? 'Officiel' : 'Publieur',
          photoUrl: '',
          totalRooms: 1,
          availableRooms: r.available ? 1 : 0,
          hasVerified: Boolean(r.verifiedOnSite),
          isOfficialBrand: !uid || name === 'Le Labyrinthe Kolda',
        });
      }
    }

    if (!map.has('brand:official')) {
      map.set('brand:official', {
        key: 'brand:official',
        uid: '',
        name: 'Le Labyrinthe Kolda',
        neighborhoods: ['Kolda'],
        region: 'Kolda',
        roleLabel: 'Officiel · Médiation',
        photoUrl: '',
        totalRooms: 0,
        availableRooms: 0,
        hasVerified: true,
        isOfficialBrand: true,
      });
    }

    for (const p of publicDirectoryProfiles) {
      if (!p.uid) continue;
      const key = `uid:${p.uid}`;
      const area = p.neighborhood.split(',')[0].trim();
      const roleLabel = p.role === 'bailleur' ? 'Bailleur' : 'Locataire';
      const existing = map.get(key);
      if (existing) {
        if (p.photoUrl) existing.photoUrl = p.photoUrl;
        if (p.region) existing.region = p.region;
        if (existing.totalRooms === 0) existing.roleLabel = roleLabel;
        else if (p.role === 'bailleur') existing.roleLabel = 'Bailleur';
        if (area && !existing.neighborhoods.includes(area)) {
          existing.neighborhoods.push(area);
        }
        if (p.displayName && (!existing.name || existing.name === 'Membre')) {
          existing.name = p.displayName;
        }
      } else {
        map.set(key, {
          key,
          uid: p.uid,
          name: p.displayName,
          neighborhoods: area ? [area] : [],
          region: p.region || 'Kolda',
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
        if (!uid) continue;
        const key = `uid:${uid}`;
        const area = (conv.userNeighborhood || '').split(',')[0].trim();
        const existing = map.get(key);
        if (existing) {
          if (area && !existing.neighborhoods.includes(area)) {
            existing.neighborhoods.push(area);
          }
          if (!existing.name && conv.userName) {
            existing.name = conv.userName.trim();
          }
        } else {
          map.set(key, {
            key,
            uid,
            name: (conv.userName || 'Membre').trim(),
            neighborhoods: area ? [area] : [],
            region: 'Kolda',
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
        if (!u.uid) continue;
        const key = `uid:${u.uid}`;
        const area = u.neighborhood.split(',')[0].trim();
        const roleLabel = u.role === 'bailleur' ? 'Bailleur' : 'Locataire';
        const existing = map.get(key);
        if (existing) {
          if (u.photoUrl) existing.photoUrl = u.photoUrl;
          if (u.region) existing.region = u.region;
          if (existing.totalRooms === 0) existing.roleLabel = roleLabel;
          else if (u.role === 'bailleur') existing.roleLabel = 'Bailleur';
          if (area && !existing.neighborhoods.includes(area)) {
            existing.neighborhoods.push(area);
          }
          if (u.name && (!existing.name || existing.name === 'Membre')) {
            existing.name = u.name;
          }
        } else {
          map.set(key, {
            key,
            uid: u.uid,
            name: u.name,
            neighborhoods: area ? [area] : [],
            region: u.region || 'Kolda',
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

    return Array.from(map.values());
  }, [rooms, publicDirectoryProfiles, isAdmin, conversations, adminDirectoryUsers]);

  const normalizeSearch = (val: string) =>
    val
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();

  const matchedUsers = useMemo(() => {
    const q = normalizeSearch(searchRoomQuery);
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    const list = directoryEntries.filter((entry) => {
      const haystack = normalizeSearch(
        [
          entry.name,
          entry.roleLabel,
          entry.region,
          entry.neighborhoods.join(' '),
          entry.isOfficialBrand ? 'gestionnaire admin officiel labyrinthe kolda' : '',
        ].join(' ')
      );
      return tokens.every((tok) => haystack.includes(tok));
    });

    return list.sort((a, b) => {
      const aName = normalizeSearch(a.name);
      const bName = normalizeSearch(b.name);
      const aPrefix = aName.startsWith(q) ? 1 : 0;
      const bPrefix = bName.startsWith(q) ? 1 : 0;
      if (aPrefix !== bPrefix) return bPrefix - aPrefix;
      const aNameMatch = aName.includes(q) ? 1 : 0;
      const bNameMatch = bName.includes(q) ? 1 : 0;
      if (aNameMatch !== bNameMatch) return bNameMatch - aNameMatch;
      if (a.totalRooms !== b.totalRooms) return b.totalRooms - a.totalRooms;
      if (a.hasVerified !== b.hasVerified) return a.hasVerified ? -1 : 1;
      return a.name.localeCompare(b.name, 'fr');
    });
  }, [directoryEntries, searchRoomQuery]);

  const filteredRooms = useMemo(() => {
    const q = normalizeSearch(searchRoomQuery);
    const list = rooms.filter((r) => {
      const catOk = categoryFilter === 'all' || r.category === categoryFilter;
      const availOk = !onlyAvailable || r.available;
      const haystack = q
        ? normalizeSearch(
            [
              r.title,
              r.neighborhood,
              r.locationDetails,
              r.description,
              r.ownerName || '',
              ROOM_CATEGORY_LABELS[r.category] || '',
              (r.amenities || []).join(' '),
            ].join(' ')
          )
        : '';
      const queryOk = !q || haystack.includes(q);
      return catOk && availOk && queryOk;
    });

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
  }, [rooms, categoryFilter, onlyAvailable, searchRoomQuery, priceSort, roomProximityMap]);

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

  const updateUserHabits = (updater: (prev: UserHabitsData) => UserHabitsData) => {
    if (!user?.uid) return;
    const uid = user.uid;
    setUserHabits((prev) => {
      const next = updater(prev);
      saveUserHabits(uid, next);
      return next;
    });
  };

  const handleInspectRoom = (room: Room) => {
    setInspectedRoom(room);
    updateUserHabits((prev) => recordRoomView(prev, room));
  };

  const handleTrackContact = (room: Room) => {
    updateUserHabits((prev) => recordRoomContact(prev, room));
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
    if (!ownerUid || !user?.uid) return;
    let nowFollowing = false;
    setUserHabits((prev) => {
      const result = toggleFollowOwner(prev, ownerUid);
      nowFollowing = result.following;
      saveUserHabits(user.uid, result.habits);
      return result.habits;
    });
    const label = (ownerName || '').trim();
    showBriefToast(
      nowFollowing
        ? label
          ? `Abonné à ${label}`
          : 'Abonné'
        : label
          ? `Vous ne suivez plus ${label}`
          : 'Abonnement retiré',
      nowFollowing
        ? 'Ses annonces seront priorisées dans votre fil.'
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

  const handleOpenPublisherProfile = (ownerUid: string, ownerName: string) => {
    setPublisherProfileTarget({
      ownerUid,
      ownerName: ownerName || 'Le Labyrinthe Kolda',
    });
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

  const rankedRoomEntries = useMemo(
    () =>
      rankRoomsForUser({
        rooms,
        habits: userHabits,
        userProfile,
        proximityScores: proximityScoresMap,
      }),
    [rooms, userHabits, userProfile, proximityScoresMap]
  );

  const followedOwnerSet = useMemo(
    () => new Set(userHabits.followedOwnerUids),
    [userHabits.followedOwnerUids]
  );

  const followingFeedEntries = useMemo<RankedRoomEntry[]>(
    () =>
      rankedRoomEntries
        .filter((entry) => Boolean(entry.room.ownerUid && followedOwnerSet.has(entry.room.ownerUid)))
        .slice(0, 6),
    [rankedRoomEntries, followedOwnerSet]
  );

  const habitInsights = useMemo(
    () => getHabitInsightSummary(userHabits, userProfile),
    [userHabits, userProfile]
  );

  const activeHomeFeedEntries = useMemo<RankedRoomEntry[]>(() => {
    if (feedMode === 'following') return followingFeedEntries;
    if (feedMode === 'nearby') {
      return nearbyRooms.map((room) => ({
        room,
        score: roomProximityMap[room.id]?.score ?? 0,
        reason:
          (roomProximityMap[room.id]?.score ?? 0) > 0
            ? roomProximityMap[room.id]?.proximityLabel || 'Près de vous'
            : null,
      }));
    }
    if (feedMode === 'recent') {
      return recentRooms.map((room) => ({
        room,
        score: room.createdAtMs ?? 0,
        reason: 'Publié récemment',
      }));
    }
    return rankedRoomEntries.slice(0, 6);
  }, [feedMode, followingFeedEntries, nearbyRooms, recentRooms, rankedRoomEntries, roomProximityMap]);

  const habitInsightParts = useMemo(() => {
    const parts: string[] = [];
    if (habitInsights.topCategoryLabel) parts.push(habitInsights.topCategoryLabel);
    if (habitInsights.topNeighborhood) parts.push(habitInsights.topNeighborhood.split(',')[0]);
    if (habitInsights.preferredBudgetFcfa) {
      parts.push(`~${formatFcfa(habitInsights.preferredBudgetFcfa)}`);
    }
    if (habitInsights.followedCount > 0) {
      parts.push(
        `${habitInsights.followedCount} propriétaire${habitInsights.followedCount > 1 ? 's' : ''} suivi${habitInsights.followedCount > 1 ? 's' : ''}`
      );
    }
    return parts;
  }, [habitInsights]);

  const navigateToView = (view: AppView) => {
    const current = activeViewRef.current;
    if (view !== current) {
      if (view === 'home') {
        viewHistoryRef.current = [];
      } else {
        const stack = viewHistoryRef.current;
        if (stack[stack.length - 1] !== current) {
          stack.push(current);
          if (stack.length > 20) stack.shift();
        }
      }
    }
    setActiveView(view);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const openPublishModal = () => {
    setShowAddRoomModal(true);
  };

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
    setShowNavDrawer(false);
    setShowUserSpace(false);
    setQuickReplyPopup(null);
    viewHistoryRef.current = [];
    activeViewRef.current = 'home';
    setActiveView('home');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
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
    const photoUrl = (payload.photoUrl || '').trim();
    if (!payload.uid || !displayName) return;

    try {
      await setDoc(doc(db, 'publicProfiles', payload.uid), {
        uid: payload.uid,
        displayName,
        neighborhood,
        region,
        role,
        photoUrl,
        updatedAt: serverTimestamp(),
      });
      setPublicDirectoryProfiles((prev) => {
        const nextEntry = { uid: payload.uid, displayName, neighborhood, region, role, photoUrl };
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
        available: updates.available,
        updatedAt: serverTimestamp(),
      };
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
        } else if (typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }, 60);
    });
  };

  const needsProfileCompletion = Boolean(
    user && isUserVerified(user) && profileLoaded && !userProfile && !isAdmin
  );

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8F7] text-[#14171A] p-6">
        <div className="text-center space-y-2">
          <div className="font-display text-2xl font-bold text-[#0F4C3A]">
            Le Labyrinthe Kolda
          </div>
          <p className="text-xs text-[#525C58]">Chargement de votre espace...</p>
        </div>
      </div>
    );
  }

  const showWelcomeGate =
    !user || !isUserVerified(user) || needsProfileCompletion;

  const swUpdateBanner = pendingSwUpdate ? (
    <div
      role="status"
      className="fixed bottom-16 md:bottom-4 right-4 z-50 flex items-center gap-3 rounded-xl bg-[#0F4C3A] px-4 py-2.5 text-xs font-medium text-white shadow-xl border border-[#1E6E56]"
    >
      <span>Nouvelle version disponible</span>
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
    <div className="min-h-screen flex flex-col bg-[#F7F8F7] text-[#14171A]">
      {/* Compact Sticky Header: single seamless full-width blurred official logo background */}
      <header className="sticky top-0 z-40 overflow-hidden bg-[#0B3A2C] border-b border-[#FDE68A]/25 shadow-sm">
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

        <div className="relative z-10 max-w-6xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-3">
          {/* Left Zone: Profile Avatar + Brand Name + Notification Bell */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                showActionPreview('Profil');
                openProfileTab('menu');
              }}
              aria-label="Ouvrir mon profil"
              title="Profil"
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

      <main id="top" className="flex-1">
        {activeView === 'home' && (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-6">
            {/* Compact Editorial Hero Card */}
            <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#082B20] via-[#0F4C3A] to-[#135E48] border border-[#1E6E56] text-white p-5 sm:p-7 shadow-[0_14px_34px_rgba(15,76,58,0.16)]">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-16 -right-10 w-64 h-64 rounded-full bg-[#F6D365]/18 blur-3xl"
              />
              <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-7 items-center">
                <div className="lg:col-span-7 space-y-4">
                  <div className="flex items-center gap-3.5">
                    <div className="shrink-0 w-12 h-12 sm:w-14 sm:h-14 rounded-full overflow-hidden border-2 border-[#F6D365]/65 bg-[#F4EED6] shadow-md">
                      <img
                        src="/logo-labyrinthe-kolda.png"
                        alt="Logo Le Labyrinthe Kolda"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div>
                      <p className="text-[11px] font-medium tracking-[0.04em] text-[#A7F3D0]">
                        Bonjour {userProfile?.firstName || 'bienvenue'} · Kolda
                      </p>
                      <h1 className="font-display text-[1.45rem] sm:text-[1.95rem] font-semibold leading-[1.12] tracking-[-0.02em] text-white text-balance">
                        Trouvez ou publiez un logement à{' '}
                        <em className="italic font-medium text-[#FDE68A]">Kolda</em>
                      </h1>
                    </div>
                  </div>

                  {/* Quick Inline Search (Rooms + Users simultaneously) */}
                  <div className="relative">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        setHeroSearchFocused(false);
                        navigateToView('search');
                      }}
                      className="flex items-center gap-2 bg-white rounded-xl p-1.5 shadow-sm"
                    >
                      <div className="relative flex-1 min-w-0">
                        <Search
                          className="w-4 h-4 text-[#8A9490] absolute left-3 top-1/2 -translate-y-1/2"
                          aria-hidden="true"
                        />
                        <input
                          type="search"
                          value={searchRoomQuery}
                          onFocus={() => setHeroSearchFocused(true)}
                          onBlur={() => {
                            window.setTimeout(() => setHeroSearchFocused(false), 160);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setHeroSearchFocused(false);
                          }}
                          onChange={(e) => {
                            setSearchRoomQuery(e.target.value);
                            setHeroSearchFocused(true);
                          }}
                          placeholder="Chambre, quartier ou personne..."
                          className="w-full pl-9 pr-2 py-2 bg-transparent text-sm text-[#14171A] placeholder:text-[#8A9490] focus:outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        className="min-h-[40px] px-4 py-2 bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Chercher
                      </button>
                    </form>

                    {heroSearchFocused && searchRoomQuery.trim().length > 0 && (
                      <div
                        className="absolute left-0 right-0 top-full mt-2 z-40 bg-white border border-[#E4E7E5] rounded-2xl shadow-2xl overflow-hidden text-left max-h-[65vh] overflow-y-auto"
                        role="listbox"
                        aria-label="Résultats rapides"
                      >
                        {matchedUsers.length === 0 && filteredRooms.length === 0 ? (
                          <div className="px-4 py-5 text-center text-xs text-[#525C58]">
                            Aucun logement ni utilisateur trouvé pour « {searchRoomQuery.trim()} ».
                          </div>
                        ) : (
                          <>
                            {matchedUsers.length > 0 && (
                              <div className="p-2 border-b border-[#E4E7E5]">
                                <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#525C58]">
                                  Utilisateurs ({matchedUsers.length})
                                </p>
                                <div className="space-y-0.5">
                                  {matchedUsers.slice(0, 4).map((entry) => (
                                    <button
                                      key={entry.key}
                                      type="button"
                                      onMouseDown={(e) => e.preventDefault()}
                                      onClick={() => {
                                        setHeroSearchFocused(false);
                                        handleOpenPublisherProfile(entry.uid, entry.name);
                                      }}
                                      className="w-full px-2 py-2 rounded-xl hover:bg-[#F7F8F7] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                                    >
                                      <PublisherAvatar
                                        name={entry.name}
                                        size="sm"
                                        photoUrl={entry.photoUrl}
                                      />
                                      <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-1 min-w-0">
                                          <span className="text-sm font-semibold text-[#14171A] truncate">
                                            {entry.name}
                                          </span>
                                          {entry.hasVerified && (
                                            <BadgeCheck
                                              className="w-3.5 h-3.5 text-[#0284C7] shrink-0"
                                              aria-hidden="true"
                                            />
                                          )}
                                        </div>
                                        <p className="text-[11px] text-[#525C58] truncate">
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
                              </div>
                            )}

                            {filteredRooms.length > 0 && (
                              <div className="p-2">
                                <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#525C58]">
                                  Logements ({filteredRooms.length})
                                </p>
                                <div className="space-y-0.5">
                                  {filteredRooms.slice(0, 4).map((room) => (
                                    <button
                                      key={`quick-room-${room.id}`}
                                      type="button"
                                      onMouseDown={(e) => e.preventDefault()}
                                      onClick={() => {
                                        setHeroSearchFocused(false);
                                        handleInspectRoom(room);
                                      }}
                                      className="w-full px-2 py-2 rounded-xl hover:bg-[#F7F8F7] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                                    >
                                      <img
                                        src={room.imageUrl}
                                        alt={room.title}
                                        referrerPolicy="no-referrer"
                                        className="w-10 h-10 rounded-lg object-cover bg-[#F1F3F2] shrink-0"
                                      />
                                      <div className="flex-1 min-w-0">
                                        <p className="text-sm font-semibold text-[#14171A] truncate">
                                          {room.title}
                                        </p>
                                        <p className="text-[11px] text-[#525C58] truncate tabular-nums">
                                          {room.neighborhood.split(',')[0]} ·{' '}
                                          <strong className="text-[#0F4C3A] font-semibold">
                                            {formatFcfa(room.priceMonthFcfa)}/mois
                                          </strong>
                                        </p>
                                      </div>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}

                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                setHeroSearchFocused(false);
                                navigateToView('search');
                              }}
                              className="w-full px-4 py-2.5 bg-[#F7F8F7] hover:bg-[#EEF3F0] border-t border-[#E4E7E5] text-xs font-semibold text-[#0F4C3A] text-center cursor-pointer transition-colors"
                            >
                              Voir tous les résultats ({matchedUsers.length + filteredRooms.length})
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {/* 2 Primary Actions */}
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={openPublishModal}
                      className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 bg-[#FDE68A] hover:bg-[#F6D365] text-[#082B20] text-xs font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      <span>Publier un logement</span>
                    </button>
                    <a
                      href={buildCoordinatorContactUrl()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 bg-white/12 hover:bg-white/20 border border-white/20 text-white text-xs font-medium rounded-xl transition-colors whitespace-nowrap tabular-nums"
                    >
                      <MessageCircle className="w-4 h-4 text-[#A7F3D0]" aria-hidden="true" />
                      <span>Liaison {COORDINATOR_WHATSAPP_DISPLAY}</span>
                    </a>
                  </div>
                </div>

                {/* Compact Kolda Hero Visual (mobile, tablet & desktop) */}
                <div className="lg:col-span-5">
                  <div className="relative rounded-xl overflow-hidden border border-[#FDE68A]/35 bg-[#0B3A2C] shadow-md">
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
                    {!heroImgFailed ? (
                      <div className="relative z-10">
                        <div className="p-2.5 sm:p-3">
                          <div className="aspect-video w-full rounded-lg overflow-hidden bg-[#F4EED6] shadow-md border border-[#FDE68A]/30">
                            <img
                              src={HERO_IMAGE_PATH}
                              alt="Carte épurée de la région de Kolda : Médina Yoro Foula, Kolda et Vélingara"
                              referrerPolicy="no-referrer"
                              onError={() => setHeroImgFailed(true)}
                              className="w-full h-full object-contain"
                            />
                          </div>
                        </div>
                        <div className="px-3.5 py-2.5 border-t border-[#FDE68A]/25 drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]">
                          <div className="text-[11px] text-[#A7F3D0]">
                            Médina Yoro Foula · Kolda · Vélingara
                          </div>
                          <div className="text-xs font-medium text-white">
                            Visites organisées · Paiement cash sur place
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="relative z-10 w-full h-full flex flex-col items-center justify-center p-6 text-white/80">
                        <Building2 className="w-8 h-8 mb-2 text-[#FDE68A]" />
                        <span className="font-display text-base">Le Labyrinthe Kolda</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* Tight 4-Column KPI Strip */}
            <section className="grid grid-cols-2 lg:grid-cols-4 border border-[#E4E7E5] rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-[#E4E7E5] bg-white overflow-hidden">
              <div className="px-4 py-3.5">
                <div className="text-[11px] text-[#525C58]">Disponibles</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-[#14171A] tabular-nums">
                  {availableCount} / {rooms.length}
                </div>
              </div>
              <div className="px-4 py-3.5">
                <div className="text-[11px] text-[#525C58]">Loyer dès</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-[#14171A] tabular-nums">
                  {formatFcfa(minPriceFcfa)}
                </div>
              </div>
              <div className="px-4 py-3.5">
                <div className="text-[11px] text-[#525C58]">Zone</div>
                <div className="mt-0.5 text-sm font-semibold text-[#14171A]">
                  Kolda · Casamance
                </div>
              </div>
              <div className="px-4 py-3.5">
                <div className="text-[11px] text-[#525C58]">Liaison WhatsApp</div>
                <a
                  href={buildCoordinatorContactUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-0.5 inline-block font-mono text-sm sm:text-base font-semibold text-[#0F4C3A] hover:underline tabular-nums"
                >
                  {COORDINATOR_WHATSAPP_DISPLAY}
                </a>
              </div>
            </section>

            {/* Renter Contact Callout — Always contact 77 938 52 43 */}
            <section className="rounded-2xl border border-[#0F4C3A]/20 bg-[#0F4C3A]/[0.06] px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-semibold text-[#14171A]">
                  Un logement vous arrange ? Contactez le{' '}
                  <span className="font-mono text-[#0F4C3A] tabular-nums">
                    {COORDINATOR_WHATSAPP_DISPLAY}
                  </span>
                </p>
                <p className="text-[11px] sm:text-xs text-[#525C58] mt-0.5">
                  Toute visite et mise en relation passe uniquement par notre liaison WhatsApp ou appel direct.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openDirectChat()}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white text-xs font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Chat direct</span>
                </button>
                <a
                  href={buildCoordinatorContactUrl()}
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
            </section>

            {/* Dynamic Personalized Feed */}
            <section>
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-4">
                <div>
                  <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#14171A] tracking-[-0.02em]">
                    Votre fil <em className="italic font-medium text-[#0F4C3A]">dynamique</em>
                  </h2>
                  <p className="text-xs text-[#525C58] mt-0.5">
                    {feedMode === 'for_you'
                      ? 'Annonces classées selon vos habitudes, votre budget, votre proximité et vos abonnements.'
                      : feedMode === 'following'
                        ? 'Les dernières publications des propriétaires que vous suivez.'
                        : feedMode === 'nearby'
                          ? userCoords
                            ? 'Logements disponibles triés selon votre position GPS actuelle.'
                            : hasProximityMatch && userProfile?.neighborhood
                              ? `Suggestions autour de ${userProfile.neighborhood}. Activez le GPS pour affiner.`
                              : 'Activez votre localisation pour voir les logements les plus proches.'
                          : 'Les toutes dernières chambres et maisons ajoutées à Kolda.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFeedMode('nearby');
                    handleLocateUser();
                  }}
                  disabled={locatingUser}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 bg-white border border-[#0F4C3A]/35 hover:border-[#0F4C3A] text-[#0F4C3A] text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto disabled:opacity-60"
                >
                  <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {locatingUser
                      ? 'Localisation...'
                      : userCoords
                        ? 'Actualiser ma position'
                        : 'Utiliser ma position'}
                  </span>
                </button>
              </div>

              {/* Feed Mode Switcher */}
              <div
                className="flex items-center gap-1 p-1 bg-[#F1F3F2] rounded-xl overflow-x-auto mb-3.5"
                role="tablist"
                aria-label="Filtrer le fil d’actualité"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={feedMode === 'for_you'}
                  onClick={() => setFeedMode('for_you')}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    feedMode === 'for_you'
                      ? 'bg-white text-[#0F4C3A] shadow-sm'
                      : 'text-[#525C58] hover:text-[#14171A]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Pour vous</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={feedMode === 'following'}
                  onClick={() => setFeedMode('following')}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    feedMode === 'following'
                      ? 'bg-white text-[#0F4C3A] shadow-sm'
                      : 'text-[#525C58] hover:text-[#14171A]'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    Suivis{habitInsights.followedCount > 0 ? ` (${habitInsights.followedCount})` : ''}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={feedMode === 'nearby'}
                  onClick={() => setFeedMode('nearby')}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    feedMode === 'nearby'
                      ? 'bg-white text-[#0F4C3A] shadow-sm'
                      : 'text-[#525C58] hover:text-[#14171A]'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Près de vous</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={feedMode === 'recent'}
                  onClick={() => setFeedMode('recent')}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    feedMode === 'recent'
                      ? 'bg-white text-[#0F4C3A] shadow-sm'
                      : 'text-[#525C58] hover:text-[#14171A]'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Récents</span>
                </button>
              </div>

              {/* Habit Insight Strip */}
              {habitInsights.hasInsights && habitInsightParts.length > 0 && (
                <div className="mb-4 px-3.5 py-2.5 bg-[#0F4C3A]/[0.05] border border-[#0F4C3A]/15 rounded-xl flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-start sm:items-center gap-2 min-w-0">
                    <Sparkles className="w-3.5 h-3.5 text-[#0F4C3A] shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                    <p className="text-[11px] sm:text-xs text-[#14171A] leading-snug">
                      <span className="font-semibold text-[#0F4C3A]">Adapté à votre profil :</span>{' '}
                      <span className="text-[#525C58]">{habitInsightParts.join(' · ')}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetHabits}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#525C58] hover:text-[#0F4C3A] rounded-lg hover:bg-white/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    title="Réinitialiser les préférences apprises sur cet appareil"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Réinitialiser</span>
                  </button>
                </div>
              )}

              {locationNotice && (
                <p className="mb-3 text-xs text-[#0F4C3A] font-medium" role="status">
                  {locationNotice}
                </p>
              )}

              {feedMode === 'following' && activeHomeFeedEntries.length === 0 ? (
                <div className="p-8 text-center bg-white border border-[#E4E7E5] rounded-2xl">
                  <div className="w-11 h-11 mx-auto mb-3 rounded-xl bg-[#0F4C3A]/10 text-[#0F4C3A] flex items-center justify-center">
                    <Users className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-semibold text-[#14171A]">
                    Aucun propriétaire suivi pour le moment
                  </p>
                  <p className="text-xs text-[#525C58] mt-1 max-w-md mx-auto">
                    Appuyez sur <span className="font-semibold text-[#14171A]">Suivre</span> sur une annonce qui vous plaît pour retrouver ses prochaines publications ici en priorité.
                  </p>
                  <button
                    type="button"
                    onClick={() => setFeedMode('for_you')}
                    className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Découvrir Pour vous</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {activeHomeFeedEntries.map(({ room, reason }) => {
                    const canManage = Boolean(
                      user && room.inFirestore && (isAdmin || room.ownerUid === user.uid)
                    );
                    const canFollowOwner = Boolean(
                      user && room.ownerUid && room.ownerUid !== user.uid
                    );
                    return (
                      <RoomCard
                        key={`feed-${feedMode}-${room.id}`}
                        room={room}
                        appUrl={appUrl}
                        isAdmin={isAdmin}
                        canManage={canManage}
                        currentUserUid={user?.uid}
                        proximityLabel={roomProximityMap[room.id]?.proximityLabel}
                        recommendationReason={reason}
                        isRecent={recentIdsSet.has(room.id)}
                        isFollowingOwner={Boolean(room.ownerUid && followedOwnerSet.has(room.ownerUid))}
                        canFollowOwner={canFollowOwner}
                        onToggleFollowOwner={handleToggleFollowOwner}
                        onOpenPublisherProfile={handleOpenPublisherProfile}
                        onAdminChatOwner={handleAdminChatOwner}
                        onEdit={handleEditRoom}
                        onContactTrack={handleTrackContact}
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
              )}

              <div className="mt-5 flex justify-center">
                <button
                  type="button"
                  onClick={() => navigateToView('search')}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 bg-white border border-[#E4E7E5] hover:border-[#0F4C3A] text-[#14171A] text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                >
                  <Search className="w-4 h-4 text-[#0F4C3A]" aria-hidden="true" />
                  <span>Voir tout le catalogue ({rooms.length} logements)</span>
                </button>
              </div>
            </section>

            {/* Recent Publications (hidden when Récents tab is active to avoid duplicates) */}
            {feedMode !== 'recent' && (
              <section>
                <div className="flex items-end justify-between gap-3 mb-4">
                  <div>
                    <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#14171A] tracking-[-0.02em]">
                      Publications <em className="italic font-medium text-[#0F4C3A]">récentes</em>
                    </h2>
                    <p className="text-xs text-[#525C58] mt-0.5">
                      Les dernières chambres et maisons ajoutées à Kolda.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateToView('search')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F4C3A] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Tout voir ({rooms.length})</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {recentRooms.slice(0, 3).map((room) => {
                    const canManage = Boolean(
                      user && room.inFirestore && (isAdmin || room.ownerUid === user.uid)
                    );
                    const canFollowOwner = Boolean(
                      user && room.ownerUid && room.ownerUid !== user.uid
                    );
                    return (
                      <RoomCard
                        key={`recent-${room.id}`}
                        room={room}
                        appUrl={appUrl}
                        isAdmin={isAdmin}
                        canManage={canManage}
                        currentUserUid={user?.uid}
                        proximityLabel={roomProximityMap[room.id]?.proximityLabel}
                        isRecent
                        isFollowingOwner={Boolean(room.ownerUid && followedOwnerSet.has(room.ownerUid))}
                        canFollowOwner={canFollowOwner}
                        onToggleFollowOwner={handleToggleFollowOwner}
                        onOpenPublisherProfile={handleOpenPublisherProfile}
                        onAdminChatOwner={handleAdminChatOwner}
                        onEdit={handleEditRoom}
                        onContactTrack={handleTrackContact}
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
              </section>
            )}

            {/* Quick 2-Card Shortcut Strip */}
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => navigateToView('demandes')}
                className="p-4 sm:p-5 bg-white border border-[#E4E7E5] hover:border-[#0F4C3A]/45 rounded-2xl text-left flex items-center justify-between gap-4 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#0F4C3A]/10 text-[#0F4C3A] flex items-center justify-center shrink-0">
                    <MessageCircle className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#14171A]">
                      Faire une demande de visite
                    </div>
                    <div className="text-xs text-[#525C58] truncate">
                      Laissez votre numéro ou consultez le suivi
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#8A9490] shrink-0" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => navigateToView('share')}
                className="p-4 sm:p-5 bg-white border border-[#E4E7E5] hover:border-[#0F4C3A]/45 rounded-2xl text-left flex items-center justify-between gap-4 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#0F4C3A]/10 text-[#0F4C3A] flex items-center justify-center shrink-0">
                    <Share2 className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#14171A]">
                      Télécharger & Partager l’appli
                    </div>
                    <div className="text-xs text-[#525C58] truncate">
                      WhatsApp, Facebook, TikTok, Instagram
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#8A9490] shrink-0" aria-hidden="true" />
              </button>
            </section>
          </div>
        )}

        {activeView === 'search' && (
          <section id="chambres" className="py-6 sm:py-10 bg-white min-h-[60vh]">
            <div className="max-w-6xl mx-auto px-4 sm:px-6">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-[#0F4C3A] mb-1">
                    Catalogue complet à Kolda
                  </p>
                  <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#14171A] tracking-[-0.02em]">
                    Chercher un <em className="italic font-medium text-[#0F4C3A]">logement</em> ou une personne
                  </h1>
                </div>

                <button
                  type="button"
                  onClick={openPublishModal}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 bg-[#0F4C3A] text-white text-xs font-medium rounded-xl hover:bg-[#0B3A2C] transition-colors cursor-pointer whitespace-nowrap self-start md:self-auto"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Publier un logement</span>
                </button>
              </div>

              {authError && (
                <p className="mt-3 text-xs text-[#8C3B2B]" role="alert">
                  {authError}
                </p>
              )}

              {/* Dynamic Filter, Search & Sort Controls */}
              <div className="mt-5 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex items-center gap-1 p-1 bg-[#F1F3F2] rounded-xl overflow-x-auto">
                    <button
                      type="button"
                      onClick={() => handleSelectCategoryFilter('all')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        categoryFilter === 'all'
                          ? 'bg-white text-[#14171A] shadow-sm'
                          : 'text-[#525C58] hover:text-[#14171A]'
                      }`}
                    >
                      Tous ({rooms.length})
                    </button>
                    {(Object.keys(ROOM_CATEGORY_LABELS) as RoomCategory[]).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => handleSelectCategoryFilter(cat)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          categoryFilter === cat
                            ? 'bg-white text-[#14171A] shadow-sm'
                            : 'text-[#525C58] hover:text-[#14171A]'
                        }`}
                      >
                        {ROOM_CATEGORY_LABELS[cat]}
                      </button>
                    ))}
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#525C58] cursor-pointer select-none whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={onlyAvailable}
                      onChange={(e) => setOnlyAvailable(e.target.checked)}
                      className="w-4 h-4 accent-[#0F4C3A] rounded"
                    />
                    <span>Disponibles uniquement</span>
                  </label>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <div className="relative flex-1">
                    <Search
                      className="w-4 h-4 text-[#8A9490] absolute left-3 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={searchRoomQuery}
                      onChange={(e) => setSearchRoomQuery(e.target.value)}
                      placeholder="Chambre, quartier (Sikilo...), type ou nom d'une personne..."
                      className="w-full pl-9 pr-3 py-2.5 bg-white border border-[#E4E7E5] rounded-xl text-sm text-[#14171A] placeholder:text-[#8A9490] focus:outline-none focus:border-[#0F4C3A]"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleLocateUser}
                    disabled={locatingUser}
                    className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 border text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
                      priceSort === 'nearby' || userCoords
                        ? 'bg-[#0F4C3A] border-[#0F4C3A] text-white'
                        : 'bg-white border-[#E4E7E5] text-[#0F4C3A] hover:border-[#0F4C3A]'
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
                    className="px-3.5 py-2.5 bg-white border border-[#E4E7E5] rounded-xl text-sm text-[#14171A] focus:outline-none focus:border-[#0F4C3A]"
                  >
                    <option value="recent">Plus récentes</option>
                    <option value="nearby">Près de moi</option>
                    <option value="price_asc">Prix croissant</option>
                    <option value="price_desc">Prix décroissant</option>
                  </select>
                </div>

                {locationNotice && (
                  <p className="text-xs text-[#0F4C3A] font-medium" role="status">
                    {locationNotice}
                  </p>
                )}

                <div className="rounded-xl border border-[#0F4C3A]/20 bg-[#0F4C3A]/[0.05] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#14171A]">
                    Si un logement vous arrange, contactez uniquement le{' '}
                    <strong className="font-mono text-[#0F4C3A] tabular-nums">
                      {COORDINATOR_WHATSAPP_DISPLAY}
                    </strong>
                    .
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => openDirectChat()}
                      className="font-semibold text-[#0F4C3A] hover:underline cursor-pointer"
                    >
                      Chat direct
                    </button>
                    <a
                      href={buildCoordinatorContactUrl()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-[#15803D] hover:underline"
                    >
                      WhatsApp
                    </a>
                    <a
                      href={buildTelHref(COORDINATOR_WHATSAPP_LOCAL)}
                      className="font-semibold text-[#0F4C3A] hover:underline tabular-nums"
                    >
                      Appeler
                    </a>
                  </div>
                </div>
              </div>

              {searchRoomQuery.trim().length > 0 && matchedUsers.length > 0 && (
                <div className="mt-6">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#0F4C3A] flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Utilisateurs & publieurs ({matchedUsers.length})</span>
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {matchedUsers.map((entry) => (
                      <button
                        key={`search-user-${entry.key}`}
                        type="button"
                        onClick={() => handleOpenPublisherProfile(entry.uid, entry.name)}
                        className="w-full p-3 rounded-2xl border border-[#E4E7E5] hover:border-[#0F4C3A]/40 bg-[#F7F8F7] hover:bg-white flex items-center gap-3 text-left transition-all cursor-pointer shadow-xs"
                      >
                        <PublisherAvatar
                          name={entry.name}
                          size="md"
                          photoUrl={entry.photoUrl}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-sm font-semibold text-[#14171A] truncate">
                              {entry.name}
                            </span>
                            {entry.hasVerified && (
                              <BadgeCheck
                                className="w-4 h-4 text-[#0284C7] shrink-0"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          <p className="text-xs text-[#525C58] truncate">
                            {entry.roleLabel}
                            {entry.totalRooms > 0
                              ? ` · ${entry.totalRooms} ${entry.totalRooms > 1 ? 'logements' : 'logement'}`
                              : ''}
                          </p>
                          {entry.neighborhoods.length > 0 && (
                            <p className="text-[11px] text-[#0F4C3A] truncate mt-0.5">
                              {entry.neighborhoods.slice(0, 3).join(', ')}
                            </p>
                          )}
                        </div>
                        <ArrowRight
                          className="w-4 h-4 text-[#8A9490] shrink-0"
                          aria-hidden="true"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {filteredRooms.length === 0 ? (
                <div className="mt-7 p-8 sm:p-10 text-center border border-[#E4E7E5] rounded-2xl bg-[#F7F8F7]">
                  <p className="text-sm font-medium text-[#14171A]">
                    {matchedUsers.length > 0
                      ? 'Aucun logement ne correspond directement à cette recherche.'
                      : 'Aucun logement ni utilisateur ne correspond à votre recherche.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryFilter('all');
                      setSearchRoomQuery('');
                      setOnlyAvailable(false);
                    }}
                    className="mt-3 px-4 py-2 bg-white border border-[#E4E7E5] text-xs font-medium rounded-lg hover:bg-[#F1F3F2] cursor-pointer"
                  >
                    Réinitialiser les filtres
                  </button>
                </div>
              ) : (
                <div className="mt-7">
                  {searchRoomQuery.trim().length > 0 && (
                    <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#525C58] mb-3 flex items-center gap-1.5">
                      <Home className="w-3.5 h-3.5 text-[#0F4C3A]" aria-hidden="true" />
                      <span>Logements ({filteredRooms.length})</span>
                    </h2>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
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
                        proximityLabel={roomProximityMap[room.id]?.proximityLabel}
                        isRecent={recentIdsSet.has(room.id)}
                        isFollowingOwner={Boolean(room.ownerUid && followedOwnerSet.has(room.ownerUid))}
                        canFollowOwner={canFollowOwner}
                        onToggleFollowOwner={handleToggleFollowOwner}
                        onOpenPublisherProfile={handleOpenPublisherProfile}
                        onAdminChatOwner={handleAdminChatOwner}
                        onEdit={handleEditRoom}
                        onContactTrack={handleTrackContact}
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
          </section>
        )}

        {activeView === 'chat' && (
          <Suspense
            fallback={
              <div className="max-w-4xl mx-auto px-4 py-12 text-center text-xs text-[#525C58]">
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
        )}

        {activeView === 'demandes' && (
          <Suspense
            fallback={
              <div className="max-w-4xl mx-auto px-4 py-12 text-center text-xs text-[#525C58]">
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

        {activeView === 'share' && (
          <Suspense
            fallback={
              <div className="max-w-4xl mx-auto px-4 py-12 text-center text-xs text-[#525C58]">
                Chargement du module de partage...
              </div>
            }
          >
            <div className="min-h-[60vh] bg-white">
              <ShareAppSection appUrl={appUrl} availableCount={availableCount} />
            </div>
          </Suspense>
        )}
      </main>

      {/* Compact Footer: hidden in full-screen chat so bottom composer stays pinned */}
      {activeView !== 'chat' && (
      <footer className="relative overflow-hidden border-t border-[#FDE68A]/25 bg-[#0B3A2C] pt-8 pb-24 md:pb-8">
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
              onClick={() => openProfileTab('menu')}
              className="text-white hover:text-[#FDE68A] underline underline-offset-4 cursor-pointer"
            >
              Mon Profil
            </button>
          </div>
        </div>
      </footer>
      )}

      {/* Mobile Bottom Thumb Bar (hidden in full-screen chat so composer stays pinned) */}
      {activeView !== 'chat' && (
      <nav
        aria-label="Navigation mobile"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-white/95 backdrop-blur-md border-t border-[#E4E7E5] grid grid-cols-5"
      >
        <button
          type="button"
          onClick={() => {
            showActionPreview('Accueil');
            navigateToView('home');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            activeView === 'home' ? 'text-[#0F4C3A]' : 'text-[#525C58]'
          }`}
        >
          <Home className="w-4 h-4" aria-hidden="true" />
          <span>Accueil</span>
        </button>
        <button
          type="button"
          onClick={() => {
            showActionPreview('Chercher');
            navigateToView('search');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            activeView === 'search' ? 'text-[#0F4C3A]' : 'text-[#525C58]'
          }`}
        >
          <Search className="w-4 h-4" aria-hidden="true" />
          <span>Chercher</span>
        </button>
        <button
          type="button"
          onClick={() => {
            showActionPreview('Publier');
            openPublishModal();
          }}
          className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-[#525C58] cursor-pointer"
        >
          <Plus className="w-4 h-4 text-[#0F4C3A]" aria-hidden="true" />
          <span>Publier</span>
        </button>
        <button
          type="button"
          onClick={() => {
            showActionPreview('Chat');
            openDirectChat();
          }}
          className="relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-[#525C58] cursor-pointer"
        >
          <div className="relative">
            <MessageSquare className="w-4 h-4" aria-hidden="true" />
            {chatUnreadCount > 0 && (
              <span className="absolute -top-1.5 -right-2 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[#B91C1C] text-white text-[9px] font-mono font-bold flex items-center justify-center tabular-nums">
                {chatUnreadCount > 9 ? '9+' : chatUnreadCount}
              </span>
            )}
          </div>
          <span>Chat</span>
        </button>
        <button
          type="button"
          onClick={() => {
            showActionPreview('Partager');
            navigateToView('share');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
            activeView === 'share' ? 'text-[#0F4C3A]' : 'text-[#525C58]'
          }`}
        >
          <Share2 className="w-4 h-4" aria-hidden="true" />
          <span>Partager</span>
        </button>
      </nav>
      )}

      {/* Offline Connectivity Banner */}
      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-16 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-[#14171A] px-3.5 py-2 text-xs font-medium text-white shadow-lg"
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
        onClose={() => setShowNavDrawer(false)}
        onNavigate={navigateToView}
        onOpenPublish={openPublishModal}
        onOpenProfile={openProfileTab}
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
            className="fixed bottom-[68px] md:bottom-5 inset-x-3 md:inset-x-auto md:right-5 md:max-w-sm z-40 rounded-2xl bg-white border border-[#0F4C3A]/25 shadow-[0_12px_32px_rgba(8,43,32,0.18)] p-3.5 flex items-start gap-3"
          >
            <div className="w-9 h-9 rounded-xl bg-[#0F4C3A]/10 text-[#0F4C3A] flex items-center justify-center shrink-0 mt-0.5">
              <Bell className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="flex-1 min-w-0 space-y-2">
              <div>
                <div className="text-xs font-semibold text-[#14171A]">
                  Activez les notifications pour ne rien manquer
                </div>
                <p className="text-[11px] text-[#525C58] leading-snug mt-0.5">
                  Recevez sur votre téléphone les nouveaux messages, nouvelles publications et mises à jour de l’APK.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleEnablePhoneNotifications()}
                  className="px-3.5 py-1.5 bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  Activer
                </button>
                <button
                  type="button"
                  onClick={handleDismissNotifPrompt}
                  className="px-2.5 py-1.5 text-xs font-medium text-[#525C58] hover:text-[#14171A] cursor-pointer whitespace-nowrap"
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
        {publisherProfileTarget && (
          <PublisherProfileModal
            target={publisherProfileTarget}
            rooms={rooms}
            appUrl={appUrl}
            currentUserUid={user?.uid}
            isAdmin={isAdmin}
            isFollowing={Boolean(
              publisherProfileTarget.ownerUid &&
                followedOwnerSet.has(publisherProfileTarget.ownerUid)
            )}
            proximityMap={Object.fromEntries(
              Object.entries(roomProximityMap).map(([id, meta]) => [id, meta.proximityLabel])
            )}
            onClose={() => setPublisherProfileTarget(null)}
            onToggleFollow={handleToggleFollowOwner}
            onInspectRoom={handleInspectRoom}
            onRentRequest={scrollToInquiryForm}
            onOpenChat={openDirectChat}
            onAdminChatOwner={handleAdminChatOwner}
            onContactTrack={handleTrackContact}
            onEditRoom={handleEditRoom}
            onToggleAvailability={handleToggleRoomAvailability}
            onToggleVerified={isAdmin ? handleToggleRoomVerified : undefined}
            onDeleteRoom={handleDeleteRoom}
            onOpenPublish={openPublishModal}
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
            canFollowOwner={Boolean(
              user && activeInspectedRoom.ownerUid && activeInspectedRoom.ownerUid !== user.uid
            )}
            isFollowingOwner={Boolean(
              activeInspectedRoom.ownerUid && followedOwnerSet.has(activeInspectedRoom.ownerUid)
            )}
            onToggleFollowOwner={handleToggleFollowOwner}
            onOpenPublisherProfile={handleOpenPublisherProfile}
            onAdminChatOwner={handleAdminChatOwner}
            onEdit={handleEditRoom}
            onDelete={handleDeleteRoom}
            onContactTrack={handleTrackContact}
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
            onOpenPublishRoom={openPublishModal}
            onOpenShare={() => navigateToView('share')}
            onOpenPrivacy={() => setShowPrivacyModal(true)}
            chatUnreadCount={chatUnreadCount}
            onOpenChat={() => openDirectChat()}
            onInspectRoom={handleInspectRoom}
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
