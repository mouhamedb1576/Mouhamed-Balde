import { ROOM_CATEGORY_LABELS, type Room, type RoomCategory, type UserProfile } from '../types';

export interface UserHabitsData {
  followedOwnerUids: string[];
  ownerScores: Record<string, number>;
  categoryScores: Record<string, number>;
  neighborhoodScores: Record<string, number>;
  viewedRooms: Record<string, { count: number; lastAtMs: number }>;
  contactedRoomIds: string[];
  searchTerms: string[];
  priceSamples: number[];
  totalSignals: number;
  updatedAtMs: number;
}

export type FeedMode = 'for_you' | 'following' | 'nearby' | 'recent';

export interface RankedRoomEntry {
  room: Room;
  score: number;
  reason: string | null;
}

const STORAGE_PREFIX = 'lk_user_habits_v1_';
const MAX_PRICE_SAMPLES = 24;
const MAX_SEARCH_TERMS = 12;
const MAX_VIEWED_ROOMS = 60;
const MAX_CONTACTED_ROOMS = 40;

export function createEmptyHabits(): UserHabitsData {
  return {
    followedOwnerUids: [],
    ownerScores: {},
    categoryScores: {},
    neighborhoodScores: {},
    viewedRooms: {},
    contactedRoomIds: [],
    searchTerms: [],
    priceSamples: [],
    totalSignals: 0,
    updatedAtMs: 0,
  };
}

function getStorageKey(uid: string): string {
  return `${STORAGE_PREFIX}${uid}`;
}

function clampObjectEntries(
  obj: Record<string, number>,
  maxEntries: number
): Record<string, number> {
  const entries = Object.entries(obj).sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(entries.slice(0, maxEntries));
}

export function loadUserHabits(uid: string | null | undefined): UserHabitsData {
  if (!uid || typeof window === 'undefined') return createEmptyHabits();
  try {
    const raw = window.localStorage.getItem(getStorageKey(uid));
    if (!raw) return createEmptyHabits();
    const parsed = JSON.parse(raw) as Partial<UserHabitsData>;
    return {
      followedOwnerUids: Array.isArray(parsed.followedOwnerUids)
        ? parsed.followedOwnerUids.filter((x): x is string => typeof x === 'string' && x.length > 0)
        : [],
      ownerScores:
        parsed.ownerScores && typeof parsed.ownerScores === 'object' ? parsed.ownerScores : {},
      categoryScores:
        parsed.categoryScores && typeof parsed.categoryScores === 'object'
          ? parsed.categoryScores
          : {},
      neighborhoodScores:
        parsed.neighborhoodScores && typeof parsed.neighborhoodScores === 'object'
          ? parsed.neighborhoodScores
          : {},
      viewedRooms:
        parsed.viewedRooms && typeof parsed.viewedRooms === 'object' ? parsed.viewedRooms : {},
      contactedRoomIds: Array.isArray(parsed.contactedRoomIds)
        ? parsed.contactedRoomIds.filter((x): x is string => typeof x === 'string')
        : [],
      searchTerms: Array.isArray(parsed.searchTerms)
        ? parsed.searchTerms.filter((x): x is string => typeof x === 'string')
        : [],
      priceSamples: Array.isArray(parsed.priceSamples)
        ? parsed.priceSamples.filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0)
        : [],
      totalSignals: typeof parsed.totalSignals === 'number' ? parsed.totalSignals : 0,
      updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : 0,
    };
  } catch {
    return createEmptyHabits();
  }
}

export function saveUserHabits(uid: string | null | undefined, data: UserHabitsData): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getStorageKey(uid), JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearUserHabits(uid: string | null | undefined): UserHabitsData {
  const empty = createEmptyHabits();
  if (!uid || typeof window === 'undefined') return empty;
  try {
    window.localStorage.removeItem(getStorageKey(uid));
  } catch {
    // Ignore storage errors
  }
  return empty;
}

function bumpScore(
  record: Record<string, number>,
  key: string | undefined,
  delta: number,
  maxEntries = 30
): Record<string, number> {
  const clean = (key || '').trim();
  if (!clean) return record;
  const next = {
    ...record,
    [clean]: Math.min(120, Math.round(((record[clean] ?? 0) + delta) * 10) / 10),
  };
  return clampObjectEntries(next, maxEntries);
}

export function recordRoomView(habits: UserHabitsData, room: Room): UserHabitsData {
  const now = Date.now();
  const prevEntry = habits.viewedRooms[room.id];
  const nextViewed: Record<string, { count: number; lastAtMs: number }> = {
    ...habits.viewedRooms,
    [room.id]: {
      count: (prevEntry?.count ?? 0) + 1,
      lastAtMs: now,
    },
  };
  const trimmedViewed = Object.fromEntries(
    Object.entries(nextViewed)
      .sort((a, b) => b[1].lastAtMs - a[1].lastAtMs)
      .slice(0, MAX_VIEWED_ROOMS)
  );

  const nextPrices =
    room.priceMonthFcfa > 0
      ? [...habits.priceSamples, room.priceMonthFcfa].slice(-MAX_PRICE_SAMPLES)
      : habits.priceSamples;

  return {
    ...habits,
    ownerScores: room.ownerUid ? bumpScore(habits.ownerScores, room.ownerUid, 1.5, 40) : habits.ownerScores,
    categoryScores: bumpScore(habits.categoryScores, room.category, 1.8, 12),
    neighborhoodScores: bumpScore(habits.neighborhoodScores, room.neighborhood, 1.8, 30),
    viewedRooms: trimmedViewed,
    priceSamples: nextPrices,
    totalSignals: habits.totalSignals + 1,
    updatedAtMs: now,
  };
}

export function recordRoomContact(habits: UserHabitsData, room: Room): UserHabitsData {
  const now = Date.now();
  const nextContacted = [
    room.id,
    ...habits.contactedRoomIds.filter((id) => id !== room.id),
  ].slice(0, MAX_CONTACTED_ROOMS);

  const nextPrices =
    room.priceMonthFcfa > 0
      ? [...habits.priceSamples, room.priceMonthFcfa, room.priceMonthFcfa].slice(-MAX_PRICE_SAMPLES)
      : habits.priceSamples;

  return {
    ...habits,
    ownerScores: room.ownerUid ? bumpScore(habits.ownerScores, room.ownerUid, 5, 40) : habits.ownerScores,
    categoryScores: bumpScore(habits.categoryScores, room.category, 4, 12),
    neighborhoodScores: bumpScore(habits.neighborhoodScores, room.neighborhood, 3.5, 30),
    contactedRoomIds: nextContacted,
    priceSamples: nextPrices,
    totalSignals: habits.totalSignals + 3,
    updatedAtMs: now,
  };
}

export function recordSearchQuery(habits: UserHabitsData, queryText: string): UserHabitsData {
  const clean = queryText.trim().toLowerCase().slice(0, 60);
  if (clean.length < 2) return habits;
  const nextTerms = [clean, ...habits.searchTerms.filter((t) => t !== clean)].slice(0, MAX_SEARCH_TERMS);
  return {
    ...habits,
    searchTerms: nextTerms,
    totalSignals: habits.totalSignals + 1,
    updatedAtMs: Date.now(),
  };
}

export function recordCategoryFilter(
  habits: UserHabitsData,
  category: RoomCategory
): UserHabitsData {
  return {
    ...habits,
    categoryScores: bumpScore(habits.categoryScores, category, 1.5, 12),
    totalSignals: habits.totalSignals + 1,
    updatedAtMs: Date.now(),
  };
}

export function toggleFollowOwner(
  habits: UserHabitsData,
  ownerUid: string
): { habits: UserHabitsData; following: boolean } {
  if (!ownerUid) return { habits, following: false };
  const exists = habits.followedOwnerUids.includes(ownerUid);
  const nextFollowed = exists
    ? habits.followedOwnerUids.filter((id) => id !== ownerUid)
    : [ownerUid, ...habits.followedOwnerUids].slice(0, 50);

  return {
    following: !exists,
    habits: {
      ...habits,
      followedOwnerUids: nextFollowed,
      ownerScores: !exists
        ? bumpScore(habits.ownerScores, ownerUid, 6, 40)
        : habits.ownerScores,
      totalSignals: habits.totalSignals + (!exists ? 2 : 0),
      updatedAtMs: Date.now(),
    },
  };
}

export function estimatePreferredBudget(habits: UserHabitsData): number | null {
  if (habits.priceSamples.length < 2) return null;
  const sorted = [...habits.priceSamples].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function getHabitInsightSummary(
  habits: UserHabitsData,
  userProfile: UserProfile | null
): {
  topCategory: RoomCategory | null;
  topCategoryLabel: string | null;
  topNeighborhood: string | null;
  preferredBudgetFcfa: number | null;
  followedCount: number;
  hasInsights: boolean;
} {
  const topCatEntry = Object.entries(habits.categoryScores).sort((a, b) => b[1] - a[1])[0];
  const topCategory = topCatEntry && topCatEntry[1] >= 1.5 ? (topCatEntry[0] as RoomCategory) : null;
  const topCategoryLabel = topCategory ? ROOM_CATEGORY_LABELS[topCategory] ?? null : null;

  const topNeighEntry = Object.entries(habits.neighborhoodScores).sort((a, b) => b[1] - a[1])[0];
  const topNeighborhood =
    (topNeighEntry && topNeighEntry[1] >= 1.5 ? topNeighEntry[0] : null) ||
    userProfile?.neighborhood ||
    null;

  const preferredBudgetFcfa = estimatePreferredBudget(habits);
  const followedCount = habits.followedOwnerUids.length;
  const hasInsights =
    habits.totalSignals >= 2 ||
    followedCount > 0 ||
    Boolean(userProfile?.neighborhood);

  return {
    topCategory,
    topCategoryLabel,
    topNeighborhood,
    preferredBudgetFcfa,
    followedCount,
    hasInsights,
  };
}

function normalizeText(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function rankRoomsForUser(params: {
  rooms: Room[];
  habits: UserHabitsData;
  userProfile: UserProfile | null;
  proximityScores: Record<string, number>;
}): RankedRoomEntry[] {
  const { rooms, habits, userProfile, proximityScores } = params;
  const now = Date.now();
  const preferredBudget = estimatePreferredBudget(habits);
  const normalizedUserNeigh = normalizeText(userProfile?.neighborhood || '');

  const ranked: RankedRoomEntry[] = rooms.map((room) => {
    let score = 0;
    const reasons: { weight: number; label: string }[] = [];

    // Availability strongly preferred
    score += room.available ? 35 : -45;

    // 1. Explicit Follow & Implicit Owner Affinity
    const isFollowed = Boolean(room.ownerUid && habits.followedOwnerUids.includes(room.ownerUid));
    const ownerScore = room.ownerUid ? habits.ownerScores[room.ownerUid] ?? 0 : 0;
    if (isFollowed) {
      score += 62;
      reasons.push({ weight: 95, label: 'Propriétaire suivi' });
    } else if (ownerScore >= 4) {
      const boost = Math.min(34, ownerScore * 3.8);
      score += boost;
      reasons.push({ weight: 70, label: 'Annonceur que vous suivez souvent' });
    }

    // 2. Proximity near user (GPS or profile neighborhood)
    const proxRaw = proximityScores[room.id] ?? 0;
    const normRoomNeigh = normalizeText(room.neighborhood);
    const matchesProfileNeigh =
      Boolean(normalizedUserNeigh) &&
      (normRoomNeigh.includes(normalizedUserNeigh.split(',')[0]) ||
        normalizedUserNeigh.includes(normRoomNeigh.split(',')[0]));

    if (proxRaw > 0) {
      const proxBoost = Math.min(46, proxRaw * 0.45);
      score += proxBoost;
      if (proxRaw >= 60) {
        reasons.push({ weight: 88, label: 'Près de vous' });
      }
    } else if (matchesProfileNeigh) {
      score += 24;
      reasons.push({ weight: 78, label: `Dans votre quartier (${room.neighborhood.split(',')[0]})` });
    }

    // 3. Freshness (recently published!)
    const ageHours = room.createdAtMs ? (now - room.createdAtMs) / 3600000 : 9999;
    if (ageHours <= 48) {
      score += 28;
      reasons.push({
        weight: proxRaw >= 60 || matchesProfileNeigh ? 92 : 76,
        label: proxRaw >= 60 || matchesProfileNeigh ? 'Près de vous · Récent' : 'Publié très récemment',
      });
    } else if (ageHours <= 168) {
      score += 20;
      reasons.push({
        weight: proxRaw >= 60 || matchesProfileNeigh ? 86 : 62,
        label: proxRaw >= 60 || matchesProfileNeigh ? 'Près de vous · Récent' : 'Publié récemment',
      });
    } else if (ageHours <= 720) {
      score += 10;
    }

    // 4. Category affinity
    const catScore = habits.categoryScores[room.category] ?? 0;
    if (catScore > 0) {
      score += Math.min(28, catScore * 3.2);
      if (catScore >= 3) {
        reasons.push({
          weight: 74,
          label: `Selon vos habitudes (${ROOM_CATEGORY_LABELS[room.category]})`,
        });
      }
    }

    // 5. Neighborhood browsing affinity
    const neighScore = habits.neighborhoodScores[room.neighborhood] ?? 0;
    if (neighScore > 0) {
      score += Math.min(22, neighScore * 2.6);
      if (neighScore >= 3 && !matchesProfileNeigh) {
        reasons.push({ weight: 68, label: `Souvent consulté (${room.neighborhood.split(',')[0]})` });
      }
    }

    // 6. Budget comfort zone
    if (preferredBudget && room.priceMonthFcfa > 0) {
      const ratio = Math.abs(room.priceMonthFcfa - preferredBudget) / preferredBudget;
      if (ratio <= 0.22) {
        score += 22;
        reasons.push({ weight: 72, label: 'Dans votre budget habituel' });
      } else if (ratio <= 0.4) {
        score += 12;
      } else if (room.priceMonthFcfa > preferredBudget * 1.65) {
        score -= 8;
      }
    }

    // 7. Search term affinity
    if (habits.searchTerms.length > 0) {
      const haystack = normalizeText(
        `${room.title} ${room.neighborhood} ${room.locationDetails} ${room.description} ${room.amenities.join(' ')} ${ROOM_CATEGORY_LABELS[room.category]}`
      );
      const matched = habits.searchTerms.slice(0, 6).some((term) => haystack.includes(normalizeText(term)));
      if (matched) {
        score += 18;
        reasons.push({ weight: 75, label: 'Correspond à vos recherches' });
      }
    }

    // 8. Verified on site trust boost
    if (room.verifiedOnSite) {
      score += 8;
    }

    // Slight diversity nudge so already-contacted rooms don't bury fresh discoveries
    if (habits.contactedRoomIds.includes(room.id)) {
      score -= 6;
    }

    reasons.sort((a, b) => b.weight - a.weight);
    return {
      room,
      score,
      reason: reasons[0]?.label ?? (room.verifiedOnSite ? 'Vérifié sur place' : null),
    };
  });

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.room.createdAtMs ?? 0) - (a.room.createdAtMs ?? 0);
  });

  return ranked;
}
