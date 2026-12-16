import { describe, expect, it } from 'vitest';
import { onlyGuesses, parseSuggestResult, pickSuggestPhotos } from '../suggestions';
import type { LocalPhoto, PhotoView } from '../types';

const photo = (id: string, view: PhotoView, t: number): LocalPhoto => ({
  id, bird_id: 'b', view, file_uri: `file:///${id}.jpg`, original_uri: null, uploaded: false,
  created_at: new Date(Date.UTC(2026, 11, 16, 10, t)).toISOString(),
});

describe('pickSuggestPhotos', () => {
  it('takes back, belly, then a close-up, at most 3', () => {
    const photos = [photo('c1', 'closeup', 1), photo('v1', 'ventral', 2), photo('d1', 'dorsal', 3), photo('d2', 'dorsal', 4), photo('c2', 'closeup', 5)];
    expect(pickSuggestPhotos(photos).map((p) => p.id)).toEqual(['d1', 'v1', 'c1']);
  });
  it('fills with extra photos of the same view', () => {
    expect(pickSuggestPhotos([photo('d1', 'dorsal', 1), photo('d2', 'dorsal', 2)]).map((p) => p.id)).toEqual(['d1', 'd2']);
  });
  it('returns none for no photos', () => {
    expect(pickSuggestPhotos([])).toEqual([]);
  });
});

describe('parseSuggestResult', () => {
  it('keeps valid suggestions and drops bad ones', () => {
    const r = parseSuggestResult({
      suggestion_id: 's1',
      suggestions: [
        { species_id: 'a', common_name: 'Herring Gull', confidence: 'high', reason: 'Pink legs' },
        { species_id: 'b', common_name: 'X', confidence: 'certain', reason: '' },
        { common_name: 'no id', confidence: 'low' },
      ],
      note: 'ok',
    });
    expect(r?.suggestions.map((s) => s.species_id)).toEqual(['a']);
    expect(onlyGuesses(r!)).toBe(false);
  });
  it('rejects a malformed answer', () => {
    expect(parseSuggestResult(null)).toBeNull();
    expect(parseSuggestResult({ suggestions: [] })).toBeNull();
  });
  it('treats empty or low-only as guesses', () => {
    expect(onlyGuesses({ suggestions: [] })).toBe(true);
    expect(onlyGuesses({ suggestions: [{ species_id: 'a', common_name: '', confidence: 'low', reason: '' }] })).toBe(true);
  });
});
