-- Access-control and validation tests for Wildcare Reporter.
-- Runs inside one transaction and rolls back, so it leaves no data behind.
-- Works on the local stub (scripts/rehearse-db.sh) and on a real local
-- Supabase stack (CI). Any failed check aborts with an error.

\set ON_ERROR_STOP 1
begin;

create schema tests;
grant usage on schema tests to anon, authenticated, service_role;

-- Act as a signed-in user. aal2 = signed in with a second factor.
create function tests.login(p_uid uuid, p_aal text default 'aal1') returns void
language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;

create function tests.ok(p_cond boolean, p_msg text) returns void
language plpgsql as $$
begin
  if p_cond is not true then
    raise exception 'FAILED: %', p_msg;
  end if;
  raise notice 'ok - %', p_msg;
end;
$$;

-- Assert that p_sql fails with SQLSTATE p_code.
create function tests.throws(p_sql text, p_code text, p_msg text) returns void
language plpgsql as $$
declare
  v_state text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    if v_state = p_code then
      raise notice 'ok - %', p_msg;
      return;
    end if;
    raise exception 'FAILED: % (expected %, got %: %)', p_msg, p_code, v_state, sqlerrm;
  end;
  raise exception 'FAILED: % (expected error %, but it succeeded)', p_msg, p_code;
end;
$$;

-- Number of rows changed by p_sql.
create function tests.rowcount(p_sql text) returns bigint
language plpgsql as $$
declare n bigint;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end;
$$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Fixtures (as the database owner)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-00000000000a', 'admin@example.org'),
  ('00000000-0000-4000-a000-00000000000b', 'reviewer@example.org'),
  ('00000000-0000-4000-a000-000000000001', 'vol1@example.org'),
  ('00000000-0000-4000-a000-000000000002', 'vol2@example.org'),
  ('00000000-0000-4000-a000-000000000009', 'invitee@example.org');

insert into public.profiles (id, full_name, email) values
  ('00000000-0000-4000-a000-00000000000a', 'Ada Admin', 'admin@example.org'),
  ('00000000-0000-4000-a000-00000000000b', 'Rey Reviewer', 'reviewer@example.org'),
  ('00000000-0000-4000-a000-000000000001', 'Val One', 'vol1@example.org'),
  ('00000000-0000-4000-a000-000000000002', 'Vic Two', 'vol2@example.org');

insert into public.user_roles (user_id, role) values
  ('00000000-0000-4000-a000-00000000000a', 'admin'),
  ('00000000-0000-4000-a000-00000000000b', 'reviewer'),
  ('00000000-0000-4000-a000-000000000001', 'volunteer'),
  ('00000000-0000-4000-a000-000000000002', 'volunteer');

insert into public.beaches (id, name, center_lat, center_lng) values
  ('00000000-0000-4000-b000-000000000001', 'Unit Test Beach', 41.45, -71.45),
  ('00000000-0000-4000-b000-000000000002', 'Unit Test Closed Beach', 41.46, -71.46);
update public.beaches set is_active = false where id = '00000000-0000-4000-b000-000000000002';

insert into public.species (id, common_name, alpha_code) values
  ('00000000-0000-4000-c000-000000000001', 'Unit Test Gull', 'UTGU'),
  ('00000000-0000-4000-c000-000000000002', 'Unit Test Tern', 'UTTE');

-- Payload builder: survey with N birds, each with dorsal + ventral photos.
create function tests.survey_payload(p_survey uuid, p_uid uuid, p_birds int, p_bird_data jsonb default null)
returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_survey,
    'beach_id', '00000000-0000-4000-b000-000000000001',
    'protocol_version_id', 'coasst-wc-2025',
    'survey_date', to_char((now() at time zone 'America/New_York')::date, 'YYYY-MM-DD'),
    'started_at', now() - interval '1 hour',
    'ended_at', now() - interval '5 minutes',
    'participant_names', jsonb_build_array('Pat Partner'),
    'bird_count', p_birds,
    'data', jsonb_build_object('whole_beach_surveyed', true, 'weather', 'sun', 'people_count', 3),
    'app_version', '0.1.0',
    'birds', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', md5(p_survey::text || n)::uuid,
        'bird_number', n,
        'gps_lat', 41.451, 'gps_lng', -71.451, 'gps_accuracy_m', 6,
        'species_id', '00000000-0000-4000-c000-000000000001',
        'species_confident', true,
        'data', coalesce(p_bird_data, jsonb_build_object('where_found', 'wrack', 'body_intact', true)),
        'photos', jsonb_build_array(
          jsonb_build_object('id', md5(p_survey::text || n || 'd')::uuid, 'view', 'dorsal',
            'storage_path', p_uid || '/' || md5(p_survey::text || n)::uuid || '/' || md5(p_survey::text || n || 'd')::uuid || '.jpg'),
          jsonb_build_object('id', md5(p_survey::text || n || 'v')::uuid, 'view', 'ventral',
            'storage_path', p_uid || '/' || md5(p_survey::text || n)::uuid || '/' || md5(p_survey::text || n || 'v')::uuid || '.jpg'))
      ) order by n) from generate_series(1, p_birds) n), '[]'::jsonb)
  );
$$;

-- Uploads every photo in a payload (as the current user, through RLS).
create function tests.upload_photos(p_payload jsonb) returns void
language sql as $$
  insert into storage.objects (bucket_id, name)
  select 'bird-photos', p ->> 'storage_path'
  from jsonb_array_elements(p_payload -> 'birds') b, jsonb_array_elements(b -> 'photos') p;
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Anonymous callers get nothing
-- ---------------------------------------------------------------------------
set local role anon;
select tests.throws('select * from public.surveys', '42501', 'anon cannot read surveys');
select tests.throws('select * from public.profiles', '42501', 'anon cannot read profiles');
select tests.throws($q$select public.submit_survey('{}')$q$, '42501', 'anon cannot submit');
select tests.throws($q$select public.get_form_definition()$q$, '42501', 'anon cannot read form definition');
reset role;

-- ---------------------------------------------------------------------------
-- Volunteer basics
-- ---------------------------------------------------------------------------
set local role authenticated;
select tests.login('00000000-0000-4000-a000-000000000001');

select tests.ok((select count(*) from public.profiles) = 1, 'volunteer sees only own profile');
select tests.ok((select role from public.user_roles) = 'volunteer', 'volunteer sees own role');
select tests.ok(tests.rowcount($q$update public.profiles set phone = '+1 401 555 0100' where id = auth.uid()$q$) = 1,
  'volunteer can update own phone');
select tests.throws($q$update public.profiles set is_active = false where id = auth.uid()$q$, '42501',
  'volunteer cannot change own active flag');
select tests.throws($q$update public.user_roles set role = 'admin'$q$, '42501', 'volunteer cannot change own role');
select tests.throws($q$select public.admin_set_role(auth.uid(), 'admin')$q$, '42501', 'volunteer cannot call admin_set_role');
select tests.throws($q$select public.provision_invited_user(gen_random_uuid(), auth.uid())$q$, '42501',
  'volunteer cannot call provision_invited_user');
select tests.ok((select count(*) from public.invitations) = 0, 'volunteer sees no invitations');
select tests.ok((select count(*) from public.species) >= 3, 'volunteer reads species list');
select tests.ok((select count(*) from public.beaches where ridoh_beach_id is not null) = 244, 'RI beach list loaded (244 RIDOH saltwater sites)');
select tests.ok(exists(select 1 from public.species where alpha_code = 'AHGU' and 'Herring Gull' = any(alt_names)), 'species list loaded with aliases');
select tests.throws($q$insert into public.species (common_name) values ('Fake bird')$q$, '42501', 'volunteer cannot add species');
select tests.ok(jsonb_array_length(public.get_form_definition() -> 'survey') > 5, 'volunteer reads current survey form');
select tests.ok(jsonb_array_length(public.get_form_definition() -> 'bird') > 10, 'volunteer reads current bird form');
select tests.ok(tests.rowcount($q$update public.form_fields set help_text = 'hacked' where key = 'wrack_frequency'$q$) = 0,
  'volunteer cannot edit help text');
select tests.ok((select help_text from public.form_fields where protocol_version_id = 'coasst-wc-2025' and key = 'wrack_frequency') like 'Wrack is the line of seaweed%',
  'wrack has plain-language help text');
select tests.throws($q$insert into public.surveys (id, reporter_id, beach_id, protocol_version_id, survey_date, started_at, reported_bird_count)
  values (gen_random_uuid(), auth.uid(), '00000000-0000-4000-b000-000000000001', 'coasst-wc-2025', current_date, now(), 0)$q$,
  '42501', 'volunteer cannot insert surveys directly');

-- ---------------------------------------------------------------------------
-- Storage rules
-- ---------------------------------------------------------------------------
select tests.throws($q$insert into storage.objects (bucket_id, name)
  values ('bird-photos', '00000000-0000-4000-a000-000000000002/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.jpg')$q$,
  '42501', 'volunteer cannot upload into another user''s folder');
select tests.throws($q$insert into storage.objects (bucket_id, name)
  values ('bird-photos', '00000000-0000-4000-a000-000000000001/11111111-1111-4111-8111-111111111111/evil.exe')$q$,
  '42501', 'volunteer cannot upload a non-image path');

-- ---------------------------------------------------------------------------
-- Submitting surveys
-- ---------------------------------------------------------------------------
select tests.upload_photos(tests.survey_payload('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-a000-000000000001', 2));
select tests.ok(public.submit_survey(tests.survey_payload('10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-a000-000000000001', 2)) ->> 'status' = 'created', 'survey with 2 birds is created');
select tests.ok(public.submit_survey(tests.survey_payload('10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-a000-000000000001', 2)) ->> 'status' = 'duplicate', 'retry of the same survey is a no-op');
select tests.ok((select count(*) from public.birds where survey_id = '10000000-0000-4000-8000-000000000001') = 2,
  'retry did not duplicate birds');
select tests.ok((select reported_bird_count from public.surveys where id = '10000000-0000-4000-8000-000000000001') = 2,
  'bird count stored');

select tests.ok(public.submit_survey(tests.survey_payload('10000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-a000-000000000001', 0)) ->> 'status' = 'created', 'zero-find survey is accepted');

select tests.throws(format($q$insert into storage.objects (bucket_id, name) values ('bird-photos', '%s/%s/33333333-3333-4333-8333-333333333333.jpg')$q$,
  '00000000-0000-4000-a000-000000000001', md5('10000000-0000-4000-8000-000000000001' || 1)::uuid),
  '42501', 'volunteer cannot add photos to an already-submitted bird');

select tests.throws($q$select public.submit_survey(tests.survey_payload('10000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-a000-000000000001', 0) #- '{data,weather}')$q$, '23502', 'missing required weather is rejected');
select tests.throws($q$select public.submit_survey(jsonb_set(tests.survey_payload('10000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-a000-000000000001', 0), '{data,hacker}', '"x"'))$q$, '22023', 'unknown form key is rejected');
select tests.throws($q$select public.submit_survey(jsonb_set(tests.survey_payload('10000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-a000-000000000001', 0), '{data,weather}', '"hail"'))$q$, '22023', 'invalid option is rejected');
select tests.throws($q$select public.submit_survey(jsonb_set(tests.survey_payload('10000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-a000-000000000001', 0), '{data,people_count}', '2.5'))$q$, '22023', 'non-integer count is rejected');
select tests.throws($q$select public.submit_survey(jsonb_set(tests.survey_payload('10000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-a000-000000000001', 0), '{data,comments}', to_jsonb(repeat('x', 1001))))$q$, '22001', 'over-long comment is rejected');
select tests.throws($q$select public.submit_survey(jsonb_set(tests.survey_payload('10000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-a000-000000000001', 0), '{bird_count}', '1'))$q$, '22023', 'bird_count mismatch is rejected');
select tests.throws($q$select public.submit_survey(jsonb_set(tests.survey_payload('10000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-a000-000000000001', 0), '{survey_date}', to_jsonb(to_char(current_date + 3, 'YYYY-MM-DD'))))$q$,
  '22023', 'future survey date is rejected');
select tests.throws($q$select public.submit_survey(jsonb_set(tests.survey_payload('10000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-a000-000000000001', 0), '{beach_id}', '"00000000-0000-4000-b000-000000000002"'))$q$,
  '22023', 'inactive beach is rejected');
select tests.throws($q$select public.submit_survey(jsonb_set(tests.survey_payload('10000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-a000-000000000001', 0), '{data,oil_frequency}', '"every_10m"'))$q$,
  '23502', 'oil type required when oil is present (depends_on)');
select tests.ok(public.submit_survey(jsonb_set(tests.survey_payload('10000000-0000-4000-8000-000000000004',
  '00000000-0000-4000-a000-000000000001', 0), '{data,oil_frequency}', '"none"')) ->> 'status' = 'created',
  'oil type not required when oil is none');

-- Bird-level checks (photos not uploaded for these ids unless stated).
select tests.throws($q$select public.submit_survey(tests.survey_payload('10000000-0000-4000-8000-000000000005',
  '00000000-0000-4000-a000-000000000001', 1))$q$, '23503', 'photos must be uploaded before submit');
select tests.upload_photos(tests.survey_payload('10000000-0000-4000-8000-000000000005', '00000000-0000-4000-a000-000000000001', 1));
select tests.throws($q$select public.submit_survey(tests.survey_payload('10000000-0000-4000-8000-000000000005',
  '00000000-0000-4000-a000-000000000001', 1) #- '{birds,0,photos,1}')$q$, '23514', 'a bird needs at least 2 photos');
select tests.throws($q$select public.submit_survey(tests.survey_payload('10000000-0000-4000-8000-000000000005',
  '00000000-0000-4000-a000-000000000001', 1, '{"where_found":"wrack","body_intact":true,"banded":true}'))$q$,
  '23502', 'band type required when banded');
select tests.throws($q$select public.submit_survey(tests.survey_payload('10000000-0000-4000-8000-000000000005',
  '00000000-0000-4000-a000-000000000001', 1, '{"where_found":"wrack","body_intact":false}'))$q$,
  '23502', 'body parts required when body not intact');
select tests.throws($q$select public.submit_survey(tests.survey_payload('10000000-0000-4000-8000-000000000005',
  '00000000-0000-4000-a000-000000000001', 1, '{"body_intact":true}'))$q$,
  '23502', 'where_found is required on a normal record');
select tests.ok(public.submit_survey(jsonb_set(tests.survey_payload('10000000-0000-4000-8000-000000000005',
  '00000000-0000-4000-a000-000000000001', 1, '{}'), '{birds,0,photo_only}', 'true')) ->> 'status' = 'created',
  'photo-only outbreak record skips required bird fields');

-- After upload, volunteers cannot edit or delete.
select tests.ok(tests.rowcount($q$update public.surveys set staff_notes = 'mine' where id = '10000000-0000-4000-8000-000000000001'$q$) = 0,
  'volunteer cannot edit a submitted survey');
select tests.ok(tests.rowcount($q$delete from public.surveys where id = '10000000-0000-4000-8000-000000000001'$q$) = 0,
  'volunteer cannot delete a submitted survey');
select tests.ok(tests.rowcount($q$update public.birds set species_id = '00000000-0000-4000-c000-000000000002'$q$) = 0,
  'volunteer cannot correct species after upload');

-- ---------------------------------------------------------------------------
-- A second volunteer sees none of it
-- ---------------------------------------------------------------------------
select tests.login('00000000-0000-4000-a000-000000000002');
select tests.ok((select count(*) from public.surveys) = 0, 'volunteer 2 sees no other surveys');
select tests.ok((select count(*) from public.birds) = 0, 'volunteer 2 sees no other birds');
select tests.ok((select count(*) from public.bird_photos) = 0, 'volunteer 2 sees no other photo records');
select tests.ok((select count(*) from storage.objects where bucket_id = 'bird-photos') = 0, 'volunteer 2 sees no other photos');
select tests.ok((select count(*) from public.profiles) = 1, 'volunteer 2 sees no other profiles');
select tests.throws($q$select public.submit_survey(tests.survey_payload('10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-a000-000000000002', 0))$q$, '23505', 'cannot reuse another volunteer''s survey id');

-- ---------------------------------------------------------------------------
-- Reviewer: needs a second factor to see everything
-- ---------------------------------------------------------------------------
select tests.login('00000000-0000-4000-a000-00000000000b', 'aal1');
select tests.ok((select count(*) from public.surveys) = 0, 'reviewer without 2FA gets no staff access');

select tests.login('00000000-0000-4000-a000-00000000000b', 'aal2');
select tests.ok((select count(*) from public.surveys) >= 4, 'reviewer with 2FA sees all surveys');
select tests.ok((select count(*) from storage.objects where bucket_id = 'bird-photos') >= 4, 'reviewer with 2FA sees photos');
select tests.ok(tests.rowcount($q$update public.birds set species_id = '00000000-0000-4000-c000-000000000002',
  review_status = 'reviewed' where survey_id = '10000000-0000-4000-8000-000000000001' and bird_number = 1$q$) = 1,
  'reviewer corrects species');
select tests.ok((select original_species_id = '00000000-0000-4000-c000-000000000001'
                    and species_corrected_by = '00000000-0000-4000-a000-00000000000b'
                    and reviewed_by = '00000000-0000-4000-a000-00000000000b'
                 from public.birds where survey_id = '10000000-0000-4000-8000-000000000001' and bird_number = 1),
  'original species and corrector are kept');
select tests.ok(exists (select 1 from public.audit_log where table_name = 'birds' and action = 'update'
                        and actor_id = '00000000-0000-4000-a000-00000000000b'),
  'species correction is in the audit log');
select tests.throws($q$update public.surveys set reporter_id = auth.uid()$q$, '42501', 'reviewer cannot change reporter');
select tests.throws($q$update public.birds set data = '{"where_found":"moon","body_intact":true}'
  where survey_id = '10000000-0000-4000-8000-000000000001'$q$, '22023', 'reviewer edits are validated too');
select tests.ok(tests.rowcount($q$delete from public.surveys where id = '10000000-0000-4000-8000-000000000002'$q$) = 0,
  'reviewer cannot delete surveys');
select tests.throws($q$select public.admin_set_role('00000000-0000-4000-a000-000000000001', 'reviewer')$q$, '42501',
  'reviewer cannot change roles');
select tests.throws($q$delete from public.audit_log$q$, '42501', 'reviewer cannot delete the audit log');

-- ---------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------
select tests.login('00000000-0000-4000-a000-00000000000a', 'aal1');
select tests.throws($q$select public.admin_create_invitation('new@example.org', 'New Person')$q$, '42501',
  'admin without 2FA cannot invite');

select tests.login('00000000-0000-4000-a000-00000000000a', 'aal2');
select tests.ok(public.admin_create_invitation('Invitee@Example.org', 'Ivy Invitee') is not null, 'admin with 2FA can invite');
select tests.ok((select email from public.invitations where status = 'pending') = 'invitee@example.org', 'invitation email is lower-cased');
select tests.throws($q$select public.admin_create_invitation('vol1@example.org', 'Dup')$q$, '23505', 'cannot invite an existing user');
select tests.throws($q$select public.admin_set_role(auth.uid(), 'reviewer')$q$, '23514', 'cannot demote the last admin');
select public.admin_set_role('00000000-0000-4000-a000-00000000000b', 'admin');
select tests.ok((select role from public.user_roles where user_id = '00000000-0000-4000-a000-00000000000b') = 'admin', 'admin promotes reviewer');
select public.admin_set_role('00000000-0000-4000-a000-00000000000b', 'reviewer');
select tests.throws($q$delete from public.audit_log$q$, '42501', 'admin cannot delete the audit log');
select tests.ok(tests.rowcount($q$update public.app_settings set outbreak_mode = true$q$) = 1, 'admin turns on outbreak mode');

-- Form versioning
select tests.throws($q$update public.form_fields set label = 'Changed' where protocol_version_id = 'coasst-wc-2025' and key = 'weather'$q$,
  '42501', 'published form fields are read-only');
select tests.ok(tests.rowcount($q$update public.form_fields set help_text = 'Seaweed line' where protocol_version_id = 'coasst-wc-2025' and key = 'wrack_frequency'$q$) = 1,
  'admin can edit help text on a published field');
select tests.throws($q$update public.form_fields set help_text = 'x', required = true where protocol_version_id = 'coasst-wc-2025' and key = 'wrack_frequency'$q$,
  '42501', 'help text edits cannot carry other changes');
select public.admin_clone_protocol('coasst-wc-2025', 'coasst-ec-test', 'COASST East Coast test');
select tests.ok(tests.rowcount($q$update public.form_fields set label = 'Sky', options = options || '[{"value":"haze","label":"Haze"}]'
  where protocol_version_id = 'coasst-ec-test' and key = 'weather'$q$) = 1, 'admin edits a draft field');
select tests.ok(tests.rowcount($q$update public.form_fields set options = '[{"value":"sun","label":"Sun","retired":true},{"value":"clouds","label":"Clouds"},{"value":"haze","label":"Haze"}]'
  where protocol_version_id = 'coasst-ec-test' and key = 'weather'$q$) = 1, 'admin retires an option in a draft');
select tests.throws($q$update public.form_fields set options = '[{"value":"Bad Value","label":"x"}]'
  where protocol_version_id = 'coasst-ec-test' and key = 'weather'$q$, '22023', 'malformed option values are rejected');
select public.admin_publish_protocol('coasst-ec-test');
select tests.ok((select current_protocol_version_id from public.app_settings) = 'coasst-ec-test', 'publishing makes the new version current');
select tests.throws($q$select public.admin_retire_protocol('coasst-ec-test')$q$, '23514', 'cannot retire the current version');
select public.admin_retire_protocol('coasst-wc-2025');

-- Old records still validate under their own version; retired options stay valid.
select tests.login('00000000-0000-4000-a000-000000000001');
select tests.ok((public.get_form_definition() ->> 'protocol_version_id') = 'coasst-ec-test', 'app gets the new current version');
select tests.ok(public.submit_survey(tests.survey_payload('10000000-0000-4000-8000-000000000006',
  '00000000-0000-4000-a000-000000000001', 0)) ->> 'status' = 'created',
  'a phone with the older (now retired) cached form still uploads');
select tests.ok(public.submit_survey(jsonb_set(jsonb_set(tests.survey_payload('10000000-0000-4000-8000-000000000007',
  '00000000-0000-4000-a000-000000000001', 0), '{protocol_version_id}', '"coasst-ec-test"'), '{data,weather}', '"haze"')) ->> 'status' = 'created',
  'new option is valid under the new version');
select tests.ok(public.submit_survey(jsonb_set(tests.survey_payload('10000000-0000-4000-8000-000000000008',
  '00000000-0000-4000-a000-000000000001', 0), '{protocol_version_id}', '"coasst-ec-test"')) ->> 'status' = 'created',
  'retired option (sun) is still accepted');

-- Deactivation cuts access immediately.
select tests.login('00000000-0000-4000-a000-00000000000a', 'aal2');
select public.admin_set_user_active('00000000-0000-4000-a000-000000000001', false);
select tests.throws($q$select public.admin_set_user_active(auth.uid(), false)$q$, '23514', 'admin cannot deactivate themselves');
select tests.login('00000000-0000-4000-a000-000000000001');
select tests.ok((select count(*) from public.surveys) = 0, 'deactivated volunteer sees nothing');
select tests.ok((select count(*) from public.species) = 0, 'deactivated volunteer cannot read reference lists');
select tests.throws($q$select public.submit_survey(tests.survey_payload('10000000-0000-4000-8000-000000000009',
  '00000000-0000-4000-a000-000000000001', 0))$q$, '42501', 'deactivated volunteer cannot submit');

-- Anonymise keeps reports.
select tests.login('00000000-0000-4000-a000-00000000000a', 'aal2');
select public.admin_anonymise_user('00000000-0000-4000-a000-000000000001');
select tests.ok((select full_name = 'Former volunteer' and email is null and phone is null
                 from public.profiles where id = '00000000-0000-4000-a000-000000000001'), 'anonymised profile has no personal data');
select tests.ok((select count(*) from public.surveys where reporter_id = '00000000-0000-4000-a000-000000000001') >= 4,
  'anonymised volunteer''s surveys are kept');

reset role;

-- ---------------------------------------------------------------------------
-- Service role (Edge Function) provisioning
-- ---------------------------------------------------------------------------
select set_config('tests.invitation_id',
  (select id::text from public.invitations where email = 'invitee@example.org' and status = 'pending'), true);
set local role service_role;
select public.provision_invited_user(current_setting('tests.invitation_id')::uuid,
  '00000000-0000-4000-a000-000000000009');
select tests.throws($q$select public.provision_invited_user(current_setting('tests.invitation_id')::uuid,
  '00000000-0000-4000-a000-000000000002')$q$, 'P0002', 'an invitation can be used only once');
reset role;
select tests.ok((select role from public.user_roles where user_id = '00000000-0000-4000-a000-000000000009') = 'volunteer',
  'invited user is provisioned as volunteer');

select tests.throws($q$select private.bootstrap_first_admin('vol2@example.org', 'X')$q$, '42501',
  'bootstrap refuses once an admin exists');
set local role authenticated;
select tests.throws($q$select private.bootstrap_first_admin('vol2@example.org', 'X')$q$, '42501',
  'API users cannot call bootstrap');
reset role;

-- Even the database owner cannot rewrite the audit log.
select tests.throws($q$delete from public.audit_log$q$, '42501', 'audit log is append-only for everyone');

rollback;
