import type { Beach } from './types';

const R = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in metres. */
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function nearestBeaches(beaches: Beach[], lat: number, lng: number, limit = 5) {
  return beaches
    .map((b) => ({ beach: b, distance: distanceM(lat, lng, b.center_lat, b.center_lng) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, limit);
}

// Rough box around Rhode Island's coast, including Block Island, with a
// small margin. A point outside it gets a "are you sure?" prompt.
const RI_BOX = { minLat: 41.1, maxLat: 42.05, minLng: -71.95, maxLng: -71.08 };

export function isInRhodeIsland(lat: number, lng: number): boolean {
  return lat >= RI_BOX.minLat && lat <= RI_BOX.maxLat && lng >= RI_BOX.minLng && lng <= RI_BOX.maxLng;
}

export const ACCURACY_WARNING_M = 50;

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}

export function formatCoord(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}
