// The signed-in volunteer's adopted beaches, with due dates, for the screens.
import { byUrgency, dueLabel, dueStatus, type DueStatus } from './coverage';
import { localDate } from './dates';
import { getDb } from './db';
import { getCachedAdoptions } from './refData';
import type { Beach } from './types';

export interface MyBeach {
  beach: Beach;
  status: DueStatus;
  label: string;
  adopters: number;
}

export async function loadMyBeaches(): Promise<MyBeach[]> {
  const adoptions = await getCachedAdoptions();
  if (!adoptions.length) return [];
  const db = await getDb();
  const beaches = await db.getAllAsync<Beach>('SELECT * FROM beaches');
  const byId = new Map(beaches.map((b) => [b.id, b]));
  const local = await db.getAllAsync<{ beach_id: string; last: string }>(
    'SELECT beach_id, MAX(survey_date) AS last FROM surveys WHERE beach_id IS NOT NULL GROUP BY beach_id',
  );
  const localLast = new Map(local.map((r) => [r.beach_id, r.last]));
  const today = localDate();
  const items: MyBeach[] = [];
  for (const a of adoptions) {
    const beach = byId.get(a.beach_id);
    if (!beach) continue; // beach retired or not downloaded yet
    const status = dueStatus(a, localLast.get(a.beach_id) ?? null, today);
    items.push({ beach, status, label: dueLabel(status), adopters: a.adopters });
  }
  return byUrgency(items);
}
