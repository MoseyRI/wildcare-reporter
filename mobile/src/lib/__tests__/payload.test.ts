import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { birdProblems, buildSubmitPayload, surveyProblems } from '../payload';
import type { LocalBird, LocalPhoto, LocalSurvey } from '../types';
import { birdFields, surveyFields } from './fieldsFixture';

// IDs match the users, beach and species created in
// supabase/tests/02_app_payload.sql, which submits this exact payload to the
// real database function. Run with UPDATE_FIXTURES=1 to rewrite the file.
const FIXTURE = resolve(__dirname, '../../../../supabase/tests/fixtures/app_submit_payload.json');
const USER = '00000000-0000-4000-a000-000000000001';
const BEACH = '00000000-0000-4000-b000-000000000001';
const SPECIES = '00000000-0000-4000-c000-000000000001';

const survey: LocalSurvey = {
  id: '20000000-0000-4000-8000-000000000001',
  beach_id: BEACH,
  protocol_version_id: 'coasst-wc-2025',
  survey_date: '2026-12-01',
  started_at: '2026-12-01T14:00:00.000Z',
  turnaround_at: '2026-12-01T14:40:00.000Z',
  ended_at: '2026-12-01T15:30:00.000Z',
  participant_names: ['Val One', ' Pat Partner '],
  data: { whole_beach_surveyed: true, weather: 'clouds', travel_out_min: 40, oil_frequency: 'none', oil_types: ['sheen'], comments: ' Windy ' },
  status: 'waiting',
  attempts: 0,
  next_attempt_at: null,
  last_error: null,
  client_created_at: '2026-12-01T14:00:00.000Z',
  submitted_at: '2026-12-01T15:31:00.000Z',
  uploaded_at: null,
};

const birdId = (n: number) => `30000000-0000-4000-8000-00000000000${n}`;

const bird = (n: number, over: Partial<LocalBird> = {}): LocalBird => ({
  id: birdId(n),
  survey_id: survey.id,
  bird_number: n,
  refound: false,
  tag_number: null,
  tag_body_part: null,
  gps_lat: 41.4512,
  gps_lng: -71.4521,
  gps_accuracy_m: 6,
  gps_captured_at: '2026-12-01T14:20:00.000Z',
  lat: 41.4512,
  lng: -71.4521,
  species_id: SPECIES,
  species_confident: true,
  photo_only: false,
  photo_exception: null,
  data: { where_found: 'wrack', body_intact: true },
  created_at: '2026-12-01T14:20:00.000Z',
  ...over,
});

const photo = (birdN: number, n: number, view: LocalPhoto['view']): LocalPhoto => ({
  id: `40000000-0000-4000-8000-0000000000${birdN}${n}`,
  bird_id: birdId(birdN),
  view,
  file_uri: 'file:///x.jpg',
  original_uri: null,
  uploaded: false,
  created_at: '2026-12-01T14:21:00.000Z',
});

const birds = [
  bird(1),
  bird(2, {
    refound: true,
    tag_number: 'RI-0042',
    tag_body_part: 'right wing',
    lat: 41.4515, // pin moved after the GPS fix
    species_confident: false,
    data: { where_found: 'high', body_intact: false, body_head: true, body_breast: true, feet_count: 1, wing_right: true, wing_left: false, tarsus_mm: 62.5, entangled: true, entanglement_type: ['line'] },
  }),
  bird(3, { photo_only: true, photo_exception: 'Too decomposed to turn over', data: {} }),
];
const photosByBird = new Map<string, LocalPhoto[]>([
  [birdId(1), [photo(1, 1, 'dorsal'), photo(1, 2, 'ventral')]],
  [birdId(2), [photo(2, 1, 'dorsal'), photo(2, 2, 'ventral'), photo(2, 3, 'closeup')]],
  [birdId(3), [photo(3, 1, 'dorsal')]],
]);

describe('surveyProblems', () => {
  it('passes a complete survey', () => {
    expect(surveyProblems(survey, birds, photosByBird, surveyFields, birdFields)).toEqual([]);
  });
  it('accepts a zero-find survey', () => {
    expect(surveyProblems(survey, [], new Map(), surveyFields, birdFields)).toEqual([]);
  });
  it('requires beach, end time and survey fields', () => {
    const p = surveyProblems({ ...survey, beach_id: null, ended_at: null, data: {} }, [], new Map(), surveyFields, birdFields);
    expect(p.map((x) => x.message).join(' ')).toMatch(/beach.*Done walking.*Required.*Required/s);
  });
});

describe('birdProblems', () => {
  it('requires species, location, both views and a tag for refinds', () => {
    const p = birdProblems(bird(9, { species_id: null, gps_lat: null, refound: true }), [photo(9, 1, 'dorsal')], birdFields).join(' ');
    expect(p).toMatch(/species/);
    expect(p).toMatch(/Location/);
    expect(p).toMatch(/refound/);
    expect(p).toMatch(/at least 2/);
    expect(p).toMatch(/belly/);
  });
  it('rejects malformed tag numbers', () => {
    expect(birdProblems(bird(1, { tag_number: 'RI 42!' }), photosByBird.get(birdId(1))!, birdFields).join()).toMatch(/Tag number/);
  });
  it('accepts 1 photo when the volunteer says why both views were impossible', () => {
    expect(birdProblems(bird(1, { photo_exception: 'Too decomposed' }), [photo(1, 1, 'closeup')], birdFields)).toEqual([]);
    expect(birdProblems(bird(1, { photo_exception: '   ' }), [photo(1, 1, 'closeup')], birdFields).join(' ')).toMatch(/say why/);
  });
  it('relaxes form fields for photo-only records', () => {
    expect(birdProblems(birds[2], photosByBird.get(birdId(3))!, birdFields)).toEqual([]);
  });
});

describe('buildSubmitPayload', () => {
  const payload = buildSubmitPayload({ survey, birds, photosByBird, surveyFields, birdFields, userId: USER, appVersion: '0.1.0' });

  it('cleans form data and counts birds', () => {
    expect(payload.bird_count).toBe(3);
    expect(payload.data).toEqual({ whole_beach_surveyed: true, weather: 'clouds', travel_out_min: 40, oil_frequency: 'none', comments: 'Windy' });
    expect(payload.participant_names).toEqual(['Val One', 'Pat Partner']);
  });

  it('builds storage paths the bucket policy accepts', () => {
    for (const b of payload.birds) {
      for (const p of b.photos) {
        expect(p.storage_path).toMatch(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/);
        expect(p.storage_path.startsWith(`${USER}/${b.id}/${p.id}`)).toBe(true);
      }
    }
  });

  it('matches the fixture the database test submits', () => {
    const json = `${JSON.stringify(payload, null, 2)}\n`;
    if (process.env.UPDATE_FIXTURES === '1') writeFileSync(FIXTURE, json);
    expect(json).toBe(readFileSync(FIXTURE, 'utf8'));
  });
});
