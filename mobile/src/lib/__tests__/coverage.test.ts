import { describe, expect, it } from 'vitest';
import { byUrgency, dueLabel, dueStatus, parseAdoptions, type AdoptedBeach } from '../coverage';

const a = (last: string | null, interval = 30): AdoptedBeach => ({ beach_id: 'b', interval_days: interval, last_surveyed_on: last, adopters: 2 });

describe('dueStatus', () => {
  it('never walked is due now', () => {
    const s = dueStatus(a(null), null, '2026-12-16');
    expect(s).toMatchObject({ state: 'due', nextDue: '2026-12-16', daysUntil: 0 });
    expect(dueLabel(s)).toBe('Not walked yet: due now');
  });
  it('counts days from the last walk', () => {
    const s = dueStatus(a('2026-12-01'), null, '2026-12-16');
    expect(s).toMatchObject({ nextDue: '2026-12-31', daysUntil: 15, state: 'ok' });
    expect(dueLabel(s)).toBe('Due in 15 days');
  });
  it('flags soon and overdue', () => {
    expect(dueStatus(a('2026-11-20'), null, '2026-12-16').state).toBe('soon');
    const late = dueStatus(a('2026-11-01'), null, '2026-12-16');
    expect(late.state).toBe('overdue');
    expect(dueLabel(late)).toBe('Overdue by 15 days');
  });
  it('uses this phone’s newer walk that has not uploaded yet', () => {
    expect(dueStatus(a('2026-11-01'), '2026-12-10', '2026-12-16').nextDue).toBe('2027-01-09');
  });
  it('crosses daylight saving without drift', () => {
    expect(dueStatus(a('2026-03-01'), null, '2026-03-20').nextDue).toBe('2026-03-31');
  });
});

describe('helpers', () => {
  it('sorts most urgent first', () => {
    const items = [{ id: 1, status: dueStatus(a('2026-12-10'), null, '2026-12-16') }, { id: 2, status: dueStatus(a('2026-10-01'), null, '2026-12-16') }];
    expect(byUrgency(items).map((x) => x.id)).toEqual([2, 1]);
  });
  it('parses server rows defensively', () => {
    expect(parseAdoptions([{ beach_id: 'x', interval_days: 30, last_surveyed_on: '2026-12-01', adopters: 2 }, { nope: 1 }, { beach_id: 'y', last_surveyed_on: 'bad' }]))
      .toEqual([{ beach_id: 'x', interval_days: 30, last_surveyed_on: '2026-12-01', adopters: 2 }, { beach_id: 'y', interval_days: 30, last_surveyed_on: null, adopters: 1 }]);
    expect(parseAdoptions(null)).toEqual([]);
  });
});
