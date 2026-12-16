-- Beach coverage (spec: "Beach coverage"): volunteers adopt a survey beach
-- and walk it on a regular schedule (usually monthly). Surveys of an adopted
-- beach are "regular"; surveys of any other beach are "incidental", kept
-- separate in exports and left out of regular survey rates.
--
-- Staff assign adoptions (the Phase 3 dashboard will do this; until then,
-- with SQL). The phone reads its own adoptions and due dates through
-- my_beach_status().

create table public.beach_adoptions (
  id             uuid primary key default gen_random_uuid(),
  beach_id       uuid not null references public.beaches (id) on delete cascade,
  user_id        uuid not null references public.profiles (id) on delete cascade,
  interval_days  smallint not null default 30 check (interval_days between 7 and 120),
  created_by     uuid references public.profiles (id),
  created_at     timestamptz not null default now(),
  unique (beach_id, user_id)
);
create index beach_adoptions_user_idx on public.beach_adoptions (user_id);
comment on table public.beach_adoptions is
  'Which volunteers have adopted which survey beach, and how often it should be walked (days).';

alter table public.beach_adoptions enable row level security;

create policy beach_adoptions_select_own_or_staff on public.beach_adoptions
  for select to authenticated
  using ((user_id = (select auth.uid()) and (select private.is_active_user()))
         or (select private.is_staff()));
create policy beach_adoptions_insert_staff on public.beach_adoptions
  for insert to authenticated
  with check ((select private.is_staff()) and created_by = (select auth.uid()));
create policy beach_adoptions_update_staff on public.beach_adoptions
  for update to authenticated
  using ((select private.is_staff())) with check ((select private.is_staff()));
create policy beach_adoptions_delete_staff on public.beach_adoptions
  for delete to authenticated using ((select private.is_staff()));

revoke all on public.beach_adoptions from anon, authenticated;
grant select, insert, delete on public.beach_adoptions to authenticated;
grant update (interval_days) on public.beach_adoptions to authenticated;

create trigger beach_adoptions_audit after insert or update or delete on public.beach_adoptions
  for each row execute function private.audit_row_change();

-- Regular vs incidental, decided when the survey arrives: regular if the
-- reporter had adopted that beach at that moment.
alter table public.surveys
  add column survey_kind text not null default 'incidental'
    check (survey_kind in ('regular', 'incidental'));
comment on column public.surveys.survey_kind is
  'regular = the reporter had adopted this beach when the survey arrived; incidental = any other beach.';
create index surveys_kind_beach_idx on public.surveys (survey_kind, beach_id, survey_date desc);

create or replace function private.surveys_set_kind()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.survey_kind := case
    when exists (select 1 from public.beach_adoptions a
                 where a.beach_id = new.beach_id and a.user_id = new.reporter_id)
    then 'regular' else 'incidental' end;
  return new;
end;
$$;
revoke all on function private.surveys_set_kind() from public, anon, authenticated;

create trigger surveys_set_kind before insert on public.surveys
  for each row execute function private.surveys_set_kind();

-- The phone's view of its adopted beaches. Coverage is per beach, so "last
-- surveyed" counts a regular survey by ANY adopter (volunteers can't read
-- each other's surveys, so this returns only the date).
create or replace function public.my_beach_status()
returns table (beach_id uuid, interval_days smallint, last_surveyed_on date, adopters int)
language sql
stable
security definer
set search_path = ''
as $$
  select a.beach_id,
         a.interval_days,
         (select max(s.survey_date) from public.surveys s
           where s.beach_id = a.beach_id and s.survey_kind = 'regular') as last_surveyed_on,
         (select count(*)::int from public.beach_adoptions o where o.beach_id = a.beach_id) as adopters
  from public.beach_adoptions a
  where a.user_id = auth.uid() and private.is_active_user();
$$;
revoke all on function public.my_beach_status() from public, anon;
grant execute on function public.my_beach_status() to authenticated;
