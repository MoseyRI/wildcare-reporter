-- Wildcare Reporter, Phase 1: versioned form definitions.
--
-- The survey and bird forms are data, not code, so Wildcare can follow the
-- East Coast COASST datasheet as it settles without an app-store release.
--   * A protocol version is drafted, then published. Once published, its
--     fields can never change; a change means a new version.
--   * Every survey and bird record stores the protocol version it used, and
--     the server validates it against that version.
--   * Options are retired (hidden in the app, still valid), never deleted.

create type public.protocol_status as enum ('draft', 'published', 'retired');
create type public.form_kind as enum ('survey', 'bird');
create type public.field_type as enum
  ('choice', 'multi_choice', 'number', 'integer', 'text', 'boolean');

create table public.protocol_versions (
  id              text primary key check (id ~ '^[a-z0-9][a-z0-9\-]{2,63}$'),
  name            text not null check (char_length(btrim(name)) between 1 and 120),
  description     text check (description is null or char_length(description) <= 2000),
  status          public.protocol_status not null default 'draft',
  based_on        text references public.protocol_versions (id),
  -- Column layout for the partner export of records made under this version
  -- (filled in Phase 3).
  export_mapping  jsonb not null default '{}'::jsonb check (jsonb_typeof(export_mapping) = 'object'),
  created_by      uuid references public.profiles (id),
  created_at      timestamptz not null default now(),
  published_by    uuid references public.profiles (id),
  published_at    timestamptz,
  retired_at      timestamptz
);

create table public.form_fields (
  id                   uuid primary key default gen_random_uuid(),
  protocol_version_id  text not null references public.protocol_versions (id) on delete cascade,
  form                 public.form_kind not null,
  key                  text not null check (key ~ '^[a-z][a-z0-9_]{0,62}$'),
  label                text not null check (char_length(btrim(label)) between 1 and 200),
  field_type           public.field_type not null,
  -- [{ "value": "sun", "label": "Sun", "retired": false }, ...]
  options              jsonb check (options is null or jsonb_typeof(options) = 'array'),
  units                text check (units is null or char_length(units) <= 20),
  help_text            text check (help_text is null or char_length(help_text) <= 1000),
  required             boolean not null default false,
  -- Optional condition: { "key": "oiled", "in": [true] } or { "key": "oil_frequency", "not_in": ["none"] }.
  -- When the condition is not met the field is not required.
  depends_on           jsonb check (depends_on is null or (
                         jsonb_typeof(depends_on) = 'object'
                         and depends_on ? 'key'
                         and (depends_on ? 'in' or depends_on ? 'not_in'))),
  min_value            numeric,
  max_value            numeric,
  max_length           integer check (max_length is null or max_length between 1 and 5000),
  section              text check (section is null or char_length(section) <= 80),
  sort_order           integer not null default 0,
  unique (protocol_version_id, form, key),
  check (min_value is null or max_value is null or min_value <= max_value),
  check (
    (field_type in ('choice', 'multi_choice') and options is not null and jsonb_array_length(options) > 0)
    or (field_type not in ('choice', 'multi_choice') and options is null)
  )
);
create index form_fields_version_idx on public.form_fields (protocol_version_id, form, sort_order);

-- Option entries must each have a unique, well-formed value and a label.
create or replace function private.check_field_options()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_opt jsonb;
  v_values text[] := '{}';
begin
  if new.options is null then
    return new;
  end if;
  for v_opt in select * from jsonb_array_elements(new.options) loop
    if jsonb_typeof(v_opt) <> 'object'
       or jsonb_typeof(v_opt -> 'value') <> 'string'
       or (v_opt ->> 'value') !~ '^[a-z0-9][a-z0-9_]{0,62}$'
       or jsonb_typeof(v_opt -> 'label') <> 'string'
       or char_length(v_opt ->> 'label') not between 1 and 200
       or (v_opt ? 'retired' and jsonb_typeof(v_opt -> 'retired') <> 'boolean') then
      raise exception 'invalid option % on field %', v_opt, new.key using errcode = '22023';
    end if;
    if (v_opt ->> 'value') = any (v_values) then
      raise exception 'duplicate option value % on field %', v_opt ->> 'value', new.key using errcode = '22023';
    end if;
    v_values := v_values || (v_opt ->> 'value');
  end loop;
  return new;
end;
$$;

create trigger form_fields_check_options before insert or update on public.form_fields
  for each row execute function private.check_field_options();

-- Fields can only be added, changed or removed while their version is a draft.
create or replace function private.guard_form_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.protocol_status;
  v_version text := coalesce(new.protocol_version_id, old.protocol_version_id);
begin
  select status into v_status from public.protocol_versions where id = v_version;
  -- Parent draft already removed: this is its ON DELETE CASCADE.
  if v_status is null and tg_op = 'DELETE' then
    return old;
  end if;
  if v_status is distinct from 'draft' then
    raise exception 'protocol version % is % and cannot be edited; create a new version', v_version, v_status
      using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.protocol_version_id <> old.protocol_version_id then
    raise exception 'fields cannot move between protocol versions' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger form_fields_guard before insert or update or delete on public.form_fields
  for each row execute function private.guard_form_fields();

-- Published versions are immutable except for retiring them.
create or replace function private.guard_protocol_versions()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'only draft protocol versions can be deleted' using errcode = '42501';
    end if;
    return old;
  end if;
  if old.status = 'draft' then
    if new.status = 'retired' then
      raise exception 'a draft cannot be retired; delete it instead' using errcode = '42501';
    end if;
    return new;
  end if;
  -- old.status is published or retired
  if new.id <> old.id or new.name <> old.name
     or new.description is distinct from old.description
     or new.based_on is distinct from old.based_on
     or new.export_mapping <> old.export_mapping
     or new.created_by is distinct from old.created_by
     or new.created_at <> old.created_at
     or new.published_by is distinct from old.published_by
     or new.published_at is distinct from old.published_at then
    raise exception 'published protocol versions are read-only' using errcode = '42501';
  end if;
  if old.status = 'retired' and new.status <> 'retired' then
    raise exception 'retired protocol versions cannot be reopened' using errcode = '42501';
  end if;
  if new.status = 'draft' then
    raise exception 'published protocol versions cannot return to draft' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger protocol_versions_guard before update or delete on public.protocol_versions
  for each row execute function private.guard_protocol_versions();

create trigger protocol_versions_audit after insert or update or delete on public.protocol_versions
  for each row execute function private.audit_row_change();
create trigger form_fields_audit after insert or update or delete on public.form_fields
  for each row execute function private.audit_row_change();

-- Current version used for new records.
alter table public.app_settings
  add column current_protocol_version_id text references public.protocol_versions (id);

-- ---------------------------------------------------------------------------
-- RLS: everyone active reads published/retired versions; admins also read
-- and edit drafts. Publishing goes through admin_publish_protocol().
-- ---------------------------------------------------------------------------
alter table public.protocol_versions enable row level security;
alter table public.form_fields enable row level security;

create policy protocol_versions_select on public.protocol_versions
  for select to authenticated
  using (
    (status <> 'draft' and (select private.is_active_user()))
    or (select private.is_admin())
  );
create policy protocol_versions_insert_admin on public.protocol_versions
  for insert to authenticated
  with check ((select private.is_admin()) and status = 'draft');
create policy protocol_versions_update_admin on public.protocol_versions
  for update to authenticated
  using ((select private.is_admin()) and status = 'draft')
  with check ((select private.is_admin()) and status = 'draft');
create policy protocol_versions_delete_admin on public.protocol_versions
  for delete to authenticated
  using ((select private.is_admin()) and status = 'draft');

create policy form_fields_select on public.form_fields
  for select to authenticated
  using (
    exists (select 1 from public.protocol_versions v
            where v.id = protocol_version_id
              and ((v.status <> 'draft' and (select private.is_active_user()))
                   or (select private.is_admin())))
  );
create policy form_fields_write_admin on public.form_fields
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

revoke all on public.protocol_versions, public.form_fields from anon, authenticated;
grant select, delete on public.protocol_versions to authenticated;
grant insert (id, name, description, based_on, export_mapping) on public.protocol_versions to authenticated;
grant update (name, description, export_mapping) on public.protocol_versions to authenticated;
grant select, insert, update, delete on public.form_fields to authenticated;

-- Stamp who created a draft.
create or replace function private.stamp_protocol_creator()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_by := auth.uid();
  new.status := 'draft';
  new.published_by := null;
  new.published_at := null;
  new.retired_at := null;
  return new;
end;
$$;
create trigger protocol_versions_stamp before insert on public.protocol_versions
  for each row when (current_user = 'authenticated')
  execute function private.stamp_protocol_creator();

-- ---------------------------------------------------------------------------
-- Validation: check a record's data object against its protocol version.
-- p_relaxed skips "required" (used for outbreak photo-only bird records).
-- ---------------------------------------------------------------------------
create or replace function private.validate_form_data(
  p_version text, p_form public.form_kind, p_data jsonb, p_relaxed boolean default false)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_status public.protocol_status;
  v_key text;
  v_val jsonb;
  f public.form_fields%rowtype;
  v_dep_val jsonb;
  v_dep_met boolean;
  v_allowed text[];
  v_item jsonb;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'form data must be a JSON object' using errcode = '22023';
  end if;
  select status into v_status from public.protocol_versions where id = p_version;
  if v_status is null then
    raise exception 'unknown protocol version %', p_version using errcode = '22023';
  end if;
  if v_status = 'draft' then
    raise exception 'protocol version % is not published', p_version using errcode = '22023';
  end if;

  -- 1. No unknown keys.
  for v_key in select jsonb_object_keys(p_data) loop
    if not exists (select 1 from public.form_fields
                   where protocol_version_id = p_version and form = p_form and key = v_key) then
      raise exception 'unknown % field "%" for protocol %', p_form, v_key, p_version using errcode = '22023';
    end if;
  end loop;

  -- 2. Each defined field: requiredness and type.
  for f in select * from public.form_fields
           where protocol_version_id = p_version and form = p_form loop
    v_val := p_data -> f.key;

    if v_val is null or jsonb_typeof(v_val) = 'null' then
      if f.required and not p_relaxed then
        v_dep_met := true;
        if f.depends_on is not null then
          v_dep_val := p_data -> (f.depends_on ->> 'key');
          if f.depends_on ? 'in' then
            v_dep_met := v_dep_val is not null and (f.depends_on -> 'in') @> jsonb_build_array(v_dep_val);
          else
            v_dep_met := v_dep_val is not null and not ((f.depends_on -> 'not_in') @> jsonb_build_array(v_dep_val));
          end if;
        end if;
        if v_dep_met then
          raise exception 'required % field "%" is missing', p_form, f.key using errcode = '23502';
        end if;
      end if;
      continue;
    end if;

    case f.field_type
      when 'boolean' then
        if jsonb_typeof(v_val) <> 'boolean' then
          raise exception 'field "%" must be true or false', f.key using errcode = '22023';
        end if;
      when 'number', 'integer' then
        if jsonb_typeof(v_val) <> 'number' then
          raise exception 'field "%" must be a number', f.key using errcode = '22023';
        end if;
        if f.field_type = 'integer' and (v_val #>> '{}')::numeric <> trunc((v_val #>> '{}')::numeric) then
          raise exception 'field "%" must be a whole number', f.key using errcode = '22023';
        end if;
        if f.min_value is not null and (v_val #>> '{}')::numeric < f.min_value then
          raise exception 'field "%" is below the minimum %', f.key, f.min_value using errcode = '22023';
        end if;
        if f.max_value is not null and (v_val #>> '{}')::numeric > f.max_value then
          raise exception 'field "%" is above the maximum %', f.key, f.max_value using errcode = '22023';
        end if;
      when 'text' then
        if jsonb_typeof(v_val) <> 'string' then
          raise exception 'field "%" must be text', f.key using errcode = '22023';
        end if;
        if char_length(v_val #>> '{}') > coalesce(f.max_length, 1000) then
          raise exception 'field "%" is longer than % characters', f.key, coalesce(f.max_length, 1000)
            using errcode = '22001';
        end if;
      when 'choice', 'multi_choice' then
        -- Retired options stay valid for records made under this version.
        select array_agg(o ->> 'value') into v_allowed from jsonb_array_elements(f.options) o;
        if f.field_type = 'choice' then
          if jsonb_typeof(v_val) <> 'string' or not ((v_val #>> '{}') = any (v_allowed)) then
            raise exception 'field "%" has an invalid option', f.key using errcode = '22023';
          end if;
        else
          if jsonb_typeof(v_val) <> 'array' or jsonb_array_length(v_val) = 0 then
            raise exception 'field "%" must be a non-empty list of options', f.key using errcode = '22023';
          end if;
          for v_item in select * from jsonb_array_elements(v_val) loop
            if jsonb_typeof(v_item) <> 'string' or not ((v_item #>> '{}') = any (v_allowed)) then
              raise exception 'field "%" has an invalid option', f.key using errcode = '22023';
            end if;
          end loop;
          if (select count(distinct x) from jsonb_array_elements_text(v_val) x) <> jsonb_array_length(v_val) then
            raise exception 'field "%" lists an option twice', f.key using errcode = '22023';
          end if;
        end if;
    end case;
  end loop;
end;
$$;
revoke all on function private.validate_form_data(text, public.form_kind, jsonb, boolean) from public;
grant execute on function private.validate_form_data(text, public.form_kind, jsonb, boolean) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Admin workflow: clone a version into a draft, edit, then publish.
-- ---------------------------------------------------------------------------
create or replace function public.admin_clone_protocol(p_source text, p_new_id text, p_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'only admins with two-factor sign-in can edit forms' using errcode = '42501';
  end if;
  insert into public.protocol_versions (id, name, based_on, export_mapping, created_by, status)
    select p_new_id, p_name, v.id, v.export_mapping, auth.uid(), 'draft'
    from public.protocol_versions v where v.id = p_source;
  if not found then
    raise exception 'source protocol % not found', p_source using errcode = 'P0002';
  end if;
  insert into public.form_fields (protocol_version_id, form, key, label, field_type, options, units,
                                  help_text, required, depends_on, min_value, max_value, max_length,
                                  section, sort_order)
    select p_new_id, form, key, label, field_type, options, units, help_text, required, depends_on,
           min_value, max_value, max_length, section, sort_order
    from public.form_fields where protocol_version_id = p_source;
  return p_new_id;
end;
$$;

create or replace function public.admin_publish_protocol(p_id text, p_make_current boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.form_fields%rowtype;
begin
  if not private.is_admin() then
    raise exception 'only admins with two-factor sign-in can publish forms' using errcode = '42501';
  end if;
  -- Every depends_on must point at a field in the same form.
  for f in select * from public.form_fields where protocol_version_id = p_id and depends_on is not null loop
    if not exists (select 1 from public.form_fields g
                   where g.protocol_version_id = p_id and g.form = f.form and g.key = f.depends_on ->> 'key') then
      raise exception 'field "%" depends on unknown field "%"', f.key, f.depends_on ->> 'key'
        using errcode = '22023';
    end if;
  end loop;
  update public.protocol_versions
    set status = 'published', published_by = auth.uid(), published_at = now()
    where id = p_id and status = 'draft';
  if not found then
    raise exception 'draft protocol % not found', p_id using errcode = 'P0002';
  end if;
  if p_make_current then
    update public.app_settings set current_protocol_version_id = p_id, updated_by = auth.uid();
  end if;
end;
$$;

create or replace function public.admin_retire_protocol(p_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'only admins with two-factor sign-in can retire forms' using errcode = '42501';
  end if;
  if exists (select 1 from public.app_settings where current_protocol_version_id = p_id) then
    raise exception 'publish a replacement before retiring the current protocol' using errcode = '23514';
  end if;
  update public.protocol_versions set status = 'retired', retired_at = now()
    where id = p_id and status = 'published';
  if not found then
    raise exception 'published protocol % not found', p_id using errcode = 'P0002';
  end if;
end;
$$;

-- The app downloads this at sign-in and caches it for offline use.
create or replace function public.get_form_definition(p_version text default null)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_id text := coalesce(p_version, (select current_protocol_version_id from public.app_settings));
  v_result jsonb;
begin
  select jsonb_build_object(
    'protocol_version_id', v.id,
    'name', v.name,
    'status', v.status,
    'published_at', v.published_at,
    'survey', coalesce((select jsonb_agg(to_jsonb(f) - 'id' - 'protocol_version_id' - 'form'
                                         order by f.sort_order, f.key)
                        from public.form_fields f where f.protocol_version_id = v.id and f.form = 'survey'), '[]'),
    'bird', coalesce((select jsonb_agg(to_jsonb(f) - 'id' - 'protocol_version_id' - 'form'
                                       order by f.sort_order, f.key)
                      from public.form_fields f where f.protocol_version_id = v.id and f.form = 'bird'), '[]')
  ) into v_result
  from public.protocol_versions v where v.id = v_id;
  return v_result;  -- null if not found or not visible to the caller (RLS)
end;
$$;

revoke all on function public.admin_clone_protocol(text, text, text) from public, anon;
revoke all on function public.admin_publish_protocol(text, boolean) from public, anon;
revoke all on function public.admin_retire_protocol(text) from public, anon;
revoke all on function public.get_form_definition(text) from public, anon;
grant execute on function public.admin_clone_protocol(text, text, text) to authenticated;
grant execute on function public.admin_publish_protocol(text, boolean) to authenticated;
grant execute on function public.admin_retire_protocol(text) to authenticated;
grant execute on function public.get_form_definition(text) to authenticated;
