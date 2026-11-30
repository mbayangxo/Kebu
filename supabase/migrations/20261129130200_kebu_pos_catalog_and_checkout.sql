-- Kebu POS: real catalog lookup (reuses the business's existing Shop
-- product catalog — project_products/project_product_variants, never a
-- parallel POS-only catalog) and real sale completion for the cash and JOKO
-- rails. Order creation itself reuses the existing, already-proven
-- create_shop_cart_atomic RPC (lib/shop/cart-order.ts createCartOrder) —
-- same atomicity, same stock locking, same shop_cart_order_attempts
-- idempotency table a web cart checkout uses. These functions only add the
-- two things a register needs that the web storefront does not: a
-- device+staff-authorized catalog read, and an in-person payment completion
-- that does not depend on shop_checkout_reservations (a register's sale
-- already committed its stock at order-creation time via
-- create_shop_cart_atomic, so there is nothing left to "reserve").
--
-- NOTE for a future slice: public.commit_shop_checkout (called by
-- complete_shop_payment, which the real JOKO webhook uses for every other
-- channel) looks up public.shop_checkout_reservations by order_id and raises
-- when no row is found. create_shop_cart_atomic — used by every cart-style
-- checkout, web or POS — never inserts a reservation row, so ANY cart-origin
-- order paid through a provider webhook (wave/paystack/joko) would hit that
-- "checkout reservation expired or could not be committed" exception today.
-- This predates this change; POS avoids it by completing its own sales with
-- the functions below instead of complete_shop_payment, and the JOKO webhook
-- branch added in app/api/webhooks/joko/route.ts only affects POS-tagged
-- orders (kind "pos_shop_order") — every existing webhook path is untouched.

-- Channel is a closed enum on shop_orders; add 'pos' alongside whatever this
-- environment already allows (re-asserting 'whatsapp'/'demo'/'web' is a
-- harmless no-op if they are already present).
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'shop_orders_channel_check') then
    alter table public.shop_orders drop constraint shop_orders_channel_check;
  end if;
  alter table public.shop_orders
    add constraint shop_orders_channel_check check (channel in ('whatsapp', 'demo', 'web', 'pos'));
end $$;

-- payment_provider is a closed enum too ('joko','paypal','paystack','wave',
-- 'orange_money','manual' — see 051_shop_payment_providers.sql); add 'cash'
-- so an in-person cash sale is recorded as what it actually is, not folded
-- into the catch-all 'manual'.
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'shop_orders_payment_provider_check') then
    alter table public.shop_orders drop constraint shop_orders_payment_provider_check;
  end if;
  alter table public.shop_orders
    add constraint shop_orders_payment_provider_check
    check (payment_provider is null or payment_provider in ('joko', 'paypal', 'paystack', 'wave', 'orange_money', 'manual', 'cash'));
end $$;

-- shop_payment_ledger_events.rail is the same closed shape (068_shop_payment_ledger.sql);
-- widen it too, only if that optional analytics table exists in this environment.
do $$
begin
  if to_regclass('public.shop_payment_ledger_events') is not null then
    if exists (select 1 from pg_constraint where conname = 'shop_payment_ledger_events_rail_check') then
      alter table public.shop_payment_ledger_events drop constraint shop_payment_ledger_events_rail_check;
    end if;
    alter table public.shop_payment_ledger_events
      add constraint shop_payment_ledger_events_rail_check
      check (rail in ('joko', 'wave', 'paystack', 'paypal', 'orange_money', 'whatsapp', 'cod', 'mobile_money', 'card', 'manual', 'unknown', 'cash'));
  end if;
end $$;

create function public.pos_catalog(p_business uuid, p_fingerprint text)
returns table(
  id uuid, name text, price_label text, price_xof integer, upc text, sku text,
  stock_qty integer, track_stock boolean, has_variants boolean
)
language plpgsql stable security definer set search_path = '' as $$
declare v_device public.pos_devices;
begin
  v_device := public.pos_authorize_register(p_business, p_fingerprint);
  return query
    select p.id, p.name, p.price_label, p.price_xof, p.upc, p.sku, p.stock_qty, p.track_stock, p.has_variants
    from public.project_products p
    where p.project_id = v_device.project_id and p.is_active
    order by p.name;
end $$;
revoke all on function public.pos_catalog(uuid, text) from public, anon;
grant execute on function public.pos_catalog(uuid, text) to authenticated;

create function public.pos_catalog_variants(p_business uuid, p_fingerprint text)
returns table(
  id uuid, product_id uuid, name text, option1 text, option2 text, option3 text,
  price_label text, price_xof integer, sku text, stock_qty integer
)
language plpgsql stable security definer set search_path = '' as $$
declare v_device public.pos_devices;
begin
  v_device := public.pos_authorize_register(p_business, p_fingerprint);
  return query
    select v.id, v.product_id, v.name, v.option1, v.option2, v.option3, v.price_label, v.price_xof, v.sku, v.stock_qty
    from public.project_product_variants v
    where v.project_id = v_device.project_id and v.is_active;
end $$;
revoke all on function public.pos_catalog_variants(uuid, text) from public, anon;
grant execute on function public.pos_catalog_variants(uuid, text) to authenticated;

-- Complete an in-person cash sale. Service-role only: the Next.js route that
-- calls this has already run pos_authorize_register (as the signed-in
-- staff member) before asking the service-role client to create and then
-- complete the order, matching how the public storefront route authorizes
-- with the browser's own session and writes with the service-role client.
create function public.pos_complete_cash_sale(p_order_id uuid, p_business uuid)
returns table(order_id uuid, already_paid boolean)
language plpgsql security definer set search_path = public as $$
declare v_order public.shop_orders%rowtype;
begin
  select o.* into v_order from public.shop_orders o
    join public.projects p on p.id = o.project_id
  where o.id = p_order_id and p.business_id = p_business and o.channel = 'pos'
  for update;
  if not found then
    raise exception 'POS order not found for this business' using errcode = '42501';
  end if;
  if v_order.payment_status = 'paid' then
    return query select v_order.id, true;
    return;
  end if;

  update public.shop_orders
     set payment_status = 'paid', status = 'fulfilled', payment_provider = 'cash',
         provider_reference = coalesce(provider_reference, v_order.id::text), updated_at = now()
   where id = v_order.id;

  begin
    insert into public.shop_payment_ledger_events(project_id, order_id, rail, event_type, amount_xof, currency, provider, provider_reference, meta)
    values (v_order.project_id, v_order.id, 'cash', 'paid', v_order.amount_xof, 'XOF', 'pos_cash', v_order.id::text, jsonb_build_object('channel', 'pos'));
  exception when undefined_table or check_violation then null; -- best-effort analytics ledger — never blocks a real sale
  end;

  return query select v_order.id, false;
end $$;
revoke all on function public.pos_complete_cash_sale(uuid, uuid) from public, anon, authenticated;
grant execute on function public.pos_complete_cash_sale(uuid, uuid) to service_role;

-- Complete an in-person JOKO (hosted checkout link / QR) sale once Joko's
-- webhook confirms payment. Separate from complete_shop_payment on purpose
-- (see note above) — does not touch shop_checkout_reservations. Matches by
-- joko_reference alone (like complete_shop_payment does for every other
-- rail) — p_order_id is an optional defense-in-depth cross-check only, since
-- a provider webhook payload does not always echo back our metadata.
create function public.pos_complete_joko_sale(p_reference text, p_payment_id text, p_order_id uuid default null)
returns table(order_id uuid, project_id uuid, already_paid boolean)
language plpgsql security definer set search_path = public as $$
declare v_order public.shop_orders%rowtype;
begin
  select * into v_order from public.shop_orders
    where channel = 'pos' and joko_reference = p_reference
  for update;
  if not found then
    return;
  end if;
  if p_order_id is not null and v_order.id <> p_order_id then
    raise exception 'POS payment order metadata mismatch' using errcode = '42501';
  end if;
  if v_order.payment_status = 'paid' then
    return query select v_order.id, v_order.project_id, true;
    return;
  end if;

  update public.shop_orders
     set payment_status = 'paid', status = 'fulfilled', payment_provider = 'joko',
         joko_payment_id = coalesce(nullif(btrim(p_payment_id), ''), joko_payment_id),
         provider_payment_id = coalesce(nullif(btrim(p_payment_id), ''), provider_payment_id),
         provider_reference = coalesce(provider_reference, p_reference), updated_at = now()
   where id = v_order.id;

  insert into public.shop_payment_ledger_events(project_id, order_id, rail, event_type, amount_xof, currency, provider, provider_reference, meta)
  values (v_order.project_id, v_order.id, 'joko', 'paid', v_order.amount_xof, 'CAURIS', 'joko', p_reference, jsonb_build_object('channel', 'pos', 'paymentId', p_payment_id));

  return query select v_order.id, v_order.project_id, false;
end $$;
revoke all on function public.pos_complete_joko_sale(text, text, uuid) from public, anon, authenticated;
grant execute on function public.pos_complete_joko_sale(text, text, uuid) to service_role;

notify pgrst, 'reload schema';
