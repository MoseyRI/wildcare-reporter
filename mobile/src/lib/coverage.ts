// Adopted beaches and when each is next due (spec: "Beach coverage").
// Pure functions: dates are local calendar dates as 'YYYY-MM-DD'.

export interface AdoptedBeach {
  beach_id: string;
  interval_days: number;
  last_surveyed_on: string | null; // latest regular survey by any adopter, from the server
  adopters: number;
}

export type DueState = 'overdue' | 'due' | 'soon' | 'ok';

export interface DueStatus {
  lastWalked: string | null;
  nextDue: string;
  daysUntil: number; // negative = overdue
  state: DueState;
}

const DAY = 86_400_000;
const SOON_DAYS = 7;

function toUtc(d: string): number {
  const [y, m, day] = d.split('-').map(Number);
  return Date.UTC(y, m - 1, day);
}
function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}
function later(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}

/**
 * Next due date for an adopted beach. Counts the server's last regular survey
 * (any adopter) and this phone's own surveys of the beach not yet uploaded.
 */
export function dueStatus(a: AdoptedBeach, localLast: string | null, today: string): DueStatus {
  const lastWalked = later(a.last_surveyed_on, localLast);
  const nextDue = lastWalked ? fromUtc(toUtc(lastWalked) + a.interval_days * DAY) : today;
  const daysUntil = Math.round((toUtc(nextDue) - toUtc(today)) / DAY);
  const state: DueState = daysUntil < 0 ? 'overdue' : daysUntil === 0 ? 'due' : daysUntil <= SOON_DAYS ? 'soon' : 'ok';
  return { lastWalked, nextDue, daysUntil, state };
}

export function dueLabel(s: DueStatus): string {
  if (!s.lastWalked) return 'Not walked yet: due now';
  if (s.state === 'overdue') return `Overdue by ${-s.daysUntil} day${s.daysUntil === -1 ? '' : 's'}`;
  if (s.state === 'due') return 'Due today';
  return `Due in ${s.daysUntil} day${s.daysUntil === 1 ? '' : 's'}`;
}

/** Most urgent first. */
export function byUrgency<T extends { status: DueStatus }>(items: T[]): T[] {
  return [...items].sort((x, y) => x.status.daysUntil - y.status.daysUntil);
}

/** Checks the server rows before caching them. */
export function parseAdoptions(raw: unknown): AdoptedBeach[] {
  if (!Array.isArray(raw)) return [];
  const out: AdoptedBeach[] = [];
  for (const r of raw) {
    const x = r as Record<string, unknown>;
    if (typeof x?.beach_id !== 'string') continue;
    const interval = Number(x.interval_days);
    out.push({
      beach_id: x.beach_id,
      interval_days: Number.isFinite(interval) && interval >= 1 ? interval : 30,
      last_surveyed_on: typeof x.last_surveyed_on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.last_surveyed_on) ? x.last_surveyed_on : null,
      adopters: Number(x.adopters) || 1,
    });
  }
  return out;
}
