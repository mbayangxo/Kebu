-- PREPARED, NOT APPLIED. Real write-permission tiers for a shared Brand Kit,
-- plus version history / audit log / restore — an explicit owner decision
-- (PR #33), not a guess.
--
-- SUPERSEDES supabase/rollouts/business-brand-kits-team-sharing.sql, which is
-- deleted in the same change: that file only ever widened SELECT (so a
-- teammate could *read* a shared kit) and left every write — including
-- INSERT, which had **no permission check of any kind** before this file —
-- restricted to `owner_id = auth.uid()`. This file folds that SELECT fix in
-- unchanged (same `private.can_read_business_brand_kit` helper, same
-- behavior) and adds the write side on top. Applying this file alone is
-- sufficient; there is no need to also apply the superseded file (and it no
-- longer exists in this branch to apply).
--
-- Permission model (extends what already exists — business_members' role
-- enum and the `bm.role in ('founder','administrator')` business-admin tier
-- already used throughout this codebase for other Studio resources, e.g.
-- supabase/migrations/20260920093000_studio_video_workspace_rls.sql — rather
-- than inventing a parallel capability system):
--   * READ (use approved brand assets): any active business_members row for
--     the kit's business, same as the superseded file. A personal kit
--     (business_id is null) stays visible only to its own owner.
--   * WRITE (create/update/delete the master kit): the kit's own creator
--     (owner_id), OR an active business_members row with role in
--     ('founder', 'administrator', 'brand_manager') — 'brand_manager' is a
--     new role added to the existing role enum in this same file, not a new
--     parallel designation — OR a row in the new
--     `business_brand_kit_editors` table: an explicit, per-member grant for
--     someone who holds none of those roles but has been individually given
--     edit rights. Every other active member keeps read/use access only.
--   * Granting/revoking that explicit per-member access is itself restricted
--     to founder/administrator (not brand_manager, to keep the grant chain
--     short and auditable, and not guessed wider than the owner asked for).
--
-- Version history / audit log: every INSERT/UPDATE/DELETE on
-- business_brand_kits is captured by a trigger into
-- business_brand_kit_versions (who changed it, when, which fields, and the
-- full resulting snapshot) — a trigger, not an app-layer insert, so it
-- captures every write regardless of call path (API route today, anything
-- else tomorrow), matching studio_design_versions' precedent
-- (supabase/migrations_archive/legacy/078_studio_design_versions.sql) but as
-- an append-only *audit* log rather than a user-curated save point: nothing
-- deletes a version row. `business_brand_kit_id` is ON DELETE SET NULL
-- (not CASCADE) specifically so that deleting the kit itself can never also
-- erase the history of who did what to it.
--
-- Restoring a prior version is a single SECURITY DEFINER RPC
-- (`restore_business_brand_kit_version`) that re-checks the same write
-- authorization itself (it has to: being SECURITY DEFINER, it runs as the
-- function owner and bypasses the table's own RLS, so skipping that check
-- would quietly reopen the exact hole this file closes). `is_default` is
-- deliberately excluded from what a restore touches — flipping which kit is
-- a business's default as a side effect of restoring color/font history
-- would violate the one-default-per-business unique index's intent and
-- surprise nobody who actually asked for that.
--
-- Verified locally against real PostgreSQL 16 (not PGlite), not hosted
-- Supabase: tests/studio/brand-kit-permissions.db.test.ts.
--
-- Apply only with owner approval, to QA first.

-- ── Role vocabulary: add 'brand_manager' (mirrors lib/business/team-roles.ts) ──

do $$
begin
  if exists (select 1 from pg_constraint where conname = 'business_members_role_check') then
    alter table public.business_members drop constraint business_members_role_check;
  end if;
  alter table public.business_members
    add constraint business_members_role_check
    check (role in (
      'founder', 'cofounder', 'beneficial_owner', 'director', 'administrator',
      'finance_manager', 'store_manager', 'manager', 'creative', 'brand_manager',
      'developer', 'designer', 'employee', 'accountant', 'legal_representative', 'viewer'
    ));
end $$;

do $$
begin
  if to_regclass('public.business_invites') is not null then
    if exists (select 1 from pg_constraint where conname = 'business_invites_role_check') then
      alter table public.business_invites drop constraint business_invites_role_check;
    end if;
    alter table public.business_invites
      add constraint business_invites_role_check
      check (role in (
        'cofounder', 'administrator', 'finance_manager', 'store_manager',
        'manager', 'creative', 'brand_manager', 'developer', 'designer', 'employee',
        'accountant', 'legal_representative', 'viewer'
      ));
  end if;
end $$;

-- ── Read authorization (unchanged from the superseded file) ──

create or replace function private.can_read_business_brand_kit(p_owner_id uuid, p_business_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and (
    p_owner_id = auth.uid()
    or (
      p_business_id is not null
      and exists (
        select 1 from public.business_members m
        where m.business_id = p_business_id
          and m.user_id = auth.uid()
          and m.status = 'active'
      )
    )
  );
$$;
revoke all on function private.can_read_business_brand_kit(uuid, uuid) from public, anon;
grant execute on function private.can_read_business_brand_kit(uuid, uuid) to authenticated;

-- ── Explicit per-member edit grants ──
--
-- Created before the write-authorization functions below, which read this
-- table (private.can_edit_business_brand_kit / can_create_business_brand_kit
-- both query it) — Postgres resolves function bodies at call time, not at
-- CREATE FUNCTION time, but the business_brand_kits policies created later
-- in this same file execute immediately against this table's grants on
-- every write from the moment they're installed, so the table has to exist
-- first for this script to be re-runnable top-to-bottom without error.

create table if not exists public.business_brand_kit_editors (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  unique (business_id, user_id)
);
create index if not exists business_brand_kit_editors_business_idx
  on public.business_brand_kit_editors (business_id);

alter table public.business_brand_kit_editors enable row level security;

-- ── Write authorization ──

create or replace function private.business_brand_kit_admin(p_business_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and exists (
    select 1 from public.business_members m
    where m.business_id = p_business_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('founder', 'administrator')
  );
$$;
revoke all on function private.business_brand_kit_admin(uuid) from public, anon;
grant execute on function private.business_brand_kit_admin(uuid) to authenticated;

-- Existing-row write check (UPDATE/DELETE): the creator always keeps rights
-- to their own row even if later demoted — the same convention
-- create_designs.owner_id already uses — because auth.uid() has to match an
-- *already-fixed* column value here, it cannot be gamed to create new
-- unauthorized rows the way reusing it for INSERT would (see the separate
-- can_create_business_brand_kit below, which deliberately does not take
-- this shortcut).
create or replace function private.can_edit_business_brand_kit(p_owner_id uuid, p_business_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and (
    p_owner_id = auth.uid()
    or (
      p_business_id is not null
      and (
        exists (
          select 1 from public.business_members m
          where m.business_id = p_business_id
            and m.user_id = auth.uid()
            and m.status = 'active'
            and m.role in ('founder', 'administrator', 'brand_manager')
        )
        or exists (
          select 1 from public.business_brand_kit_editors e
          where e.business_id = p_business_id and e.user_id = auth.uid()
        )
      )
    )
  );
$$;
revoke all on function private.can_edit_business_brand_kit(uuid, uuid) from public, anon;
grant execute on function private.can_edit_business_brand_kit(uuid, uuid) to authenticated;

-- New-row check (INSERT): a personal kit (business_id null) just needs a
-- signed-in user; a business-scoped kit needs the role/grant tier — never
-- the owner_id shortcut, since the inserting user always *is* the row's own
-- would-be owner_id, which would make that shortcut a no-op gate letting
-- any member create one.
create or replace function private.can_create_business_brand_kit(p_business_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and (
    p_business_id is null
    or exists (
      select 1 from public.business_members m
      where m.business_id = p_business_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('founder', 'administrator', 'brand_manager')
    )
    or exists (
      select 1 from public.business_brand_kit_editors e
      where e.business_id = p_business_id and e.user_id = auth.uid()
    )
  );
$$;
revoke all on function private.can_create_business_brand_kit(uuid) from public, anon;
grant execute on function private.can_create_business_brand_kit(uuid) to authenticated;

drop policy if exists "Owners manage business_brand_kits" on public.business_brand_kits;
drop policy if exists "Business team reads shared brand kits" on public.business_brand_kits;
drop policy if exists "Owners write business_brand_kits" on public.business_brand_kits;
drop policy if exists "Owners update business_brand_kits" on public.business_brand_kits;
drop policy if exists "Owners delete business_brand_kits" on public.business_brand_kits;
drop policy if exists "Authorized team creates brand kits" on public.business_brand_kits;
drop policy if exists "Authorized team updates brand kits" on public.business_brand_kits;
drop policy if exists "Authorized team deletes brand kits" on public.business_brand_kits;

create policy "Business team reads shared brand kits" on public.business_brand_kits
  for select
  using (private.can_read_business_brand_kit(owner_id, business_id));

create policy "Authorized team creates brand kits" on public.business_brand_kits
  for insert
  with check (owner_id = auth.uid() and private.can_create_business_brand_kit(business_id));

create policy "Authorized team updates brand kits" on public.business_brand_kits
  for update
  using (private.can_edit_business_brand_kit(owner_id, business_id))
  with check (private.can_edit_business_brand_kit(owner_id, business_id));

create policy "Authorized team deletes brand kits" on public.business_brand_kits
  for delete
  using (private.can_edit_business_brand_kit(owner_id, business_id));

-- ── Explicit per-member edit grants: RLS (the table itself was created above, before the write-authorization functions that read it) ──

drop policy if exists "Team members read brand kit editor grants" on public.business_brand_kit_editors;
create policy "Team members read brand kit editor grants" on public.business_brand_kit_editors
  for select
  using (
    exists (
      select 1 from public.business_members m
      where m.business_id = business_brand_kit_editors.business_id
        and m.user_id = auth.uid()
        and m.status = 'active'
    )
  );

drop policy if exists "Admins grant brand kit editor access" on public.business_brand_kit_editors;
create policy "Admins grant brand kit editor access" on public.business_brand_kit_editors
  for insert
  with check (
    granted_by = auth.uid()
    and private.business_brand_kit_admin(business_id)
    -- can only grant to someone who is actually on the team
    and exists (
      select 1 from public.business_members m
      where m.business_id = business_brand_kit_editors.business_id
        and m.user_id = business_brand_kit_editors.user_id
        and m.status = 'active'
    )
  );

drop policy if exists "Admins revoke brand kit editor access" on public.business_brand_kit_editors;
create policy "Admins revoke brand kit editor access" on public.business_brand_kit_editors
  for delete
  using (private.business_brand_kit_admin(business_id));

-- ── Version history / audit log ──

create table if not exists public.business_brand_kit_versions (
  id uuid primary key default gen_random_uuid(),
  brand_kit_id uuid references public.business_brand_kits(id) on delete set null,
  business_id uuid,
  owner_id uuid not null,
  action text not null check (action in ('create', 'update', 'restore', 'delete')),
  changed_by uuid references auth.users(id) on delete set null,
  changed_fields text[] not null default '{}',
  restored_from_version_id uuid references public.business_brand_kit_versions(id) on delete set null,
  snapshot jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists business_brand_kit_versions_kit_idx
  on public.business_brand_kit_versions (brand_kit_id, created_at desc);

alter table public.business_brand_kit_versions enable row level security;

drop policy if exists "Kit readers read its version history" on public.business_brand_kit_versions;
create policy "Kit readers read its version history" on public.business_brand_kit_versions
  for select
  using (private.can_read_business_brand_kit(owner_id, business_id));

-- No insert/update/delete policy for `authenticated`: rows are written only
-- by the SECURITY DEFINER trigger function below (and the restore RPC's
-- own follow-up patch), both of which execute as this migration's owning
-- role and so bypass RLS by ordinary table-ownership rules — the same
-- "the database does not trust client code, and the client cannot write
-- here at all" shape as studio_design_versions.
revoke insert, update, delete on public.business_brand_kit_versions from authenticated;
grant select on public.business_brand_kit_versions to authenticated;

create or replace function private.business_brand_kit_track_version() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_changed text[];
begin
  if tg_op = 'DELETE' then
    insert into public.business_brand_kit_versions
      (brand_kit_id, business_id, owner_id, action, changed_by, changed_fields, snapshot)
    values
      (old.id, old.business_id, old.owner_id, 'delete', auth.uid(), '{}', to_jsonb(old));
    return old;
  elsif tg_op = 'INSERT' then
    insert into public.business_brand_kit_versions
      (brand_kit_id, business_id, owner_id, action, changed_by, changed_fields, snapshot)
    values
      (new.id, new.business_id, new.owner_id, 'create', auth.uid(), '{}', to_jsonb(new));
    return new;
  elsif tg_op = 'UPDATE' then
    select array_agg(n.key) into v_changed
    from jsonb_each(to_jsonb(new)) n
    join jsonb_each(to_jsonb(old)) o using (key)
    where n.value is distinct from o.value
      and n.key <> 'updated_at';
    insert into public.business_brand_kit_versions
      (brand_kit_id, business_id, owner_id, action, changed_by, changed_fields, snapshot)
    values
      (new.id, new.business_id, new.owner_id, 'update', auth.uid(), coalesce(v_changed, '{}'), to_jsonb(new));
    return new;
  end if;
  return null;
end;
$$;

drop trigger if exists business_brand_kits_version_insupd on public.business_brand_kits;
create trigger business_brand_kits_version_insupd
  after insert or update on public.business_brand_kits
  for each row execute function private.business_brand_kit_track_version();

-- BEFORE, not AFTER: the version row must be inserted while the parent kit
-- row still exists (brand_kit_id's FK would otherwise reject it), and
-- because the FK is ON DELETE SET NULL rather than CASCADE, this new row
-- survives the parent delete that follows (its brand_kit_id is nulled out
-- by that same FK action, not removed).
drop trigger if exists business_brand_kits_version_del on public.business_brand_kits;
create trigger business_brand_kits_version_del
  before delete on public.business_brand_kits
  for each row execute function private.business_brand_kit_track_version();

-- ── Restore a prior version ──

create or replace function public.restore_business_brand_kit_version(p_version_id uuid)
returns public.business_brand_kits
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_version public.business_brand_kit_versions;
  v_kit public.business_brand_kits;
  v_new_version_id uuid;
begin
  select * into v_version from public.business_brand_kit_versions where id = p_version_id;
  if v_version.id is null then
    raise exception 'Version not found.' using errcode = 'P0002';
  end if;
  if v_version.brand_kit_id is null then
    raise exception 'That brand kit no longer exists.' using errcode = 'P0002';
  end if;

  select * into v_kit from public.business_brand_kits where id = v_version.brand_kit_id;
  if v_kit.id is null then
    raise exception 'Brand kit not found.' using errcode = 'P0002';
  end if;

  -- SECURITY DEFINER bypasses this table's own RLS, so this function must
  -- redo the exact same write check RLS would have made — skipping it would
  -- reopen the hole the rest of this file closes.
  if not private.can_edit_business_brand_kit(v_kit.owner_id, v_kit.business_id) then
    raise exception 'You are not authorized to edit this brand kit.' using errcode = '42501';
  end if;

  update public.business_brand_kits set
    name = coalesce(v_version.snapshot ->> 'name', name),
    logo_url = coalesce(v_version.snapshot ->> 'logo_url', ''),
    primary_color = coalesce(v_version.snapshot ->> 'primary_color', primary_color),
    accent_color = coalesce(v_version.snapshot ->> 'accent_color', accent_color),
    background_color = coalesce(v_version.snapshot ->> 'background_color', background_color),
    text_color = coalesce(v_version.snapshot ->> 'text_color', text_color),
    font_display = coalesce(v_version.snapshot ->> 'font_display', font_display),
    font_body = coalesce(v_version.snapshot ->> 'font_body', font_body),
    logos = coalesce(v_version.snapshot -> 'logos', '[]'::jsonb),
    color_roles = coalesce(v_version.snapshot -> 'color_roles', '{}'::jsonb),
    typography_roles = coalesce(v_version.snapshot -> 'typography_roles', '{}'::jsonb),
    imagery_rules = coalesce(v_version.snapshot -> 'imagery_rules', '{}'::jsonb),
    voice_rules = coalesce(v_version.snapshot -> 'voice_rules', '{}'::jsonb),
    approved_asset_ids = coalesce(
      (select array_agg(x)::uuid[] from jsonb_array_elements_text(coalesce(v_version.snapshot -> 'approved_asset_ids', '[]'::jsonb)) x),
      '{}'
    ),
    updated_at = clock_timestamp()
    -- is_default is deliberately NOT restored — see the file header.
  where id = v_kit.id
  returning * into v_kit;

  -- The UPDATE above already fired the version trigger (action='update');
  -- relabel that just-created row as the real restore event rather than
  -- inserting a second, duplicate version row.
  select id into v_new_version_id from public.business_brand_kit_versions
    where brand_kit_id = v_kit.id order by created_at desc limit 1;

  update public.business_brand_kit_versions
    set action = 'restore', restored_from_version_id = p_version_id
    where id = v_new_version_id;

  return v_kit;
end;
$$;
revoke all on function public.restore_business_brand_kit_version(uuid) from public, anon;
grant execute on function public.restore_business_brand_kit_version(uuid) to authenticated;

-- Rollback:
-- drop function if exists public.restore_business_brand_kit_version(uuid);
-- drop trigger if exists business_brand_kits_version_del on public.business_brand_kits;
-- drop trigger if exists business_brand_kits_version_insupd on public.business_brand_kits;
-- drop function if exists private.business_brand_kit_track_version();
-- drop table if exists public.business_brand_kit_versions;
-- drop table if exists public.business_brand_kit_editors;
-- drop policy if exists "Authorized team creates brand kits" on public.business_brand_kits;
-- drop policy if exists "Authorized team updates brand kits" on public.business_brand_kits;
-- drop policy if exists "Authorized team deletes brand kits" on public.business_brand_kits;
-- drop policy if exists "Business team reads shared brand kits" on public.business_brand_kits;
-- drop function if exists private.can_create_business_brand_kit(uuid);
-- drop function if exists private.can_edit_business_brand_kit(uuid, uuid);
-- drop function if exists private.business_brand_kit_admin(uuid);
-- drop function if exists private.can_read_business_brand_kit(uuid, uuid);
-- create policy "Owners manage business_brand_kits" on public.business_brand_kits for all
--   using (owner_id = auth.uid()) with check (owner_id = auth.uid());
-- -- role/invite CHECK constraints are left widened on rollback (removing a
-- -- role that a live row may already use would break that row).
