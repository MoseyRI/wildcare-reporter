import { describe, expect, it } from 'vitest';
import {
  compassDirection,
  isUnnamed,
  nearbyLandmark,
  needsWalkers,
  orderForChoosing,
  parseWalkerCounts,
  pinKind,
  walkerLabel,
} from '../beachChoice';

describe('walkerLabel', () => {
  it('describes how many walkers a beach has', () => {
    expect(walkerLabel(0)).toBe('No one walks this beach yet');
    expect(walkerLabel(1)).toBe('1 walker, needs one more');
    expect(walkerLabel(3)).toBe('3 walkers');
  });
  it('needs walkers below two', () => {
    expect(needsWalkers(0)).toBe(true);
    expect(needsWalkers(1)).toBe(true);
    expect(needsWalkers(2)).toBe(false);
  });
});

describe('parseWalkerCounts', () => {
  it('keeps only well-formed rows', () => {
    const m = parseWalkerCounts([
      { beach_id: 'a', walkers: 2 },
      { beach_id: 'b', walkers: -1 },
      { beach_id: 3, walkers: 1 },
      { beach_id: 'c', walkers: 1.5 },
      null,
    ]);
    expect([...m]).toEqual([['a', 2]]);
  });
  it('treats a non-list as empty', () => {
    expect(parseWalkerCounts({}).size).toBe(0);
  });
});

describe('orderForChoosing', () => {
  it('puts beaches needing walkers first, then nearest', () => {
    const items = [
      { beach: 'full-near', walkers: 3, distance: 100 },
      { beach: 'one-far', walkers: 1, distance: 9000 },
      { beach: 'none-far', walkers: 0, distance: 8000 },
      { beach: 'two-near', walkers: 2, distance: 50 },
      { beach: 'none-near', walkers: 0, distance: 10 },
    ];
    expect(orderForChoosing(items).map((x) => x.beach)).toEqual(['none-near', 'none-far', 'one-far', 'two-near', 'full-near']);
  });
  it('keeps the incoming order without GPS', () => {
    const items = [
      { beach: 'b', walkers: 0, distance: NaN },
      { beach: 'a', walkers: 0, distance: NaN },
    ];
    expect(orderForChoosing(items).map((x) => x.beach)).toEqual(['b', 'a']);
  });
});

describe('unnamed beaches', () => {
  const town = { name: 'North Kingstown Town Beach', center_lat: 41.57, center_lng: -71.44 };
  // About 800 m due south of the town beach.
  const unnamed = { name: 'North Kingstown Unnamed #5', center_lat: 41.5628, center_lng: -71.44 };
  const otherUnnamed = { name: 'North Kingstown Unnamed #4', center_lat: 41.5629, center_lng: -71.4401 };

  it('spots the state list’s unnamed shorelines', () => {
    expect(isUnnamed(unnamed.name)).toBe(true);
    expect(isUnnamed(town.name)).toBe(false);
    expect(isUnnamed('Unnamed Cove Beach')).toBe(false);
  });
  it('describes an unnamed beach from the nearest named one, never another unnamed one', () => {
    expect(nearbyLandmark(unnamed, [town, unnamed, otherUnnamed])).toBe('About 800 m south of North Kingstown Town Beach');
  });
  it('says nothing for named beaches or when nothing named is near', () => {
    expect(nearbyLandmark(town, [town, unnamed])).toBeNull();
    const far = { name: 'Far Beach', center_lat: 41.9, center_lng: -71.44 };
    expect(nearbyLandmark(unnamed, [far, unnamed])).toBeNull();
  });
  it('gives compass directions', () => {
    expect(compassDirection(town, { name: 'x', center_lat: 41.57, center_lng: -71.43 })).toBe('east');
    expect(compassDirection(town, { name: 'x', center_lat: 41.58, center_lng: -71.45 })).toBe('northwest');
  });
});

describe('pinKind', () => {
  it('colours pins by need, yours first', () => {
    expect(pinKind(0, false)).toBe('none');
    expect(pinKind(1, false)).toBe('one');
    expect(pinKind(3, false)).toBe('covered');
    expect(pinKind(0, true)).toBe('mine');
  });
});
