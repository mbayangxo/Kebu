-- Kebu Food & Manufacturing Capabilities Plan, Slice 0 (eligibility + grant).
-- docs/product/KEBU-FOOD-MANUFACTURING-CAPABILITIES-PLAN.md §3: a reusable,
-- shared-platform "which business can use capability X" mechanism, matching
-- the plan's design: eligibility is derived live from businesses.category
-- (real, already-populated), but moving a row to 'active' is always an
-- explicit admin/service-role decision, never client-writable — the same
-- lesson that got the old, self-writable account_entitlements table archived
-- (supabase/migrations_archive/legacy/062_account_entitlements.sql) and the
-- same discipline african_opportunity_access uses (lib/entitlements/
-- african-opportunity-access.ts): a client can read its own standing, never
-- write it.
--
-- Deviation from the plan doc's column list, explained: the plan lists
-- `reviewed_by uuid references auth.users(id)`, written by "an admin/service
-- role action". Kebu Record (the only admin surface that reviews anything
-- today — see app/admin/employer-reviews, lib/admin/admin-session.ts) is a
-- single shared team cookie, not a Supabase auth.users session; there is no
-- real per-admin auth.users id to put there (liguey_review_employer has the
-- same gap and solves it the same way: no reviewer-identity column at all,
-- just a note). reviewed_by is kept, nullable, for when admin identity
-- becomes a real auth.users row; reviewed_note carries the actual human
-- context in the meantime.
--
-- Slice 0 also narrows the plan's self-service "request" flow: this
-- migration ships eligibility + admin grant/suspend/deny (what Slice 1's
-- gate needs), not a business-facing "request this capability" UI/RLS insert
-- path. 'requested' stays a valid status for forward compatibility with that
-- later flow, but nothing here writes it.

create table public.business_capabilities (
  business_id uuid not null references public.businesses(id) on delete cascade,
  capability_key text not null check (capability_key in (
    'inventory_lots', 'recipe_lab', 'manufacturing', 'quality_control',
    'warehouse', 'procurement', 'product_gate', 'forecasting', 'recall_management'
  )),
  status text not null default 'requested' check (status in ('requested', 'active', 'suspended', 'denied')),
  requested_by uuid references auth.users(id) on delete set null,
  requested_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  reviewed_note text check (reviewed_note is null or char_length(trim(reviewed_note)) between 1 and 2000),
  eligibility_basis jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (business_id, capability_key)
);

alter table public.business_capabilities enable row level security;
revoke all on public.business_capabilities from public, anon, authenticated;
grant select on public.business_capabilities to authenticated;

-- "a business can see its own capability rows" — any active member, so
-- ordinary staff can see whether a gated feature is actually available to
-- them, same visibility level as e.g. retail_locations.
create policy business_capabilities_members_read
on public.business_capabilities for select to authenticated
using (exists (
  select 1 from public.business_members m
  where m.business_id = business_capabilities.business_id
    and m.user_id = (select auth.uid())
    and m.status = 'active'
));
-- Deliberately no insert/update/delete policy for `authenticated`: combined
-- with the blanket revoke above, only service_role (via the security-definer
-- function below) can ever move a row's status.

-- Eligibility precondition (§3): today's one real, populated classification
-- field. p_capability is accepted now so a future per-capability eligibility
-- rule (e.g. a vertical that only qualifies for 'warehouse', not
-- 'manufacturing') is a function-body change, not a schema/signature change;
-- today every listed capability shares the same category gate.
create function public.business_capability_eligible(p_business uuid, p_capability text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.businesses b
    where b.id = p_business
      and b.category in ('food', 'manufacturing', 'agriculture', 'health')
  )
$$;
revoke all on function public.business_capability_eligible(uuid, text) from public, anon;
grant execute on function public.business_capability_eligible(uuid, text) to authenticated, service_role;

-- The gate every Slice 1+ RPC and RLS policy calls. security definer + a
-- fixed search_path so it is safe to use inside other security-definer
-- functions and inside RLS USING/WITH CHECK clauses without re-granting
-- table access on business_capabilities itself.
create function public.business_has_capability(p_business uuid, p_capability text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.business_capabilities c
    where c.business_id = p_business and c.capability_key = p_capability and c.status = 'active'
  )
$$;
revoke all on function public.business_has_capability(uuid, text) from public, anon;
grant execute on function public.business_has_capability(uuid, text) to authenticated, service_role;

-- The only way a row's status ever changes. service_role-only (called from
-- app/api/admin/business-capabilities, gated by the Kebu Record admin
-- cookie — the same shape as liguey_review_employer). Granting 'active'
-- requires real eligibility; 'suspended'/'denied' do not (an admin must be
-- able to shut off a capability even if the business's category changed
-- later, without that being blocked by its own eligibility check).
create function public.grant_business_capability(p_business uuid, p_capability text, p_status text, p_note text default null)
returns public.business_capabilities
language plpgsql security definer set search_path = '' as $$
declare v_row public.business_capabilities;
begin
  if p_status not in ('active', 'suspended', 'denied') then
    raise exception 'A capability decision must be active, suspended, or denied.';
  end if;
  if p_status = 'active' and not public.business_capability_eligible(p_business, p_capability) then
    raise exception 'This business is not eligible for this capability.' using errcode = '42501';
  end if;
  insert into public.business_capabilities (business_id, capability_key, status, reviewed_at, reviewed_note, eligibility_basis)
  values (
    p_business, p_capability, p_status, clock_timestamp(), nullif(trim(coalesce(p_note, '')), ''),
    jsonb_build_object('category', (select category from public.businesses where id = p_business))
  )
  on conflict (business_id, capability_key) do update set
    status = excluded.status,
    reviewed_at = excluded.reviewed_at,
    reviewed_note = excluded.reviewed_note,
    eligibility_basis = excluded.eligibility_basis,
    updated_at = clock_timestamp()
  returning * into v_row;
  return v_row;
end $$;
revoke all on function public.grant_business_capability(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.grant_business_capability(uuid, text, text, text) to service_role;

notify pgrst, 'reload schema';
