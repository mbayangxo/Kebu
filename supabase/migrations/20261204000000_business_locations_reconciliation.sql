-- Kebu Food & Manufacturing Capabilities Plan, Slice 0 (reconciliation).
-- docs/product/KEBU-FOOD-MANUFACTURING-CAPABILITIES-PLAN.md §1/§4 identified two
-- incompatible "what is a physical place" models already in the codebase:
--   - retail_locations (20261125000100_yanmay_retail_locations.sql): a real
--     business_id-scoped row ("a store"), food/retail-named but generic in shape.
--   - pos_devices.project_id (20261129130100_kebu_pos_devices_and_staff.sql):
--     Kebu POS treats "a store" as a Shop *project*, with no reference to
--     retail_locations at all.
-- The plan's own recommendation (§4, "Prerequisite consolidation... do this once,
-- in Slice 0, before Inventory Lots") is concrete, not an open question, so this
-- migration implements it as written:
--   1. Generalize retail_locations -> business_locations, add location_type.
--   2. Add pos_devices.location_id (nullable) pointing at business_locations,
--      keep project_id for the Shop-site link, backfill best-effort for any
--      pre-existing device rows.
-- inventory_lots (the next migration) is built on business_locations, the one
-- canonical "physical place" table, not on retail_locations or on pos_devices'
-- project-as-store shape.

-- 1. Generalize retail_locations -> business_locations ---------------------
-- Not yet hosted anywhere (no production data), so a straight rename costs
-- nothing. ALTER TABLE RENAME preserves the table's OID, so every existing
-- constraint, index and RLS policy keeps working on the renamed table; only
-- the policy name is cosmetic, renamed below for readers of \d+ output.
alter table public.retail_locations rename to business_locations;
alter policy retail_locations_managers on public.business_locations rename to business_locations_managers;

alter table public.business_locations
  add column location_type text not null default 'retail'
    check (location_type in ('retail', 'kitchen', 'warehouse', 'ambient_zone', 'chilled_zone', 'frozen_zone'));

comment on table public.business_locations is
  'Canonical "a business has physical places" table. Was retail_locations '
  '(food/retail-only naming) before the Food & Manufacturing Capabilities '
  'Plan Slice 0 reconciliation; pos_devices.location_id (below) and '
  'inventory_lots.location_id both point here. Not a copy of pos_devices''s '
  'project-as-store model — see that column''s comment.';

-- 2. pos_devices gets a real link to the same canonical location ----------
-- Nullable and additive: project_id remains the authoritative Shop-site link
-- (a POS register still serves one Shop project), location_id is the new,
-- optional "which physical place is this register at" reference so
-- inventory_lots/future Warehouse code has one location concept to join
-- against instead of reading pos_devices.project_id directly.
alter table public.pos_devices
  add column location_id uuid references public.business_locations(id) on delete set null;
create index pos_devices_location_idx on public.pos_devices (location_id) where location_id is not null;

comment on column public.pos_devices.location_id is
  'Points at the canonical business_locations row for this register''s '
  'physical place. Nullable: a register enrolled before this column existed, '
  'or one whose business never created a business_locations row, has none. '
  'project_id (the Shop-site link) stays authoritative for checkout/catalog; '
  'this column is additive, read by Inventory Lots and later Warehouse code, '
  'never required by existing POS checkout paths.';

grant select (location_id) on public.pos_devices to authenticated;

-- Admin enrollment/revoke policies already require the project to belong to
-- the same business (pos_devices_admin_enroll); extend that same check to
-- location_id so a device can never be pointed at another business's place.
drop policy pos_devices_admin_enroll on public.pos_devices;
create policy pos_devices_admin_enroll on public.pos_devices for insert to authenticated with check (
  revoked_at is null and exists (
    select 1 from public.business_members m where m.business_id = pos_devices.business_id
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator')
  ) and exists (
    select 1 from public.projects p where p.id = pos_devices.project_id and p.business_id = pos_devices.business_id
  ) and (
    pos_devices.location_id is null or exists (
      select 1 from public.business_locations bl where bl.id = pos_devices.location_id and bl.business_id = pos_devices.business_id
    )
  )
);

-- Best-effort backfill for any pre-existing pos_devices row (there is none in
-- a fresh/unhosted database, but this keeps the migration correct for an
-- environment that already enrolled registers before this column existed).
-- One business_locations row per distinct (business_id, project_id) pair that
-- has no location_id yet; projects has no address/timezone of its own, so a
-- placeholder is used and surfaced plainly rather than guessed at. A founder
-- can rename/correct it afterwards from /business/[id]/retail like any other
-- business_locations row.
with backfill_targets as (
  select distinct d.business_id, d.project_id, p.title as project_title
  from public.pos_devices d
  join public.projects p on p.id = d.project_id
  where d.location_id is null
), inserted as (
  insert into public.business_locations (business_id, code, name, address, timezone, location_type)
  select
    t.business_id,
    'POS-' || upper(substr(replace(t.project_id::text, '-', ''), 1, 12)),
    coalesce(nullif(trim(t.project_title), ''), 'POS store') || ' (from POS enrollment)',
    'Address not yet set — update in Business > Retail locations',
    'Africa/Dakar',
    'retail'
  from backfill_targets t
  returning id, business_id, code
)
update public.pos_devices d
set location_id = i.id
from backfill_targets t
join inserted i on i.business_id = t.business_id and i.code = 'POS-' || upper(substr(replace(t.project_id::text, '-', ''), 1, 12))
where d.business_id = t.business_id and d.project_id = t.project_id and d.location_id is null;

notify pgrst, 'reload schema';
