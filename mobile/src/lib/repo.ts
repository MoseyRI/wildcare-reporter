// Local reads and writes for surveys, birds and photos.
import { getDb } from './db';
import { notifyLocalChange } from './events';
import { newId } from './ids';
import { localDate } from './dates';
import type { Beach, FormField, LocalBird, LocalPhoto, LocalSurvey, OutboxStatus, PhotoView, Species } from './types';
import { deletePhotoFiles } from './photos';

type Row = Record<string, any>;

function parseJson<T>(s: unknown, fallback: T): T {
  if (typeof s !== 'string') return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

const toSurvey = (r: Row): LocalSurvey => ({
  ...(r as LocalSurvey),
  participant_names: parseJson(r.participant_names, [] as string[]),
  data: parseJson(r.data, {}),
});

const toBird = (r: Row): LocalBird => ({
  ...(r as LocalBird),
  refound: !!r.refound,
  species_confident: !!r.species_confident,
  photo_only: !!r.photo_only,
  data: parseJson(r.data, {}),
});

const toPhoto = (r: Row): LocalPhoto => ({ ...(r as LocalPhoto), uploaded: !!r.uploaded });

// ---------------------------------------------------------------- reference

export async function listBeaches(): Promise<Beach[]> {
  const db = await getDb();
  return db.getAllAsync<Beach>('SELECT * FROM beaches ORDER BY name');
}

export async function getBeach(id: string | null): Promise<Beach | null> {
  if (!id) return null;
  const db = await getDb();
  return db.getFirstAsync<Beach>('SELECT * FROM beaches WHERE id = ?', id);
}

export async function listSpecies(): Promise<Species[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Row>('SELECT * FROM species ORDER BY sort_order, common_name');
  return rows.map((r) => ({ ...(r as Species), is_group: !!r.is_group, alt_names: parseJson(r.alt_names, []) }));
}

export async function getSpecies(id: string): Promise<Species | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<Row>('SELECT * FROM species WHERE id = ?', id);
  return r ? { ...(r as Species), is_group: !!r.is_group, alt_names: parseJson(r.alt_names, []) } : null;
}

export async function getSpeciesName(id: string | null): Promise<string | null> {
  if (!id) return null;
  const db = await getDb();
  const r = await db.getFirstAsync<{ common_name: string }>('SELECT common_name FROM species WHERE id = ?', id);
  return r?.common_name ?? null;
}

export async function listSpeciesUsage() {
  const db = await getDb();
  return db.getAllAsync<{ species_id: string; uses: number; last_used_at: string }>('SELECT * FROM species_usage');
}

export async function recordSpeciesUse(speciesId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO species_usage (species_id, uses, last_used_at) VALUES (?, 1, ?)
     ON CONFLICT(species_id) DO UPDATE SET uses = uses + 1, last_used_at = excluded.last_used_at`,
    speciesId,
    new Date().toISOString(),
  );
}

export async function getFields(protocolVersionId: string, form: 'survey' | 'bird'): Promise<FormField[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ json: string }>(
    'SELECT json FROM form_fields WHERE protocol_version_id = ? AND form = ?',
    protocolVersionId,
    form,
  );
  return rows.map((r) => JSON.parse(r.json) as FormField).sort((a, b) => a.sort_order - b.sort_order);
}

// ---------------------------------------------------------------- surveys

export async function createSurvey(args: {
  protocolVersionId: string;
  beachId: string | null;
  participants: string[];
}): Promise<string> {
  const db = await getDb();
  const id = newId();
  const now = new Date();
  await db.runAsync(
    `INSERT INTO surveys (id, beach_id, protocol_version_id, survey_date, started_at, participant_names,
       data, status, client_created_at) VALUES (?, ?, ?, ?, ?, ?, '{}', 'draft', ?)`,
    id,
    args.beachId,
    args.protocolVersionId,
    localDate(now),
    now.toISOString(),
    JSON.stringify(args.participants),
    now.toISOString(),
  );
  notifyLocalChange();
  return id;
}

export async function getSurvey(id: string): Promise<LocalSurvey | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<Row>('SELECT * FROM surveys WHERE id = ?', id);
  return r ? toSurvey(r) : null;
}

export async function listSurveys(): Promise<LocalSurvey[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Row>('SELECT * FROM surveys ORDER BY started_at DESC LIMIT 200');
  return rows.map(toSurvey);
}

const EDITABLE: OutboxStatus[] = ['draft', 'waiting', 'failed'];
export const isEditable = (s: LocalSurvey) => EDITABLE.includes(s.status);

type SurveyPatch = Partial<
  Pick<LocalSurvey, 'beach_id' | 'survey_date' | 'started_at' | 'turnaround_at' | 'ended_at' | 'participant_names' | 'data'>
>;

export async function updateSurvey(id: string, patch: SurveyPatch): Promise<void> {
  const db = await getDb();
  const sets: string[] = [];
  const vals: (string | null)[] = [];
  for (const [k, v] of Object.entries(patch)) {
    sets.push(`${k} = ?`); // keys come from the typed patch, never from user input
    vals.push(k === 'participant_names' || k === 'data' ? JSON.stringify(v) : (v as string | null));
  }
  if (!sets.length) return;
  // Only in-progress surveys change; a queued one is reopened to draft first.
  await db.runAsync(
    `UPDATE surveys SET ${sets.join(', ')} WHERE id = ? AND status = 'draft'`,
    ...vals,
    id,
  );
  notifyLocalChange();
}

export async function setSurveyStatus(
  id: string,
  status: OutboxStatus,
  extra: { attempts?: number; next_attempt_at?: string | null; last_error?: string | null; submitted_at?: string; uploaded_at?: string } = {},
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE surveys SET status = ?,
       attempts = COALESCE(?, attempts),
       next_attempt_at = ?,
       last_error = ?,
       submitted_at = COALESCE(?, submitted_at),
       uploaded_at = COALESCE(?, uploaded_at)
     WHERE id = ?`,
    status,
    extra.attempts ?? null,
    extra.next_attempt_at ?? null,
    extra.last_error ?? null,
    extra.submitted_at ?? null,
    extra.uploaded_at ?? null,
    id,
  );
  notifyLocalChange();
}

export async function deleteSurvey(id: string): Promise<void> {
  const db = await getDb();
  const s = await getSurvey(id);
  if (!s || !isEditable(s)) throw new Error('Only reports still on this phone can be deleted.');
  const photos = await db.getAllAsync<Row>(
    'SELECT p.* FROM photos p JOIN birds b ON b.id = p.bird_id WHERE b.survey_id = ?',
    id,
  );
  await db.runAsync('DELETE FROM surveys WHERE id = ?', id);
  deletePhotoFiles(photos.map(toPhoto));
  notifyLocalChange();
}

export async function outboxCounts(): Promise<{ waiting: number; failed: number; drafts: number }> {
  const db = await getDb();
  const r = await db.getFirstAsync<{ waiting: number; failed: number; drafts: number }>(
    `SELECT
       SUM(CASE WHEN status IN ('waiting','uploading') THEN 1 ELSE 0 END) AS waiting,
       SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
       SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS drafts
     FROM surveys`,
  );
  return { waiting: r?.waiting ?? 0, failed: r?.failed ?? 0, drafts: r?.drafts ?? 0 };
}

/** Surveys due for upload: queued, failed and due for retry, or stuck "uploading" after a crash. */
export async function dueSurveys(force: boolean): Promise<LocalSurvey[]> {
  const db = await getDb();
  const now = new Date().toISOString();
  const rows = await db.getAllAsync<Row>(
    `SELECT * FROM surveys WHERE status IN ('waiting','failed','uploading')
       AND (? OR next_attempt_at IS NULL OR next_attempt_at <= ?)
     ORDER BY submitted_at`,
    force ? 1 : 0,
    now,
  );
  return rows.map(toSurvey);
}

// ---------------------------------------------------------------- birds

export async function listBirds(surveyId: string): Promise<LocalBird[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Row>('SELECT * FROM birds WHERE survey_id = ? ORDER BY bird_number', surveyId);
  return rows.map(toBird);
}

export async function getBird(id: string): Promise<LocalBird | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<Row>('SELECT * FROM birds WHERE id = ?', id);
  return r ? toBird(r) : null;
}

export async function createBird(surveyId: string, speciesId: string | null = null): Promise<string> {
  const db = await getDb();
  const id = newId();
  const next = await db.getFirstAsync<{ n: number }>(
    'SELECT COALESCE(MAX(bird_number), 0) + 1 AS n FROM birds WHERE survey_id = ?',
    surveyId,
  );
  await db.runAsync(
    `INSERT INTO birds (id, survey_id, bird_number, species_id, data, created_at)
     VALUES (?, ?, ?, ?, '{}', ?)`,
    id,
    surveyId,
    next?.n ?? 1,
    speciesId,
    new Date().toISOString(),
  );
  notifyLocalChange();
  return id;
}

type BirdPatch = Partial<Omit<LocalBird, 'id' | 'survey_id' | 'bird_number' | 'created_at'>>;

export async function updateBird(id: string, patch: BirdPatch): Promise<void> {
  const db = await getDb();
  const sets: string[] = [];
  const vals: (string | number | null)[] = [];
  for (const [k, v] of Object.entries(patch)) {
    sets.push(`${k} = ?`);
    if (k === 'data') vals.push(JSON.stringify(v));
    else if (typeof v === 'boolean') vals.push(v ? 1 : 0);
    else vals.push((v as string | number | null) ?? null);
  }
  if (!sets.length) return;
  await db.runAsync(
    `UPDATE birds SET ${sets.join(', ')} WHERE id = ?
       AND survey_id IN (SELECT id FROM surveys WHERE status = 'draft')`,
    ...vals,
    id,
  );
  notifyLocalChange();
}

export async function deleteBird(id: string): Promise<void> {
  const db = await getDb();
  const bird = await getBird(id);
  if (!bird) return;
  const photos = await listPhotos(id);
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.runAsync('DELETE FROM birds WHERE id = ?', id);
    // Keep numbers 1, 2, 3 without gaps.
    await txn.runAsync(
      'UPDATE birds SET bird_number = bird_number - 1 WHERE survey_id = ? AND bird_number > ?',
      bird.survey_id,
      bird.bird_number,
    );
  });
  deletePhotoFiles(photos);
  notifyLocalChange();
}

// ---------------------------------------------------------------- photos

export async function listPhotos(birdId: string): Promise<LocalPhoto[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Row>('SELECT * FROM photos WHERE bird_id = ? ORDER BY created_at', birdId);
  return rows.map(toPhoto);
}

export async function photosForSurvey(surveyId: string): Promise<Map<string, LocalPhoto[]>> {
  const db = await getDb();
  const rows = await db.getAllAsync<Row>(
    'SELECT p.* FROM photos p JOIN birds b ON b.id = p.bird_id WHERE b.survey_id = ? ORDER BY p.created_at',
    surveyId,
  );
  const map = new Map<string, LocalPhoto[]>();
  for (const p of rows.map(toPhoto)) {
    const list = map.get(p.bird_id) ?? [];
    list.push(p);
    map.set(p.bird_id, list);
  }
  return map;
}

export async function addPhoto(p: { id: string; bird_id: string; view: PhotoView; file_uri: string; original_uri: string | null }) {
  const db = await getDb();
  await db.runAsync(
    'INSERT INTO photos (id, bird_id, view, file_uri, original_uri, uploaded, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
    p.id,
    p.bird_id,
    p.view,
    p.file_uri,
    p.original_uri,
    new Date().toISOString(),
  );
  notifyLocalChange();
}

export async function setPhotoView(id: string, view: PhotoView) {
  const db = await getDb();
  await db.runAsync('UPDATE photos SET view = ? WHERE id = ? AND uploaded = 0', view, id);
  notifyLocalChange();
}

export async function deletePhoto(id: string) {
  const db = await getDb();
  const r = await db.getFirstAsync<Row>('SELECT * FROM photos WHERE id = ? AND uploaded = 0', id);
  if (!r) return;
  await db.runAsync('DELETE FROM photos WHERE id = ?', id);
  deletePhotoFiles([toPhoto(r)]);
  notifyLocalChange();
}

export async function markPhotoUploaded(id: string) {
  const db = await getDb();
  await db.runAsync('UPDATE photos SET uploaded = 1 WHERE id = ?', id);
}

/** After a survey is accepted by the server, drop the full-resolution originals. */
export async function releaseOriginals(surveyId: string) {
  const db = await getDb();
  const rows = await db.getAllAsync<Row>(
    'SELECT p.* FROM photos p JOIN birds b ON b.id = p.bird_id WHERE b.survey_id = ? AND p.original_uri IS NOT NULL',
    surveyId,
  );
  deletePhotoFiles(rows.map((r) => ({ ...toPhoto(r), file_uri: '' })));
  await db.runAsync(
    'UPDATE photos SET original_uri = NULL WHERE bird_id IN (SELECT id FROM birds WHERE survey_id = ?)',
    surveyId,
  );
}

/** Store a better GPS fix. The pin follows it unless the volunteer has moved the pin. */
export async function updateBirdFix(
  id: string,
  f: { gps_lat: number; gps_lng: number; gps_accuracy_m: number | null; gps_captured_at: string },
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE birds SET
       lat = CASE WHEN lat IS NULL OR (lat = gps_lat AND lng = gps_lng) THEN ? ELSE lat END,
       lng = CASE WHEN lng IS NULL OR (lat = gps_lat AND lng = gps_lng) THEN ? ELSE lng END,
       gps_lat = ?, gps_lng = ?, gps_accuracy_m = ?, gps_captured_at = ?
     WHERE id = ? AND survey_id IN (SELECT id FROM surveys WHERE status = 'draft')`,
    f.gps_lat, f.gps_lng, f.gps_lat, f.gps_lng, f.gps_accuracy_m, f.gps_captured_at, id,
  );
  notifyLocalChange();
}
