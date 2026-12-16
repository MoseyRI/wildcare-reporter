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
