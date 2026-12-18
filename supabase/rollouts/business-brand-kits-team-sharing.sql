-- PREPARED, NOT APPLIED. Fixes Brand Kits so a business's team can actually share one.
--
-- Bug found by reading the real RLS policy (supabase/migrations_archive/legacy/064_creation_stack_slices.sql):
--   create policy "Owners manage business_brand_kits" on public.business_brand_kits for all
--     using (owner_id = auth.uid()) with check (owner_id = auth.uid());
-- This restricts every operation — including SELECT — to the single user who created the row.
-- A business-scoped kit (business_id is not null) is invisible to every other member of that
-- business, including admins, even though app/api/studio/brand-kit/route.ts's GET already scopes
-- its query by business_id with the clear intent that teammates share it. The route's results are
-- silently filtered down to "kits I personally created" with no error — exactly the kind of fake
-- functionality this project's rules say not to leave in place.
--
-- Scope, deliberately narrow:
-- * Widens SELECT on a business-scoped kit (business_id is not null) to any user with an active
--   public.business_members row for that business, in addition to the kit's own owner_id.
-- * A personal kit (business_id is null) keeps the original owner-only visibility — unchanged.
-- * INSERT/UPDATE/DELETE stay owner_id-only for now. Which business roles should be able to edit
--   or delete a teammate's shared kit (admin? creative/designer? everyone?) is a product decision,
--   not implied by anything already in the schema — left for the owner, tracked in
--   docs/STUDIO-IMMERSIVE-CHECKLIST.md. Widening SELECT alone already fixes the concrete bug
--   (teammates cannot see the kit at all) without guessing at a write-permission model.
-- * No change to any other table, bucket, or payment/JOKO path.
--
-- Verified locally against real PostgreSQL 16 (not PGlite): a second active business member can
-- now select a teammate's business-scoped kit; a non-member and a personal (business_id null) kit
-- are unaffected. See tests/studio/brand-kit-sharing.db.test.ts (6/6).
--
-- Apply only with owner approval, to QA first.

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

drop policy if exists "Owners manage business_brand_kits" on public.business_brand_kits;
drop policy if exists "Business team reads shared brand kits" on public.business_brand_kits;
drop policy if exists "Owners write business_brand_kits" on public.business_brand_kits;
drop policy if exists "Owners update business_brand_kits" on public.business_brand_kits;
drop policy if exists "Owners delete business_brand_kits" on public.business_brand_kits;

create policy "Business team reads shared brand kits" on public.business_brand_kits
  for select
  using (private.can_read_business_brand_kit(owner_id, business_id));

create policy "Owners write business_brand_kits" on public.business_brand_kits
  for insert
  with check (owner_id = auth.uid());

create policy "Owners update business_brand_kits" on public.business_brand_kits
  for update
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

create policy "Owners delete business_brand_kits" on public.business_brand_kits
  for delete
  using (owner_id = auth.uid());

-- Rollback:
-- drop policy if exists "Business team reads shared brand kits" on public.business_brand_kits;
-- drop policy if exists "Owners write business_brand_kits" on public.business_brand_kits;
-- drop policy if exists "Owners update business_brand_kits" on public.business_brand_kits;
-- drop policy if exists "Owners delete business_brand_kits" on public.business_brand_kits;
-- drop function if exists private.can_read_business_brand_kit(uuid, uuid);
-- create policy "Owners manage business_brand_kits" on public.business_brand_kits for all
--   using (owner_id = auth.uid()) with check (owner_id = auth.uid());
