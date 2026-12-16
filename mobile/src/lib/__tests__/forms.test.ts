import { describe, expect, it } from 'vitest';
import { cleanFormData, groupBySection, isFieldActive, validateForm, visibleOptions } from '../forms';
import { birdFields, surveyFields } from './fieldsFixture';

const field = (k: string, list = [...surveyFields, ...birdFields]) => list.find((f) => f.key === k)!;

describe('isFieldActive', () => {
  it('hides a field until its condition is met', () => {
    expect(isFieldActive(field('oil_types'), {})).toBe(false);
    expect(isFieldActive(field('oil_types'), { oil_frequency: 'none' })).toBe(false);
    expect(isFieldActive(field('oil_types'), { oil_frequency: 'every_1km' })).toBe(true);
    expect(isFieldActive(field('body_head'), { body_intact: true })).toBe(false);
    expect(isFieldActive(field('body_head'), { body_intact: false })).toBe(true);
  });
});

describe('validateForm', () => {
  it('requires required fields', () => {
    const errs = validateForm(surveyFields, {});
    expect(errs.map((e) => e.key).sort()).toEqual(['weather', 'whole_beach_surveyed']);
  });

  it('requires conditional fields only when active', () => {
    expect(validateForm(surveyFields, { whole_beach_surveyed: true, weather: 'sun', oil_frequency: 'none' })).toEqual([]);
    expect(validateForm(surveyFields, { whole_beach_surveyed: true, weather: 'sun', oil_frequency: 'every_1km' }).map((e) => e.key)).toEqual(['oil_types']);
  });

  it('checks ranges, whole numbers, options and length', () => {
    const ok = { whole_beach_surveyed: true, weather: 'sun' };
    expect(validateForm(surveyFields, { ...ok, people_count: -1 })[0].key).toBe('people_count');
    expect(validateForm(surveyFields, { ...ok, people_count: 2.5 })[0].message).toMatch(/whole/);
    expect(validateForm(surveyFields, { ...ok, weather: 'hail' })[0].key).toBe('weather');
    expect(validateForm(surveyFields, { ...ok, comments: 'x'.repeat(1001) })[0].key).toBe('comments');
    expect(validateForm(surveyFields, { ...ok, oil_frequency: 'every_1km', oil_types: ['sheen', 'sheen'] })[0].message).toMatch(/twice/);
  });

  it('flags unknown keys, like the server', () => {
    expect(validateForm(surveyFields, { whole_beach_surveyed: true, weather: 'sun', made_up: 1 })[0].key).toBe('made_up');
  });

  it('relaxed mode (photo-only records) skips required checks but not types', () => {
    expect(validateForm(birdFields, {}, true)).toEqual([]);
    expect(validateForm(birdFields, { tarsus_mm: 500 }, true)[0].key).toBe('tarsus_mm');
  });
});

describe('cleanFormData', () => {
  it('drops empty, hidden and unknown values and trims text', () => {
    expect(
      cleanFormData(surveyFields, {
        whole_beach_surveyed: false,
        weather: 'fog',
        oil_frequency: 'none',
        oil_types: ['sheen'], // hidden because oil is "none"
        comments: '  windy  ',
        people_count: null,
        made_up: 'x',
      }),
    ).toEqual({ whole_beach_surveyed: false, weather: 'fog', oil_frequency: 'none', comments: 'windy' });
  });
});

describe('visibleOptions and groupBySection', () => {
  it('hides retired options unless already chosen', () => {
    const f = { ...field('weather'), options: [{ value: 'sun', label: 'Sun' }, { value: 'snow', label: 'Snow', retired: true }] };
    expect(visibleOptions(f, null).map((o) => o.value)).toEqual(['sun']);
    expect(visibleOptions(f, 'snow').map((o) => o.value)).toEqual(['sun', 'snow']);
  });
  it('groups fields by section in order', () => {
    expect(groupBySection(surveyFields).map((g) => g.section)).toEqual(['Survey', 'Travel time', 'Human use', 'Oil', 'Comments']);
  });
});
