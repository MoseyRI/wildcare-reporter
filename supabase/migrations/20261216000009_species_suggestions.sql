-- Photo species suggestions (spec: Phase 2, "Species suggestions from photos").
--
-- The suggest-species Edge Function asks Claude (vision) for up to 3 likely
-- species from a bird's photos. Nothing here changes a bird record: the
-- volunteer still picks and confirms the species, which is stored as usual in
-- birds.original_species_id (the volunteer's own pick) with birds.reporter_id
-- (who confirmed it). Each request is kept so Wildcare can measure accuracy in
-- the pilot by comparing what was suggested with what was confirmed.
--
-- Flow:
--   1. begin_species_suggestion(bird_id) runs as the CALLER: checks the
--      account is active, applies the rate limit, and records a pending row.
--   2. The Edge Function calls Claude, then finish_species_suggestion(...)
--      (service_role only) stores the result or the failure.

create table public.species_suggestions (
  id            uuid primary key default gen_random_uuid(),
  requested_by  uuid not null references public.profiles (id),
  -- The bird's id is made on the phone before the survey is sent, so the bird
  -- row may not exist yet. Joined to birds.id for review and accuracy checks.
  bird_id       uuid not null,
  status        text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  image_count   smallint not null check (image_count between 1 and 3),
  model         text check (model is null or char_length(model) <= 100),
  -- [{ "species_id": uuid, "confidence": "high"|"medium"|"low", "reason": text }]
  suggestions   jsonb not null default '[]'::jsonb check (jsonb_typeof(suggestions) = 'array'),
  note          text check (note is null or char_length(note) <= 500),
  error_code    text check (error_code is null or char_length(error_code) <= 60),
  created_at    timestamptz not null default now(),
  completed_at  timestamptz
);
create index species_suggestions_bird_idx on public.species_suggestions (bird_id);
create index species_suggestions_user_time_idx on public.species_suggestions (requested_by, created_at desc);
comment on table public.species_suggestions is
  'AI species suggestions from photos. Advisory only: the volunteer confirms the species on the bird record.';

alter table public.species_suggestions enable row level security;

create policy species_suggestions_select_own_or_staff on public.species_suggestions
  for select to authenticated
  using ((requested_by = (select auth.uid()) and (select private.is_active_user()))
         or (select private.is_staff()));

-- Reads only. Writes go through the two functions below.
revoke all on public.species_suggestions from anon, authenticated;
grant select on public.species_suggestions to authenticated;

-- Per-user limits, so a stolen session or a stuck button can't run up the AI bill.
create or replace function public.begin_species_suggestion(p_bird_id uuid, p_image_count int)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null or not private.is_active_user() then
    raise exception 'not signed in or account inactive' using errcode = '42501';
  end if;
  if p_bird_id is null or p_image_count is null or p_image_count not between 1 and 3 then
    raise exception 'a bird id and 1 to 3 photos are required' using errcode = '22023';
  end if;
  -- A bird that is already on the server must be the caller's own.
  if exists (select 1 from public.birds b where b.id = p_bird_id and b.reporter_id <> v_uid) then
    raise exception 'not your bird' using errcode = '42501';
  end if;

  -- Serialise this user's requests so two at once can't both slip under the limit.
  perform pg_advisory_xact_lock(hashtextextended('species_suggestions:' || v_uid::text, 0));
  if (select count(*) from public.species_suggestions s
      where s.requested_by = v_uid and s.created_at > now() - interval '1 hour') >= 30
     or (select count(*) from public.species_suggestions s
         where s.requested_by = v_uid and s.created_at > now() - interval '1 day') >= 100 then
    raise exception 'too many suggestion requests; try again later' using errcode = '54000';
  end if;

  insert into public.species_suggestions (requested_by, bird_id, image_count)
  values (v_uid, p_bird_id, p_image_count)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.finish_species_suggestion(
  p_id uuid, p_status text, p_model text, p_suggestions jsonb, p_note text, p_error_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
begin
  if p_status not in ('done', 'failed') then
    raise exception 'status must be done or failed' using errcode = '22023';
  end if;
  if p_suggestions is null or jsonb_typeof(p_suggestions) <> 'array' or jsonb_array_length(p_suggestions) > 3 then
    raise exception 'suggestions must be a list of at most 3' using errcode = '22023';
  end if;
  for v_item in select * from jsonb_array_elements(p_suggestions) loop
    if jsonb_typeof(v_item) <> 'object'
       or not exists (select 1 from public.species sp where sp.id = (v_item ->> 'species_id')::uuid)
       or coalesce(v_item ->> 'confidence', '') not in ('high', 'medium', 'low')
       or char_length(coalesce(v_item ->> 'reason', '')) > 300 then
      raise exception 'invalid suggestion item' using errcode = '22023';
    end if;
  end loop;

  update public.species_suggestions
     set status = p_status, model = p_model, suggestions = p_suggestions,
         note = left(p_note, 500), error_code = left(p_error_code, 60), completed_at = now()
   where id = p_id and status = 'pending';
  if not found then
    raise exception 'suggestion % is not pending', p_id using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.begin_species_suggestion(uuid, int) from public, anon;
revoke all on function public.finish_species_suggestion(uuid, text, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.begin_species_suggestion(uuid, int) to authenticated;
grant execute on function public.finish_species_suggestion(uuid, text, text, jsonb, text, text) to service_role;

-- For the pilot accuracy check (staff): what was suggested first vs what the
-- volunteer confirmed. security_invoker keeps the tables' RLS in force.
create view public.species_suggestion_outcomes
with (security_invoker = true) as
select s.id as suggestion_id,
       s.bird_id,
       s.requested_by,
       s.created_at,
       s.model,
       (s.suggestions -> 0 ->> 'species_id')::uuid as top_species_id,
       s.suggestions -> 0 ->> 'confidence' as top_confidence,
       b.original_species_id as confirmed_species_id,
       b.species_id as current_species_id,
       (s.suggestions -> 0 ->> 'species_id')::uuid = b.original_species_id as top_matched,
       exists (select 1 from jsonb_array_elements(s.suggestions) x
               where (x ->> 'species_id')::uuid = b.original_species_id) as any_matched
from public.species_suggestions s
join public.birds b on b.id = s.bird_id and b.reporter_id = s.requested_by
where s.status = 'done';

revoke all on public.species_suggestion_outcomes from anon, authenticated;
grant select on public.species_suggestion_outcomes to authenticated;
