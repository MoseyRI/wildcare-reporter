import { describe, expect, it } from 'vitest';
import { distanceM, isInRhodeIsland, nearestBeaches } from '../geo';
import type { Beach } from '../types';

const beach = (id: string, lat: number, lng: number): Beach => ({
  id, name: id, town: null, ownership: 'public', refuge: null, center_lat: lat, center_lng: lng,
});

describe('geo', () => {
  it('measures distance in metres', () => {
    // Narragansett Town Beach to Scarborough State Beach, about 3.5 km.
    const d = distanceM(41.4316, -71.4568, 41.4008, -71.4732);
    expect(d).toBeGreaterThan(3300);
    expect(d).toBeLessThan(3900);
  });
  it('orders beaches nearest first', () => {
    const list = [beach('far', 41.2, -71.6), beach('near', 41.43, -71.45), beach('mid', 41.5, -71.3)];
    expect(nearestBeaches(list, 41.431, -71.456, 2).map((x) => x.beach.id)).toEqual(['near', 'mid']);
  });
  it('recognises Rhode Island, including Block Island', () => {
    expect(isInRhodeIsland(41.43, -71.46)).toBe(true);
    expect(isInRhodeIsland(41.17, -71.58)).toBe(true);
    expect(isInRhodeIsland(42.36, -71.06)).toBe(false); // Boston
    expect(isInRhodeIsland(-41.43, 71.46)).toBe(false); // swapped signs
  });
});
