-- Wildcare Reporter, Phase 1: surveys, birds and photo records.
--
-- A survey is one walk of one beach, recorded even when no birds are found.
-- Each bird is its own record inside the survey. IDs are generated on the
-- phone so a retried upload can never create a second copy.
--
-- Volunteers never write these tables directly. The phone calls
-- public.submit_survey(), which inserts the survey, its birds and photo
-- records in one transaction after checking ownership, form data and
-- photos. After upload, only staff can change a record (spec: "After
-- upload, edits go through staff").

create type public.review_status as enum ('new', 'reviewed', 'needs_follow_up', 'rejected');
create type public.photo_view as enum ('dorsal', 'ventral', 'closeup');

create table public.surveys (
  id                   uuid primary key,
  reporter_id          uuid not null references public.profiles (id),
  beach_id             uuid not null references public.beaches (id),
  protocol_version_id  text not null references public.protocol_versions (id),
  survey_date          date not null check (survey_date >= date '2000-01-01'),
  started_at           timestamptz not null,
  ended_at             timestamptz,
  participant_names    text[] not null default '{}' check (cardinality(participant_names) <= 10),
  reported_bird_count  smallint not null check (reported_bird_count between 0 and 200),
  data                 jsonb not null default '{}'::jsonb,
  app_version          text check (app_version is null or char_length(app_version) <= 40),
  client_created_at    timestamptz,
  submitted_at         timestamptz,
  synced_at            timestamptz not null default now(),
  review_status        public.review_status not null default 'new',
  reviewed_by          uuid references public.profiles (id),
  reviewed_at          timestamptz,
  staff_notes          text check (staff_notes is null or char_length(staff_notes) <= 4000),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (ended_at is null or (ended_at >= started_at and ended_at - started_at <= interval '24 hours'))
);
create index surveys_reporter_idx on public.surveys (reporter_id, survey_date desc);
create index surveys_beach_date_idx on public.surveys (beach_id, survey_date desc);
create index surveys_review_idx on public.surveys (review_status, synced_at desc);

create table public.birds (
  id                   uuid primary key,
  survey_id            uuid not null references public.surveys (id) on delete cascade,
  reporter_id          uuid not null references public.profiles (id),
  protocol_version_id  text not null references public.protocol_versions (id),
  bird_number          smallint not null check (bird_number between 1 and 200),
  refound              boolean not null default false,
  tag_number           text check (tag_number is null or tag_number ~ '^[A-Za-z0-9\-]{1,20}$'),
  tag_body_part        text check (tag_body_part is null or char_length(tag_body_part) <= 40),
  -- Original GPS fix, and the point after any pin adjustment.
  gps_lat              double precision not null check (gps_lat between -90 and 90),
  gps_lng              double precision not null check (gps_lng between -180 and 180),
  gps_accuracy_m       real check (gps_accuracy_m is null or gps_accuracy_m between 0 and 100000),
  gps_captured_at      timestamptz,
  lat                  double precision not null check (lat between -90 and 90),
  lng                  double precision not null check (lng between -180 and 180),
  species_id           uuid not null references public.species (id),
  species_confident    boolean not null default false,
  original_species_id  uuid not null references public.species (id),
  species_corrected_by uuid references public.profiles (id),
  species_corrected_at timestamptz,
  photo_only           boolean not null default false,
  data                 jsonb not null default '{}'::jsonb,
  review_status        public.review_status not null default 'new',
  reviewed_by          uuid references public.profiles (id),
  reviewed_at          timestamptz,
  staff_notes          text check (staff_notes is null or char_length(staff_notes) <= 4000),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (survey_id, bird_number),
  check (not refound or tag_number is not null)
);
create index birds_survey_idx on public.birds (survey_id);
create index birds_reporter_idx on public.birds (reporter_id);
create index birds_species_idx on public.birds (species_id);
create index birds_tag_idx on public.birds (tag_number) where tag_number is not null;
create index birds_review_idx on public.birds (review_status, created_at desc);
comment on column public.birds.photo_only is
  'Outbreak mode: photo-only record with no tagging or measuring; required form fields are relaxed.';

create table public.bird_photos (
  id            uuid primary key,
  bird_id       uuid not null references public.birds (id) on delete cascade,
  uploaded_by   uuid not null references public.profiles (id),
  view          public.photo_view not null,
  storage_path  text not null unique check (
                  storage_path ~ '^[0-9a-f\-]{36}/[0-9a-f\-]{36}/[0-9a-f\-]{36}\.(jpg|jpeg|png|heic)$'),
  created_at    timestamptz not null default now(),
  check (split_part(storage_path, '/', 1) = uploaded_by::text),
  check (split_part(storage_path, '/', 2) = bird_id::text),
  check (split_part(split_part(storage_path, '/', 3), '.', 1) = id::text)
);
create index bird_photos_bird_idx on public.bird_photos (bird_id);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create trigger surveys_touch before update on public.surveys
  for each row execute function private.touch_updated_at();
create trigger birds_touch before update on public.birds
  for each row execute function private.touch_updated_at();

create or replace function private.surveys_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.id <> old.id or new.reporter_id <> old.reporter_id
       or new.protocol_version_id <> old.protocol_version_id
       or new.created_at <> old.created_at or new.synced_at <> old.synced_at
       or new.client_created_at is distinct from old.client_created_at
       or new.submitted_at is distinct from old.submitted_at
       or new.app_version is distinct from old.app_version then
      raise exception 'survey identity fields cannot be changed' using errcode = '42501';
    end if;
    if new.review_status <> old.review_status then
      new.reviewed_by := auth.uid();
      new.reviewed_at := now();
    end if;
  end if;

  if tg_op = 'INSERT' or new.data <> old.data then
    perform private.validate_form_data(new.protocol_version_id, 'survey', new.data, false);
  end if;
  if new.survey_date > (now() at time zone 'America/New_York')::date then
    raise exception 'survey date cannot be in the future' using errcode = '22023';
  end if;
  if new.started_at > now() + interval '10 minutes' then
    raise exception 'survey start cannot be in the future' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(new.participant_names) n
             where n is null or char_length(btrim(n)) not between 1 and 100) then
    raise exception 'participant names must be 1 to 100 characters' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger surveys_validate before insert or update on public.surveys
  for each row execute function private.surveys_before_write();

create or replace function private.birds_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_survey public.surveys%rowtype;
begin
  if tg_op = 'INSERT' then
    select * into v_survey from public.surveys where id = new.survey_id;
    if new.reporter_id <> v_survey.reporter_id
       or new.protocol_version_id <> v_survey.protocol_version_id then
      raise exception 'bird must match its survey''s reporter and protocol' using errcode = '42501';
    end if;
    new.original_species_id := new.species_id;
    new.species_corrected_by := null;
    new.species_corrected_at := null;
  else
    if new.id <> old.id or new.survey_id <> old.survey_id or new.reporter_id <> old.reporter_id
       or new.protocol_version_id <> old.protocol_version_id
       or new.original_species_id <> old.original_species_id
       or new.gps_lat <> old.gps_lat or new.gps_lng <> old.gps_lng
       or new.gps_accuracy_m is distinct from old.gps_accuracy_m
       or new.gps_captured_at is distinct from old.gps_captured_at
       or new.created_at <> old.created_at then
      raise exception 'bird identity fields cannot be changed' using errcode = '42501';
    end if;
    if new.species_id <> old.species_id then
      new.species_corrected_by := auth.uid();
      new.species_corrected_at := now();
    end if;
    if new.review_status <> old.review_status then
      new.reviewed_by := auth.uid();
      new.reviewed_at := now();
    end if;
  end if;

  if tg_op = 'INSERT' or new.data <> old.data or new.photo_only <> old.photo_only then
    perform private.validate_form_data(new.protocol_version_id, 'bird', new.data, new.photo_only);
  end if;
  return new;
end;
$$;

create trigger birds_validate before insert or update on public.birds
  for each row execute function private.birds_before_write();

-- Audit edits and deletions (inserts are recorded by the rows themselves).
create trigger surveys_audit after update or delete on public.surveys
  for each row execute function private.audit_row_change();
create trigger birds_audit after update or delete on public.birds
  for each row execute function private.audit_row_change();
create trigger bird_photos_audit after update or delete on public.bird_photos
  for each row execute function private.audit_row_change();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.surveys enable row level security;
alter table public.birds enable row level security;
alter table public.bird_photos enable row level security;

create policy surveys_select_own_or_staff on public.surveys
  for select to authenticated
  using ((reporter_id = (select auth.uid()) and (select private.is_active_user()))
         or (select private.is_staff()));
create policy surveys_update_staff on public.surveys
  for update to authenticated
  using ((select private.is_staff())) with check ((select private.is_staff()));
create policy surveys_delete_admin on public.surveys
  for delete to authenticated using ((select private.is_admin()));

create policy birds_select_own_or_staff on public.birds
  for select to authenticated
  using ((reporter_id = (select auth.uid()) and (select private.is_active_user()))
         or (select private.is_staff()));
create policy birds_update_staff on public.birds
  for update to authenticated
  using ((select private.is_staff())) with check ((select private.is_staff()));
create policy birds_delete_admin on public.birds
  for delete to authenticated using ((select private.is_admin()));

create policy bird_photos_select_own_or_staff on public.bird_photos
  for select to authenticated
  using ((uploaded_by = (select auth.uid()) and (select private.is_active_user()))
         or (select private.is_staff()));
create policy bird_photos_delete_admin on public.bird_photos
  for delete to authenticated using ((select private.is_admin()));

-- No insert grant: inserts go through submit_survey(). Staff may update only
-- review and correction columns.
revoke all on public.surveys, public.birds, public.bird_photos from anon, authenticated;
grant select, delete on public.surveys, public.birds, public.bird_photos to authenticated;
grant update (beach_id, survey_date, started_at, ended_at, participant_names, reported_bird_count,
              data, review_status, staff_notes)
  on public.surveys to authenticated;
grant update (bird_number, refound, tag_number, tag_body_part, lat, lng, species_id,
              species_confident, photo_only, data, review_status, staff_notes)
  on public.birds to authenticated;

-- ---------------------------------------------------------------------------
-- submit_survey: the one write path for volunteers.
--
-- Payload (JSON):
-- { "id": uuid, "beach_id": uuid, "protocol_version_id": text,
--   "survey_date": "YYYY-MM-DD", "started_at": ts, "ended_at": ts|null,
--   "participant_names": [text], "bird_count": int, "data": {..},
--   "app_version": text, "client_created_at": ts, "submitted_at": ts,
--   "birds": [ { "id": uuid, "bird_number": int, "refound": bool,
--                "tag_number": text|null, "tag_body_part": text|null,
--                "gps_lat": n, "gps_lng": n, "gps_accuracy_m": n, "gps_captured_at": ts,
--                "lat": n, "lng": n, "species_id": uuid, "species_confident": bool,
--                "photo_only": bool, "data": {..},
--                "photos": [ { "id": uuid, "view": "dorsal"|"ventral"|"closeup",
--                              "storage_path": "<uid>/<bird id>/<photo id>.jpg" } ] } ] }
--
-- Returns { "status": "created" | "duplicate", "survey_id": uuid }.
-- Photos must already be uploaded to the private bird-photos bucket.
-- ---------------------------------------------------------------------------
create or replace function public.submit_survey(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_survey_id uuid;
  v_existing_reporter uuid;
  v_bird jsonb;
  v_photo jsonb;
  v_birds jsonb;
  v_photos jsonb;
  v_bird_count int;
  v_path text;
begin
  if v_uid is null or not private.is_active_user() then
    raise exception 'not signed in or account inactive' using errcode = '42501';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'payload must be a JSON object' using errcode = '22023';
  end if;
  if octet_length(p_payload::text) > 512 * 1024 then
    raise exception 'payload too large' using errcode = '54000';
  end if;

  v_survey_id := (p_payload ->> 'id')::uuid;
  if v_survey_id is null then
    raise exception 'survey id is required' using errcode = '23502';
  end if;

  -- Idempotent retry: the same volunteer re-sending the same survey.
  select reporter_id into v_existing_reporter from public.surveys where id = v_survey_id;
  if found then
    if v_existing_reporter = v_uid then
      return jsonb_build_object('status', 'duplicate', 'survey_id', v_survey_id);
    end if;
    raise exception 'survey id already in use' using errcode = '23505';
  end if;

  v_birds := coalesce(p_payload -> 'birds', '[]'::jsonb);
  if jsonb_typeof(v_birds) <> 'array' then
    raise exception 'birds must be a list' using errcode = '22023';
  end if;
  v_bird_count := jsonb_array_length(v_birds);
  if (p_payload ->> 'bird_count')::int is distinct from v_bird_count then
    raise exception 'bird_count (%) does not match the number of bird records (%)',
      p_payload ->> 'bird_count', v_bird_count using errcode = '22023';
  end if;
  if not exists (select 1 from public.beaches where id = (p_payload ->> 'beach_id')::uuid and is_active) then
    raise exception 'unknown or inactive beach' using errcode = '22023';
  end if;

  insert into public.surveys (
    id, reporter_id, beach_id, protocol_version_id, survey_date, started_at, ended_at,
    participant_names, reported_bird_count, data, app_version, client_created_at, submitted_at)
  values (
    v_survey_id, v_uid,
    (p_payload ->> 'beach_id')::uuid,
    p_payload ->> 'protocol_version_id',
    (p_payload ->> 'survey_date')::date,
    (p_payload ->> 'started_at')::timestamptz,
    (p_payload ->> 'ended_at')::timestamptz,
    coalesce(array(select jsonb_array_elements_text(p_payload -> 'participant_names')), '{}'),
    v_bird_count,
    coalesce(p_payload -> 'data', '{}'::jsonb),
    p_payload ->> 'app_version',
    (p_payload ->> 'client_created_at')::timestamptz,
    (p_payload ->> 'submitted_at')::timestamptz);

  for v_bird in select * from jsonb_array_elements(v_birds) loop
    if not exists (select 1 from public.species where id = (v_bird ->> 'species_id')::uuid and is_active) then
      raise exception 'unknown or inactive species on bird %', v_bird ->> 'bird_number' using errcode = '22023';
    end if;

    insert into public.birds (
      id, survey_id, reporter_id, protocol_version_id, bird_number, refound, tag_number, tag_body_part,
      gps_lat, gps_lng, gps_accuracy_m, gps_captured_at, lat, lng,
      species_id, species_confident, original_species_id, photo_only, data)
    values (
      (v_bird ->> 'id')::uuid, v_survey_id, v_uid, p_payload ->> 'protocol_version_id',
      (v_bird ->> 'bird_number')::smallint,
      coalesce((v_bird ->> 'refound')::boolean, false),
      v_bird ->> 'tag_number', v_bird ->> 'tag_body_part',
      (v_bird ->> 'gps_lat')::double precision, (v_bird ->> 'gps_lng')::double precision,
      (v_bird ->> 'gps_accuracy_m')::real, (v_bird ->> 'gps_captured_at')::timestamptz,
      coalesce((v_bird ->> 'lat')::double precision, (v_bird ->> 'gps_lat')::double precision),
      coalesce((v_bird ->> 'lng')::double precision, (v_bird ->> 'gps_lng')::double precision),
      (v_bird ->> 'species_id')::uuid,
      coalesce((v_bird ->> 'species_confident')::boolean, false),
      (v_bird ->> 'species_id')::uuid,
      coalesce((v_bird ->> 'photo_only')::boolean, false),
      coalesce(v_bird -> 'data', '{}'::jsonb));

    -- Photos: 2 to 8 per bird, including a back (dorsal) and a belly (ventral) view.
    v_photos := coalesce(v_bird -> 'photos', '[]'::jsonb);
    if jsonb_typeof(v_photos) <> 'array' or jsonb_array_length(v_photos) not between 2 and 8 then
      raise exception 'bird % needs 2 to 8 photos', v_bird ->> 'bird_number' using errcode = '23514';
    end if;
    if not (v_photos @> '[{"view":"dorsal"}]' and v_photos @> '[{"view":"ventral"}]') then
      raise exception 'bird % needs a back (dorsal) and a belly (ventral) photo', v_bird ->> 'bird_number'
        using errcode = '23514';
    end if;

    for v_photo in select * from jsonb_array_elements(v_photos) loop
      v_path := v_photo ->> 'storage_path';
      -- The object must already be in the caller's own folder of the private bucket.
      if v_path is null
         or split_part(v_path, '/', 1) <> v_uid::text
         or not exists (select 1 from storage.objects o
                        where o.bucket_id = 'bird-photos' and o.name = v_path) then
        raise exception 'photo % for bird % has not been uploaded', v_photo ->> 'id', v_bird ->> 'bird_number'
          using errcode = '23503';
      end if;
      insert into public.bird_photos (id, bird_id, uploaded_by, view, storage_path)
      values ((v_photo ->> 'id')::uuid, (v_bird ->> 'id')::uuid, v_uid,
              (v_photo ->> 'view')::public.photo_view, v_path);
    end loop;
  end loop;

  return jsonb_build_object('status', 'created', 'survey_id', v_survey_id);
end;
$$;

revoke all on function public.submit_survey(jsonb) from public, anon;
grant execute on function public.submit_survey(jsonb) to authenticated;
