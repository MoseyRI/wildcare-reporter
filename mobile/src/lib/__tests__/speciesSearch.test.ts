import { describe, expect, it } from 'vitest';
import { quickPicks, searchSpecies } from '../speciesSearch';
import type { Species } from '../types';

const sp = (id: string, common_name: string, alpha_code: string | null, alt_names: string[] = [], sort_order = 100): Species => ({
  id, common_name, alpha_code, alt_names, sort_order, scientific_name: null, family: null, foot_type: null, is_group: false,
});

const list = [
  sp('gbbg', 'Great Black-backed Gull', 'GBBG', ['black-backed gull']),
  sp('ahgu', 'American Herring Gull', 'AHGU', ['Herring Gull']),
  sp('coei', 'Common Eider', 'COEI'),
  sp('noga', 'Northern Gannet', 'NOGA'),
];

describe('searchSpecies', () => {
  it('matches 4-letter codes first', () => {
    expect(searchSpecies(list, 'gbbg')[0].id).toBe('gbbg');
  });
  it('matches alternate names and partial words', () => {
    expect(searchSpecies(list, 'herring').map((s) => s.id)).toEqual(['ahgu']);
    expect(searchSpecies(list, 'black backed').map((s) => s.id)).toEqual(['gbbg']);
    expect(searchSpecies(list, 'gull').map((s) => s.id).sort()).toEqual(['ahgu', 'gbbg']);
  });
  it('returns everything for an empty query, nothing for nonsense', () => {
    expect(searchSpecies(list, '  ')).toHaveLength(4);
    expect(searchSpecies(list, 'penguin')).toHaveLength(0);
  });
});

describe('quickPicks', () => {
  it('lists recent then most used, without repeats', () => {
    const usage = [
      { species_id: 'gbbg', uses: 9, last_used_at: '2026-12-01T10:00:00Z' },
      { species_id: 'coei', uses: 1, last_used_at: '2026-12-10T10:00:00Z' },
      { species_id: 'gone', uses: 50, last_used_at: '2026-12-11T10:00:00Z' },
    ];
    const { recent, common } = quickPicks(list, usage);
    expect(recent.map((s) => s.id)).toEqual(['coei', 'gbbg']);
    expect(common).toEqual([]);
  });
});
