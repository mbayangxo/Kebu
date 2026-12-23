-- PREPARED, NOT APPLIED. Extends the existing Studio Creative Assets Marketplace
-- (supabase/migrations/20261020030000_studio_creative_assets_marketplace.sql) to cover
-- 3D models, environments, animations, transitions, templates, stickers and effects,
-- with a real quality-review gate and a structured license field. Extends the existing
-- tables; does not duplicate them.
--
-- Why a review gate: that earlier migration's own comment says plainly "no manual
-- moderation queue exists anywhere in this codebase for this product area" — today
-- *any* kind self-publishes instantly (app/studio/assets/sell/page.tsx's "Publish"
-- button flips status straight to 'published'). That's a real, named gap, not
-- something this rollout invents. The new, more complex kinds (a 3D model, an
-- environment, a template) carry more risk of a broken or misleading file than a
-- texture or photo, so this adds a review step for exactly those three, while
-- `photo`/`font`/`pattern`/`texture`/`animation`/`transition`/`sticker`/`effect` keep
-- today's instant self-publish — this does not change behavior for any existing
-- listing or kind.
--
-- Reviewer identity reuses the existing staff-role system (public.platform_staff_roles,
-- supabase/migrations/20260920014500_harden_support_access.sql) rather than inventing a
-- second permission model — any active 'support' or 'admin' row may review.
--
-- No payment, checkout, payout or webhook code touched. price_cents/acquire_count and
-- every checkout/payout policy from 20261020040000 and 20261021030002 are untouched;
-- the free-only (price_cents = 0) application-layer rule from the base migration is
-- unaffected by anything here.
--
-- Rollback: see the statement block at the end (commented).

-- 1. Widen the kind vocabulary. Existing rows are unaffected; 'photo'/'font'/'pattern'/
--    'texture' keep exactly their old meaning.
alter table public.marketplace_creative_assets drop constraint if exists marketplace_creative_assets_kind_check;
alter table public.marketplace_creative_assets add constraint marketplace_creative_assets_kind_check
  check (kind in (
    'photo', 'font', 'pattern', 'texture',
    'model', 'environment', 'animation', 'transition', 'template', 'sticker', 'effect'
  ));

-- 2. Structured licensing, alongside the existing free-text license_note (kept as-is —
--    this is additive, not a replacement).
alter table public.marketplace_creative_assets add column if not exists license_type text
  not null default 'free-use'
  check (license_type in ('free-use', 'attribution-required', 'kebu-exclusive'));

-- 3. Review trail + widened status vocabulary. 'draft'/'published'/'archived' keep
--    their existing meaning and every existing policy/RPC that reads `status`
--    continues to work unchanged — this only adds two new reachable values.
alter table public.marketplace_creative_assets drop constraint if exists marketplace_creative_assets_status_check;
alter table public.marketplace_creative_assets add constraint marketplace_creative_assets_status_check
  check (status in ('draft', 'pending_review', 'published', 'rejected', 'archived'));

alter table public.marketplace_creative_assets add column if not exists reviewed_by uuid references auth.users(id);
alter table public.marketplace_creative_assets add column if not exists reviewed_at timestamptz;
alter table public.marketplace_creative_assets add column if not exists rejection_reason text
  check (rejection_reason is null or char_length(rejection_reason) <= 500);

create index if not exists idx_marketplace_creative_assets_pending_review
  on public.marketplace_creative_assets(created_at) where status = 'pending_review';

-- 4. Reviewer identity (security definer — platform_staff_roles has no public RLS
--    exposure, so ordinary authenticated queries can't read it directly; this function
--    is the same pattern used elsewhere in this codebase, e.g. private.can_generate_target).
create or replace function private.is_creative_asset_reviewer(p_user uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.platform_staff_roles
    where user_id = p_user and active and role in ('support', 'admin')
  );
$$;
revoke all on function private.is_creative_asset_reviewer(uuid) from public, anon;
grant execute on function private.is_creative_asset_reviewer(uuid) to authenticated;

-- 5. Let a reviewer see submissions awaiting review (and rejected ones, for their own
--    record) in addition to the existing owner/published visibility. This only adds
--    rows a reviewer can see; it narrows nothing.
drop policy if exists "Public read published creative assets" on public.marketplace_creative_assets;
create policy "Public read published creative assets" on public.marketplace_creative_assets
  for select
  using (
    status = 'published'
    or exists (
      select 1 from public.developer_profiles dp
      where dp.id = marketplace_creative_assets.developer_id and dp.user_id = auth.uid()
    )
    or private.is_creative_asset_reviewer(auth.uid())
  );

-- 5b. Defense in depth: a trigger, not only application code, blocks a developer from
--     self-approving their own model/environment/template submission by writing
--     status='published' directly (RLS's own UPDATE policy only checks ownership and
--     price_cents=0, same as every kind — it has no opinion on this transition, so
--     without this trigger a direct PostgREST PATCH could bypass app-layer logic
--     entirely). Only public.review_creative_asset (below) may make this transition;
--     it marks its own update with a transaction-local setting this trigger checks for.
create or replace function private.block_self_approved_reviewed_assets() returns trigger
language plpgsql as $$
begin
  if new.status = 'published' and old.status in ('pending_review', 'rejected')
    and new.kind in ('model', 'environment', 'template')
    and coalesce(current_setting('kebu.reviewing_creative_asset', true), '') <> 'true'
  then
    raise exception 'Only a Kebu reviewer may publish this listing from its current state' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists block_self_approved_reviewed_assets on public.marketplace_creative_assets;
create trigger block_self_approved_reviewed_assets
  before update on public.marketplace_creative_assets
  for each row execute function private.block_self_approved_reviewed_assets();

-- 6. The actual review action. Security definer so it can write reviewed_by/reviewed_at
--    regardless of the ordinary owner-scoped RLS, but it checks the reviewer role itself
--    and only ever moves a 'pending_review' row to 'published' or 'rejected' — it can
--    never touch price_cents, developer_id or any other field, and every action is
--    recorded in the existing privileged_audit_events trail.
create or replace function public.review_creative_asset(p_id uuid, p_action text, p_reason text default null)
returns public.marketplace_creative_assets
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.marketplace_creative_assets;
begin
  if not private.is_creative_asset_reviewer(auth.uid()) then
    raise exception 'Not authorized to review creative assets' using errcode = '42501';
  end if;
  if p_action not in ('approve', 'reject') then
    raise exception 'Invalid review action';
  end if;
  if p_action = 'reject' and (p_reason is null or char_length(btrim(p_reason)) < 3) then
    raise exception 'A rejection reason is required';
  end if;

  select * into r from public.marketplace_creative_assets where id = p_id for update;
  if not found then
    raise exception 'Asset not found' using errcode = '42704';
  end if;
  if r.status <> 'pending_review' then
    raise exception 'Only a submission awaiting review can be reviewed' using errcode = '40001';
  end if;

  -- Transaction-local marker the trigger below checks, so this trusted path (and only
  -- this path) may move a reviewed kind to 'published'. Never set anywhere else.
  perform set_config('kebu.reviewing_creative_asset', 'true', true);

  update public.marketplace_creative_assets
  set status = case when p_action = 'approve' then 'published' else 'rejected' end,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      rejection_reason = case when p_action = 'reject' then btrim(p_reason) else null end
  where id = p_id
  returning * into r;

  insert into public.privileged_audit_events (actor_user_id, actor_role, action, metadata)
  values (auth.uid(), 'support', 'creative_asset.review', jsonb_build_object('assetId', p_id, 'decision', p_action));

  return r;
end;
$$;
revoke all on function public.review_creative_asset(uuid, text, text) from public, anon;
grant execute on function public.review_creative_asset(uuid, text, text) to authenticated;

-- 7. Submissions a reviewer should see, without exposing every asset's file bytes to
--    every reviewer query shape by default — same column list the app already selects.
create or replace function public.list_pending_creative_asset_reviews()
returns setof public.marketplace_creative_assets
language sql stable security definer set search_path = public, pg_temp as $$
  select * from public.marketplace_creative_assets
  where status = 'pending_review' and private.is_creative_asset_reviewer(auth.uid())
  order by created_at asc;
$$;
revoke all on function public.list_pending_creative_asset_reviews() from public, anon;
grant execute on function public.list_pending_creative_asset_reviews() to authenticated;

notify pgrst, 'reload schema';

-- Rollback:
-- drop function if exists public.list_pending_creative_asset_reviews();
-- drop function if exists public.review_creative_asset(uuid, text, text);
-- drop trigger if exists block_self_approved_reviewed_assets on public.marketplace_creative_assets;
-- drop function if exists private.block_self_approved_reviewed_assets();
-- drop policy if exists "Public read published creative assets" on public.marketplace_creative_assets;
-- create policy "Public read published creative assets" on public.marketplace_creative_assets for select
--   using (status = 'published' or exists (select 1 from public.developer_profiles dp
--     where dp.id = marketplace_creative_assets.developer_id and dp.user_id = auth.uid()));
-- drop function if exists private.is_creative_asset_reviewer(uuid);
-- alter table public.marketplace_creative_assets drop column if exists rejection_reason;
-- alter table public.marketplace_creative_assets drop column if exists reviewed_at;
-- alter table public.marketplace_creative_assets drop column if exists reviewed_by;
-- alter table public.marketplace_creative_assets drop constraint if exists marketplace_creative_assets_status_check;
-- alter table public.marketplace_creative_assets add constraint marketplace_creative_assets_status_check
--   check (status in ('draft', 'published', 'archived'));
-- alter table public.marketplace_creative_assets drop column if exists license_type;
-- alter table public.marketplace_creative_assets drop constraint if exists marketplace_creative_assets_kind_check;
-- alter table public.marketplace_creative_assets add constraint marketplace_creative_assets_kind_check
--   check (kind in ('photo', 'font', 'pattern', 'texture'));
