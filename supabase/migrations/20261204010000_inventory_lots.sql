-- Kebu Food & Manufacturing Capabilities Plan, Slice 1 (Inventory Lots + recall trace).
-- docs/product/KEBU-FOOD-MANUFACTURING-CAPABILITIES-PLAN.md §4/§5. A lot is
-- received (purchased from a supplier) or produced; every quantity change is
-- an append-only ledger row in lot_movements, never an in-place update to a
-- lot's quantity — the same discipline shop_cart_stock_reservations/
-- lib/shop/stock.ts use for stock, applied here with an explicit movement
-- ledger instead of a mutable counter.
--
-- Deviations from the plan doc's exact schema, explained:
--   - No `remaining_quantity` COLUMN on inventory_lots. The plan's own words
--     are "maintained only via lot_movements, never written directly" — the
--     only way to make that literally true, with zero risk of the column
--     drifting from its ledger, is to not store it at all. Current quantity
--     is always `sum(lot_movements.quantity_delta)` for that lot, exposed by
--     lot_remaining_quantity()/inventory_lot_stock() below. Slice 1's data
--     volumes make a live SUM cheap; if that changes, a cache can be added
--     later without touching the ledger's meaning.
--   - No `source_batch_id` (-> production_batches). production_batches does
--     not exist until Slice 3 (Manufacturing). For this slice, "which other
--     lots were produced from this one" is a direct lot-to-lot link,
--     inventory_lot_sources(produced_lot_id, source_lot_id) — intentionally
--     shaped so Slice 3's batch_ingredient_consumption can supersede/feed it
--     without a breaking change: a batch's consumption rows are a strict
--     superset of what this table records today (which lot produced from
--     which, but not the batch that did it, its yield, or its packaging).
--   - suppliers is not a separate table yet (that's Slice 9, Procurement,
--     per the plan's own build order in §5) — supplier_name/supplier_lot_code
--     are plain text on the lot itself. Real, just not yet a managed
--     supplier directory.
--
-- RECALL TRACE SCOPE (be explicit, do not overstate): inventory_lot_recall_trace
-- below answers "which other lots were produced from this lot, and how much
-- of each is still on hand" — real, lot-to-lot only. It does NOT reach "which
-- customer orders contain this lot" — that needs order_line_lot_consumption,
-- which needs production_batches/Manufacturing (Slice 3) to exist first, per
-- the plan's own §5 ordering. The UI (app/business/[id]/inventory-lots) says
-- this plainly; this is not a placeholder standing in for a deeper trace.

create table public.inventory_lots (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  location_id uuid not null references public.business_locations(id) on delete restrict,
  product_id uuid not null references public.project_products(id) on delete restrict,
  lot_code text not null check (char_length(trim(lot_code)) between 1 and 60),
  source_type text not null check (source_type in ('purchased', 'produced')),
  supplier_name text check (supplier_name is null or char_length(trim(supplier_name)) between 1 and 160),
  supplier_lot_code text check (supplier_lot_code is null or char_length(trim(supplier_lot_code)) between 1 and 80),
  quantity_received numeric(14, 3) not null check (quantity_received > 0),
  unit_of_measure text not null check (char_length(trim(unit_of_measure)) between 1 and 20),
  unit_cost_cents integer check (unit_cost_cents is null or unit_cost_cents >= 0),
  received_at timestamptz not null default now(),
  production_date date,
  expires_at date,
  -- 'pending' is the only reachable value in this slice (no update path is
  -- granted below). Real approve/quarantine/reject transitions belong to
  -- Slice 5 (Quality Control, per the plan's build order) — left here as
  -- schema, not faked as a working workflow.
  quality_status text not null default 'pending' check (quality_status in ('pending', 'approved', 'quarantined', 'rejected')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (business_id, lot_code),
  check (source_type = 'produced' or (supplier_name is not null and char_length(trim(supplier_name)) > 0)),
  check (expires_at is null or received_at::date <= expires_at)
);
create index inventory_lots_business_idx on public.inventory_lots (business_id, received_at desc);
create index inventory_lots_product_idx on public.inventory_lots (product_id);
create index inventory_lots_expiring_idx on public.inventory_lots (business_id, expires_at) where expires_at is not null;

-- Append-only ledger. quantity_delta's sign matches movement_type:
-- receipt is always a gain, consumption/write_off are always a loss,
-- adjustment (a counted-stock correction) can go either way.
create table public.lot_movements (
  id uuid primary key default gen_random_uuid(),
  lot_id uuid not null references public.inventory_lots(id) on delete cascade,
  movement_type text not null check (movement_type in ('receipt', 'consumption', 'adjustment', 'write_off')),
  quantity_delta numeric(14, 3) not null check (quantity_delta <> 0),
  note text check (note is null or char_length(trim(note)) between 1 and 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (
    (movement_type = 'receipt' and quantity_delta > 0)
    or (movement_type in ('consumption', 'write_off') and quantity_delta < 0)
    or (movement_type = 'adjustment')
  )
);
create index lot_movements_lot_idx on public.lot_movements (lot_id, created_at);

-- "Which other lots were produced from this one" — see the module comment
-- above for why this is a direct lot-to-lot link rather than
-- batch_ingredient_consumption (Slice 3 doesn't exist yet).
create table public.inventory_lot_sources (
  produced_lot_id uuid not null references public.inventory_lots(id) on delete cascade,
  source_lot_id uuid not null references public.inventory_lots(id) on delete cascade,
  quantity_consumed numeric(14, 3) not null check (quantity_consumed > 0),
  unit_of_measure text not null check (char_length(trim(unit_of_measure)) between 1 and 20),
  created_at timestamptz not null default now(),
  primary key (produced_lot_id, source_lot_id),
  check (produced_lot_id <> source_lot_id)
);
create index inventory_lot_sources_source_idx on public.inventory_lot_sources (source_lot_id);

alter table public.inventory_lots enable row level security;
alter table public.lot_movements enable row level security;
alter table public.inventory_lot_sources enable row level security;
revoke all on public.inventory_lots, public.lot_movements, public.inventory_lot_sources from public, anon, authenticated;
-- No update/delete grant anywhere: lots are immutable once received (their
-- quality_status will get a real transition in Slice 5), and movements are
-- genuinely append-only — there is no statement that can mutate a quantity
-- in place, by design, matching the task's ledger discipline literally.
grant select, insert on public.inventory_lots to authenticated;
grant select, insert on public.lot_movements to authenticated;
grant select, insert on public.inventory_lot_sources to authenticated;

-- business_has_capability(...,'inventory_lots') gates every policy below —
-- a business without an active grant gets zero rows / a real RLS rejection
-- on write, not a merely-hidden UI button (see docs/product/
-- KEBU-FOOD-MANUFACTURING-CAPABILITIES-PLAN.md §3 and this migration's sibling,
-- 20261204000100_business_capabilities.sql).
create policy inventory_lots_read on public.inventory_lots for select to authenticated using (
  public.business_has_capability(inventory_lots.business_id, 'inventory_lots')
  and exists (
    select 1 from public.business_members m where m.business_id = inventory_lots.business_id
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
  )
);
create policy inventory_lots_insert on public.inventory_lots for insert to authenticated with check (
  public.business_has_capability(inventory_lots.business_id, 'inventory_lots')
  and exists (
    select 1 from public.business_members m where m.business_id = inventory_lots.business_id
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
  )
  and exists (select 1 from public.business_locations bl where bl.id = inventory_lots.location_id and bl.business_id = inventory_lots.business_id)
  and exists (select 1 from public.project_products pp where pp.id = inventory_lots.product_id and pp.business_id = inventory_lots.business_id)
);

create policy lot_movements_read on public.lot_movements for select to authenticated using (
  exists (
    select 1 from public.inventory_lots l where l.id = lot_movements.lot_id
      and public.business_has_capability(l.business_id, 'inventory_lots')
      and exists (
        select 1 from public.business_members m where m.business_id = l.business_id
          and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
      )
  )
);
create policy lot_movements_insert on public.lot_movements for insert to authenticated with check (
  exists (
    select 1 from public.inventory_lots l where l.id = lot_movements.lot_id
      and public.business_has_capability(l.business_id, 'inventory_lots')
      and exists (
        select 1 from public.business_members m where m.business_id = l.business_id
          and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
      )
  )
);

create policy inventory_lot_sources_read on public.inventory_lot_sources for select to authenticated using (
  exists (
    select 1 from public.inventory_lots pl where pl.id = inventory_lot_sources.produced_lot_id
      and public.business_has_capability(pl.business_id, 'inventory_lots')
      and exists (
        select 1 from public.business_members m where m.business_id = pl.business_id
          and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
      )
  )
);
create policy inventory_lot_sources_insert on public.inventory_lot_sources for insert to authenticated with check (
  exists (
    select 1 from public.inventory_lots pl join public.inventory_lots sl
        on sl.business_id = pl.business_id and sl.id = inventory_lot_sources.source_lot_id
      where pl.id = inventory_lot_sources.produced_lot_id
        and public.business_has_capability(pl.business_id, 'inventory_lots')
        and exists (
          select 1 from public.business_members m where m.business_id = pl.business_id
            and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
        )
  )
);

-- Current remaining quantity is always derived, never stored (see module
-- comment). security invoker: RLS on lot_movements still applies to the
-- caller, so this never leaks another business's ledger sum.
create function public.lot_remaining_quantity(p_lot uuid)
returns numeric
language sql stable security invoker set search_path = '' as $$
  select coalesce(sum(m.quantity_delta), 0) from public.lot_movements m where m.lot_id = p_lot
$$;
grant execute on function public.lot_remaining_quantity(uuid) to authenticated, service_role;

-- Record a received lot (purchased or produced) and its initial receipt
-- movement atomically, plus any inventory_lot_sources rows for a produced
-- lot's inputs. security invoker + its own explicit checks (clearer error
-- messages than a bare RLS rejection), but every insert it performs is still
-- subject to the RLS policies above — defense in depth, same pattern as
-- public.recover_shop_cart_attempt.
create function public.receive_inventory_lot(
  p_business uuid, p_location uuid, p_product uuid, p_lot_code text,
  p_source_type text, p_supplier_name text, p_supplier_lot_code text,
  p_quantity numeric, p_unit text, p_unit_cost_cents integer,
  p_received_at timestamptz, p_production_date date, p_expires_at date,
  p_produced_from jsonb default null
)
returns public.inventory_lots
language plpgsql security invoker set search_path = '' as $$
declare v_lot public.inventory_lots; v_src record;
begin
  if not exists (
    select 1 from public.business_members m where m.business_id = p_business and m.user_id = (select auth.uid())
      and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
  ) then
    raise exception 'Not authorized to receive inventory for this business.' using errcode = '42501';
  end if;
  if not public.business_has_capability(p_business, 'inventory_lots') then
    raise exception 'This business does not have the Inventory Lots capability.' using errcode = '42501';
  end if;

  insert into public.inventory_lots (
    business_id, location_id, product_id, lot_code, source_type, supplier_name, supplier_lot_code,
    quantity_received, unit_of_measure, unit_cost_cents, received_at, production_date, expires_at, created_by
  ) values (
    p_business, p_location, p_product, p_lot_code, p_source_type, p_supplier_name, p_supplier_lot_code,
    p_quantity, p_unit, p_unit_cost_cents, coalesce(p_received_at, now()), p_production_date, p_expires_at, (select auth.uid())
  ) returning * into v_lot;

  insert into public.lot_movements (lot_id, movement_type, quantity_delta, note, created_by)
  values (v_lot.id, 'receipt', p_quantity, 'Initial receipt', (select auth.uid()));

  if p_produced_from is not null then
    for v_src in select * from jsonb_to_recordset(p_produced_from) as x(source_lot_id uuid, quantity_consumed numeric, unit_of_measure text)
    loop
      if v_src.source_lot_id is null or v_src.quantity_consumed is null or v_src.quantity_consumed <= 0 then
        raise exception 'Each source lot needs a positive quantity consumed.';
      end if;
      insert into public.inventory_lot_sources (produced_lot_id, source_lot_id, quantity_consumed, unit_of_measure)
      values (v_lot.id, v_src.source_lot_id, v_src.quantity_consumed, coalesce(v_src.unit_of_measure, p_unit));
    end loop;
  end if;

  return v_lot;
end $$;
revoke all on function public.receive_inventory_lot(uuid, uuid, uuid, text, text, text, text, numeric, text, integer, timestamptz, date, date, jsonb) from public, anon;
grant execute on function public.receive_inventory_lot(uuid, uuid, uuid, text, text, text, text, numeric, text, integer, timestamptz, date, date, jsonb) to authenticated;

-- Record a consumption / stock-count adjustment / write-off against a lot.
-- 'receipt' is deliberately excluded (only receive_inventory_lot creates
-- those, tied 1:1 to a lot's creation). An advisory lock keyed on the lot id
-- serializes concurrent movements on the same lot so two simultaneous
-- write-offs cannot both read a stale "remaining" total and overdraw it —
-- there is no stock_qty row on inventory_lots to SELECT ... FOR UPDATE, so
-- the lock itself is the serialization point, same role pg_advisory_xact_lock
-- plays in other atomic RPCs in this codebase (e.g. recover_shop_cart_attempt).
create function public.record_lot_movement(p_business uuid, p_lot uuid, p_movement_type text, p_quantity numeric, p_note text default null)
returns public.lot_movements
language plpgsql security invoker set search_path = '' as $$
declare v_row public.lot_movements; v_delta numeric; v_remaining numeric;
begin
  if p_movement_type not in ('consumption', 'adjustment', 'write_off') then
    raise exception 'Unsupported movement type for this action.';
  end if;
  if p_quantity is null or p_quantity = 0 then
    raise exception 'Quantity must not be zero.';
  end if;
  if not exists (
    select 1 from public.business_members m where m.business_id = p_business and m.user_id = (select auth.uid())
      and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
  ) then
    raise exception 'Not authorized to record inventory movements for this business.' using errcode = '42501';
  end if;
  if not public.business_has_capability(p_business, 'inventory_lots') then
    raise exception 'This business does not have the Inventory Lots capability.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.inventory_lots l where l.id = p_lot and l.business_id = p_business) then
    raise exception 'Lot not found for this business.';
  end if;

  v_delta := case when p_movement_type = 'adjustment' then p_quantity else -abs(p_quantity) end;

  perform pg_advisory_xact_lock(hashtextextended('lot-movement:' || p_lot::text, 0));
  select coalesce(sum(quantity_delta), 0) into v_remaining from public.lot_movements where lot_id = p_lot;
  if v_remaining + v_delta < 0 then
    raise exception 'This would take the lot below zero remaining quantity.' using errcode = '23514';
  end if;

  insert into public.lot_movements (lot_id, movement_type, quantity_delta, note, created_by)
  values (p_lot, p_movement_type, v_delta, nullif(trim(coalesce(p_note, '')), ''), (select auth.uid()))
  returning * into v_row;
  return v_row;
end $$;
revoke all on function public.record_lot_movement(uuid, uuid, text, numeric, text) from public, anon;
grant execute on function public.record_lot_movement(uuid, uuid, text, numeric, text) to authenticated;

-- project_products' own RLS ("Owners manage project_products",
-- supabase/migrations_archive/legacy/022_site_products_and_create_designs.sql)
-- only lets the project's owner_id read it — not business members generally.
-- The existing codebase already solves this the same way for the same reason
-- (public.retail_recipe_catalog, 20261126000400_yanmay_recipe_catalog_reads.sql):
-- a security-definer function that does its own business_members role check
-- instead of relying on project_products' owner-only policy. Needed so an
-- administrator/store_manager who isn't the website's original creator can
-- still see which products exist to receive a lot against.
create function public.inventory_lot_eligible_products(p_business uuid)
returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select distinct p.id, p.name
  from public.project_products p
  join public.projects j on j.id = p.project_id
  where j.business_id = p_business
    and exists (
      select 1 from public.business_members m where m.business_id = p_business
        and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
    )
  order by p.name
$$;
revoke all on function public.inventory_lot_eligible_products(uuid) from public, anon;
grant execute on function public.inventory_lot_eligible_products(uuid) to authenticated;

-- Current lot stock, one row per lot, remaining quantity derived live.
-- security invoker: RLS on inventory_lots/business_locations/project_products
-- filters this to the caller's own business.
create function public.inventory_lot_stock(p_business uuid)
returns table (
  lot_id uuid, lot_code text, product_id uuid, product_name text,
  location_id uuid, location_name text, source_type text,
  quantity_received numeric, unit_of_measure text, remaining_quantity numeric,
  received_at timestamptz, expires_at date, quality_status text
)
language sql stable security invoker set search_path = '' as $$
  select l.id, l.lot_code, l.product_id, p.name, l.location_id, bl.name,
    l.source_type, l.quantity_received, l.unit_of_measure,
    coalesce((select sum(m.quantity_delta) from public.lot_movements m where m.lot_id = l.id), 0),
    l.received_at, l.expires_at, l.quality_status
  from public.inventory_lots l
  join public.project_products p on p.id = l.product_id
  join public.business_locations bl on bl.id = l.location_id
  where l.business_id = p_business
  order by l.expires_at nulls last, l.received_at desc
$$;
grant execute on function public.inventory_lot_stock(uuid) to authenticated;

-- RECALL TRACE — lot-to-lot only (see module comment for exact scope). Walks
-- inventory_lot_sources forward from p_lot: every lot produced from it,
-- transitively (a produced lot can itself be a later source), each with its
-- current remaining quantity and location. depth 0 is the traced lot itself.
create function public.inventory_lot_recall_trace(p_business uuid, p_lot uuid)
returns table (
  lot_id uuid, lot_code text, product_id uuid, product_name text,
  location_id uuid, location_name text, depth integer,
  remaining_quantity numeric, unit_of_measure text
)
language sql stable security invoker set search_path = '' as $$
  with recursive downstream as (
    select l.id as lot_id, l.lot_code, l.product_id, l.location_id, l.unit_of_measure, 0 as depth
    from public.inventory_lots l
    where l.id = p_lot and l.business_id = p_business
    union all
    select pl.id, pl.lot_code, pl.product_id, pl.location_id, pl.unit_of_measure, d.depth + 1
    from public.inventory_lot_sources src
    join public.inventory_lots pl on pl.id = src.produced_lot_id and pl.business_id = p_business
    join downstream d on d.lot_id = src.source_lot_id
  )
  select d.lot_id, d.lot_code, d.product_id, p.name, d.location_id, bl.name, d.depth,
    coalesce((select sum(m.quantity_delta) from public.lot_movements m where m.lot_id = d.lot_id), 0),
    d.unit_of_measure
  from downstream d
  join public.project_products p on p.id = d.product_id
  join public.business_locations bl on bl.id = d.location_id
  order by d.depth, d.lot_code
$$;
grant execute on function public.inventory_lot_recall_trace(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
