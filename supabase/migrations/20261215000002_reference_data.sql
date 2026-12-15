-- Wildcare Reporter, Phase 1: beaches and species (admin-managed lists).
-- Rows are deactivated rather than deleted, so old records stay valid.

create type public.beach_ownership as enum ('public', 'private');

create table public.beaches (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(btrim(name)) between 1 and 120),
  coasst_code     text unique check (coasst_code is null or coasst_code ~ '^[A-Za-z0-9_\-]{1,40}$'),
  seanet_code     text check (seanet_code is null or char_length(seanet_code) <= 40),
  town            text check (town is null or char_length(town) <= 80),
  ownership       public.beach_ownership not null default 'public',
  refuge          text check (refuge is null or char_length(refuge) <= 120),
  -- Segment ends and a centre point, WGS84 decimal degrees. Rough Rhode
  -- Island bounding box (with margin) to catch swapped or mistyped values.
  start_lat       double precision check (start_lat is null or start_lat between 40.9 and 42.1),
  start_lng       double precision check (start_lng is null or start_lng between -72.0 and -71.0),
  end_lat         double precision check (end_lat is null or end_lat between 40.9 and 42.1),
  end_lng         double precision check (end_lng is null or end_lng between -72.0 and -71.0),
  center_lat      double precision not null check (center_lat between 40.9 and 42.1),
  center_lng      double precision not null check (center_lng between -72.0 and -71.0),
  length_m        integer check (length_m is null or length_m between 1 and 100000),
  notes           text check (notes is null or char_length(notes) <= 2000),
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (name)
);
comment on column public.beaches.ownership is
  'Private beaches are optional; volunteers stay along the shore below the high-water line.';

create table public.species (
  id                uuid primary key default gen_random_uuid(),
  common_name       text not null unique check (char_length(btrim(common_name)) between 1 and 120),
  scientific_name   text check (scientific_name is null or char_length(scientific_name) <= 120),
  alpha_code        text unique check (alpha_code is null or alpha_code ~ '^[A-Z]{4}$'),
  aos_taxon_order   integer,
  family            text check (family is null or char_length(family) <= 80),
  foot_type         text check (foot_type is null or foot_type in
                      ('webbed', 'lobed', 'semipalmated', 'totipalmate', 'perching', 'raptor', 'other')),
  alt_names         text[] not null default '{}'
                      check (cardinality(alt_names) <= 20),
  is_group          boolean not null default false,
  is_waterbird      boolean not null default true,
  image_path        text check (image_path is null or char_length(image_path) <= 300),
  is_active         boolean not null default true,
  sort_order        integer not null default 1000,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
comment on column public.species.is_group is
  'True for fallbacks such as "Gull, unknown species" or "Unknown bird".';

create trigger beaches_touch before update on public.beaches
  for each row execute function private.touch_updated_at();
create trigger species_touch before update on public.species
  for each row execute function private.touch_updated_at();
create trigger beaches_audit after insert or update or delete on public.beaches
  for each row execute function private.audit_row_change();
create trigger species_audit after insert or update or delete on public.species
  for each row execute function private.audit_row_change();

alter table public.beaches enable row level security;
alter table public.species enable row level security;

create policy beaches_select_active_users on public.beaches
  for select to authenticated using ((select private.is_active_user()));
create policy beaches_insert_admin on public.beaches
  for insert to authenticated with check ((select private.is_admin()));
create policy beaches_update_admin on public.beaches
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy species_select_active_users on public.species
  for select to authenticated using ((select private.is_active_user()));
create policy species_insert_admin on public.species
  for insert to authenticated with check ((select private.is_admin()));
create policy species_update_admin on public.species
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- No delete grants: deactivate instead.
revoke all on public.beaches, public.species from anon, authenticated;
grant select, insert, update on public.beaches, public.species to authenticated;

-- The "Unknown bird" fallback must always exist (spec: "Unknown" always available).
insert into public.species (common_name, is_group, is_waterbird, sort_order)
values ('Unknown bird', true, true, 0);
