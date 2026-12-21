import { ROOM_CATEGORY_LABELS, type Room, type RoomCategory, type UserProfile } from '../types';
import type { SearchableUserEntry } from './search';

export interface DwellEntry {
  totalMs: number;
  sessions: number;
  lastAtMs: number;
}

export interface ApkActivityLog {
  views: number;
  searches: number;
  contacts: number;
  likes: number;
  lastActiveHour: number;
  visitedSections: Record<string, number>;
}

export interface UserHabitsData {
  followedOwnerUids: string[];
  ownerScores: Record<string, number>;
  categoryScores: Record<string, number>;
  neighborhoodScores: Record<string, number>;
  viewedRooms: Record<string, { count: number; lastAtMs: number }>;
  dwellTimeByRoom: Record<string, DwellEntry>;
  categoryDwellMs: Record<string, number>;
  neighborhoodDwellMs: Record<string, number>;
  ownerDwellMs: Record<string, number>;
  searchedCategories: Record<string, number>;
  searchedNeighborhoods: Record<string, number>;
  searchedPricePoints: number[];
  likedRoomIds: string[];
  contactedRoomIds: string[];
  searchTerms: string[];
  priceSamples: number[];
  smartSuggestionsEnabled: boolean;
  apkActivity: ApkActivityLog;
  totalSignals: number;
  updatedAtMs: number;
}

export type FeedMode = 'for_you' | 'following' | 'nearby' | 'recent';
export type SuggestionTrack = 'all' | 'behavior' | 'sector' | 'friends' | 'apk';

export interface RankedRoomEntry {
  room: Room;
  score: number;
  reason: string | null;
  track?: Exclude<SuggestionTrack, 'all'>;
}

export interface SuggestedUserItem {
  user: SearchableUserEntry;
  reason: string;
  score: number;
}

export interface SmartSuggestionsResult {
  behaviorRooms: RankedRoomEntry[];
  sectorRooms: RankedRoomEntry[];
  friendsRooms: RankedRoomEntry[];
  apkRooms: RankedRoomEntry[];
  allRooms: RankedRoomEntry[];
  suggestedUsers: SuggestedUserItem[];
}

const STORAGE_PREFIX = 'lk_user_habits_v1_';
const MAX_PRICE_SAMPLES = 36;
const MAX_SEARCH_TERMS = 18;
const MAX_VIEWED_ROOMS = 80;
const MAX_CONTACTED_ROOMS = 50;
const MAX_LIKED_ROOMS = 80;

export function createEmptyHabits(): UserHabitsData {
  return {
    followedOwnerUids: [],
    ownerScores: {},
    categoryScores: {},
    neighborhoodScores: {},
    viewedRooms: {},
    dwellTimeByRoom: {},
    categoryDwellMs: {},
    neighborhoodDwellMs: {},
    ownerDwellMs: {},
    searchedCategories: {},
    searchedNeighborhoods: {},
    searchedPricePoints: [],
    likedRoomIds: [],
    contactedRoomIds: [],
    searchTerms: [],
    priceSamples: [],
    smartSuggestionsEnabled: true,
    apkActivity: {
      views: 0,
      searches: 0,
      contacts: 0,
      likes: 0,
      lastActiveHour: new Date().getHours(),
      visitedSections: {},
    },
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
    const empty = createEmptyHabits();
    const rawApk = parsed.apkActivity;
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
      dwellTimeByRoom:
        parsed.dwellTimeByRoom && typeof parsed.dwellTimeByRoom === 'object'
          ? parsed.dwellTimeByRoom
          : {},
      categoryDwellMs:
        parsed.categoryDwellMs && typeof parsed.categoryDwellMs === 'object'
          ? parsed.categoryDwellMs
          : {},
      neighborhoodDwellMs:
        parsed.neighborhoodDwellMs && typeof parsed.neighborhoodDwellMs === 'object'
          ? parsed.neighborhoodDwellMs
          : {},
      ownerDwellMs:
        parsed.ownerDwellMs && typeof parsed.ownerDwellMs === 'object' ? parsed.ownerDwellMs : {},
      searchedCategories:
        parsed.searchedCategories && typeof parsed.searchedCategories === 'object'
          ? parsed.searchedCategories
          : {},
      searchedNeighborhoods:
        parsed.searchedNeighborhoods && typeof parsed.searchedNeighborhoods === 'object'
          ? parsed.searchedNeighborhoods
          : {},
      searchedPricePoints: Array.isArray(parsed.searchedPricePoints)
        ? parsed.searchedPricePoints.filter(
            (x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0
          )
        : [],
      likedRoomIds: Array.isArray(parsed.likedRoomIds)
        ? parsed.likedRoomIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
        : [],
      contactedRoomIds: Array.isArray(parsed.contactedRoomIds)
        ? parsed.contactedRoomIds.filter((x): x is string => typeof x === 'string')
        : [],
      searchTerms: Array.isArray(parsed.searchTerms)
        ? parsed.searchTerms.filter((x): x is string => typeof x === 'string')
        : [],
      priceSamples: Array.isArray(parsed.priceSamples)
        ? parsed.priceSamples.filter(
            (x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0
          )
        : [],
      smartSuggestionsEnabled:
        typeof parsed.smartSuggestionsEnabled === 'boolean' ? parsed.smartSuggestionsEnabled : true,
      apkActivity:
        rawApk && typeof rawApk === 'object'
          ? {
              views: typeof rawApk.views === 'number' ? rawApk.views : 0,
              searches: typeof rawApk.searches === 'number' ? rawApk.searches : 0,
              contacts: typeof rawApk.contacts === 'number' ? rawApk.contacts : 0,
              likes: typeof rawApk.likes === 'number' ? rawApk.likes : 0,
              lastActiveHour:
                typeof rawApk.lastActiveHour === 'number'
                  ? rawApk.lastActiveHour
                  : empty.apkActivity.lastActiveHour,
              visitedSections:
                rawApk.visitedSections && typeof rawApk.visitedSections === 'object'
                  ? rawApk.visitedSections
                  : {},
            }
          : empty.apkActivity,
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
  maxEntries = 30,
  cap = 160
): Record<string, number> {
  const clean = (key || '').trim();
  if (!clean) return record;
  const next = {
    ...record,
    [clean]: Math.min(cap, Math.round(((record[clean] ?? 0) + delta) * 10) / 10),
  };
  return clampObjectEntries(next, maxEntries);
}

function bumpDwellMs(
  record: Record<string, number>,
  key: string | undefined,
  deltaMs: number,
  maxEntries = 35
): Record<string, number> {
  const clean = (key || '').trim();
  if (!clean || deltaMs <= 0) return record;
  const next = {
    ...record,
    [clean]: Math.min(3_600_000 * 6, (record[clean] ?? 0) + Math.round(deltaMs)),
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
    apkActivity: {
      ...habits.apkActivity,
      views: habits.apkActivity.views + 1,
      lastActiveHour: new Date().getHours(),
    },
    totalSignals: habits.totalSignals + 1,
    updatedAtMs: now,
  };
}

export function recordRoomDwell(
  habits: UserHabitsData,
  room: Room,
  durationMs: number,
  source: 'feed' | 'modal' = 'feed'
): UserHabitsData {
  const clampedMs = Math.min(180_000, Math.round(durationMs));
  if (clampedMs < 1200) return habits;

  const now = Date.now();
  const weightMultiplier = source === 'modal' ? 1.35 : 1.0;
  const effectiveMs = Math.round(clampedMs * weightMultiplier);
  const prevDwell = habits.dwellTimeByRoom[room.id];

  const nextDwellMap: Record<string, DwellEntry> = {
    ...habits.dwellTimeByRoom,
    [room.id]: {
      totalMs: Math.min(1_800_000, (prevDwell?.totalMs ?? 0) + clampedMs),
      sessions: (prevDwell?.sessions ?? 0) + (source === 'modal' ? 1 : prevDwell ? 0 : 1),
      lastAtMs: now,
    },
  };
  const trimmedDwell = Object.fromEntries(
    Object.entries(nextDwellMap)
      .sort((a, b) => b[1].lastAtMs - a[1].lastAtMs)
      .slice(0, MAX_VIEWED_ROOMS)
  );

  // Longer reading time enriches budget & preference signals proportionally
  const dwellSeconds = clampedMs / 1000;
  const scoreBoost = Math.min(4.5, (dwellSeconds / 8) * weightMultiplier);
  const nextPrices =
    dwellSeconds >= 5 && room.priceMonthFcfa > 0
      ? [...habits.priceSamples, room.priceMonthFcfa].slice(-MAX_PRICE_SAMPLES)
      : habits.priceSamples;

  return {
    ...habits,
    dwellTimeByRoom: trimmedDwell,
    categoryDwellMs: bumpDwellMs(habits.categoryDwellMs, room.category, effectiveMs, 16),
    neighborhoodDwellMs: bumpDwellMs(habits.neighborhoodDwellMs, room.neighborhood, effectiveMs, 35),
    ownerDwellMs: room.ownerUid
      ? bumpDwellMs(habits.ownerDwellMs, room.ownerUid, effectiveMs, 45)
      : habits.ownerDwellMs,
    categoryScores: bumpScore(habits.categoryScores, room.category, scoreBoost, 12),
    neighborhoodScores: bumpScore(habits.neighborhoodScores, room.neighborhood, scoreBoost, 30),
    ownerScores: room.ownerUid
      ? bumpScore(habits.ownerScores, room.ownerUid, scoreBoost * 0.85, 40)
      : habits.ownerScores,
    priceSamples: nextPrices,
    totalSignals: habits.totalSignals + (dwellSeconds >= 6 ? 1 : 0),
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
    apkActivity: {
      ...habits.apkActivity,
      contacts: habits.apkActivity.contacts + 1,
      lastActiveHour: new Date().getHours(),
    },
    totalSignals: habits.totalSignals + 3,
    updatedAtMs: now,
  };
}

export function toggleLikeRoom(
  habits: UserHabitsData,
  room: Room
): { habits: UserHabitsData; liked: boolean } {
  const exists = habits.likedRoomIds.includes(room.id);
  const nextLiked = exists
    ? habits.likedRoomIds.filter((id) => id !== room.id)
    : [room.id, ...habits.likedRoomIds].slice(0, MAX_LIKED_ROOMS);

  const nextPrices =
    !exists && room.priceMonthFcfa > 0
      ? [...habits.priceSamples, room.priceMonthFcfa].slice(-MAX_PRICE_SAMPLES)
      : habits.priceSamples;

  return {
    liked: !exists,
    habits: {
      ...habits,
      likedRoomIds: nextLiked,
      categoryScores: !exists
        ? bumpScore(habits.categoryScores, room.category, 3.2, 12)
        : habits.categoryScores,
      neighborhoodScores: !exists
        ? bumpScore(habits.neighborhoodScores, room.neighborhood, 3.0, 30)
        : habits.neighborhoodScores,
      ownerScores:
        !exists && room.ownerUid
          ? bumpScore(habits.ownerScores, room.ownerUid, 3.5, 40)
          : habits.ownerScores,
      priceSamples: nextPrices,
      apkActivity: {
        ...habits.apkActivity,
        likes: habits.apkActivity.likes + (!exists ? 1 : 0),
        lastActiveHour: new Date().getHours(),
      },
      totalSignals: habits.totalSignals + (!exists ? 2 : 0),
      updatedAtMs: Date.now(),
    },
  };
}

export function recordSearchQuery(habits: UserHabitsData, queryText: string): UserHabitsData {
  const clean = queryText.trim().toLowerCase().slice(0, 60);
  if (clean.length < 2) return habits;
  const nextTerms = [clean, ...habits.searchTerms.filter((t) => t !== clean)].slice(0, MAX_SEARCH_TERMS);
  return {
    ...habits,
    searchTerms: nextTerms,
    apkActivity: {
      ...habits.apkActivity,
      searches: habits.apkActivity.searches + 1,
      lastActiveHour: new Date().getHours(),
    },
    totalSignals: habits.totalSignals + 1,
    updatedAtMs: Date.now(),
  };
}

export function recordSearchFilters(
  habits: UserHabitsData,
  params: {
    category?: 'all' | RoomCategory;
    neighborhood?: string;
    minPrice?: number;
    maxPrice?: number;
  }
): UserHabitsData {
  let nextCategories = habits.searchedCategories;
  let nextCategoryScores = habits.categoryScores;
  let nextNeighborhoods = habits.searchedNeighborhoods;
  let nextNeighborhoodScores = habits.neighborhoodScores;
  let nextSearchedPrices = habits.searchedPricePoints;
  let nextPriceSamples = habits.priceSamples;
  let signalAdd = 0;

  if (params.category && params.category !== 'all') {
    nextCategories = bumpScore(nextCategories, params.category, 1, 12);
    nextCategoryScores = bumpScore(nextCategoryScores, params.category, 1.8, 12);
    signalAdd += 1;
  }

  if (params.neighborhood && params.neighborhood !== 'all') {
    nextNeighborhoods = bumpScore(nextNeighborhoods, params.neighborhood, 1.2, 30);
    nextNeighborhoodScores = bumpScore(nextNeighborhoodScores, params.neighborhood, 2.0, 30);
    signalAdd += 1;
  }

  const minP = params.minPrice && params.minPrice > 0 ? params.minPrice : 0;
  const maxP = params.maxPrice && params.maxPrice > 0 ? params.maxPrice : 0;
  if (minP > 0 || maxP > 0) {
    const targetPrice =
      minP > 0 && maxP > 0 ? Math.round((minP + maxP) / 2) : maxP > 0 ? maxP : minP;
    if (targetPrice > 0) {
      nextSearchedPrices = [...nextSearchedPrices, targetPrice].slice(-20);
      nextPriceSamples = [...nextPriceSamples, targetPrice].slice(-MAX_PRICE_SAMPLES);
      signalAdd += 1;
    }
  }

  if (signalAdd === 0) return habits;

  return {
    ...habits,
    searchedCategories: nextCategories,
    categoryScores: nextCategoryScores,
    searchedNeighborhoods: nextNeighborhoods,
    neighborhoodScores: nextNeighborhoodScores,
    searchedPricePoints: nextSearchedPrices,
    priceSamples: nextPriceSamples,
    apkActivity: {
      ...habits.apkActivity,
      searches: habits.apkActivity.searches + 1,
      lastActiveHour: new Date().getHours(),
    },
    totalSignals: habits.totalSignals + signalAdd,
    updatedAtMs: Date.now(),
  };
}

export function recordCategoryFilter(
  habits: UserHabitsData,
  category: RoomCategory
): UserHabitsData {
  return recordSearchFilters(habits, { category });
}

export function recordAppSectionActivity(
  habits: UserHabitsData,
  section: string
): UserHabitsData {
  const clean = section.trim();
  if (!clean) return habits;
  return {
    ...habits,
    apkActivity: {
      ...habits.apkActivity,
      lastActiveHour: new Date().getHours(),
      visitedSections: bumpScore(habits.apkActivity.visitedSections, clean, 1, 15, 500),
    },
    updatedAtMs: Date.now(),
  };
}

export function setSmartSuggestionsEnabled(
  habits: UserHabitsData,
  enabled: boolean
): UserHabitsData {
  return {
    ...habits,
    smartSuggestionsEnabled: enabled,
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
    : [ownerUid, ...habits.followedOwnerUids].slice(0, 80);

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
  const combined = [...habits.priceSamples, ...habits.searchedPricePoints];
  if (combined.length < 2) {
    return combined.length === 1 ? combined[0] : null;
  }
  const sorted = [...combined].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function getTotalDwellSeconds(habits: UserHabitsData): number {
  const totalMs = Object.values(habits.dwellTimeByRoom).reduce(
    (sum, item) => sum + (item?.totalMs ?? 0),
    0
  );
  return Math.round(totalMs / 1000);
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
  totalDwellSeconds: number;
  likedCount: number;
  searchCount: number;
  hasInsights: boolean;
} {
  const topCatEntry = Object.entries(habits.categoryScores).sort((a, b) => b[1] - a[1])[0];
  const topCategory = topCatEntry && topCatEntry[1] >= 1.2 ? (topCatEntry[0] as RoomCategory) : null;
  const topCategoryLabel = topCategory ? ROOM_CATEGORY_LABELS[topCategory] ?? null : null;

  const topNeighEntry = Object.entries(habits.neighborhoodScores).sort((a, b) => b[1] - a[1])[0];
  const topNeighborhood =
    (topNeighEntry && topNeighEntry[1] >= 1.2 ? topNeighEntry[0] : null) ||
    userProfile?.neighborhood ||
    null;

  const preferredBudgetFcfa = estimatePreferredBudget(habits);
  const followedCount = habits.followedOwnerUids.length;
  const totalDwellSeconds = getTotalDwellSeconds(habits);
  const likedCount = habits.likedRoomIds.length;
  const searchCount = habits.searchTerms.length + habits.apkActivity.searches;
  const hasInsights =
    habits.totalSignals >= 1 ||
    followedCount > 0 ||
    totalDwellSeconds >= 3 ||
    likedCount > 0 ||
    Boolean(userProfile?.neighborhood);

  return {
    topCategory,
    topCategoryLabel,
    topNeighborhood,
    preferredBudgetFcfa,
    followedCount,
    totalDwellSeconds,
    likedCount,
    searchCount,
    hasInsights,
  };
}

function normalizeText(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function formatDwellBadge(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const min = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return rem > 0 ? `${min} min ${rem} s` : `${min} min`;
}

export function rankRoomsForUser(params: {
  rooms: Room[];
  habits: UserHabitsData;
  userProfile: UserProfile | null;
  proximityScores: Record<string, number>;
  feedNonce?: number;
}): RankedRoomEntry[] {
  const { rooms, habits, userProfile, proximityScores, feedNonce = 0 } = params;
  const now = Date.now();
  const preferredBudget = estimatePreferredBudget(habits);
  const normalizedUserNeigh = normalizeText(userProfile?.neighborhood || '');

  // Neighborhoods active among followed users / friends
  const followedNeighborhoods = new Set<string>();
  const followedCategories = new Set<string>();
  if (habits.followedOwnerUids.length > 0) {
    for (const r of rooms) {
      if (r.ownerUid && habits.followedOwnerUids.includes(r.ownerUid)) {
        const baseArea = normalizeText((r.neighborhood || '').split(',')[0]);
        if (baseArea) followedNeighborhoods.add(baseArea);
        if (r.category) followedCategories.add(r.category);
      }
    }
  }

  const ranked: RankedRoomEntry[] = rooms.map((room, index) => {
    let score = 0;
    const reasons: { weight: number; label: string; track: Exclude<SuggestionTrack, 'all'> }[] = [];

    // Availability strongly preferred
    score += room.available ? 38 : -50;

    // 1. Explicit Follow & Friends Network Activity
    const isFollowed = Boolean(room.ownerUid && habits.followedOwnerUids.includes(room.ownerUid));
    const ownerScore = room.ownerUid ? habits.ownerScores[room.ownerUid] ?? 0 : 0;
    const ownerDwellSec = room.ownerUid ? (habits.ownerDwellMs[room.ownerUid] ?? 0) / 1000 : 0;
    const normRoomNeigh = normalizeText(room.neighborhood);
    const roomBaseArea = normRoomNeigh.split(',')[0].trim();

    if (isFollowed) {
      score += 68;
      reasons.push({
        weight: 98,
        label: 'Publication d’un compte suivi',
        track: 'friends',
      });
    } else if (roomBaseArea && followedNeighborhoods.has(roomBaseArea)) {
      score += 20;
      reasons.push({
        weight: 71,
        label: `Secteur actif chez vos suivis (${room.neighborhood.split(',')[0]})`,
        track: 'friends',
      });
    } else if (ownerScore >= 4 || ownerDwellSec >= 18) {
      const boost = Math.min(34, ownerScore * 3.5 + ownerDwellSec * 0.25);
      score += boost;
      reasons.push({
        weight: 72,
        label: 'Annonceur que vous consultez souvent',
        track: 'friends',
      });
    }

    // 2. Deep Dwell Time Analysis (time spent looking at this room / category / sector)
    const roomDwellMs = habits.dwellTimeByRoom[room.id]?.totalMs ?? 0;
    const roomDwellSec = roomDwellMs / 1000;
    const catDwellSec = (habits.categoryDwellMs[room.category] ?? 0) / 1000;
    const neighDwellSec = (habits.neighborhoodDwellMs[room.neighborhood] ?? 0) / 1000;

    if (catDwellSec >= 4) {
      const catDwellBoost = Math.min(30, Math.log1p(catDwellSec) * 6.5);
      score += catDwellBoost;
      reasons.push({
        weight: 79,
        label: `${formatDwellBadge(catDwellSec)} d’attention sur ${ROOM_CATEGORY_LABELS[room.category]}`,
        track: 'behavior',
      });
    }

    if (neighDwellSec >= 4) {
      const neighDwellBoost = Math.min(26, Math.log1p(neighDwellSec) * 5.8);
      score += neighDwellBoost;
      reasons.push({
        weight: 77,
        label: `Secteur longuement consulté (${room.neighborhood.split(',')[0]})`,
        track: 'sector',
      });
    }

    if (roomDwellSec >= 6 && !habits.contactedRoomIds.includes(room.id)) {
      // Strong interest shown by dwell time, not contacted yet
      score += Math.min(18, roomDwellSec * 0.6);
      reasons.push({
        weight: 74,
        label: `Consultée ${formatDwellBadge(roomDwellSec)} récemment`,
        track: 'behavior',
      });
    }

    // 3. Locality & Sector Match (GPS + Profile neighborhood)
    const proxRaw = proximityScores[room.id] ?? 0;
    const userBaseArea = normalizedUserNeigh.split(',')[0].trim();
    const matchesProfileNeigh =
      Boolean(userBaseArea) &&
      (roomBaseArea.includes(userBaseArea) || userBaseArea.includes(roomBaseArea));

    if (proxRaw > 0) {
      const proxBoost = Math.min(48, proxRaw * 0.48);
      score += proxBoost;
      if (proxRaw >= 60) {
        reasons.push({
          weight: 90,
          label: `Dans votre secteur (${room.neighborhood.split(',')[0]})`,
          track: 'sector',
        });
      }
    } else if (matchesProfileNeigh) {
      score += 28;
      reasons.push({
        weight: 82,
        label: `Votre quartier (${room.neighborhood.split(',')[0]})`,
        track: 'sector',
      });
    }

    // 4. Search Behavior (keywords + searched category/neighborhood filters)
    const searchedCatScore = habits.searchedCategories[room.category] ?? 0;
    if (searchedCatScore > 0) {
      score += Math.min(24, searchedCatScore * 6);
      reasons.push({
        weight: 80,
        label: `Catégorie recherchée (${ROOM_CATEGORY_LABELS[room.category]})`,
        track: 'behavior',
      });
    }

    const searchedAreaMatch = Object.entries(habits.searchedNeighborhoods).find(([area]) => {
      const normArea = normalizeText(area.split(',')[0]);
      return normArea && (roomBaseArea.includes(normArea) || normArea.includes(roomBaseArea));
    });
    if (searchedAreaMatch) {
      score += Math.min(24, searchedAreaMatch[1] * 6);
      reasons.push({
        weight: 81,
        label: `Quartier recherché (${room.neighborhood.split(',')[0]})`,
        track: 'sector',
      });
    }

    if (habits.searchTerms.length > 0) {
      const haystack = normalizeText(
        `${room.title} ${room.neighborhood} ${room.locationDetails} ${room.description} ${room.amenities.join(' ')} ${ROOM_CATEGORY_LABELS[room.category]}`
      );
      const matchedTerm = habits.searchTerms
        .slice(0, 8)
        .find((term) => haystack.includes(normalizeText(term)));
      if (matchedTerm) {
        score += 24;
        reasons.push({
          weight: 84,
          label: `Recherche « ${matchedTerm} »`,
          track: 'behavior',
        });
      }
    }

    // 5. Category & Neighborhood General Activity
    const catScore = habits.categoryScores[room.category] ?? 0;
    if (catScore > 0) {
      score += Math.min(26, catScore * 3);
      if (catScore >= 2.5) {
        reasons.push({
          weight: 69,
          label: `Selon votre activité (${ROOM_CATEGORY_LABELS[room.category]})`,
          track: 'apk',
        });
      }
    }

    const neighScore = habits.neighborhoodScores[room.neighborhood] ?? 0;
    if (neighScore > 0) {
      score += Math.min(20, neighScore * 2.5);
    }

    // 6. Likes & Saved APK activity affinity
    if (habits.likedRoomIds.includes(room.id)) {
      score += 12;
      reasons.push({
        weight: 64,
        label: 'Annonce aimée dans votre fil',
        track: 'apk',
      });
    }

    // 7. Budget comfort zone
    if (preferredBudget && room.priceMonthFcfa > 0) {
      const ratio = Math.abs(room.priceMonthFcfa - preferredBudget) / preferredBudget;
      if (ratio <= 0.22) {
        score += 24;
        reasons.push({
          weight: 76,
          label: 'Dans votre budget habituel',
          track: 'behavior',
        });
      } else if (ratio <= 0.42) {
        score += 12;
      } else if (room.priceMonthFcfa > preferredBudget * 1.75) {
        score -= 10;
      }
    }

    // 8. Freshness & Verified Trust
    const ageHours = room.createdAtMs ? (now - room.createdAtMs) / 3600000 : 9999;
    if (ageHours <= 48) {
      score += 30;
      reasons.push({
        weight: proxRaw >= 60 || matchesProfileNeigh ? 93 : 75,
        label:
          proxRaw >= 60 || matchesProfileNeigh
            ? `Nouveau dans votre secteur (${room.neighborhood.split(',')[0]})`
            : 'Nouvelle publication à Kolda',
        track: proxRaw >= 60 || matchesProfileNeigh ? 'sector' : 'apk',
      });
    } else if (ageHours <= 168) {
      score += 20;
    } else if (ageHours <= 720) {
      score += 10;
    }

    if (room.verifiedOnSite) {
      score += 9;
    }
    if (room.videoUrl) {
      score += 4;
    }

    // Diversity & Pull-to-refresh rotation boost for unseen available listings
    if (habits.contactedRoomIds.includes(room.id)) {
      score -= 8;
    } else if (feedNonce > 0 && room.available && !habits.viewedRooms[room.id]) {
      // Gentle deterministic permutation on pull-to-refresh so fresh unseen matches bubble up
      const hash = ((index + 1) * (feedNonce + 7) * 2654435761) % 100;
      score += (hash / 100) * 14;
    }

    reasons.sort((a, b) => b.weight - a.weight);
    const best = reasons[0];
    return {
      room,
      score,
      reason: best?.label ?? (room.verifiedOnSite ? 'Logement vérifié sur place' : null),
      track: best?.track ?? 'apk',
    };
  });

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.room.createdAtMs ?? 0) - (a.room.createdAtMs ?? 0);
  });

  return ranked;
}

export function buildSmartSuggestions(params: {
  rooms: Room[];
  users: SearchableUserEntry[];
  habits: UserHabitsData;
  userProfile: UserProfile | null;
  proximityScores: Record<string, number>;
  currentUserUid?: string | null;
  feedNonce?: number;
}): SmartSuggestionsResult {
  const {
    rooms,
    users,
    habits,
    userProfile,
    proximityScores,
    currentUserUid,
    feedNonce = 0,
  } = params;

  const rankedAll = rankRoomsForUser({
    rooms,
    habits,
    userProfile,
    proximityScores,
    feedNonce,
  });

  const availableRanked = rankedAll.filter((e) => e.room.available);
  const pool = availableRanked.length > 0 ? availableRanked : rankedAll;
  const userBaseArea = normalizeText((userProfile?.neighborhood || '').split(',')[0]);
  const preferredBudget = estimatePreferredBudget(habits);

  // Track 1: Behavioral (searches + dwell time + budget)
  const behaviorRooms = pool
    .filter((e) => {
      const catDwell = habits.categoryDwellMs[e.room.category] ?? 0;
      const roomDwell = habits.dwellTimeByRoom[e.room.id]?.totalMs ?? 0;
      const searchedCat = habits.searchedCategories[e.room.category] ?? 0;
      const budgetMatch =
        preferredBudget && e.room.priceMonthFcfa > 0
          ? Math.abs(e.room.priceMonthFcfa - preferredBudget) / preferredBudget <= 0.35
          : false;
      return e.track === 'behavior' || catDwell > 0 || roomDwell > 0 || searchedCat > 0 || budgetMatch;
    })
    .slice(0, 6);

  // Track 2: Sector & Locality
  const sectorRooms = pool
    .filter((e) => {
      const prox = proximityScores[e.room.id] ?? 0;
      const roomArea = normalizeText((e.room.neighborhood || '').split(',')[0]);
      const sameProfileArea = Boolean(
        userBaseArea && (roomArea.includes(userBaseArea) || userBaseArea.includes(roomArea))
      );
      const areaDwell = habits.neighborhoodDwellMs[e.room.neighborhood] ?? 0;
      return e.track === 'sector' || prox >= 40 || sameProfileArea || areaDwell > 0;
    })
    .slice(0, 6);

  // Track 3: Friends & Followed Network Activity
  const followedSet = new Set(habits.followedOwnerUids);
  const followedAreas = new Set<string>();
  for (const r of rooms) {
    if (r.ownerUid && followedSet.has(r.ownerUid)) {
      const a = normalizeText((r.neighborhood || '').split(',')[0]);
      if (a) followedAreas.add(a);
    }
  }
  const friendsRooms = pool
    .filter((e) => {
      const isFollowed = Boolean(e.room.ownerUid && followedSet.has(e.room.ownerUid));
      const roomArea = normalizeText((e.room.neighborhood || '').split(',')[0]);
      return isFollowed || (roomArea && followedAreas.has(roomArea)) || e.track === 'friends';
    })
    .slice(0, 6);

  // Track 4: APK Activity & Fresh Verified Matches
  const apkRooms = pool
    .filter(
      (e) =>
        e.track === 'apk' ||
        habits.likedRoomIds.includes(e.room.id) ||
        e.room.verifiedOnSite
    )
    .slice(0, 6);

  // Smart Suggested Users ("Amis & Annonceurs à suivre")
  const topSearchedAreas = Object.keys(habits.searchedNeighborhoods).map((a) =>
    normalizeText(a.split(',')[0])
  );
  const topDwellAreas = Object.keys(habits.neighborhoodDwellMs).map((a) =>
    normalizeText(a.split(',')[0])
  );

  const suggestedUsers: SuggestedUserItem[] = users
    .filter((u) => u.uid && u.uid !== currentUserUid && !followedSet.has(u.uid))
    .map((u) => {
      let score = 0;
      let reason = 'Membre actif à Kolda';
      const userAreasNorm = u.neighborhoods.map((n) => normalizeText(n.split(',')[0]));

      if (userBaseArea && userAreasNorm.some((a) => a.includes(userBaseArea) || userBaseArea.includes(a))) {
        score += 45;
        reason = `Dans votre secteur (${u.neighborhoods[0] || userProfile?.neighborhood})`;
      } else if (topDwellAreas.some((da) => userAreasNorm.some((a) => a.includes(da) || da.includes(a)))) {
        score += 36;
        reason = `Actif dans un secteur que vous consultez`;
      } else if (topSearchedAreas.some((sa) => userAreasNorm.some((a) => a.includes(sa) || sa.includes(a)))) {
        score += 32;
        reason = `Correspond à vos quartiers recherchés`;
      } else if (followedAreas.size > 0 && userAreasNorm.some((a) => followedAreas.has(a))) {
        score += 28;
        reason = `Même secteur que vos suivis`;
      }

      if (u.availableRooms > 0) {
        score += 20 + Math.min(15, u.availableRooms * 3);
        if (reason === 'Membre actif à Kolda') {
          reason = `${u.availableRooms} ${u.availableRooms > 1 ? 'annonces actives' : 'annonce active'}`;
        }
      }
      if (u.hasVerified) {
        score += 14;
      }
      if (u.photoUrl) {
        score += 5;
      }

      // Deterministic refresh nudge
      if (feedNonce > 0) {
        score += ((u.uid.charCodeAt(0) + feedNonce * 13) % 9);
      }

      return { user: u, reason, score };
    })
    .sort((a, b) => b.score - a.score || b.user.totalRooms - a.user.totalRooms)
    .slice(0, 8);

  return {
    behaviorRooms: behaviorRooms.length > 0 ? behaviorRooms : pool.slice(0, 4),
    sectorRooms: sectorRooms.length > 0 ? sectorRooms : pool.slice(0, 4),
    friendsRooms,
    apkRooms: apkRooms.length > 0 ? apkRooms : pool.slice(0, 4),
    allRooms: pool.slice(0, 8),
    suggestedUsers,
  };
}
