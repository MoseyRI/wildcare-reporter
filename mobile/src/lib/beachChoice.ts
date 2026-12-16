// "Choose your beach": which beaches still need walkers, and how to list them.
// Pure functions, so they can be tested without a phone.

/** Each survey beach should have 2-3 regular walkers (spec: "Beach coverage"). */
export const TARGET_WALKERS = 2;
/** Most beaches a volunteer can choose for themselves (the server enforces this too). */
export const MAX_SELF_ADOPTIONS = 3;

export function walkerLabel(walkers: number): string {
  if (walkers <= 0) return 'No one walks this beach yet';
  if (walkers < TARGET_WALKERS) return `${walkers} walker, needs one more`;
  return `${walkers} walkers`;
}

export function needsWalkers(walkers: number): boolean {
  return walkers < TARGET_WALKERS;
}

/** Checks the server rows before using them. */
export function parseWalkerCounts(raw: unknown): Map<string, number> {
  const out = new Map<string, number>();
  if (!Array.isArray(raw)) return out;
  for (const r of raw) {
    const x = r as Record<string, unknown>;
    const n = Number(x?.walkers);
    if (typeof x?.beach_id === 'string' && Number.isInteger(n) && n >= 0) out.set(x.beach_id, n);
  }
  return out;
}

export interface ChoiceItem<B> {
  beach: B;
  walkers: number;
  distance: number; // metres, NaN when there is no GPS fix
}

/**
 * Beaches needing walkers first (fewest first), then nearest (or the incoming
 * order when there's no GPS fix). The sort is stable.
 */
export function orderForChoosing<B>(items: ChoiceItem<B>[]): ChoiceItem<B>[] {
  const need = (x: ChoiceItem<B>) => (needsWalkers(x.walkers) ? x.walkers : TARGET_WALKERS);
  return [...items].sort((a, b) => {
    const byNeed = need(a) - need(b);
    if (byNeed) return byNeed;
    if (Number.isFinite(a.distance) && Number.isFinite(b.distance)) return a.distance - b.distance;
    return 0;
  });
}

interface Place {
  name: string;
  center_lat: number;
  center_lng: number;
}

const UNNAMED = /\bUnnamed #\d+$/;

/** The state beach list names many small shorelines "<Town> Unnamed #n". */
export function isUnnamed(name: string): boolean {
  return UNNAMED.test(name);
}

const DIRS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];

/** Compass direction from a to b, in words (8 points). */
export function compassDirection(a: Place, b: Place): string {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLng = toRad(b.center_lng - a.center_lng);
  const y = Math.sin(dLng) * Math.cos(toRad(b.center_lat));
  const x =
    Math.cos(toRad(a.center_lat)) * Math.sin(toRad(b.center_lat)) -
    Math.sin(toRad(a.center_lat)) * Math.cos(toRad(b.center_lat)) * Math.cos(dLng);
  const bearing = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return DIRS[Math.round(bearing / 45) % 8];
}

function metres(a: Place, b: Place): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.center_lat - a.center_lat);
  const dLng = toRad(b.center_lng - a.center_lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.center_lat)) * Math.cos(toRad(b.center_lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function roughDistance(m: number): string {
  if (m < 1000) return `${Math.max(100, Math.round(m / 100) * 100)} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

/**
 * For an unnamed shoreline, where it is relative to the nearest named beach,
 * e.g. "About 800 m southwest of Town Beach". Null for named beaches or when
 * there's no named beach within 10 km.
 */
export function nearbyLandmark<P extends Place>(beach: P, all: P[]): string | null {
  if (!isUnnamed(beach.name)) return null;
  let best: P | null = null;
  let bestM = Infinity;
  for (const other of all) {
    if (other === beach || isUnnamed(other.name)) continue;
    const m = metres(other, beach);
    if (m < bestM) {
      best = other;
      bestM = m;
    }
  }
  if (!best || bestM > 10_000) return null;
  return `About ${roughDistance(bestM)} ${compassDirection(best, beach)} of ${best.name}`;
}

export type PinKind = 'mine' | 'none' | 'one' | 'covered';

export function pinKind(walkers: number, mine: boolean): PinKind {
  if (mine) return 'mine';
  if (walkers <= 0) return 'none';
  return walkers < TARGET_WALKERS ? 'one' : 'covered';
}
