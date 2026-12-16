-- Choose your beach: volunteers adopt and leave beaches themselves through
-- adopt_beach() / leave_beach(), and see walker counts. Rolls back.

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

grant execute on all functions in schema tests to authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000071', 'pick1@example.org'),
  ('00000000-0000-4000-a000-000000000072', 'pick2@example.org'),
  ('00000000-0000-4000-a000-000000000073', 'gone@example.org');
insert into public.profiles (id, full_name, email) values
  ('00000000-0000-4000-a000-000000000071', 'Cy Pick', 'pick1@example.org'),
  ('00000000-0000-4000-a000-000000000072', 'Di Pick', 'pick2@example.org'),
  ('00000000-0000-4000-a000-000000000073', 'Ex Volunteer', 'gone@example.org');
update public.profiles set is_active = false where id = '00000000-0000-4000-a000-000000000073';
insert into public.user_roles (user_id, role) values
  ('00000000-0000-4000-a000-000000000071', 'volunteer'),
  ('00000000-0000-4000-a000-000000000072', 'volunteer'),
  ('00000000-0000-4000-a000-000000000073', 'volunteer');
insert into public.beaches (id, name, center_lat, center_lng, is_active) values
  ('00000000-0000-4000-b000-000000000071', 'Pick Beach 1', 41.40, -71.50, true),
  ('00000000-0000-4000-b000-000000000072', 'Pick Beach 2', 41.41, -71.51, true),
  ('00000000-0000-4000-b000-000000000073', 'Pick Beach 3', 41.42, -71.52, true),
  ('00000000-0000-4000-b000-000000000074', 'Pick Beach 4', 41.43, -71.53, true),
  ('00000000-0000-4000-b000-000000000075', 'Retired Beach', 41.44, -71.54, false);

set local role authenticated;

-- Not signed in: refused.
select tests.ok(tests.raises($q$select public.adopt_beach('00000000-0000-4000-b000-000000000071')$q$, '42501'),
  'adopt_beach needs a signed-in user');

-- A deactivated volunteer can't adopt.
select tests.login('00000000-0000-4000-a000-000000000073');
select tests.ok(tests.raises($q$select public.adopt_beach('00000000-0000-4000-b000-000000000071')$q$, '42501'),
  'deactivated volunteer cannot adopt');
select tests.ok((select count(*) from public.beach_walker_counts()) = 0, 'deactivated volunteer sees no walker counts');

-- Volunteer 1 adopts a beach; it is theirs, created by them, default 30 days.
select tests.login('00000000-0000-4000-a000-000000000071');
select public.adopt_beach('00000000-0000-4000-b000-000000000071');
select public.adopt_beach('00000000-0000-4000-b000-000000000071');
select tests.ok((select count(*) from public.beach_adoptions) = 1, 'adopting twice keeps one adoption');
select tests.ok((select user_id = auth.uid() and created_by = auth.uid() and interval_days = 30
                 from public.beach_adoptions), 'adoption is the caller''s own, 30-day default');
select tests.ok((select adopters from public.my_beach_status()) = 1, 'adopted beach shows on the phone');

-- Unknown or retired beaches are refused.
select tests.ok(tests.raises($q$select public.adopt_beach('00000000-0000-4000-b000-000000000075')$q$, '22023'),
  'retired beach cannot be adopted');
select tests.ok(tests.raises($q$select public.adopt_beach('00000000-0000-4000-b000-0000000000ff')$q$, '22023'),
  'unknown beach cannot be adopted');

-- Cap of 3 self-chosen beaches.
select public.adopt_beach('00000000-0000-4000-b000-000000000072');
select public.adopt_beach('00000000-0000-4000-b000-000000000073');
select tests.ok(tests.raises($q$select public.adopt_beach('00000000-0000-4000-b000-000000000074')$q$, '54000'),
  'a fourth beach is refused');

-- Direct writes are still refused (only the functions may write).
select tests.ok(tests.raises($q$insert into public.beach_adoptions (beach_id, user_id, created_by)
  values ('00000000-0000-4000-b000-000000000074', auth.uid(), auth.uid())$q$, '42501'),
  'volunteer still cannot insert directly');

-- Volunteer 2 joins beach 1; counts show 2 walkers without revealing who.
select tests.login('00000000-0000-4000-a000-000000000072');
select public.adopt_beach('00000000-0000-4000-b000-000000000071');
select tests.ok((select walkers from public.beach_walker_counts()
                 where beach_id = '00000000-0000-4000-b000-000000000071') = 2, 'walker count includes others');
select tests.ok((select count(*) from public.beach_adoptions) = 1, 'volunteer 2 still sees only their own row');

-- Volunteer 2 can't remove volunteer 1's adoption by leaving a beach they don't walk.
select public.leave_beach('00000000-0000-4000-b000-000000000072');
select tests.login('00000000-0000-4000-a000-000000000071');
select tests.ok((select count(*) from public.my_beach_status()) = 3, 'leaving someone else''s beach removes nothing');

-- Volunteer 1 leaves beach 2 and can now choose beach 4.
select public.leave_beach('00000000-0000-4000-b000-000000000072');
select tests.ok((select count(*) from public.my_beach_status()) = 2, 'volunteer leaves one of their beaches');
select public.adopt_beach('00000000-0000-4000-b000-000000000074');
select tests.ok((select count(*) from public.my_beach_status()) = 3, 'after leaving, a new beach can be chosen');

-- Retired beaches drop out of the walker counts.
select tests.ok(not exists (select 1 from public.beach_walker_counts()
                            where beach_id = '00000000-0000-4000-b000-000000000075'), 'retired beach not counted');

rollback;
