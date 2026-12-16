-- Let a volunteer save a bird with fewer than the usual photos when they
-- can't take both views (too decomposed, can't turn it over, unsafe to handle).
-- They must give a short reason; the bird then needs at least 1 photo instead of
-- a back plus a belly view, and staff can find these via photo_exception.

alter table public.birds
  add column photo_exception text
    check (photo_exception is null or char_length(btrim(photo_exception)) between 1 and 300);
comment on column public.birds.photo_exception is
  'Why the usual back and belly photos could not be taken. Set = fewer photos accepted; check in review.';
create index birds_photo_exception_idx on public.birds (created_at desc) where photo_exception is not null;

-- Payload: each bird may carry "photo_exception": text|null. Otherwise as in migration 5.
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
  v_exception boolean;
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
      species_id, species_confident, original_species_id, photo_only, photo_exception, data)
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
      nullif(btrim(v_bird ->> 'photo_exception'), ''),
      coalesce(v_bird -> 'data', '{}'::jsonb));

    -- Photos: 2 to 8 per bird, including a back (dorsal) and a belly (ventral) view,
    -- unless the volunteer gave a reason they couldn't (then 1 to 8, flagged for review).
    v_photos := coalesce(v_bird -> 'photos', '[]'::jsonb);
    v_exception := nullif(btrim(v_bird ->> 'photo_exception'), '') is not null;
    if jsonb_typeof(v_photos) <> 'array'
       or jsonb_array_length(v_photos) not between (case when v_exception then 1 else 2 end) and 8 then
      raise exception 'bird % needs 2 to 8 photos', v_bird ->> 'bird_number' using errcode = '23514';
    end if;
    if not v_exception and not (v_photos @> '[{"view":"dorsal"}]' and v_photos @> '[{"view":"ventral"}]') then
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
