import type { Room } from '../types';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export function parseCoords(raw?: string): GeoPoint | null {
  if (!raw || typeof raw !== 'string') return null;
  const parts = raw.split(',').map((p) => Number(p.trim()));
  if (parts.length !== 2) return null;
  const [lat, lng] = parts;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

export function haversineDistanceKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistance(km: number): string {
  if (km < 1) {
    const meters = Math.max(50, Math.round((km * 1000) / 50) * 50);
    return `${meters} m`;
  }
  return `${km.toFixed(1).replace('.', ',')} km`;
}

export function normalizeNeighborhood(raw?: string): string {
  if (!raw) return '';
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/,\s*kolda$/i, '')
    .replace(/hilele/g, 'ilele')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getSectorRoot(raw?: string): string {
  const norm = normalizeNeighborhood(raw);
  if (!norm) return '';
  if (norm.startsWith('sikilo')) return 'sikilo';
  if (norm.startsWith('medina cherif')) return 'medina cherif';
  if (norm.startsWith('sare kemo')) return 'sare kemo';
  if (norm.startsWith('ilele') || norm.includes('ndiobene')) return 'ilele';
  if (norm.startsWith('sinthiang')) return 'sinthiang';
  return norm.split(' ')[0] || norm;
}

export type NeighborhoodProximity = 'exact' | 'sector' | null;

export function getNeighborhoodProximity(
  userNeighborhood?: string,
  roomNeighborhood?: string
): NeighborhoodProximity {
  const u = normalizeNeighborhood(userNeighborhood);
  const r = normalizeNeighborhood(roomNeighborhood);
  if (!u || !r || u === 'autre quartier' || r === 'autre quartier') return null;
  if (u === r || u.includes(r) || r.includes(u)) return 'exact';
  const uRoot = getSectorRoot(userNeighborhood);
  const rRoot = getSectorRoot(roomNeighborhood);
  if (uRoot && rRoot && uRoot === rRoot) return 'sector';
  return null;
}

export interface RoomProximityMeta {
  distanceKm: number | null;
  proximityLabel: string | null;
  score: number;
}

export function evaluateRoomProximity(
  room: Pick<Room, 'neighborhood' | 'locationCoords' | 'createdAtMs'>,
  userCoords: GeoPoint | null,
  userNeighborhood?: string
): RoomProximityMeta {
  const roomPoint = parseCoords(room.locationCoords);
  const distanceKm =
    userCoords && roomPoint ? haversineDistanceKm(userCoords, roomPoint) : null;
  const nMatch = getNeighborhoodProximity(userNeighborhood, room.neighborhood);

  if (distanceKm !== null) {
    return {
      distanceKm,
      proximityLabel: `à ${formatDistance(distanceKm)}`,
      score: Math.max(0, 1000 - Math.round(distanceKm * 100)),
    };
  }
  if (nMatch === 'exact') {
    return {
      distanceKm: null,
      proximityLabel: 'Votre quartier',
      score: 400,
    };
  }
  if (nMatch === 'sector') {
    return {
      distanceKm: null,
      proximityLabel: 'Secteur proche',
      score: 200,
    };
  }
  return {
    distanceKm: null,
    proximityLabel: null,
    score: 0,
  };
}
