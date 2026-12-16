// "Your surveys" history. Reports made on this phone live in the local
// database; reports already uploaded are also kept on the server. The home
// screen shows both, so the history survives signing out, a new phone or a
// reinstall. Pure functions here; the download is in refData.ts.

export type ReviewStatus = 'new' | 'reviewed' | 'needs_follow_up' | 'rejected';

export interface ServerSurvey {
  id: string;
  beach_id: string;
  survey_date: string; // YYYY-MM-DD
  started_at: string; // ISO timestamp
  bird_count: number;
  survey_kind: 'regular' | 'incidental';
  review_status: ReviewStatus;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const REVIEW: ReviewStatus[] = ['new', 'reviewed', 'needs_follow_up', 'rejected'];

/** Checks the server rows before caching them. */
export function parseServerSurveys(raw: unknown): ServerSurvey[] {
  if (!Array.isArray(raw)) return [];
  const out: ServerSurvey[] = [];
  for (const r of raw) {
    const x = r as Record<string, unknown>;
    if (typeof x?.id !== 'string' || !UUID.test(x.id)) continue;
    if (typeof x.beach_id !== 'string' || !UUID.test(x.beach_id)) continue;
    if (typeof x.survey_date !== 'string' || !DATE.test(x.survey_date)) continue;
    if (typeof x.started_at !== 'string' || Number.isNaN(Date.parse(x.started_at))) continue;
    const birds = Number(x.reported_bird_count);
    out.push({
      id: x.id,
      beach_id: x.beach_id,
      survey_date: x.survey_date,
      started_at: x.started_at,
      bird_count: Number.isInteger(birds) && birds >= 0 ? birds : 0,
      survey_kind: x.survey_kind === 'regular' ? 'regular' : 'incidental',
      review_status: REVIEW.includes(x.review_status as ReviewStatus) ? (x.review_status as ReviewStatus) : 'new',
    });
  }
  return out;
}

export function reviewLabel(s: ReviewStatus): string {
  switch (s) {
    case 'reviewed':
      return 'Reviewed by Wildcare';
    case 'needs_follow_up':
      return 'Wildcare has a question about this one';
    case 'rejected':
      return 'Not accepted by Wildcare';
    default:
      return 'Uploaded';
  }
}

export type HistoryItem<L> = { kind: 'local'; started_at: string; local: L } | { kind: 'server'; started_at: string; server: ServerSurvey };

/**
 * Local reports plus uploaded ones that aren't on this phone (the local copy
 * wins when both exist), newest first.
 */
export function mergeHistory<L extends { id: string; started_at: string }>(local: L[], server: ServerSurvey[]): HistoryItem<L>[] {
  const here = new Set(local.map((l) => l.id));
  const items: HistoryItem<L>[] = [
    ...local.map((l) => ({ kind: 'local' as const, started_at: l.started_at, local: l })),
    ...server.filter((s) => !here.has(s.id)).map((s) => ({ kind: 'server' as const, started_at: s.started_at, server: s })),
  ];
  return items.sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
}
