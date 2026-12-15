-- Forward repair: reconcile the `businesses` table's INSERT/UPDATE/DELETE RLS
-- policies with the lifecycle_status value the application actually inserts.
--
-- Root cause of "new row violates row-level security policy for table
-- \"businesses\"" on POST /api/businesses (lib/kebu-id/create-registration.ts
-- -> createRegisteredBusiness()):
--
--   * 005_kebu_id_draft_business.sql / APPLY_MIGRATIONS_005_007.sql /
--     APPLY_ALL_PHASE_ONE.sql defined "Users insert draft businesses" with
--     `with check (auth.uid() = created_by and verification_level = 1 and
--     lifecycle_status = 'draft')` — i.e. a brand-new business row was only
--     ever allowed to be created with lifecycle_status = 'draft'. The
--     "Founders update own draft businesses" (006/007) and "Creators delete
--     own draft businesses" policies carry the identical hardcoded
--     `lifecycle_status = 'draft'` requirement.
--   * lib/kebu-id/create-registration.ts's own insert into `businesses` was
--     later, deliberately and correctly, changed to send
--     `lifecycle_status: "active"` instead of "draft" — documented in that
--     file as the fix for a confirmed, separate, real bug: a business
--     created with lifecycle_status = 'draft' is permanently invisible to
--     search (lib/search/business-index.ts / search_businesses()), its own
--     public profile (app/api/public/businesses/[id]/route.ts), and Liguey
--     job posting (employer_can_recruit()), because nothing anywhere in the
--     codebase ever promotes lifecycle_status away from "draft" afterward.
--   * Neither of those two, independently-correct changes was reconciled
--     with the other: the INSERT policy still hard-requires
--     lifecycle_status = 'draft', so every registration wizard submission
--     deterministically fails RLS on the very first insert into
--     `businesses`. The same hardcoded 'draft' requirement also silently
--     breaks this function's own error-rollback deletes and its
--     registration_status "preparing" update later in the same request,
--     once a row is ever created with lifecycle_status = 'active' — both of
--     those calls' errors are not currently user-visible (DELETE/UPDATE
--     under RLS does not raise; it just matches zero rows), but they are
--     real data-integrity defects in the same code path and share the exact
--     same root cause, so they are repaired together here.
--
-- Fix: allow lifecycle_status to be 'draft' *or* 'active' at the RLS layer
-- (lib/create/ensure-portfolio-business.ts still legitimately creates
-- businesses with lifecycle_status = 'draft', so 'draft' must remain
-- allowed), while preserving every actual security property Slice 1
-- hardening cared about: callers still cannot set created_by to anyone but
-- themselves, cannot raise verification_level, and still cannot ever set
-- lifecycle_status to 'suspended' or 'archived' via ordinary client RLS —
-- only 'draft' and 'active' are reachable through these policies, exactly
-- as the application ever actually sends.
--
-- This has only been exercised against a locally reconstructed fixture
-- matching the archived schema (tests/business/business-create-rls-repair.local.test.ts);
-- this workspace has no hosted access to confirm the live policy text
-- verbatim (see supabase/MIGRATION_HISTORY.md's "Bootstrap limitation" and
-- supabase/migrations_archive/README.md). `drop policy if exists` targets
-- the only known historical names so this migration is safe to apply
-- regardless of which already-applied variant is currently live.

drop policy if exists "Users insert draft businesses" on public.businesses;
create policy "Users insert draft businesses"
  on public.businesses for insert
  with check (
    auth.uid() = created_by
    and verification_level = 1
    and lifecycle_status in ('draft', 'active')
  );

drop policy if exists "Founders update own draft businesses" on public.businesses;
create policy "Founders update own draft businesses"
  on public.businesses for update
  using (
    exists (
      select 1 from public.business_members m
      where m.business_id = businesses.id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('founder', 'administrator')
    )
  )
  with check (
    verification_level = 1
    and lifecycle_status in ('draft', 'active')
    and registration_status in ('draft', 'preparing', 'ready_to_submit')
    and exists (
      select 1 from public.business_members m
      where m.business_id = businesses.id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('founder', 'administrator')
    )
  );

drop policy if exists "Creators delete own draft businesses" on public.businesses;
create policy "Creators delete own draft businesses"
  on public.businesses for delete
  using (
    created_by = auth.uid()
    and lifecycle_status in ('draft', 'active')
    and verification_level = 1
  );
