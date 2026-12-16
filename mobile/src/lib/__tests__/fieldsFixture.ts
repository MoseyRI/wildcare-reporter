// A subset of the published coasst-wc-2025 form (supabase/migrations/
// 20261215000004_seed_coasst_wc_2025.sql), used by the unit tests.
import type { FormField } from '../types';

const base = {
  protocol_version_id: 'coasst-wc-2025',
  options: null,
  units: null,
  help_text: null,
  required: false,
  depends_on: null,
  min_value: null,
  max_value: null,
  max_length: null,
  section: null,
} as const;

const opts = (...v: string[]) => v.map((x) => ({ value: x, label: x }));

export const surveyFields: FormField[] = [
  { ...base, form: 'survey', key: 'whole_beach_surveyed', label: 'Whole beach surveyed', field_type: 'boolean', required: true, sort_order: 10, section: 'Survey' },
  { ...base, form: 'survey', key: 'weather', label: 'Weather', field_type: 'choice', options: opts('sun', 'clouds', 'fog', 'rain', 'snow'), required: true, sort_order: 20, section: 'Survey' },
  { ...base, form: 'survey', key: 'travel_out_min', label: 'Travel time out', field_type: 'integer', units: 'min', min_value: 0, max_value: 600, sort_order: 30, section: 'Travel time' },
  { ...base, form: 'survey', key: 'people_count', label: 'People', field_type: 'integer', min_value: 0, max_value: 10000, sort_order: 40, section: 'Human use' },
  { ...base, form: 'survey', key: 'oil_frequency', label: 'Oil', field_type: 'choice', options: opts('none', 'every_1km', 'every_100m'), sort_order: 50, section: 'Oil' },
  { ...base, form: 'survey', key: 'oil_types', label: 'Oil type', field_type: 'multi_choice', options: opts('sheen', 'tarballs', 'goopy', 'mousse'), required: true, depends_on: { key: 'oil_frequency', not_in: ['none'] }, sort_order: 51, section: 'Oil' },
  { ...base, form: 'survey', key: 'comments', label: 'Comments', field_type: 'text', max_length: 1000, sort_order: 90, section: 'Comments' },
];

export const birdFields: FormField[] = [
  { ...base, form: 'bird', key: 'where_found', label: 'Where found', field_type: 'choice', options: opts('high', 'wrack', 'surf'), required: true, sort_order: 10, section: 'Where found' },
  { ...base, form: 'bird', key: 'body_intact', label: 'Body intact', field_type: 'boolean', required: true, sort_order: 20, section: 'Body' },
  { ...base, form: 'bird', key: 'body_head', label: 'Head present', field_type: 'boolean', required: true, depends_on: { key: 'body_intact', in: [false] }, sort_order: 21, section: 'Body' },
  { ...base, form: 'bird', key: 'body_breast', label: 'Breast present', field_type: 'boolean', required: true, depends_on: { key: 'body_intact', in: [false] }, sort_order: 22, section: 'Body' },
  { ...base, form: 'bird', key: 'feet_count', label: 'Feet present', field_type: 'integer', required: true, depends_on: { key: 'body_intact', in: [false] }, min_value: 0, max_value: 2, sort_order: 23, section: 'Body' },
  { ...base, form: 'bird', key: 'wing_right', label: 'Right wing present', field_type: 'boolean', required: true, depends_on: { key: 'body_intact', in: [false] }, sort_order: 24, section: 'Body' },
  { ...base, form: 'bird', key: 'wing_left', label: 'Left wing present', field_type: 'boolean', required: true, depends_on: { key: 'body_intact', in: [false] }, sort_order: 25, section: 'Body' },
  { ...base, form: 'bird', key: 'tarsus_mm', label: 'Tarsus', field_type: 'number', units: 'mm', min_value: 1, max_value: 200, sort_order: 40, section: 'Measurements' },
  { ...base, form: 'bird', key: 'entangled', label: 'Entangled', field_type: 'boolean', sort_order: 64, section: 'Flags' },
  { ...base, form: 'bird', key: 'entanglement_type', label: 'Entanglement type', field_type: 'multi_choice', options: opts('line', 'net', 'plastic'), required: true, depends_on: { key: 'entangled', in: [true] }, sort_order: 65, section: 'Flags' },
];
