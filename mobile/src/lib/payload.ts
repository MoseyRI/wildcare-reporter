// Builds the JSON that public.submit_survey() expects, and checks a survey is
// complete before it goes into the outbox. Pure functions, unit tested.
import { cleanFormData, validateForm } from './forms';
import type { FormField, LocalBird, LocalPhoto, LocalSurvey } from './types';

export const TAG_PATTERN = /^[A-Za-z0-9-]{1,20}$/;
export const MIN_PHOTOS = 2;
export const MAX_PHOTOS = 8;

export function photoStoragePath(userId: string, birdId: string, photoId: string): string {
  return `${userId}/${birdId}/${photoId}.jpg`;
}

export interface Problem {
  where: string; // "Survey" or "Bird 2"
  message: string;
}

export function birdProblems(bird: LocalBird, photos: LocalPhoto[], fields: FormField[]): string[] {
  const p: string[] = [];
  if (!bird.species_id) p.push('Pick a species, or "Unknown bird".');
  if (bird.lat == null || bird.lng == null || bird.gps_lat == null || bird.gps_lng == null) {
    p.push('Location is missing.');
  }
  if (bird.refound && !bird.tag_number) p.push('A refound bird needs its tag number.');
  if (bird.tag_number && !TAG_PATTERN.test(bird.tag_number)) {
    p.push('Tag number: letters, numbers and dashes only, up to 20.');
  }
  const exception = !!bird.photo_exception?.trim();
  if (exception) {
    if (photos.length < 1) p.push('Add at least 1 photo.');
  } else if (photos.length < MIN_PHOTOS) {
    p.push(`Add at least ${MIN_PHOTOS} photos, or say why you can't.`);
  }
  if (photos.length > MAX_PHOTOS) p.push(`No more than ${MAX_PHOTOS} photos.`);
  if (!exception && !photos.some((x) => x.view === 'dorsal')) p.push('Add a back (dorsal) photo.');
  if (!exception && !photos.some((x) => x.view === 'ventral')) p.push('Add a belly (ventral) photo.');
  for (const e of validateForm(fields, bird.data, bird.photo_only)) p.push(`${e.label}: ${e.message}`);
  return p;
}

export function surveyProblems(
  survey: LocalSurvey,
  birds: LocalBird[],
  photosByBird: Map<string, LocalPhoto[]>,
  surveyFields: FormField[],
  birdFields: FormField[],
): Problem[] {
  const out: Problem[] = [];
  const s = (message: string) => out.push({ where: 'Survey', message });
  if (!survey.beach_id) s('Pick the beach.');
  if (!survey.ended_at) s('Tap "Done walking" to record when you stopped.');
  if (survey.ended_at && Date.parse(survey.ended_at) < Date.parse(survey.started_at)) {
    s('End time is before the start time.');
  }
  if (survey.ended_at && Date.parse(survey.ended_at) - Date.parse(survey.started_at) > 24 * 3600_000) {
    s('A survey can last at most 24 hours.');
  }
  if (survey.participant_names.length > 10) s('Up to 10 participants.');
  for (const e of validateForm(surveyFields, survey.data)) s(`${e.label}: ${e.message}`);
  for (const b of birds) {
    for (const m of birdProblems(b, photosByBird.get(b.id) ?? [], birdFields)) {
      out.push({ where: `Bird ${b.bird_number}`, message: m });
    }
  }
  return out;
}

export function buildSubmitPayload(args: {
  survey: LocalSurvey;
  birds: LocalBird[];
  photosByBird: Map<string, LocalPhoto[]>;
  surveyFields: FormField[];
  birdFields: FormField[];
  userId: string;
  appVersion: string;
}) {
  const { survey, birds, photosByBird, surveyFields, birdFields, userId, appVersion } = args;
  const sorted = [...birds].sort((a, b) => a.bird_number - b.bird_number);
  return {
    id: survey.id,
    beach_id: survey.beach_id,
    protocol_version_id: survey.protocol_version_id,
    survey_date: survey.survey_date,
    started_at: survey.started_at,
    ended_at: survey.ended_at,
    participant_names: survey.participant_names.map((n) => n.trim()).filter(Boolean),
    bird_count: sorted.length,
    data: cleanFormData(surveyFields, survey.data),
    app_version: appVersion.slice(0, 40),
    client_created_at: survey.client_created_at,
    submitted_at: survey.submitted_at,
    birds: sorted.map((b) => ({
      id: b.id,
      bird_number: b.bird_number,
      refound: b.refound,
      tag_number: b.tag_number || null,
      tag_body_part: b.tag_body_part || null,
      gps_lat: b.gps_lat,
      gps_lng: b.gps_lng,
      gps_accuracy_m: b.gps_accuracy_m,
      gps_captured_at: b.gps_captured_at,
      lat: b.lat,
      lng: b.lng,
      species_id: b.species_id,
      species_confident: b.species_confident,
      photo_only: b.photo_only,
      photo_exception: b.photo_exception?.trim().slice(0, 300) || null,
      data: cleanFormData(birdFields, b.data),
      photos: (photosByBird.get(b.id) ?? []).map((p) => ({
        id: p.id,
        view: p.view,
        storage_path: photoStoragePath(userId, b.id, p.id),
      })),
    })),
  };
}
