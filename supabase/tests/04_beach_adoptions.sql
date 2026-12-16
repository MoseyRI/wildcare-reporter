-- Beach adoption: who may assign adoptions, regular vs incidental surveys,
-- and the phone's due-date source my_beach_status(). Rolls back.

\set ON_ERROR_STOP 1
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

create function tests.raises(p_sql text, p_state text) returns boolean
language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlstate = p_state then return true; end if;
  raise notice 'expected %, got %: %', p_state, sqlstate, sqlerrm;
  return false;
end;
$$;

create function tests.login(p_uid uuid, p_aal text default 'aal1') returns void
language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;

-- A zero-bird survey of p_beach on p_date.
create function tests.survey(p_id uuid, p_beach uuid, p_date date) returns jsonb
language sql as $$
  select jsonb_build_object(
    'id', p_id, 'beach_id', p_beach, 'protocol_version_id', 'coasst-wc-2025',
    'survey_date', to_char(p_date, 'YYYY-MM-DD'),
    'started_at', p_date + time '10:00', 'ended_at', p_date + time '11:00',
    'participant_names', '[]'::jsonb, 'bird_count', 0,
    'data', jsonb_build_object('whole_beach_surveyed', true, 'weather', 'sun', 'people_count', 3),
    'app_version', '0.1.0', 'birds', '[]'::jsonb);
$$;
grant execute on all functions in schema tests to authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000061', 'adopt1@example.org'),
  ('00000000-0000-4000-a000-000000000062', 'adopt2@example.org'),
  ('00000000-0000-4000-a000-000000000063', 'staff@example.org');
insert into public.profiles (id, full_name, email) values
  ('00000000-0000-4000-a000-000000000061', 'Ada One', 'adopt1@example.org'),
  ('00000000-0000-4000-a000-000000000062', 'Bo Two', 'adopt2@example.org'),
  ('00000000-0000-4000-a000-000000000063', 'Rae Reviewer', 'staff@example.org');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-4000-a000-000000000061', 'volunteer'),
  ('00000000-0000-4000-a000-000000000062', 'volunteer'),
  ('00000000-0000-4000-a000-000000000063', 'reviewer');
insert into public.beaches (id, name, center_lat, center_lng) values
  ('00000000-0000-4000-b000-000000000061', 'Adopted Beach', 41.40, -71.50),
  ('00000000-0000-4000-b000-000000000062', 'Other Beach', 41.41, -71.51);

set local role authenticated;

-- Volunteers can't assign themselves.
select tests.login('00000000-0000-4000-a000-000000000061');
select tests.ok(tests.raises($q$insert into public.beach_adoptions (beach_id, user_id, created_by)
  values ('00000000-0000-4000-b000-000000000061', auth.uid(), auth.uid())$q$, '42501'),
  'volunteer cannot adopt a beach on their own');

-- Staff without 2FA can't either; with 2FA they can.
select tests.login('00000000-0000-4000-a000-000000000063');
select tests.ok(tests.raises($q$insert into public.beach_adoptions (beach_id, user_id, created_by)
  values ('00000000-0000-4000-b000-000000000061', '00000000-0000-4000-a000-000000000061', auth.uid())$q$, '42501'),
  'staff without two-factor sign-in cannot assign');
select tests.login('00000000-0000-4000-a000-000000000063', 'aal2');
insert into public.beach_adoptions (beach_id, user_id, created_by, interval_days) values
  ('00000000-0000-4000-b000-000000000061', '00000000-0000-4000-a000-000000000061', auth.uid(), 30),
  ('00000000-0000-4000-b000-000000000061', '00000000-0000-4000-a000-000000000062', auth.uid(), 30);
select tests.ok((select count(*) from public.beach_adoptions) = 2, 'staff assigns two adopters to one beach');

-- Volunteer 1 sees only their own adoption, not their partner's.
select tests.login('00000000-0000-4000-a000-000000000061');
select tests.ok((select count(*) from public.beach_adoptions) = 1, 'volunteer sees only their own adoption');
select tests.ok((select last_surveyed_on from public.my_beach_status()) is null, 'never surveyed yet');
select tests.ok((select adopters from public.my_beach_status()) = 2, 'volunteer sees how many adopters the beach has');

-- Volunteer 2 walks the adopted beach; volunteer 1 walks another beach.
select tests.login('00000000-0000-4000-a000-000000000062');
select public.submit_survey(tests.survey('50000000-0000-4000-8000-000000000001', '00000000-0000-4000-b000-000000000061', date '2026-12-01'));
select tests.login('00000000-0000-4000-a000-000000000061');
select public.submit_survey(tests.survey('50000000-0000-4000-8000-000000000002', '00000000-0000-4000-b000-000000000062', date '2026-12-05'));

select tests.ok((select survey_kind from public.surveys where id = '50000000-0000-4000-8000-000000000002') = 'incidental',
  'survey of a beach you have not adopted is incidental');
select tests.ok((select last_surveyed_on from public.my_beach_status()) = date '2026-12-01',
  'due date counts the partner''s regular survey');
select tests.login('00000000-0000-4000-a000-000000000062');
select tests.ok((select survey_kind from public.surveys where id = '50000000-0000-4000-8000-000000000001') = 'regular',
  'survey of your adopted beach is regular');

rollback;
