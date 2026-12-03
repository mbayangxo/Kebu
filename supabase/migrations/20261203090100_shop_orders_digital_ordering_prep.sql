-- Digital ordering: order type (pickup / delivery / dine-in) and a
-- kitchen/fulfillment prep queue (received -> preparing -> ready -> completed),
-- distinct from both the order lifecycle status (pending/contacted/fulfilled/
-- cancelled/archived — lib/shop/fulfillment.ts) and the courier-facing
-- delivery_status added by 20261125133901_shop_local_delivery_tracking.sql.
--
-- order_type is null for every order placed through today's existing flows
-- (WhatsApp/manual, POS, Joko Fulfillment) — nothing about them changes.
-- Only a checkout that explicitly chose a digital-ordering type (see
-- lib/shop/order-type.ts, gated behind the merchant's opt-in
-- site-commerce orderTypesEnabled) gets one, and only then does the order
-- enter the prep queue at all.
alter table public.shop_orders
  add column if not exists order_type text,
  add column if not exists table_number text,
  add column if not exists prep_status text,
  add column if not exists prep_updated_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'shop_orders_order_type_check') then
    alter table public.shop_orders
      add constraint shop_orders_order_type_check check (order_type is null or order_type in ('pickup', 'delivery', 'dine_in'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'shop_orders_table_number_len') then
    alter table public.shop_orders
      add constraint shop_orders_table_number_len check (table_number is null or char_length(table_number) <= 20);
  end if;
  -- A table number only makes sense for a dine-in order.
  if not exists (select 1 from pg_constraint where conname = 'shop_orders_table_number_dine_in') then
    alter table public.shop_orders
      add constraint shop_orders_table_number_dine_in check (table_number is null or order_type = 'dine_in');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'shop_orders_prep_status_check') then
    alter table public.shop_orders
      add constraint shop_orders_prep_status_check check (prep_status is null or prep_status in ('received', 'preparing', 'ready', 'completed'));
  end if;
  -- Both set to a known step, or both null — same "both or neither" shape as
  -- the delivery_status/delivery_updated_at pair.
  if not exists (select 1 from pg_constraint where conname = 'shop_orders_prep_status_timestamp') then
    alter table public.shop_orders
      add constraint shop_orders_prep_status_timestamp check ((prep_status is null) = (prep_updated_at is null));
  end if;
  -- Only a digital order (one with an order_type) ever enters the prep queue.
  if not exists (select 1 from pg_constraint where conname = 'shop_orders_prep_status_needs_order_type') then
    alter table public.shop_orders
      add constraint shop_orders_prep_status_needs_order_type check (prep_status is null or order_type is not null);
  end if;
end $$;

create index if not exists shop_orders_prep_queue_idx
  on public.shop_orders (project_id, prep_status)
  where order_type is not null and prep_status is not null and prep_status <> 'completed';

notify pgrst, 'reload schema';
