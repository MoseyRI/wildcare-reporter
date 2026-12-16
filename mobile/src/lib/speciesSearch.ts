import type { Species } from './types';

function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Match common names, alternate names, scientific names and 4-letter codes.
 * Every word typed must appear somewhere; exact code matches come first,
 * then name prefixes, then everything else in list order.
 */
export function searchSpecies(list: Species[], query: string): Species[] {
  const q = norm(query);
  if (!q) return list;
  const words = q.split(' ');
  const scored: { s: Species; score: number }[] = [];
  for (const s of list) {
    const code = (s.alpha_code ?? '').toLowerCase();
    const names = [s.common_name, ...(s.alt_names ?? []), s.scientific_name ?? ''].map(norm);
    const hay = `${names.join(' | ')} | ${code}`;
    if (!words.every((w) => hay.includes(w))) continue;
    let score = 3;
    if (code && code === q) score = 0;
    else if (names.some((n) => n.startsWith(q))) score = 1;
    else if (names.some((n) => n.split(' ').some((part) => part.startsWith(words[0])))) score = 2;
    scored.push({ s, score });
  }
  return scored.sort((a, b) => a.score - b.score || a.s.sort_order - b.s.sort_order).map((x) => x.s);
}

/** Recent picks (newest first, up to 5) and most used (up to 10), without repeats. */
export function quickPicks(
  list: Species[],
  usage: { species_id: string; uses: number; last_used_at: string }[],
): { recent: Species[]; common: Species[] } {
  const byId = new Map(list.map((s) => [s.id, s]));
  const recent = [...usage]
    .sort((a, b) => b.last_used_at.localeCompare(a.last_used_at))
    .map((u) => byId.get(u.species_id))
    .filter((s): s is Species => !!s)
    .slice(0, 5);
  const seen = new Set(recent.map((s) => s.id));
  const common = [...usage]
    .sort((a, b) => b.uses - a.uses)
    .map((u) => byId.get(u.species_id))
    .filter((s): s is Species => !!s && !seen.has(s.id))
    .slice(0, 10);
  return { recent, common };
}
