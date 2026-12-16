// Downloads the lists the app needs offline: beaches, species, form fields,
// app settings and the volunteer's own profile. Runs at sign-in and whenever
// the app comes online.
import { parseAdoptions, type AdoptedBeach } from './coverage';
import { getDb, getKv, setKv } from './db';
import { parseServerSurveys, type ServerSurvey } from './history';
import { notifyLocalChange } from './events';
import { supabase } from './supabase';

export interface CachedProfile {
  id: string;
  full_name: string;
  email: string | null;
  role: 'volunteer' | 'reviewer' | 'admin' | null;
}

export interface CachedSettings {
  outbreak_mode: boolean;
  current_protocol_version_id: string | null;
}

export async function refreshReferenceData(userId: string): Promise<void> {
  const [profile, role, settings, beaches, species, versions, fields] = await Promise.all([
    supabase.from('profiles').select('id, full_name, email, is_active').eq('id', userId).maybeSingle(),
    supabase.from('user_roles').select('role').eq('user_id', userId).maybeSingle(),
    supabase.from('app_settings').select('outbreak_mode, current_protocol_version_id').maybeSingle(),
    supabase
      .from('beaches')
      .select('id, name, town, ownership, refuge, center_lat, center_lng')
      .eq('is_active', true)
      .order('name')
      .limit(1000),
    supabase
      .from('species')
      .select('id, common_name, scientific_name, alpha_code, family, foot_type, alt_names, is_group, sort_order')
      .eq('is_active', true)
      .limit(1000),
    supabase.from('protocol_versions').select('id, status').neq('status', 'draft'),
    supabase
      .from('form_fields')
      .select(
        'protocol_version_id, form, key, label, field_type, options, units, help_text, required, depends_on, min_value, max_value, max_length, section, sort_order',
      )
      .limit(5000),
  ]);
  for (const r of [profile, role, settings, beaches, species, versions, fields]) {
    if (r.error) throw new Error(r.error.message);
  }
  if (!profile.data) throw new Error('Your account has no profile yet. Ask a Wildcare admin to check your invitation.');
  if (!profile.data.is_active) throw new Error('Your account has been deactivated. Contact Wildcare if this is a mistake.');

  const published = new Set((versions.data ?? []).map((v) => v.id));
  const db = await getDb();
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.runAsync('DELETE FROM beaches');
    for (const b of beaches.data ?? []) {
      await txn.runAsync(
        'INSERT INTO beaches (id, name, town, ownership, refuge, center_lat, center_lng) VALUES (?, ?, ?, ?, ?, ?, ?)',
        b.id, b.name, b.town, b.ownership, b.refuge, b.center_lat, b.center_lng,
      );
    }
    await txn.runAsync('DELETE FROM species');
    for (const s of species.data ?? []) {
      await txn.runAsync(
        `INSERT INTO species (id, common_name, scientific_name, alpha_code, family, foot_type, alt_names, is_group, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        s.id, s.common_name, s.scientific_name, s.alpha_code, s.family, s.foot_type,
        JSON.stringify(s.alt_names ?? []), s.is_group ? 1 : 0, s.sort_order,
      );
    }
    // Published versions never change, so replacing them is safe; a survey
    // started under an older version keeps validating against its own fields.
    await txn.runAsync('DELETE FROM form_fields');
    for (const f of fields.data ?? []) {
      if (!published.has(f.protocol_version_id)) continue;
      await txn.runAsync(
        'INSERT INTO form_fields (protocol_version_id, form, key, json) VALUES (?, ?, ?, ?)',
        f.protocol_version_id, f.form, f.key, JSON.stringify(f),
      );
    }
  });

  const cachedProfile: CachedProfile = {
    id: profile.data.id,
    full_name: profile.data.full_name,
    email: profile.data.email,
    role: (role.data?.role as CachedProfile['role']) ?? null,
  };
  await setKv('profile', JSON.stringify(cachedProfile));
  await setKv(
    'settings',
    JSON.stringify({
      outbreak_mode: !!settings.data?.outbreak_mode,
      current_protocol_version_id: settings.data?.current_protocol_version_id ?? null,
    } satisfies CachedSettings),
  );
  // Adopted beaches and due dates. Not fatal: an older server, or a hiccup,
  // keeps the last cached list rather than blocking sign-in.
  await refreshAdoptions().catch(() => undefined);
  await refreshMySurveys(userId).catch(() => undefined);
  await setKv('reference_refreshed_at', new Date().toISOString());
  notifyLocalChange();
}

/** Re-downloads the volunteer's adopted beaches (after choosing or leaving one). */
export async function refreshAdoptions(): Promise<void> {
  const adoptions = await supabase.rpc('my_beach_status');
  if (adoptions.error) throw new Error(adoptions.error.message);
  await setKv('adoptions', JSON.stringify(parseAdoptions(adoptions.data)));
  notifyLocalChange();
}

/**
 * Downloads the volunteer's own uploaded surveys (summary only) so "Your
 * surveys" survives signing out or a new phone. RLS returns only their own.
 */
export async function refreshMySurveys(userId: string): Promise<void> {
  const { data, error } = await supabase
    .from('surveys')
    .select('id, beach_id, survey_date, started_at, reported_bird_count, survey_kind, review_status')
    .eq('reporter_id', userId)
    .order('started_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  // Cached as received and checked again by parseServerSurveys() on every read.
  await setKv('my_server_surveys', JSON.stringify(Array.isArray(data) ? data : []));
}

export async function getCachedServerSurveys(): Promise<ServerSurvey[]> {
  const v = await getKv('my_server_surveys');
  try {
    return v ? parseServerSurveys(JSON.parse(v)) : [];
  } catch {
    return [];
  }
}

export async function getCachedProfile(): Promise<CachedProfile | null> {
  const v = await getKv('profile');
  return v ? (JSON.parse(v) as CachedProfile) : null;
}

export async function getCachedSettings(): Promise<CachedSettings> {
  const v = await getKv('settings');
  return v ? (JSON.parse(v) as CachedSettings) : { outbreak_mode: false, current_protocol_version_id: null };
}

export async function getCachedAdoptions(): Promise<AdoptedBeach[]> {
  const v = await getKv('adoptions');
  try {
    return v ? parseAdoptions(JSON.parse(v)) : [];
  } catch {
    return [];
  }
}
