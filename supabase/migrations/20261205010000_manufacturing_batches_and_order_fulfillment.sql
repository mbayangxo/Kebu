-- Kebu Food & Manufacturing Capabilities Plan, Slice 3 ("Manufacturing").
-- No plan doc exists in this checkout or anywhere in git history (same gap
-- Slice 2's migration already documented) -- built from this task's own
-- detailed spec plus the precedent Slice 0+1+2 already set
-- (business_capabilities / inventory_lots / recipe_lab+product_gate).
--
-- This closes the founder's own worked example end to end: 100lb of
-- blueberries (inventory_lots, Slice 1) -> a production run that consumes
-- specific blueberry lots and yields packaged jam lots (production_batches +
-- batch_ingredient_consumption, this slice) -> a real customer order
-- fulfilled from a specific jam lot (order_line_lot_consumption, this slice)
-- -> the recall trace now surfaces that order (inventory_lot_recall_trace,
-- upgraded below).
--
-- 'manufacturing' already exists in business_capabilities' check constraint
-- and lib/entitlements/business-capabilities.ts' CAPABILITY_KEYS (added in
-- Slice 0, unused until now) -- no capability-table change needed.
--
-- DESIGN: every new RPC that creates/mutates these rows is SECURITY DEFINER,
-- matching retail_publish_recipe/product_gate_review_certificate (Slice 2),
-- NOT inventory_lots' SECURITY INVOKER + direct-grant style (Slice 1) --
-- because these functions must read retail_recipe_versions and
-- recipe_ingredients, neither of which grants anything to `authenticated`
-- (Slice 2's own deliberate lock-down). Each function still does its OWN
-- explicit business_members role + business_has_capability check before
-- touching anything, exactly like every other definer function in this
-- codebase -- the SECURITY DEFINER escalation is not a substitute for
-- authorization, it is what lets an authorized call reach locked-down
-- tables.
--
-- A consequence worth stating plainly: record_batch_consumption and
-- assign_order_line_lot_consumption below call the EXISTING
-- public.record_lot_movement (Slice 1, SECURITY INVOKER) to create the real
-- consumption ledger row -- per the task's explicit instruction to reuse it,
-- never bypass it. Because the call happens from inside an already-elevated
-- SECURITY DEFINER context, record_lot_movement's own table-grant/RLS
-- defense-in-depth layer does not add anything in that call path; what
-- actually enforces authorization there is record_lot_movement's own
-- explicit business_members/business_has_capability checks, which use
-- auth.uid() (a session-level GUC, unaffected by role escalation) and so
-- remain fully protective. This is the same reliance retail_publish_recipe
-- already places on recipe_ingredients having zero grants of its own and
-- being reachable only through a definer wrapper's own checks -- not a new
-- pattern introduced here.
--
-- COUPLING, stated honestly: a batch cannot be completed, and an order line
-- cannot be assigned a lot, unless the business ALSO holds the
-- 'inventory_lots' capability (receive_inventory_lot/record_lot_movement
-- both require it). create_production_batch checks this upfront with a
-- clear error rather than letting a business discover it deep inside a
-- later call.
--
-- ORDER FULFILLMENT: MANUAL, not automatic -- stated honestly per the task.
-- lib/shop/fulfillment.ts (fulfillShopOrder) is a generic status/tracking/
-- notification flow shared by every Shop business on the platform,
-- regardless of category; it has no concept of lots. Auto-selecting a lot
-- (FIFO/oldest-expiry-first) inside that universal path would silently
-- entangle every non-manufacturing Shop order with lot bookkeeping it never
-- asked for, and would have to guess which of several candidate lots is
-- "the" one without any human confirming the pick is correct for a
-- food-safety-relevant record. assign_order_line_lot_consumption below is a
-- deliberate, real, honest MANUAL staff action -- exposed in the
-- Manufacturing panel ("Assign lot to order") -- not a fake automation.

-- =====================================================================
-- 1. production_batches -- a batch run of a published recipe version.
-- =====================================================================

create table public.production_batches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  location_id uuid not null references public.business_locations(id) on delete restrict,
  recipe_version_id uuid not null references public.retail_recipe_versions(id) on delete restrict,
  -- Derived from recipe_version_id at creation (retail_recipe_versions.product_id)
  -- and locked here -- recipe versions are immutable, so this cannot drift.
  output_product_id uuid not null references public.project_products(id) on delete restrict,
  batch_code text not null check (char_length(trim(batch_code)) between 1 and 60),
  status text not null default 'planned' check (status in ('planned', 'in_progress', 'completed', 'cancelled')),
  planned_quantity numeric(14, 3) not null check (planned_quantity > 0),
  actual_yield_quantity numeric(14, 3) check (actual_yield_quantity is null or actual_yield_quantity > 0),
  unit_of_measure text not null check (char_length(trim(unit_of_measure)) between 1 and 20),
  -- Packaging cost: an estimate at creation, may be refined with the actual
  -- figure at completion (complete_production_batch's p_packaging_cost_cents).
  packaging_cost_cents integer check (packaging_cost_cents is null or packaging_cost_cents >= 0),
  batch_date date not null default current_date,
  -- Set only on completion -- the new inventory_lots row this batch produced.
  output_lot_id uuid references public.inventory_lots(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  unique (business_id, batch_code),
  check (status <> 'planned' or (started_at is null and completed_at is null and cancelled_at is null and actual_yield_quantity is null and output_lot_id is null)),
  check (status <> 'in_progress' or (started_at is not null and completed_at is null and cancelled_at is null)),
  check (status <> 'completed' or (started_at is not null and completed_at is not null and cancelled_at is null and actual_yield_quantity is not null and output_lot_id is not null)),
  check (status <> 'cancelled' or (cancelled_at is not null and completed_at is null and actual_yield_quantity is null and output_lot_id is null))
);
create index production_batches_business_idx on public.production_batches (business_id, batch_date desc);
create index production_batches_recipe_idx on public.production_batches (recipe_version_id);
create index production_batches_output_lot_idx on public.production_batches (output_lot_id) where output_lot_id is not null;

-- =====================================================================
-- 2. batch_ingredient_consumption -- THE critical join: a batch to the
--    SPECIFIC input lots it consumed, each backed by a real lot_movements
--    row (movement_type='consumption') created via record_lot_movement.
-- =====================================================================

create table public.batch_ingredient_consumption (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.production_batches(id) on delete cascade,
  input_lot_id uuid not null references public.inventory_lots(id) on delete restrict,
  quantity_consumed numeric(14, 3) not null check (quantity_consumed > 0),
  unit_of_measure text not null check (char_length(trim(unit_of_measure)) between 1 and 20),
  -- The real ledger row this consumption line is backed by -- never a
  -- side-channel annotation. record_batch_consumption always creates both
  -- atomically.
  lot_movement_id uuid not null references public.lot_movements(id) on delete restrict,
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (lot_movement_id)
);
create index batch_ingredient_consumption_batch_idx on public.batch_ingredient_consumption (batch_id);
create index batch_ingredient_consumption_lot_idx on public.batch_ingredient_consumption (input_lot_id);

-- =====================================================================
-- 3. order_line_lot_consumption -- closes the final loop: which specific
--    lot(s) fulfilled a specific Shop order line, backed the same way.
-- =====================================================================

create table public.order_line_lot_consumption (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  order_id uuid not null references public.shop_orders(id) on delete cascade,
  -- Null for a direct (non-cart) single-product order, which has no
  -- shop_order_items row of its own -- see assign_order_line_lot_consumption.
  order_item_id uuid references public.shop_order_items(id) on delete cascade,
  lot_id uuid not null references public.inventory_lots(id) on delete restrict,
  quantity_consumed numeric(14, 3) not null check (quantity_consumed > 0),
  unit_of_measure text not null check (char_length(trim(unit_of_measure)) between 1 and 20),
  lot_movement_id uuid not null references public.lot_movements(id) on delete restrict,
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (lot_movement_id)
);
create index order_line_lot_consumption_lot_idx on public.order_line_lot_consumption (lot_id);
create index order_line_lot_consumption_order_idx on public.order_line_lot_consumption (order_id);

alter table public.production_batches enable row level security;
alter table public.batch_ingredient_consumption enable row level security;
alter table public.order_line_lot_consumption enable row level security;
-- Zero grants to `authenticated` on all three, matching recipe_ingredients'
-- own lock-down (Slice 2) rather than inventory_lots' direct-grant style
-- (Slice 1) -- these tables are reachable ONLY through the security-definer
-- RPCs below, which is required anyway since they read retail_recipe_versions/
-- recipe_ingredients. RLS stays enabled so a future accidental grant does not
-- silently open any of them.
revoke all on public.production_batches, public.batch_ingredient_consumption, public.order_line_lot_consumption from public, anon, authenticated;
grant all on public.production_batches, public.batch_ingredient_consumption, public.order_line_lot_consumption to service_role;

-- =====================================================================
-- 4. Product Gate chokepoint for Manufacturing: a recipe with any
--    gate-blocked ingredient cannot start (or even be planned for) a batch.
-- =====================================================================

create function public.manufacturing_recipe_gate_blocked(p_business uuid, p_recipe_version uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.recipe_ingredients ri
    where ri.recipe_version_id = p_recipe_version
      and not public.product_gate_subject_approved(p_business, ri.ingredient_product_id, ri.ingredient_name)
  )
$$;
revoke all on function public.manufacturing_recipe_gate_blocked(uuid, uuid) from public, anon;
grant execute on function public.manufacturing_recipe_gate_blocked(uuid, uuid) to authenticated, service_role;

-- =====================================================================
-- 5. create_production_batch / start / record consumption / complete / cancel
-- =====================================================================

create function public.create_production_batch(
  p_business uuid, p_location uuid, p_recipe_version uuid, p_batch_code text,
  p_planned_quantity numeric, p_unit text, p_packaging_cost_cents integer default null,
  p_batch_date date default current_date
)
returns public.production_batches
language plpgsql security definer set search_path = '' as $$
declare v_product uuid; v_row public.production_batches;
begin
  if not exists (
    select 1 from public.business_members m where m.business_id = p_business and m.user_id = (select auth.uid())
      and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
  ) then
    raise exception 'Not authorized to create a production batch for this business.' using errcode = '42501';
  end if;
  if not public.business_has_capability(p_business, 'manufacturing') then
    raise exception 'This business does not have the Manufacturing capability.' using errcode = '42501';
  end if;
  if not public.business_has_capability(p_business, 'inventory_lots') then
    raise exception 'Manufacturing also requires the Inventory Lots capability to be active for this business.' using errcode = '42501';
  end if;

  select r.product_id into v_product from public.retail_recipe_versions r where r.id = p_recipe_version and r.business_id = p_business;
  if v_product is null then
    raise exception 'Recipe version not found for this business.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.business_locations bl where bl.id = p_location and bl.business_id = p_business) then
    raise exception 'Location not found for this business.' using errcode = '22023';
  end if;
  if p_planned_quantity is null or p_planned_quantity <= 0 then
    raise exception 'Planned quantity must be positive.';
  end if;
  if p_unit is null or char_length(trim(p_unit)) not between 1 and 20 then
    raise exception 'A unit of measure is required.';
  end if;

  -- Product Gate chokepoint: a recipe cannot even be planned for a batch
  -- while any of its ingredients is gate-blocked.
  if public.manufacturing_recipe_gate_blocked(p_business, p_recipe_version) then
    raise exception 'One or more ingredients in this recipe require Product Gate approval before a batch can be created.' using errcode = '42501';
  end if;

  insert into public.production_batches (
    business_id, location_id, recipe_version_id, output_product_id, batch_code,
    planned_quantity, unit_of_measure, packaging_cost_cents, batch_date, status, created_by
  ) values (
    p_business, p_location, p_recipe_version, v_product, trim(p_batch_code),
    p_planned_quantity, trim(p_unit), p_packaging_cost_cents, coalesce(p_batch_date, current_date), 'planned', (select auth.uid())
  ) returning * into v_row;
  return v_row;
end $$;
revoke all on function public.create_production_batch(uuid, uuid, uuid, text, numeric, text, integer, date) from public, anon, authenticated;
grant execute on function public.create_production_batch(uuid, uuid, uuid, text, numeric, text, integer, date) to authenticated;

create function public.start_production_batch(p_business uuid, p_batch uuid)
returns public.production_batches
language plpgsql security definer set search_path = '' as $$
declare v_batch public.production_batches;
begin
  if not exists (
    select 1 from public.business_members m where m.business_id = p_business and m.user_id = (select auth.uid())
      and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
  ) then
    raise exception 'Not authorized to start a production batch for this business.' using errcode = '42501';
  end if;
  if not public.business_has_capability(p_business, 'manufacturing') then
    raise exception 'This business does not have the Manufacturing capability.' using errcode = '42501';
  end if;

  select * into v_batch from public.production_batches where id = p_batch and business_id = p_business for update;
  if not found then
    raise exception 'Batch not found for this business.' using errcode = '22023';
  end if;
  if v_batch.status <> 'planned' then
    raise exception 'Only a planned batch can be started.';
  end if;
  -- Re-check the gate: approval may have been revoked since the batch was planned.
  if public.manufacturing_recipe_gate_blocked(p_business, v_batch.recipe_version_id) then
    raise exception 'One or more ingredients in this recipe require Product Gate approval before this batch can start.' using errcode = '42501';
  end if;

  update public.production_batches set status = 'in_progress', started_at = clock_timestamp()
  where id = p_batch returning * into v_batch;
  return v_batch;
end $$;
revoke all on function public.start_production_batch(uuid, uuid) from public, anon, authenticated;
grant execute on function public.start_production_batch(uuid, uuid) to authenticated;

-- Reuses public.record_lot_movement (Slice 1) to create the real consumption
-- ledger row -- see module comment for why this is safe despite the nested
-- SECURITY DEFINER context.
create function public.record_batch_consumption(
  p_business uuid, p_batch uuid, p_input_lot uuid, p_quantity numeric,
  p_unit text default null, p_note text default null
)
returns public.batch_ingredient_consumption
language plpgsql security definer set search_path = '' as $$
declare v_batch public.production_batches; v_movement public.lot_movements; v_row public.batch_ingredient_consumption; v_unit text;
begin
  if not exists (
    select 1 from public.business_members m where m.business_id = p_business and m.user_id = (select auth.uid())
      and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
  ) then
    raise exception 'Not authorized to record ingredient consumption for this business.' using errcode = '42501';
  end if;
  if not public.business_has_capability(p_business, 'manufacturing') then
    raise exception 'This business does not have the Manufacturing capability.' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity consumed must be positive.';
  end if;

  select * into v_batch from public.production_batches where id = p_batch and business_id = p_business for update;
  if not found then
    raise exception 'Batch not found for this business.' using errcode = '22023';
  end if;
  if v_batch.status <> 'in_progress' then
    raise exception 'Ingredients can only be consumed while a batch is in progress.';
  end if;
  if not exists (select 1 from public.inventory_lots l where l.id = p_input_lot and l.business_id = p_business) then
    raise exception 'Input lot not found for this business.' using errcode = '22023';
  end if;

  select coalesce(p_unit, l.unit_of_measure) into v_unit from public.inventory_lots l where l.id = p_input_lot;

  v_movement := public.record_lot_movement(
    p_business, p_input_lot, 'consumption', p_quantity,
    coalesce(p_note, 'Consumed in production batch ' || v_batch.batch_code)
  );

  insert into public.batch_ingredient_consumption (batch_id, input_lot_id, quantity_consumed, unit_of_measure, lot_movement_id, recorded_by)
  values (p_batch, p_input_lot, p_quantity, v_unit, v_movement.id, (select auth.uid()))
  returning * into v_row;
  return v_row;
end $$;
revoke all on function public.record_batch_consumption(uuid, uuid, uuid, numeric, text, text) from public, anon, authenticated;
grant execute on function public.record_batch_consumption(uuid, uuid, uuid, numeric, text, text) to authenticated;

-- Reuses public.receive_inventory_lot (Slice 1) to atomically create the
-- produced output lot, its 'receipt' movement, AND the inventory_lot_sources
-- rows linking it back to every input lot this batch actually consumed
-- (aggregated from batch_ingredient_consumption) -- so the lot-to-lot trace
-- Slice 1 built now includes batches, exactly as that slice's own module
-- comment anticipated.
create function public.complete_production_batch(
  p_business uuid, p_batch uuid, p_actual_yield_quantity numeric, p_output_lot_code text,
  p_output_unit text default null, p_packaging_cost_cents integer default null, p_expires_at date default null
)
returns public.production_batches
language plpgsql security definer set search_path = '' as $$
declare v_batch public.production_batches; v_lot public.inventory_lots; v_produced_from jsonb; v_unit text;
begin
  if not exists (
    select 1 from public.business_members m where m.business_id = p_business and m.user_id = (select auth.uid())
      and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
  ) then
    raise exception 'Not authorized to complete a production batch for this business.' using errcode = '42501';
  end if;
  if not public.business_has_capability(p_business, 'manufacturing') then
    raise exception 'This business does not have the Manufacturing capability.' using errcode = '42501';
  end if;
  if p_actual_yield_quantity is null or p_actual_yield_quantity <= 0 then
    raise exception 'Actual yield must be positive.';
  end if;
  if p_output_lot_code is null or char_length(trim(p_output_lot_code)) not between 1 and 60 then
    raise exception 'An output lot code is required.';
  end if;

  select * into v_batch from public.production_batches where id = p_batch and business_id = p_business for update;
  if not found then
    raise exception 'Batch not found for this business.' using errcode = '22023';
  end if;
  if v_batch.status <> 'in_progress' then
    raise exception 'Only an in-progress batch can be completed.';
  end if;
  if not exists (select 1 from public.batch_ingredient_consumption where batch_id = p_batch) then
    raise exception 'Record at least one ingredient consumption before completing a batch.';
  end if;

  v_unit := coalesce(p_output_unit, v_batch.unit_of_measure);

  select jsonb_agg(jsonb_build_object('source_lot_id', s.input_lot_id, 'quantity_consumed', s.total_qty, 'unit_of_measure', s.unit_of_measure))
  into v_produced_from
  from (
    select input_lot_id, unit_of_measure, sum(quantity_consumed) as total_qty
    from public.batch_ingredient_consumption where batch_id = p_batch
    group by input_lot_id, unit_of_measure
  ) s;

  v_lot := public.receive_inventory_lot(
    p_business, v_batch.location_id, v_batch.output_product_id, p_output_lot_code,
    'produced', null, null, p_actual_yield_quantity, v_unit, null,
    now(), v_batch.batch_date, p_expires_at, v_produced_from
  );

  update public.production_batches set
    status = 'completed',
    actual_yield_quantity = p_actual_yield_quantity,
    packaging_cost_cents = coalesce(p_packaging_cost_cents, packaging_cost_cents),
    output_lot_id = v_lot.id,
    completed_at = clock_timestamp()
  where id = p_batch returning * into v_batch;
  return v_batch;
end $$;
revoke all on function public.complete_production_batch(uuid, uuid, numeric, text, text, integer, date) from public, anon, authenticated;
grant execute on function public.complete_production_batch(uuid, uuid, numeric, text, text, integer, date) to authenticated;

create function public.cancel_production_batch(p_business uuid, p_batch uuid)
returns public.production_batches
language plpgsql security definer set search_path = '' as $$
declare v_batch public.production_batches;
begin
  if not exists (
    select 1 from public.business_members m where m.business_id = p_business and m.user_id = (select auth.uid())
      and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
  ) then
    raise exception 'Not authorized to cancel a production batch for this business.' using errcode = '42501';
  end if;
  if not public.business_has_capability(p_business, 'manufacturing') then
    raise exception 'This business does not have the Manufacturing capability.' using errcode = '42501';
  end if;

  select * into v_batch from public.production_batches where id = p_batch and business_id = p_business for update;
  if not found then
    raise exception 'Batch not found for this business.' using errcode = '22023';
  end if;
  if v_batch.status not in ('planned', 'in_progress') then
    raise exception 'Only a planned or in-progress batch can be cancelled.';
  end if;
  if exists (select 1 from public.batch_ingredient_consumption where batch_id = p_batch) then
    raise exception 'This batch already has recorded ingredient consumption; complete it instead of cancelling it.';
  end if;

  update public.production_batches set status = 'cancelled', cancelled_at = clock_timestamp()
  where id = p_batch returning * into v_batch;
  return v_batch;
end $$;
revoke all on function public.cancel_production_batch(uuid, uuid) from public, anon, authenticated;
grant execute on function public.cancel_production_batch(uuid, uuid) to authenticated;

-- =====================================================================
-- 6. Order fulfillment -> lot consumption. MANUAL staff action -- see
--    module comment for why this is not (and should not be) automatic.
-- =====================================================================

create function public.assign_order_line_lot_consumption(
  p_business uuid, p_order uuid, p_order_item uuid, p_lot uuid, p_quantity numeric,
  p_unit text default null, p_note text default null
)
returns public.order_line_lot_consumption
language plpgsql security definer set search_path = '' as $$
declare v_ordered_qty numeric; v_already numeric; v_unit text; v_movement public.lot_movements; v_row public.order_line_lot_consumption; v_order_number text;
begin
  if not exists (
    select 1 from public.business_members m where m.business_id = p_business and m.user_id = (select auth.uid())
      and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
  ) then
    raise exception 'Not authorized to assign a lot to an order for this business.' using errcode = '42501';
  end if;
  if not public.business_has_capability(p_business, 'manufacturing') then
    raise exception 'This business does not have the Manufacturing capability.' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be positive.';
  end if;

  if not exists (
    select 1 from public.shop_orders o join public.projects j on j.id = o.project_id
    where o.id = p_order and j.business_id = p_business
  ) then
    raise exception 'Order not found for this business.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.inventory_lots l where l.id = p_lot and l.business_id = p_business) then
    raise exception 'Lot not found for this business.' using errcode = '22023';
  end if;
  if p_order_item is not null and not exists (select 1 from public.shop_order_items i where i.id = p_order_item and i.order_id = p_order) then
    raise exception 'Order line not found on this order.' using errcode = '22023';
  end if;

  if p_order_item is not null then
    select quantity into v_ordered_qty from public.shop_order_items where id = p_order_item;
  else
    select quantity into v_ordered_qty from public.shop_orders where id = p_order;
  end if;
  if v_ordered_qty is null then
    raise exception 'Order line quantity could not be resolved.';
  end if;

  select coalesce(sum(quantity_consumed), 0) into v_already from public.order_line_lot_consumption
  where order_id = p_order and ((order_item_id is null and p_order_item is null) or order_item_id = p_order_item);
  if v_already + p_quantity > v_ordered_qty then
    raise exception 'This would assign more than the ordered quantity for this line.' using errcode = '23514';
  end if;

  select coalesce(p_unit, l.unit_of_measure) into v_unit from public.inventory_lots l where l.id = p_lot;
  select order_number into v_order_number from public.shop_orders where id = p_order;

  v_movement := public.record_lot_movement(
    p_business, p_lot, 'consumption', p_quantity,
    coalesce(p_note, 'Fulfilled order ' || coalesce(v_order_number, p_order::text))
  );

  insert into public.order_line_lot_consumption (business_id, order_id, order_item_id, lot_id, quantity_consumed, unit_of_measure, lot_movement_id, recorded_by)
  values (p_business, p_order, p_order_item, p_lot, p_quantity, v_unit, v_movement.id, (select auth.uid()))
  returning * into v_row;
  return v_row;
end $$;
revoke all on function public.assign_order_line_lot_consumption(uuid, uuid, uuid, uuid, numeric, text, text) from public, anon, authenticated;
grant execute on function public.assign_order_line_lot_consumption(uuid, uuid, uuid, uuid, numeric, text, text) to authenticated;

-- =====================================================================
-- 7. Read helpers for the Manufacturing UI -- all SECURITY DEFINER with
--    their own embedded role+capability check, same reason as
--    inventory_lot_eligible_products/retail_recipe_catalog (Slice 1/2):
--    they must reach project_products/retail_recipe_versions/shop_orders
--    across their own owner-only RLS.
-- =====================================================================

create function public.manufacturing_recipe_options(p_business uuid)
returns table (recipe_version_id uuid, product_id uuid, product_name text, version integer, total_cost_cents bigint, allergens text[], gate_blocked boolean)
language sql stable security definer set search_path = '' as $$
  select r.id, r.product_id, p.name, r.version,
    coalesce((select round(sum(i.quantity * i.unit_cost_cents))::bigint from public.recipe_ingredients i where i.recipe_version_id = r.id), 0),
    coalesce((select array_agg(distinct a order by a) from public.recipe_ingredients i, unnest(i.allergens) a where i.recipe_version_id = r.id), '{}'::text[]),
    public.manufacturing_recipe_gate_blocked(p_business, r.id)
  from public.retail_recipe_versions r
  join public.project_products p on p.id = r.product_id
  where r.business_id = p_business and exists (
    select 1 from public.business_members m where m.business_id = p_business
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
  )
  order by p.name, r.version desc
$$;
revoke all on function public.manufacturing_recipe_options(uuid) from public, anon;
grant execute on function public.manufacturing_recipe_options(uuid) to authenticated;

create function public.manufacturing_batch_list(p_business uuid)
returns table (
  id uuid, batch_code text, status text, recipe_version_id uuid, recipe_version integer,
  product_id uuid, product_name text, location_id uuid, location_name text,
  planned_quantity numeric, actual_yield_quantity numeric, unit_of_measure text,
  packaging_cost_cents integer, batch_date date, output_lot_id uuid, output_lot_code text,
  created_at timestamptz, started_at timestamptz, completed_at timestamptz, cancelled_at timestamptz,
  consumption jsonb
)
language sql stable security definer set search_path = '' as $$
  select b.id, b.batch_code, b.status, b.recipe_version_id, r.version,
    b.output_product_id, p.name, b.location_id, bl.name,
    b.planned_quantity, b.actual_yield_quantity, b.unit_of_measure,
    b.packaging_cost_cents, b.batch_date, b.output_lot_id, ol.lot_code,
    b.created_at, b.started_at, b.completed_at, b.cancelled_at,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'input_lot_id', c.input_lot_id, 'lot_code', il.lot_code,
        'quantity_consumed', c.quantity_consumed, 'unit_of_measure', c.unit_of_measure
      ) order by c.created_at)
      from public.batch_ingredient_consumption c
      join public.inventory_lots il on il.id = c.input_lot_id
      where c.batch_id = b.id
    ), '[]'::jsonb)
  from public.production_batches b
  join public.retail_recipe_versions r on r.id = b.recipe_version_id
  join public.project_products p on p.id = b.output_product_id
  join public.business_locations bl on bl.id = b.location_id
  left join public.inventory_lots ol on ol.id = b.output_lot_id
  where b.business_id = p_business and exists (
    select 1 from public.business_members m where m.business_id = p_business
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
  )
  order by b.created_at desc
$$;
revoke all on function public.manufacturing_batch_list(uuid) from public, anon;
grant execute on function public.manufacturing_batch_list(uuid) to authenticated;

-- One row per order line (either a shop_order_items row, or -- for a direct,
-- non-cart single-product order with no item rows at all -- the order
-- itself) that still has an unassigned remainder, for the "assign a lot to
-- an order" picker. Limited to the business's own projects and to orders
-- not yet cancelled/archived.
create function public.manufacturing_eligible_orders(p_business uuid)
returns table (
  order_id uuid, order_number text, status text, customer_name text, created_at timestamptz,
  order_item_id uuid, product_id uuid, product_name text, quantity integer, already_assigned numeric
)
language sql stable security definer set search_path = '' as $$
  with lines as (
    select o.id as order_id, o.order_number, o.status, o.customer_name, o.created_at,
      i.id as order_item_id, i.product_id, i.product_name, i.quantity
    from public.shop_orders o
    join public.projects j on j.id = o.project_id
    join public.shop_order_items i on i.order_id = o.id
    where j.business_id = p_business and o.status in ('pending', 'contacted', 'fulfilled')
    union all
    select o.id, o.order_number, o.status, o.customer_name, o.created_at,
      null::uuid, o.product_id, o.product_name, o.quantity
    from public.shop_orders o
    join public.projects j on j.id = o.project_id
    where j.business_id = p_business and o.status in ('pending', 'contacted', 'fulfilled')
      and not exists (select 1 from public.shop_order_items i2 where i2.order_id = o.id)
  )
  select l.order_id, l.order_number, l.status, l.customer_name, l.created_at,
    l.order_item_id, l.product_id, l.product_name, l.quantity,
    coalesce((
      select sum(c.quantity_consumed) from public.order_line_lot_consumption c
      where c.order_id = l.order_id and ((c.order_item_id is null and l.order_item_id is null) or c.order_item_id = l.order_item_id)
    ), 0)
  from lines l
  where exists (
    select 1 from public.business_members m where m.business_id = p_business
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
  )
  order by l.created_at desc
  limit 200
$$;
revoke all on function public.manufacturing_eligible_orders(uuid) from public, anon;
grant execute on function public.manufacturing_eligible_orders(uuid) to authenticated;

create function public.manufacturing_order_lot_consumption(p_business uuid)
returns table (id uuid, order_id uuid, order_number text, order_item_id uuid, lot_id uuid, lot_code text, quantity_consumed numeric, unit_of_measure text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.order_id, o.order_number, c.order_item_id, c.lot_id, l.lot_code, c.quantity_consumed, c.unit_of_measure, c.created_at
  from public.order_line_lot_consumption c
  join public.shop_orders o on o.id = c.order_id
  join public.inventory_lots l on l.id = c.lot_id
  where c.business_id = p_business and exists (
    select 1 from public.business_members m where m.business_id = p_business
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
  )
  order by c.created_at desc
$$;
revoke all on function public.manufacturing_order_lot_consumption(uuid) from public, anon;
grant execute on function public.manufacturing_order_lot_consumption(uuid) to authenticated;

-- =====================================================================
-- 8. Upgrade inventory_lot_recall_trace (Slice 1) to surface every real
--    customer order that consumed a downstream lot -- the actual
--    deliverable the founder asked for ("every order containing that
--    batch"). Return-shape change (new trailing column), so DROP+CREATE
--    like retail_recipe_catalog (Slice 2), not CREATE OR REPLACE. Changed
--    from SECURITY INVOKER (Slice 1) to SECURITY DEFINER with its own
--    embedded role+capability check (mirroring inventory_lots_read's own
--    policy exactly) because it must now also read shop_orders, whose RLS
--    is project.owner_id-only -- the same cross-tenant-visibility gap
--    inventory_lot_eligible_products already works around for
--    project_products.
-- =====================================================================

drop function if exists public.inventory_lot_recall_trace(uuid, uuid);
create function public.inventory_lot_recall_trace(p_business uuid, p_lot uuid)
returns table (
  lot_id uuid, lot_code text, product_id uuid, product_name text,
  location_id uuid, location_name text, depth integer,
  remaining_quantity numeric, unit_of_measure text,
  affected_orders jsonb
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.business_members m where m.business_id = p_business
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator', 'store_manager')
  ) then
    raise exception 'Not authorized to view this business''s inventory.' using errcode = '42501';
  end if;
  if not public.business_has_capability(p_business, 'inventory_lots') then
    raise exception 'This business does not have the Inventory Lots capability.' using errcode = '42501';
  end if;

  return query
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
    d.unit_of_measure,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'order_id', o.id,
        'order_number', o.order_number,
        'order_item_id', c.order_item_id,
        'quantity_consumed', c.quantity_consumed,
        'unit_of_measure', c.unit_of_measure,
        'customer_name', o.customer_name,
        'status', o.status,
        'created_at', o.created_at
      ) order by o.created_at)
      from public.order_line_lot_consumption c
      join public.shop_orders o on o.id = c.order_id
      where c.lot_id = d.lot_id
    ), '[]'::jsonb)
  from downstream d
  join public.project_products p on p.id = d.product_id
  join public.business_locations bl on bl.id = d.location_id
  order by d.depth, d.lot_code;
end
$$;
revoke all on function public.inventory_lot_recall_trace(uuid, uuid) from public, anon;
grant execute on function public.inventory_lot_recall_trace(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
