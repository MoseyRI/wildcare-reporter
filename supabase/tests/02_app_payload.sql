-- Contract test between the phone app and the database.
--   1. The reference-data reads the app makes at sign-in work for a volunteer
--      under Row Level Security (same tables and columns as mobile/src/lib/refData.ts).
--   2. The exact payload the app builds (supabase/tests/fixtures/app_submit_payload.json,
--      checked against the app code by mobile/src/lib/__tests__/payload.test.ts)
--      is accepted by public.submit_survey(), and a retry is a no-op.
-- Run from the repository root. Rolls back, leaving no data behind.

\set ON_ERROR_STOP 1
\set payload `cat supabase/tests/fixtures/app_submit_payload.json`
begin;

create schema tests;
grant usage on schema tests to authenticated;

create function tests.ok(p_cond boolean, p_msg text) returns void
language plpgsql as $$
begin
  if p_cond is not true then
    raise exception 'FAILED: %', p_msg;
  end if;
  raise notice 'ok - %', p_msg;
end;
$$;
grant execute on all functions in schema tests to authenticated;

insert into auth.users (id, email) values ('00000000-0000-4000-a000-000000000001', 'vol1@example.org');
insert into public.profiles (id, full_name, email) values ('00000000-0000-4000-a000-000000000001', 'Val One', 'vol1@example.org');
insert into public.user_roles (user_id, role) values ('00000000-0000-4000-a000-000000000001', 'volunteer');
insert into public.beaches (id, name, center_lat, center_lng)
  values ('00000000-0000-4000-b000-000000000001', 'App Contract Beach', 41.45, -71.45);
insert into public.species (id, common_name, alpha_code)
  values ('00000000-0000-4000-c000-000000000001', 'App Contract Gull', 'ACGU');

set local role authenticated;
select set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-4000-a000-000000000001', 'role', 'authenticated', 'aal', 'aal1')::text, true);

-- 1. Reference data, as the app selects it.
select tests.ok((select is_active from public.profiles where id = auth.uid()), 'app reads own profile');
select tests.ok((select role::text from public.user_roles where user_id = auth.uid()) = 'volunteer', 'app reads own role');
select tests.ok((select current_protocol_version_id from public.app_settings) = 'coasst-wc-2025', 'app reads current protocol');
select tests.ok((select outbreak_mode from public.app_settings) is not null, 'app reads outbreak mode');
select tests.ok((select count(*) from (select id, name, town, ownership, refuge, center_lat, center_lng
                 from public.beaches where is_active) b) > 0, 'app reads beaches');
select tests.ok((select count(*) from (select id, common_name, scientific_name, alpha_code, family, foot_type, alt_names, is_group, sort_order
                 from public.species where is_active) s) > 0, 'app reads species');
select tests.ok((select count(*) from public.protocol_versions where status <> 'draft') >= 1, 'app reads published protocols');
select tests.ok((select count(*) from (select protocol_version_id, form, key, label, field_type, options, units, help_text, required,
                 depends_on, min_value, max_value, max_length, section, sort_order from public.form_fields) f) > 20, 'app reads form fields');

-- 2. Photos upload into the volunteer's own folder first, then the survey.
insert into storage.objects (bucket_id, name)
select 'bird-photos', p ->> 'storage_path'
from jsonb_array_elements((:'payload')::jsonb -> 'birds') b, jsonb_array_elements(b -> 'photos') p;

select tests.ok(public.submit_survey((:'payload')::jsonb) ->> 'status' = 'created', 'app payload is accepted');
select tests.ok(public.submit_survey((:'payload')::jsonb) ->> 'status' = 'duplicate', 'app retry is a no-op');
select tests.ok((select count(*) from public.birds where survey_id = '20000000-0000-4000-8000-000000000001') = 3, 'all 3 birds stored');
select tests.ok((select count(*) from public.bird_photos) = 6, 'all 6 photos linked');
select tests.ok((select lat <> gps_lat from public.birds where bird_number = 2), 'moved pin kept alongside original GPS fix');
select tests.ok((select photo_only from public.birds where bird_number = 3), 'photo-only record accepted');
select tests.ok((select photo_exception from public.birds where bird_number = 3) = 'Too decomposed to turn over', 'bird with 1 photo and a reason accepted');
select tests.ok((select photo_exception is null from public.birds where bird_number = 1), 'normal bird has no photo exception');

rollback;
