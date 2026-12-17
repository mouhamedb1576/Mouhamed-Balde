import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import { Building2, Check, Copy, MessageCircle, Plus, Search, Share2, WifiOff } from 'lucide-react';
import { AdminRoomModal } from './components/AdminRoomModal';
import { InquiryFormSection } from './components/InquiryFormSection';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RentersDirectorySection } from './components/RentersDirectorySection';
import { RoomCard } from './components/RoomCard';
import { RoomDetailModal } from './components/RoomDetailModal';
import { DEFAULT_ROOMS } from './data/defaultRooms';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGooglePopup,
  signOutUser,
} from './firebase';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  ADMIN_EMAIL,
  COORDINATOR_WHATSAPP_DISPLAY,
  COORDINATOR_WHATSAPP_LOCAL,
  HERO_IMAGE_PATH,
  ROOM_CATEGORY_LABELS,
  type InquiryStatus,
  type RentalDuration,
  type RentalInquiry,
  type Room,
  type RoomCategory,
} from './types';
import {
  buildCatalogShareUrl,
  buildCoordinatorContactUrl,
  buildTelHref,
  formatFcfa,
} from './utils/whatsapp';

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

export default function App() {
  const isOnline = useOnlineStatus();
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [firestoreRooms, setFirestoreRooms] = useState<Room[]>([]);
  const [inquiries, setInquiries] = useState<RentalInquiry[]>([]);
  const [inquiriesLoading, setInquiriesLoading] = useState(false);
  const [localInquiries, setLocalInquiries] = useState<RentalInquiry[]>(() =>
    readLocalInquiries()
  );

  const [categoryFilter, setCategoryFilter] = useState<'all' | RoomCategory>('all');
  const [searchRoomQuery, setSearchRoomQuery] = useState('');
  const [priceSort, setPriceSort] = useState<'recent' | 'price_asc' | 'price_desc'>('recent');
  const [onlyAvailable, setOnlyAvailable] = useState(false);

  const [inspectedRoom, setInspectedRoom] = useState<Room | null>(null);
  const [selectedRoomForForm, setSelectedRoomForForm] = useState<Room | null>(null);
  const [showAddRoomModal, setShowAddRoomModal] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const appUrl = useMemo(() => {
    if (typeof window !== 'undefined') {
      return window.location.origin;
    }
    return 'https://le-labyrenthe-kolda.ai.studio';
  }, []);

  const isAdmin = Boolean(
    user && user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsubscribe;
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
            available: Boolean(data.available),
            contactName: String(data.contactName ?? ''),
            contactPhone: String(data.contactPhone ?? ''),
            ownerUid: String(data.ownerUid ?? ''),
            inFirestore: true,
          };
        });
        setFirestoreRooms(list);
      },
      (error) => {
        console.error('Erreur synchronisation dynamique des logements:', error);
      }
    );

    return unsubscribe;
  }, []);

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

  const rooms: Room[] = firestoreRooms.length > 0 ? firestoreRooms : DEFAULT_ROOMS;

  const filteredRooms = useMemo(() => {
    const q = searchRoomQuery.trim().toLowerCase();
    const list = rooms.filter((r) => {
      const catOk = categoryFilter === 'all' || r.category === categoryFilter;
      const availOk = !onlyAvailable || r.available;
      const queryOk =
        !q ||
        r.title.toLowerCase().includes(q) ||
        r.neighborhood.toLowerCase().includes(q) ||
        r.locationDetails.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q);
      return catOk && availOk && queryOk;
    });

    if (priceSort === 'price_asc') {
      return [...list].sort((a, b) => a.priceMonthFcfa - b.priceMonthFcfa);
    }
    if (priceSort === 'price_desc') {
      return [...list].sort((a, b) => b.priceMonthFcfa - a.priceMonthFcfa);
    }
    return list;
  }, [rooms, categoryFilter, onlyAvailable, searchRoomQuery, priceSort]);

  const availableCount = useMemo(
    () => rooms.filter((r) => r.available).length,
    [rooms]
  );

  const minPriceFcfa = useMemo(() => {
    if (rooms.length === 0) return 30000;
    return Math.min(...rooms.map((r) => r.priceMonthFcfa));
  }, [rooms]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Connexion Google interrompue.'
      );
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
  };

  const handleCreateRoom = async (roomInput: Omit<Room, 'id' | 'inFirestore'>) => {
    if (!user) return;
    const path = 'rooms';
    try {
      await addDoc(collection(db, path), {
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
        available: roomInput.available,
        contactName: roomInput.contactName,
        contactPhone: roomInput.contactPhone,
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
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

  const handleDeleteRoom = async (room: Room) => {
    if (!user || !room.inFirestore) return;
    const canEdit = isAdmin || room.ownerUid === user.uid;
    if (!canEdit) return;
    const path = `rooms/${room.id}`;
    try {
      await deleteDoc(doc(db, 'rooms', room.id));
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
    const authorUid = user ? user.uid : '';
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
    setSelectedRoomForForm(room);
    const el = document.getElementById('louer');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleCopyAppLink = async () => {
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  };

  const catalogShareUrl = buildCatalogShareUrl(appUrl, availableCount);

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#14171A]">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-[#E4E7E5]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 sm:h-[72px] flex items-center justify-between gap-3 sm:gap-8">
          <a
            href="#top"
            className="inline-block font-display text-[1.15rem] sm:text-[1.45rem] font-bold tracking-[-0.025em] text-[#14171A] whitespace-nowrap shrink-0 animate-brand-brief"
          >
            <em className="italic font-semibold bg-gradient-to-r from-[#0F4C3A] via-[#15803D] to-[#B45309] bg-clip-text text-transparent">
              Le Labyrinthe
            </em>{' '}
            <span className="text-[#0F4C3A]">Kolda</span>
          </a>

          <nav
            aria-label="Navigation principale"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#525C58]"
          >
            <a
              href="#chambres"
              className="hover:text-[#14171A] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Chambres & Maisons
            </a>
            <a
              href="#louer"
              className="hover:text-[#14171A] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Louer
            </a>
            <a
              href="#demandeurs"
              className="hover:text-[#14171A] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Demandeurs
            </a>
            <a
              href="#partager"
              className="hover:text-[#14171A] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Installer & Partager
            </a>
          </nav>

          <div className="shrink-0">
            <a
              href={buildCoordinatorContactUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 bg-[#0F4C3A] text-white text-[11px] sm:text-xs font-medium rounded-lg hover:bg-[#0B3A2C] transition-colors whitespace-nowrap shrink-0 tabular-nums"
            >
              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>WhatsApp {COORDINATOR_WHATSAPP_DISPLAY}</span>
            </a>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Section */}
        <section className="max-w-6xl mx-auto px-5 sm:px-6 pt-6 sm:pt-8 pb-12">
          {/* Luminous Animated Brand Signature Banner */}
          <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0A3327] via-[#0F4C3A] to-[#135E48] border border-[#1E6E56] px-5 py-5 sm:px-8 sm:py-6 mb-8 shadow-[0_14px_38px_rgba(15,76,58,0.18)]">
            {/* Soft ambient radial light behind title */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-12 left-10 w-64 h-64 rounded-full bg-[#F6D365]/20 blur-3xl animate-labyrinth-glow"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-16 right-8 w-72 h-72 rounded-full bg-[#34D399]/15 blur-3xl animate-labyrinth-glow"
            />
            {/* Smooth light beam sweep */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/14 to-transparent animate-brand-sheen"
            />

            <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4 sm:gap-5">
                {/* Custom Animated Geometric Labyrinth Emblem */}
                <div className="animate-emblem-float shrink-0 w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-white/10 border border-[#F6D365]/35 flex items-center justify-center shadow-[0_0_24px_rgba(246,211,101,0.2)]">
                  <svg
                    viewBox="0 0 40 40"
                    fill="none"
                    className="w-7 h-7 sm:w-8 sm:h-8"
                    aria-hidden="true"
                  >
                    <path
                      d="M6 10H34V30H14V16H26V24H20"
                      stroke="#F6D365"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M6 18V34H34"
                      stroke="#A7F3D0"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>

                <div>
                  <p className="text-xs font-medium tracking-[0.04em] text-[#A7F3D0] mb-1">
                    Plateforme immobilière · Kolda, Sénégal
                  </p>
                  <div className="inline-block font-display text-[1.9rem] sm:text-[2.6rem] lg:text-[3rem] font-bold leading-[1.04] tracking-[-0.025em] brand-luminous-text animate-brand-brief">
                    <em className="italic font-semibold bg-gradient-to-r from-[#FDE68A] via-[#F6D365] to-[#FFFFFF] bg-clip-text text-transparent">
                      Le Labyrinthe
                    </em>{' '}
                    <span className="text-white">Kolda</span>
                  </div>
                </div>
              </div>

              <div className="text-left sm:text-right shrink-0">
                <div className="text-xs text-[#A7F3D0]">Visites & mises en relation</div>
                <a
                  href={buildCoordinatorContactUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-0.5 inline-block font-mono text-lg sm:text-xl font-semibold text-[#FDE68A] hover:text-white transition-colors tabular-nums"
                >
                  {COORDINATOR_WHATSAPP_DISPLAY}
                </a>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between py-1 sm:py-2">
              <div>
                <p className="text-xs font-medium tracking-[0.01em] text-[#0F4C3A] mb-3">
                  Kolda · Location vérifiée sans détour
                </p>
                <h1 className="font-display text-[2rem] sm:text-[2.65rem] lg:text-[2.85rem] font-semibold text-[#14171A] leading-[1.08] tracking-[-0.02em] text-balance">
                  Ne tournez plus en rond dans Kolda :{' '}
                  <em className="italic font-medium text-[#0F4C3A]">
                    trouvez votre toit fiable
                  </em>{' '}
                  dès aujourd’hui.
                </h1>
                <p className="mt-4 text-[15px] sm:text-base text-[#525C58] leading-[1.65] max-w-xl">
                  Chercher un logement à Kolda devient vite un casse-tête : marches inutiles sous la chaleur, chambres déjà prises et loyers flous.{' '}
                  <strong className="font-semibold text-[#14171A]">Le Labyrinthe Kolda</strong>{' '}
                  réunit des chambres vérifiées en photo, avec quartier exact et prix clair — un message au{' '}
                  <span className="font-mono font-semibold text-[#14171A] tabular-nums">
                    {COORDINATOR_WHATSAPP_DISPLAY}
                  </span>{' '}
                  suffit pour organiser votre visite.
                </p>
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <a
                  href="#chambres"
                  className="px-5 py-3 bg-[#0F4C3A] text-white text-sm font-medium rounded-lg hover:bg-[#0B3A2C] transition-colors whitespace-nowrap shrink-0"
                >
                  Trouver ma chambre
                </a>
                <button
                  type="button"
                  onClick={() => setShowAddRoomModal(true)}
                  className="inline-flex items-center gap-2 px-5 py-3 bg-[#F1F3F2] text-[#14171A] text-sm font-medium rounded-lg hover:bg-[#E4E7E5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-[#0F4C3A]" aria-hidden="true" />
                  <span>Publier une chambre</span>
                </button>
                <PWAInstallButton variant="secondary" showFallbackTrigger />
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[260px] lg:min-h-[390px] rounded-xl overflow-hidden border border-[#E4E7E5] bg-[#F1F3F2]">
                {!heroImgFailed ? (
                  <>
                    <img
                      src={HERO_IMAGE_PATH}
                      alt="Cour intérieure et véranda de la résidence Le Labyrinthe Kolda"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-x-0 bottom-0 p-5 bg-gradient-to-t from-black/80 via-black/40 to-transparent text-white">
                      <p className="text-xs text-white/85">
                        Sikilo · Doumassou · Gadapara · Saré Kémo
                      </p>
                      <p className="mt-0.5 font-display text-base sm:text-lg font-medium leading-snug">
                        Chaque chambre est présentée en photo avant votre visite.
                      </p>
                    </div>
                  </>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 text-[#525C58]">
                    <Building2 className="w-10 h-10 mb-2 text-[#0F4C3A]" />
                    <span className="font-display text-lg text-[#14171A]">
                      Le Labyrinthe Kolda
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 4-column Strip below hero split */}
          <div className="mt-9 grid grid-cols-2 lg:grid-cols-4 border border-[#E4E7E5] rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-[#E4E7E5] bg-[#F7F8F7]">
            <div className="p-4 sm:p-5">
              <div className="text-xs text-[#525C58]">Logements disponibles</div>
              <div className="mt-1 font-mono text-xl font-semibold text-[#14171A] tabular-nums">
                {availableCount} / {rooms.length}
              </div>
            </div>
            <div className="p-4 sm:p-5">
              <div className="text-xs text-[#525C58]">Loyer mensuel dès</div>
              <div className="mt-1 font-mono text-xl font-semibold text-[#14171A] tabular-nums">
                {formatFcfa(minPriceFcfa)}
              </div>
            </div>
            <div className="p-4 sm:p-5">
              <div className="text-xs text-[#525C58]">Zone couverte</div>
              <div className="mt-1 text-base font-semibold text-[#14171A]">
                Kolda · Casamance
              </div>
            </div>
            <div className="p-4 sm:p-5">
              <div className="text-xs text-[#525C58]">Accueil WhatsApp & Tél</div>
              <a
                href={buildCoordinatorContactUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-block font-mono text-lg sm:text-xl font-semibold text-[#0F4C3A] hover:underline tabular-nums"
              >
                {COORDINATOR_WHATSAPP_DISPLAY}
              </a>
            </div>
          </div>

          {/* Why Le Labyrinthe Kolda: 3-column Problem -> Solution Strip */}
          <div className="mt-6 grid grid-cols-1 md:grid-cols-3 border border-[#E4E7E5] rounded-xl divide-y md:divide-y-0 md:divide-x divide-[#E4E7E5] bg-white">
            <div className="p-5">
              <h2 className="font-display text-base font-semibold text-[#14171A]">
                <span className="font-mono text-xs font-medium text-[#0F4C3A] mr-2">01.</span>
                Fini les visites à l’aveugle
              </h2>
              <p className="mt-1.5 text-sm text-[#525C58] leading-relaxed">
                Voyez la vraie photo du logement, son quartier exact et le loyer en FCFA avant même de quitter chez vous.
              </p>
            </div>
            <div className="p-5">
              <h2 className="font-display text-base font-semibold text-[#14171A]">
                <span className="font-mono text-xs font-medium text-[#0F4C3A] mr-2">02.</span>
                Un seul interlocuteur fiable
              </h2>
              <p className="mt-1.5 text-sm text-[#525C58] leading-relaxed">
                Plus besoin d’appeler des inconnus : contactez le{' '}
                <span className="font-mono font-medium text-[#14171A] tabular-nums">
                  {COORDINATOR_WHATSAPP_DISPLAY}
                </span>{' '}
                pour vérifier la disponibilité et visiter vite.
              </p>
            </div>
            <div className="p-5">
              <h2 className="font-display text-base font-semibold text-[#14171A]">
                <span className="font-mono text-xs font-medium text-[#0F4C3A] mr-2">03.</span>
                Louez votre bien sans effort
              </h2>
              <p className="mt-1.5 text-sm text-[#525C58] leading-relaxed">
                Propriétaire à Kolda ? Photographiez votre chambre en 30 secondes et recevez uniquement des demandes qualifiées.
              </p>
            </div>
          </div>
        </section>

        {/* Room & House Catalog Section */}
        <section id="chambres" className="py-14 border-t border-[#E4E7E5]">
          <div className="max-w-6xl mx-auto px-5 sm:px-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-[#0F4C3A] mb-1.5">
                  Annonces en Temps Réel à Kolda
                </p>
                <h2 className="font-display text-3xl font-semibold text-[#14171A] tracking-[-0.02em]">
                  Chambres et maisons <em className="italic font-medium text-[#0F4C3A]">à louer</em>
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setShowAddRoomModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#0F4C3A] text-white text-xs font-medium rounded-lg hover:bg-[#0B3A2C] transition-colors cursor-pointer whitespace-nowrap self-start md:self-auto"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Publier ma chambre / maison</span>
              </button>
            </div>

            {authError && (
              <p className="mt-3 text-xs text-[#8C3B2B]" role="alert">
                {authError}
              </p>
            )}

            {/* Dynamic Filter, Search & Sort Controls */}
            <div className="mt-6 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-[#F1F3F2] rounded-lg overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('all')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      categoryFilter === 'all'
                        ? 'bg-white text-[#14171A] shadow-sm'
                        : 'text-[#525C58] hover:text-[#14171A]'
                    }`}
                  >
                    Tous les biens
                  </button>
                  {(Object.keys(ROOM_CATEGORY_LABELS) as RoomCategory[]).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
                    placeholder="Rechercher un quartier (Sikilo, Doumassou...), un type ou un prix..."
                    className="w-full pl-9 pr-3 py-2.5 bg-white border border-[#E4E7E5] rounded-lg text-sm text-[#14171A] placeholder:text-[#8A9490] focus:outline-none focus:border-[#0F4C3A]"
                  />
                </div>

                <select
                  aria-label="Trier les annonces"
                  value={priceSort}
                  onChange={(e) =>
                    setPriceSort(e.target.value as 'recent' | 'price_asc' | 'price_desc')
                  }
                  className="px-3.5 py-2.5 bg-white border border-[#E4E7E5] rounded-lg text-sm text-[#14171A] focus:outline-none focus:border-[#0F4C3A]"
                >
                  <option value="recent">Plus récentes</option>
                  <option value="price_asc">Prix croissant</option>
                  <option value="price_desc">Prix décroissant</option>
                </select>
              </div>
            </div>

            {/* 3-Column Grid */}
            {filteredRooms.length === 0 ? (
              <div className="mt-8 p-10 text-center border border-[#E4E7E5] rounded-xl bg-[#F7F8F7]">
                <p className="text-sm font-medium text-[#14171A]">
                  Aucun logement ne correspond à votre recherche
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
              <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredRooms.map((room) => {
                  const canManage = Boolean(
                    user && room.inFirestore && (isAdmin || room.ownerUid === user.uid)
                  );
                  return (
                    <RoomCard
                      key={room.id}
                      room={room}
                      appUrl={appUrl}
                      isAdmin={isAdmin}
                      canManage={canManage}
                      onInspect={setInspectedRoom}
                      onRentRequest={scrollToInquiryForm}
                      onToggleAvailability={handleToggleRoomAvailability}
                      onDelete={handleDeleteRoom}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Inquiry Form Section: Renter submits their phone number */}
        <InquiryFormSection
          rooms={rooms}
          selectedRoom={selectedRoomForForm}
          onClearSelectedRoom={() => setSelectedRoomForForm(null)}
          onSubmitInquiry={handleSubmitInquiry}
        />

        {/* Renters Phone Directory Section */}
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

        {/* Global WhatsApp Share & Mobile App Install Banner */}
        <section id="partager" className="py-14 border-t border-[#E4E7E5] bg-[#F7F8F7]">
          <div className="max-w-6xl mx-auto px-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="max-w-xl">
              <h2 className="font-display text-2xl font-semibold text-[#14171A] tracking-[-0.02em]">
                Emportez <em className="italic font-medium text-[#0F4C3A]">Le Labyrinthe Kolda</em> sur votre téléphone
              </h2>
              <p className="mt-2 text-sm text-[#525C58] leading-relaxed">
                Installez l’application mobile sur Android ou iPhone et partagez les chambres disponibles avec vos proches sur WhatsApp en un clic.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <PWAInstallButton variant="primary" showFallbackTrigger />
              <a
                href={catalogShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-3 bg-[#15803D] text-white text-sm font-medium rounded-lg hover:bg-[#116430] transition-colors whitespace-nowrap"
              >
                <Share2 className="w-4 h-4" aria-hidden="true" />
                <span>Partager sur WhatsApp</span>
              </a>
              <button
                type="button"
                onClick={handleCopyAppLink}
                className="inline-flex items-center gap-2 px-4 py-3 bg-white border border-[#E4E7E5] text-[#14171A] text-sm font-medium rounded-lg hover:bg-[#F1F3F2] transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-4 h-4 text-[#0F4C3A]" aria-hidden="true" />
                    <span>Lien copié</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-[#525C58]" aria-hidden="true" />
                    <span>Copier le lien</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#E4E7E5] bg-white py-8">
        <div className="max-w-6xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#525C58]">
          <div>
            Le Labyrinthe Kolda — Chambres et maisons à louer à Kolda, Sénégal
          </div>
          <div className="flex items-center gap-4">
            <a
              href={buildCoordinatorContactUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#14171A] font-mono tabular-nums"
            >
              WhatsApp : {COORDINATOR_WHATSAPP_DISPLAY}
            </a>
            <a
              href={buildTelHref(COORDINATOR_WHATSAPP_LOCAL)}
              className="hover:text-[#14171A] font-mono tabular-nums"
            >
              Tél : {COORDINATOR_WHATSAPP_DISPLAY}
            </a>
          </div>
        </div>
      </footer>

      {/* Offline Connectivity Banner */}
      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-[#14171A] px-3.5 py-2 text-xs font-medium text-white shadow-lg"
        >
          <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Mode hors ligne — Données en cache affichées</span>
        </div>
      )}

      {/* Modals */}
      <RoomDetailModal
        room={inspectedRoom}
        appUrl={appUrl}
        isAdmin={isAdmin}
        onClose={() => setInspectedRoom(null)}
        onRentRequest={scrollToInquiryForm}
      />

      <AdminRoomModal
        open={showAddRoomModal}
        user={user}
        onClose={() => setShowAddRoomModal(false)}
        onSignIn={handleSignIn}
        onCreateRoom={handleCreateRoom}
      />
    </div>
  );
}
