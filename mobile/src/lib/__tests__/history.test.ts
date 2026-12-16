import { describe, expect, it } from 'vitest';
import { mergeHistory, parseServerSurveys, reviewLabel } from '../history';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const BEACH = '33333333-3333-4333-8333-333333333333';
const row = (id: string, started_at: string, extra: Record<string, unknown> = {}) => ({
  id,
  beach_id: BEACH,
  survey_date: started_at.slice(0, 10),
  started_at,
  reported_bird_count: 2,
  survey_kind: 'regular',
  review_status: 'new',
  ...extra,
});

describe('parseServerSurveys', () => {
  it('keeps well-formed rows and maps the bird count', () => {
    const [s] = parseServerSurveys([row(A, '2026-12-16T14:00:00Z')]);
    expect(s).toMatchObject({ id: A, bird_count: 2, survey_kind: 'regular', review_status: 'new' });
  });
  it('drops malformed rows and defaults unknown values', () => {
    const out = parseServerSurveys([
      row('not-a-uuid', '2026-12-16T14:00:00Z'),
      row(B, 'yesterday'),
      row(A, '2026-12-16T14:00:00Z', { review_status: 'weird', survey_kind: 'x', reported_bird_count: -3 }),
      null,
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ review_status: 'new', survey_kind: 'incidental', bird_count: 0 });
  });
  it('treats a non-list as empty', () => {
    expect(parseServerSurveys(null)).toEqual([]);
  });
});

describe('mergeHistory', () => {
  it('adds uploaded surveys missing from the phone, newest first, local copy wins', () => {
    const server = parseServerSurveys([row(A, '2026-12-16T09:00:00Z'), row(B, '2026-12-16T15:00:00Z')]);
    const local = [{ id: A, started_at: '2026-12-16T09:00:00Z' }];
    const h = mergeHistory(local, server);
    expect(h.map((x) => x.kind)).toEqual(['server', 'local']);
    expect(h[0].kind === 'server' && h[0].server.id).toBe(B);
  });
});

describe('reviewLabel', () => {
  it('words the review status for volunteers', () => {
    expect(reviewLabel('new')).toBe('Uploaded');
    expect(reviewLabel('needs_follow_up')).toBe('Wildcare has a question about this one');
  });
});
