// Form rules that mirror the server's private.validate_form_data(), so a
// volunteer sees problems on the beach rather than at upload time. The
// server stays the authority: it re-checks everything.
import type { FormData, FormField, FormValue } from './types';

export function isEmpty(v: FormValue): boolean {
  return (
    v === undefined ||
    v === null ||
    (typeof v === 'string' && v.trim() === '') ||
    (Array.isArray(v) && v.length === 0) ||
    (typeof v === 'number' && Number.isNaN(v))
  );
}

/** A field with an unmet depends_on condition is hidden and not sent. */
export function isFieldActive(field: FormField, data: FormData): boolean {
  const dep = field.depends_on;
  if (!dep) return true;
  const v = data[dep.key];
  if (isEmpty(v)) return false;
  if (dep.in) return dep.in.some((x) => x === v);
  if (dep.not_in) return !dep.not_in.some((x) => x === v);
  return true;
}

/** Options shown for new entries: retired options are hidden, unless already chosen. */
export function visibleOptions(field: FormField, current: FormValue) {
  const chosen = new Set(Array.isArray(current) ? current : current == null ? [] : [String(current)]);
  return (field.options ?? []).filter((o) => !o.retired || chosen.has(o.value));
}

export interface FieldError {
  key: string;
  label: string;
  message: string;
}

export function validateForm(fields: FormField[], data: FormData, relaxed = false): FieldError[] {
  const errors: FieldError[] = [];
  const known = new Set(fields.map((f) => f.key));
  for (const key of Object.keys(data)) {
    if (!known.has(key) && !isEmpty(data[key])) {
      errors.push({ key, label: key, message: 'This field is not part of the current form.' });
    }
  }
  for (const f of fields) {
    const v = data[f.key];
    const active = isFieldActive(f, data);
    if (isEmpty(v)) {
      if (f.required && active && !relaxed) {
        errors.push({ key: f.key, label: f.label, message: 'Required.' });
      }
      continue;
    }
    if (!active) continue; // hidden values are dropped by cleanFormData
    const err = checkValue(f, v);
    if (err) errors.push({ key: f.key, label: f.label, message: err });
  }
  return errors;
}

function checkValue(f: FormField, v: FormValue): string | null {
  switch (f.field_type) {
    case 'boolean':
      return typeof v === 'boolean' ? null : 'Choose yes or no.';
    case 'number':
    case 'integer': {
      if (typeof v !== 'number' || !Number.isFinite(v)) return 'Enter a number.';
      if (f.field_type === 'integer' && !Number.isInteger(v)) return 'Enter a whole number.';
      if (f.min_value != null && v < f.min_value) return `Must be at least ${f.min_value}.`;
      if (f.max_value != null && v > f.max_value) return `Must be at most ${f.max_value}.`;
      return null;
    }
    case 'text': {
      if (typeof v !== 'string') return 'Enter text.';
      const max = f.max_length ?? 1000;
      return v.length > max ? `Keep it under ${max} characters.` : null;
    }
    case 'choice': {
      const allowed = (f.options ?? []).map((o) => o.value);
      return typeof v === 'string' && allowed.includes(v) ? null : 'Pick one of the options.';
    }
    case 'multi_choice': {
      const allowed = (f.options ?? []).map((o) => o.value);
      if (!Array.isArray(v) || v.length === 0) return 'Pick at least one option.';
      if (new Set(v).size !== v.length) return 'An option is listed twice.';
      return v.every((x) => allowed.includes(x)) ? null : 'Pick from the options.';
    }
    default:
      return 'Unsupported field.';
  }
}

/** The data object to upload: only known, active, non-empty values, with text trimmed. */
export function cleanFormData(fields: FormField[], data: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const v = data[f.key];
    if (isEmpty(v) || !isFieldActive(f, data)) continue;
    out[f.key] = typeof v === 'string' ? v.trim() : v;
  }
  return out;
}

/** Fields grouped by section, in sort order, for rendering. */
export function groupBySection(fields: FormField[]): { section: string; fields: FormField[] }[] {
  const sorted = [...fields].sort((a, b) => a.sort_order - b.sort_order);
  const groups: { section: string; fields: FormField[] }[] = [];
  for (const f of sorted) {
    const name = f.section ?? '';
    const last = groups[groups.length - 1];
    if (last && last.section === name) last.fields.push(f);
    else groups.push({ section: name, fields: [f] });
  }
  return groups;
}
