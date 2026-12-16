-- Photo species suggestions: who may create, read and finish them, and the
-- per-user rate limit. Run from the repository root. Rolls back.

\set ON_ERROR_STOP 1
begin;

create schema tests;
grant usage on schema tests to authenticated, service_role;

create function tests.ok(p_cond boolean, p_msg text) returns void
language plpgsql as $$
begin
  if p_cond is not true then
    raise exception 'FAILED: %', p_msg;
  end if;
  raise notice 'ok - %', p_msg;
end;
$$;

-- True when p_sql raises the given SQLSTATE.
create function tests.raises(p_sql text, p_state text) returns boolean
language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlstate = p_state then
    return true;
  end if;
  raise notice 'expected %, got %: %', p_state, sqlstate, sqlerrm;
  return false;
end;
$$;

create function tests.login(p_uid uuid) returns void
language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
$$;
grant execute on all functions in schema tests to authenticated, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000051', 'sugg1@example.org'),
  ('00000000-0000-4000-a000-000000000052', 'sugg2@example.org'),
  ('00000000-0000-4000-a000-000000000053', 'sugg3@example.org');
insert into public.profiles (id, full_name, email, is_active) values
  ('00000000-0000-4000-a000-000000000051', 'Sue One', 'sugg1@example.org', true),
  ('00000000-0000-4000-a000-000000000052', 'Sam Two', 'sugg2@example.org', true),
  ('00000000-0000-4000-a000-000000000053', 'Gone Three', 'sugg3@example.org', false);
insert into public.user_roles (user_id, role) values
  ('00000000-0000-4000-a000-000000000051', 'volunteer'),
  ('00000000-0000-4000-a000-000000000052', 'volunteer'),
  ('00000000-0000-4000-a000-000000000053', 'volunteer');
insert into public.species (id, common_name, alpha_code)
  values ('00000000-0000-4000-c000-000000000051', 'Suggestion Test Gull', 'STGU');

-- Volunteer 1 asks for a suggestion.
set local role authenticated;
select tests.login('00000000-0000-4000-a000-000000000051');
select set_config('tests.sid', public.begin_species_suggestion('30000000-0000-4000-8000-000000000001', 2)::text, true);
select tests.ok((select status from public.species_suggestions where id = current_setting('tests.sid')::uuid) = 'pending',
  'volunteer can start a suggestion and read it back');
select tests.ok(tests.raises($q$select public.begin_species_suggestion('30000000-0000-4000-8000-000000000001', 4)$q$, '22023'),
  'more than 3 photos is refused');
select tests.ok(tests.raises($q$insert into public.species_suggestions (requested_by, bird_id, image_count)
  values (auth.uid(), gen_random_uuid(), 1)$q$, '42501'), 'volunteer cannot insert directly');
select tests.ok(tests.raises($q$select public.finish_species_suggestion(current_setting('tests.sid')::uuid, 'done',
  'x', '[]'::jsonb, null, null)$q$, '42501'), 'volunteer cannot finish (write results)');

-- Volunteer 2 can't see volunteer 1's suggestion.
select tests.login('00000000-0000-4000-a000-000000000052');
select tests.ok((select count(*) from public.species_suggestions) = 0, 'other volunteer sees none');

-- Inactive account is refused.
select tests.login('00000000-0000-4000-a000-000000000053');
select tests.ok(tests.raises($q$select public.begin_species_suggestion(gen_random_uuid(), 1)$q$, '42501'),
  'inactive account cannot request suggestions');

-- The Edge Function (service role) stores the result.
reset role;
set local role service_role;
select tests.ok(tests.raises($q$select public.finish_species_suggestion(current_setting('tests.sid')::uuid, 'done', 'm',
  '[{"species_id":"00000000-0000-4000-c000-0000000000ff","confidence":"high","reason":"r"}]'::jsonb, null, null)$q$, '22023'),
  'unknown species in a result is refused');
select tests.ok(tests.raises($q$select public.finish_species_suggestion(current_setting('tests.sid')::uuid, 'done', 'm',
  '[{"species_id":"00000000-0000-4000-c000-000000000051","confidence":"sure","reason":"r"}]'::jsonb, null, null)$q$, '22023'),
  'bad confidence value is refused');
select public.finish_species_suggestion(current_setting('tests.sid')::uuid, 'done', 'claude-opus-5-5',
  '[{"species_id":"00000000-0000-4000-c000-000000000051","confidence":"high","reason":"Grey back, pink legs"}]'::jsonb,
  null, null);
select tests.ok(tests.raises($q$select public.finish_species_suggestion(current_setting('tests.sid')::uuid, 'failed', 'm',
  '[]'::jsonb, null, 'x')$q$, '22023'), 'a finished suggestion cannot be overwritten');

-- Rate limit: 30 an hour per user.
reset role;
set local role authenticated;
select tests.login('00000000-0000-4000-a000-000000000051');
select public.begin_species_suggestion(gen_random_uuid(), 1) from generate_series(1, 29);
select tests.ok(tests.raises($q$select public.begin_species_suggestion(gen_random_uuid(), 1)$q$, '54000'),
  'the 31st request in an hour is refused');
select tests.ok((select count(*) from public.species_suggestions) = 30, 'volunteer sees own 30 requests');

rollback;
