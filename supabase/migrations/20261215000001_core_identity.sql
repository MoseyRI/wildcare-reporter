-- Wildcare Reporter, Phase 1: identity, roles, invitations and app settings.
--
-- Security model (see docs/security-model.md):
--   * Every table in the exposed "public" schema has Row Level Security on.
--   * Roles live in public.user_roles and are changed only through
--     security-definer functions that check the caller is an active admin.
--   * Staff powers (reviewer, admin) also require a second factor: the JWT
--     must carry aal = 'aal2'.
--   * Helper functions live in the "private" schema, which PostgREST does
--     not expose, so they cannot be called directly from the API.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;
-- Functions created in "private" are not executable by anyone unless granted.
alter default privileges in schema private revoke execute on functions from public;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('volunteer', 'reviewer', 'admin');
create type public.invitation_status as enum ('pending', 'provisioned', 'revoked');

-- ---------------------------------------------------------------------------
-- Shared trigger: keep updated_at current
-- ---------------------------------------------------------------------------
create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profiles: one row per invited person. Never deleted, so their reports keep
-- a reporter; data-deletion requests anonymise the row instead.
-- ---------------------------------------------------------------------------
create table public.profiles (
  id              uuid primary key references auth.users (id) on delete restrict,
  full_name       text not null check (char_length(btrim(full_name)) between 1 and 200),
  email           text check (email is null or (email = lower(email) and char_length(email) <= 320)),
  phone           text check (phone is null or phone ~ '^\+?[0-9 ()\-]{7,20}$'),
  is_active       boolean not null default true,
  deactivated_at  timestamptz,
  anonymised_at   timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
comment on table public.profiles is
  'Invited users. Rows are never deleted; data requests anonymise them (shown as "former volunteer").';

create trigger profiles_touch before update on public.profiles
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Roles: server-side only. No insert/update/delete policies exist, so the
-- only way to change a role is private/admin functions below.
-- ---------------------------------------------------------------------------
create table public.user_roles (
  user_id     uuid primary key references public.profiles (id) on delete restrict,
  role        public.app_role not null default 'volunteer',
  granted_by  uuid references public.profiles (id),
  granted_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Role helpers (security definer so they can read user_roles regardless of
-- the caller's RLS; they only ever answer about the caller).
-- ---------------------------------------------------------------------------
create or replace function private.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select r.role
  from public.user_roles r
  join public.profiles p on p.id = r.user_id
  where r.user_id = (select auth.uid())
    and p.is_active;
$$;

create or replace function private.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.is_active from public.profiles p where p.id = (select auth.uid())), false);
$$;

-- Second factor present on this session?
create or replace function private.has_aal2()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2';
$$;

create or replace function private.is_staff()
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.current_app_role() in ('reviewer', 'admin') and private.has_aal2();
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.current_app_role() = 'admin' and private.has_aal2();
$$;

revoke all on all functions in schema private from public;
grant execute on function
  private.current_app_role(), private.is_active_user(), private.has_aal2(),
  private.is_staff(), private.is_admin()
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Profiles RLS
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;

create policy profiles_select_self_or_staff on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_staff()));

-- A user may update only their own name and phone (column grants below).
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) and (select private.is_active_user()))
  with check (id = (select auth.uid()));

revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

create policy user_roles_select_self_or_staff on public.user_roles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_staff()));

revoke all on public.user_roles from anon, authenticated;
grant select on public.user_roles to authenticated;

-- ---------------------------------------------------------------------------
-- Invitations: an admin records who to invite; the invite-user Edge Function
-- (service role) then creates the auth user and provisions profile + role.
-- ---------------------------------------------------------------------------
create table public.invitations (
  id                  uuid primary key default gen_random_uuid(),
  email               text not null check (
                        email = lower(email)
                        and char_length(email) <= 320
                        and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  full_name           text not null check (char_length(btrim(full_name)) between 1 and 200),
  role                public.app_role not null default 'volunteer',
  status              public.invitation_status not null default 'pending',
  invited_by          uuid not null references public.profiles (id),
  provisioned_user_id uuid references public.profiles (id),
  created_at          timestamptz not null default now(),
  provisioned_at      timestamptz
);
create unique index invitations_one_pending_per_email
  on public.invitations (email) where status = 'pending';

alter table public.invitations enable row level security;
create policy invitations_select_admin on public.invitations
  for select to authenticated using ((select private.is_admin()));
revoke all on public.invitations from anon, authenticated;
grant select on public.invitations to authenticated;

-- ---------------------------------------------------------------------------
-- App settings (single row): outbreak mode and cluster alert threshold.
-- current_protocol_version_id is added by the forms migration.
-- ---------------------------------------------------------------------------
create table public.app_settings (
  id                        boolean primary key default true check (id),
  outbreak_mode             boolean not null default false,
  cluster_alert_threshold   smallint not null default 5 check (cluster_alert_threshold between 1 and 100),
  cluster_alert_window_days smallint not null default 7 check (cluster_alert_window_days between 1 and 60),
  updated_by                uuid references public.profiles (id),
  updated_at                timestamptz not null default now()
);
insert into public.app_settings (id) values (true);

create trigger app_settings_touch before update on public.app_settings
  for each row execute function private.touch_updated_at();

alter table public.app_settings enable row level security;
create policy app_settings_select_active on public.app_settings
  for select to authenticated using ((select private.is_active_user()));
create policy app_settings_update_admin on public.app_settings
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
revoke all on public.app_settings from anon, authenticated;
grant select on public.app_settings to authenticated;
grant update (outbreak_mode, cluster_alert_threshold, cluster_alert_window_days)
  on public.app_settings to authenticated;

-- ---------------------------------------------------------------------------
-- Audit log: append-only. Written by triggers and security-definer functions.
-- Nobody, including admins and the service role, can update or delete rows.
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id    uuid,
  action      text not null check (char_length(action) <= 64),
  table_name  text check (char_length(table_name) <= 64),
  record_id   text check (char_length(record_id) <= 128),
  old_data    jsonb,
  new_data    jsonb,
  details     jsonb
);
create index audit_log_record_idx on public.audit_log (table_name, record_id, occurred_at desc);
create index audit_log_actor_idx on public.audit_log (actor_id, occurred_at desc);

create or replace function private.forbid_audit_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_log is append-only' using errcode = '42501';
end;
$$;

create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function private.forbid_audit_change();
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function private.forbid_audit_change();

alter table public.audit_log enable row level security;
create policy audit_log_select_staff on public.audit_log
  for select to authenticated using ((select private.is_staff()));
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;

create or replace function private.write_audit(
  p_action text, p_table text, p_record_id text,
  p_old jsonb, p_new jsonb, p_details jsonb default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (actor_id, action, table_name, record_id, old_data, new_data, details)
  values ((select auth.uid()), p_action, p_table, p_record_id, p_old, p_new, p_details);
$$;
revoke all on function private.write_audit(text, text, text, jsonb, jsonb, jsonb) from public;

-- Generic row-change audit trigger.
create or replace function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text;
begin
  if tg_op = 'DELETE' then
    v_id := to_jsonb(old) ->> coalesce(tg_argv[0], 'id');
    perform private.write_audit(lower(tg_op), tg_table_name, v_id, to_jsonb(old), null);
    return old;
  end if;
  v_id := to_jsonb(new) ->> coalesce(tg_argv[0], 'id');
  if tg_op = 'UPDATE' then
    if to_jsonb(old) = to_jsonb(new) then
      return new;
    end if;
    perform private.write_audit('update', tg_table_name, v_id, to_jsonb(old), to_jsonb(new));
  else
    perform private.write_audit('insert', tg_table_name, v_id, null, to_jsonb(new));
  end if;
  return new;
end;
$$;

create trigger profiles_audit after update or delete on public.profiles
  for each row execute function private.audit_row_change();
create trigger user_roles_audit after insert or update or delete on public.user_roles
  for each row execute function private.audit_row_change('user_id');
create trigger invitations_audit after insert or update on public.invitations
  for each row execute function private.audit_row_change();
create trigger app_settings_audit after update on public.app_settings
  for each row execute function private.audit_row_change();

-- ---------------------------------------------------------------------------
-- Admin functions (callable through the API; each checks is_admin itself).
-- ---------------------------------------------------------------------------

-- Step 1 of inviting: an admin records the invitation. Called with the
-- admin's own session by the invite-user Edge Function.
create or replace function public.admin_create_invitation(
  p_email text, p_full_name text, p_role public.app_role default 'volunteer')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_email text := lower(btrim(p_email));
begin
  if not private.is_admin() then
    raise exception 'only admins with two-factor sign-in can invite users' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles p where p.email = v_email) then
    raise exception 'a user with this email already exists' using errcode = '23505';
  end if;
  -- Replace any older pending invitation for the same address.
  update public.invitations set status = 'revoked'
    where email = v_email and status = 'pending';
  insert into public.invitations (email, full_name, role, invited_by)
    values (v_email, btrim(p_full_name), p_role, auth.uid())
    returning id into v_id;
  return v_id;
end;
$$;

-- Step 2 of inviting: the Edge Function, running as service_role after it
-- has created the auth user, links the invitation to that user.
create or replace function public.provision_invited_user(p_invitation_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.invitations%rowtype;
  v_auth_email text;
begin
  select * into v_inv from public.invitations
    where id = p_invitation_id and status = 'pending'
    for update;
  if not found then
    raise exception 'invitation not found or not pending' using errcode = 'P0002';
  end if;
  select lower(u.email) into v_auth_email from auth.users u where u.id = p_user_id;
  if v_auth_email is distinct from v_inv.email then
    raise exception 'auth user email does not match invitation' using errcode = '22023';
  end if;

  insert into public.profiles (id, full_name, email)
    values (p_user_id, v_inv.full_name, v_inv.email);
  insert into public.user_roles (user_id, role, granted_by)
    values (p_user_id, v_inv.role, v_inv.invited_by);
  update public.invitations
    set status = 'provisioned', provisioned_user_id = p_user_id, provisioned_at = now()
    where id = v_inv.id;
end;
$$;

create or replace function public.admin_set_role(p_user_id uuid, p_role public.app_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'only admins with two-factor sign-in can change roles' using errcode = '42501';
  end if;
  -- Serialise role changes so two admins cannot demote each other at once.
  perform pg_advisory_xact_lock(hashtext('wildcare_reporter_user_roles'));
  if p_role <> 'admin'
     and exists (select 1 from public.user_roles where user_id = p_user_id and role = 'admin')
     and (select count(*) from public.user_roles r join public.profiles p on p.id = r.user_id
          where r.role = 'admin' and p.is_active) <= 1 then
    raise exception 'cannot remove the last active admin' using errcode = '23514';
  end if;
  update public.user_roles
    set role = p_role, granted_by = auth.uid(), granted_at = now()
    where user_id = p_user_id;
  if not found then
    raise exception 'user not found' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.admin_set_user_active(p_user_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'only admins with two-factor sign-in can change user status' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() and not p_active then
    raise exception 'admins cannot deactivate themselves' using errcode = '23514';
  end if;
  update public.profiles
    set is_active = p_active,
        deactivated_at = case when p_active then null else now() end
    where id = p_user_id;
  if not found then
    raise exception 'user not found' using errcode = 'P0002';
  end if;
  -- End existing sessions so refresh tokens stop working at the next sync.
  -- RLS already blocks inactive users on every request.
  if not p_active then
    delete from auth.sessions where user_id = p_user_id;
  end if;
end;
$$;

-- Data-deletion request: keep reports, remove personal details.
create or replace function public.admin_anonymise_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'only admins with two-factor sign-in can anonymise users' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'admins cannot anonymise themselves' using errcode = '23514';
  end if;
  update public.profiles
    set full_name = 'Former volunteer', email = null, phone = null,
        is_active = false, deactivated_at = coalesce(deactivated_at, now()),
        anonymised_at = now()
    where id = p_user_id;
  if not found then
    raise exception 'user not found' using errcode = 'P0002';
  end if;
  delete from auth.sessions where user_id = p_user_id;
  -- The auth.users row is removed separately by an admin Edge Function
  -- (Phase 3), because profiles reference it.
end;
$$;

revoke all on function public.admin_create_invitation(text, text, public.app_role) from public, anon;
revoke all on function public.provision_invited_user(uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_set_role(uuid, public.app_role) from public, anon;
revoke all on function public.admin_set_user_active(uuid, boolean) from public, anon;
revoke all on function public.admin_anonymise_user(uuid) from public, anon;

grant execute on function public.admin_create_invitation(text, text, public.app_role) to authenticated;
grant execute on function public.provision_invited_user(uuid, uuid) to service_role;
grant execute on function public.admin_set_role(uuid, public.app_role) to authenticated;
grant execute on function public.admin_set_user_active(uuid, boolean) to authenticated;
grant execute on function public.admin_anonymise_user(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- One-time bootstrap of the first admin, run by the project owner in the
-- Supabase SQL editor after creating their own auth user in the dashboard.
-- Lives in "private" (not exposed through the API) and is executable only
-- by the database owner. Refuses to run once any admin exists.
-- ---------------------------------------------------------------------------
create or replace function private.bootstrap_first_admin(p_email text, p_full_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_email text := lower(btrim(p_email));
begin
  if exists (select 1 from public.user_roles where role = 'admin') then
    raise exception 'an admin already exists; invite further users through the app' using errcode = '42501';
  end if;
  select id into v_uid from auth.users where lower(email) = v_email;
  if v_uid is null then
    raise exception 'create the auth user for % in the dashboard first', v_email using errcode = 'P0002';
  end if;
  insert into public.profiles (id, full_name, email) values (v_uid, btrim(p_full_name), v_email);
  insert into public.user_roles (user_id, role) values (v_uid, 'admin');
  return v_uid;
end;
$$;
revoke all on function private.bootstrap_first_admin(text, text) from public;
