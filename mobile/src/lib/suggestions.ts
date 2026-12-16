// Pure helpers for photo species suggestions (testable without Expo modules).
import type { LocalPhoto, PhotoView } from './types';

export const MAX_SUGGEST_PHOTOS = 3;
export const SUGGEST_LONG_EDGE_PX = 1024;

export type Confidence = 'high' | 'medium' | 'low';
export interface SpeciesSuggestion {
  species_id: string;
  common_name: string;
  confidence: Confidence;
  reason: string;
}
export interface SuggestResult {
  suggestion_id: string;
  suggestions: SpeciesSuggestion[];
  note: string;
}

const ORDER: PhotoView[] = ['dorsal', 'ventral', 'closeup'];

/** Up to 3 photos: one back, one belly, then close-ups, oldest first. */
export function pickSuggestPhotos(photos: LocalPhoto[]): LocalPhoto[] {
  const byTime = [...photos].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const chosen: LocalPhoto[] = [];
  for (const view of ORDER) {
    const p = byTime.find((x) => x.view === view);
    if (p) chosen.push(p);
  }
  for (const p of byTime) {
    if (chosen.length >= MAX_SUGGEST_PHOTOS) break;
    if (!chosen.includes(p)) chosen.push(p);
  }
  return chosen.slice(0, MAX_SUGGEST_PHOTOS);
}

export const CONFIDENCE_LABEL: Record<Confidence, string> = {
  high: 'Likely',
  medium: 'Possible',
  low: 'A guess',
};

/** True when nothing is better than a guess, so we steer to "Not sure, pick a group". */
export function onlyGuesses(r: Pick<SuggestResult, 'suggestions'>): boolean {
  return !r.suggestions.some((s) => s.confidence !== 'low');
}

/** Checks the server's answer before showing it. */
export function parseSuggestResult(raw: unknown): SuggestResult | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.suggestion_id !== 'string' || !Array.isArray(r.suggestions)) return null;
  const suggestions: SpeciesSuggestion[] = [];
  for (const s of r.suggestions.slice(0, 3)) {
    const x = s as Record<string, unknown>;
    if (typeof x?.species_id !== 'string') continue;
    if (x.confidence !== 'high' && x.confidence !== 'medium' && x.confidence !== 'low') continue;
    suggestions.push({
      species_id: x.species_id,
      common_name: typeof x.common_name === 'string' ? x.common_name.slice(0, 120) : '',
      confidence: x.confidence,
      reason: typeof x.reason === 'string' ? x.reason.slice(0, 300) : '',
    });
  }
  return { suggestion_id: r.suggestion_id, suggestions, note: typeof r.note === 'string' ? r.note.slice(0, 300) : '' };
}
