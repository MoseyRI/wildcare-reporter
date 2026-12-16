-- Volunteers choose their own beaches ("Choose your beach" in the app).
--
-- Staff can still assign and change adoptions directly (staff-only RLS on
-- beach_adoptions is unchanged). Volunteers never write the table directly:
-- they go through adopt_beach() / leave_beach(), which act only on the
-- caller's own row, check the beach and the caller, and cap how many beaches
-- one person takes on.
--
-- beach_walker_counts() lets the app show which beaches still need walkers.
-- It returns counts only, never who the walkers are.

create or replace function public.beach_walker_counts()
returns table (beach_id uuid, walkers int)
language sql
stable
security definer
set search_path = ''
as $$
  select a.beach_id, count(*)::int
  from public.beach_adoptions a
  join public.beaches b on b.id = a.beach_id and b.is_active
  where private.is_active_user()
  group by a.beach_id;
$$;
revoke all on function public.beach_walker_counts() from public, anon;
grant execute on function public.beach_walker_counts() to authenticated;

-- Most beaches one volunteer can take on themselves. Staff can assign more.
create or replace function private.max_self_adoptions()
returns int language sql immutable set search_path = '' as $$ select 3 $$;
revoke all on function private.max_self_adoptions() from public, anon, authenticated;

create or replace function public.adopt_beach(p_beach_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_count int;
begin
  if v_uid is null or not private.is_active_user() then
    raise exception 'Your account is not active.' using errcode = '42501';
  end if;
  if p_beach_id is null or not exists (
       select 1 from public.beaches where id = p_beach_id and is_active) then
    raise exception 'That beach is not available.' using errcode = '22023';
  end if;

  -- One adoption change per person at a time, so the cap can't be raced.
  perform pg_advisory_xact_lock(hashtextextended('adopt_beach:' || v_uid::text, 0));

  if exists (select 1 from public.beach_adoptions
             where user_id = v_uid and beach_id = p_beach_id) then
    return; -- already yours: nothing to do
  end if;

  select count(*) into v_count from public.beach_adoptions where user_id = v_uid;
  if v_count >= private.max_self_adoptions() then
    raise exception 'You already walk % beaches. Leave one before choosing another.', v_count
      using errcode = '54000';
  end if;

  insert into public.beach_adoptions (beach_id, user_id, created_by)
  values (p_beach_id, v_uid, v_uid);
end;
$$;
revoke all on function public.adopt_beach(uuid) from public, anon;
grant execute on function public.adopt_beach(uuid) to authenticated;

create or replace function public.leave_beach(p_beach_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_active_user() then
    raise exception 'Your account is not active.' using errcode = '42501';
  end if;
  -- Only the caller's own adoption. Surveys already sent stay "regular".
  delete from public.beach_adoptions
  where user_id = auth.uid() and beach_id = p_beach_id;
end;
$$;
revoke all on function public.leave_beach(uuid) from public, anon;
grant execute on function public.leave_beach(uuid) to authenticated;

comment on function public.adopt_beach(uuid) is
  'Volunteer adopts a beach for themselves (max 3 self-chosen; staff can assign more).';
comment on function public.leave_beach(uuid) is
  'Volunteer stops walking one of their own adopted beaches.';
