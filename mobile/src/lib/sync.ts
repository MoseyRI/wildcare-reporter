// Uploads queued surveys: photos first, then the survey record through
// public.submit_survey(). Survey and photo IDs are made on the phone, so a
// retry after a dropped connection never creates a second copy.
import { retryDelayMs } from './backoff';
import { APP_VERSION, PHOTO_BUCKET } from './config';
import { getKv } from './db';
import { notifyLocalChange } from './events';
import { buildSubmitPayload, photoStoragePath, surveyProblems } from './payload';
import { readPhotoBytes } from './photos';
import {
  dueSurveys,
  getFields,
  listBirds,
  markPhotoUploaded,
  photosForSurvey,
  releaseOriginals,
  setSurveyStatus,
} from './repo';
import { supabase } from './supabase';
import type { LocalSurvey } from './types';

export interface SyncResult {
  uploaded: number;
  failed: number;
  skipped: string | null;
}

let running: Promise<SyncResult> | null = null;

/** Run one sync pass. Calls made while a pass is running share its result. */
export function syncNow(force = false): Promise<SyncResult> {
  if (!running) {
    running = doSync(force).finally(() => {
      running = null;
      notifyLocalChange();
    });
  }
  return running;
}

async function doSync(force: boolean): Promise<SyncResult> {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) return { uploaded: 0, failed: 0, skipped: 'Sign in to upload.' };
  if ((await getKv('owner_id')) !== userId) {
    return { uploaded: 0, failed: 0, skipped: 'These reports belong to another volunteer on this phone.' };
  }

  const queue = await dueSurveys(force);
  let uploaded = 0;
  let failed = 0;
  for (const survey of queue) {
    try {
      await uploadSurvey(survey, userId);
      uploaded++;
    } catch (e) {
      failed++;
      const attempts = survey.attempts + 1;
      await setSurveyStatus(survey.id, 'failed', {
        attempts,
        next_attempt_at: new Date(Date.now() + retryDelayMs(attempts)).toISOString(),
        last_error: friendlyError(e),
      });
    }
  }
  return { uploaded, failed, skipped: null };
}

async function uploadSurvey(survey: LocalSurvey, userId: string): Promise<void> {
  await setSurveyStatus(survey.id, 'uploading', { attempts: survey.attempts });
  const [birds, photosByBird, surveyFields, birdFields] = await Promise.all([
    listBirds(survey.id),
    photosForSurvey(survey.id),
    getFields(survey.protocol_version_id, 'survey'),
    getFields(survey.protocol_version_id, 'bird'),
  ]);

  // Re-check before sending, in case the cached form changed since submit.
  const problems = surveyProblems(survey, birds, photosByBird, surveyFields, birdFields);
  if (problems.length) {
    throw new Error(`${problems[0].where}: ${problems[0].message}`);
  }

  for (const [birdId, photos] of photosByBird) {
    for (const p of photos) {
      if (p.uploaded) continue;
      const bytes = await readPhotoBytes(p.file_uri);
      const { error } = await supabase.storage
        .from(PHOTO_BUCKET)
        .upload(photoStoragePath(userId, birdId, p.id), bytes, { contentType: 'image/jpeg', upsert: false });
      // "Already exists" means an earlier attempt got through; uploads can't be overwritten.
      if (error && !isAlreadyExists(error)) throw error;
      await markPhotoUploaded(p.id);
    }
  }

  const payload = buildSubmitPayload({
    survey,
    birds,
    photosByBird,
    surveyFields,
    birdFields,
    userId,
    appVersion: APP_VERSION,
  });
  const { data, error } = await supabase.rpc('submit_survey', { p_payload: payload });
  if (error) throw error;
  const status = (data as { status?: string } | null)?.status;
  if (status !== 'created' && status !== 'duplicate') throw new Error('Unexpected reply from the server.');

  await setSurveyStatus(survey.id, 'uploaded', { uploaded_at: new Date().toISOString() });
  await releaseOriginals(survey.id);
}

function isAlreadyExists(error: unknown): boolean {
  const e = error as { statusCode?: string | number; status?: number; message?: string };
  return (
    String(e.statusCode ?? e.status ?? '') === '409' ||
    /already exists|duplicate/i.test(e.message ?? '')
  );
}

/** Short message for the volunteer; never includes tokens or payloads. */
export function friendlyError(e: unknown): string {
  const err = e as { code?: string; message?: string };
  const msg = (err?.message ?? String(e)).slice(0, 300);
  if (/network request failed|failed to fetch|timed out|network/i.test(msg)) return 'No connection. Will retry.';
  if (err?.code === '42501' || /not signed in|inactive|JWT/i.test(msg)) {
    return 'Sign-in problem. Open the app with signal; if it continues, contact Wildcare.';
  }
  return msg;
}
