import { describe, expect, it } from 'vitest';
import { needsWalkers, orderForChoosing, parseWalkerCounts, walkerLabel } from '../beachChoice';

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
