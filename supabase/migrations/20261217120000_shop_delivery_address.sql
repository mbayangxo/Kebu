-- Slice 1 of the Dec 17 "delivery addresses, digital checkout, automatic
-- receipts" continuation. shop_orders already tracks delivery STATUS
-- (delivery_status/delivery_updated_at, 20261125133901) and carrier/tracking
-- (tracking_number/carrier/tracking_url, APPLY_SHOP_ORDERS 054) but has no
-- field anywhere to record WHERE a physical order is actually going —
-- confirmed by an exhaustive repo-wide grep for
-- delivery_address/deliveryAddress/shipping_address/shippingAddress before
-- writing this migration (zero matches). A merchant could mark an order
-- "shipped" with a tracking number with nowhere to record the destination.
--
-- Africa-first shape, not a Western postal-code form (docs/product/
-- KEBU-GLOBAL-ACCESS-PHILOSOPHY.md: plain language, real-world addressing,
-- not an assumption of Western infrastructure) — a free-text
-- delivery_address_line carries the real street/landmark description buyers
-- actually give ("Sacré-Coeur 3, Villa 12, near the mosque"), with an
-- optional separate landmark field and delivery instructions (gate code,
-- best time to find someone home). delivery_country_code is a distinct
-- column from the existing buyer_country_code (20261129070000): that one is
-- an informational shipping-corridor quote input, collected before the buyer
-- necessarily knows their final delivery destination for this order; this
-- one is the actual delivery destination country, recorded once a buyer
-- supplies an address.
--
-- Additive only; no existing column touched. Nullable throughout — a
-- digital-only order, an in-person Kebu POS sale, or an older physical order
-- placed before this slice, is unaffected.
alter table public.shop_orders
  add column if not exists delivery_recipient_name text
    check (delivery_recipient_name is null or char_length(delivery_recipient_name) <= 80),
  add column if not exists delivery_phone text
    check (delivery_phone is null or char_length(delivery_phone) <= 24),
  add column if not exists delivery_country_code text
    check (delivery_country_code is null or delivery_country_code ~ '^[A-Z]{2}$'),
  add column if not exists delivery_city text
    check (delivery_city is null or char_length(delivery_city) <= 80),
  add column if not exists delivery_address_line text
    check (delivery_address_line is null or char_length(delivery_address_line) <= 240),
  add column if not exists delivery_landmark text
    check (delivery_landmark is null or char_length(delivery_landmark) <= 160),
  add column if not exists delivery_instructions text
    check (delivery_instructions is null or char_length(delivery_instructions) <= 400);

-- No new RLS policy needed: "Owners read shop_orders" / "Owners update
-- shop_orders" (migrations_archive/legacy/039_shop_orders.sql) and
-- "Customers read own shop_orders" (migrations_archive/legacy/
-- 048_shop_customer_accounts.sql) already govern every column on this row,
-- delivery address included — Postgres RLS is row-level, not column-level,
-- so no third party can read these new columns through either policy.
-- Verified with a two-business tenant-isolation test
-- (tests/shop/delivery-address.sql.local.test.ts).

-- create_shop_cart_atomic (both the public cart checkout AND the
-- single-item order route funnel through this one RPC, and
-- buy_shop_cart_with_wallet calls straight into it too — see
-- app/api/public/sites/[subdomain]/cart/checkout/route.ts,
-- .../orders/route.ts and 20261213010000_wallet_settlement_refunds.sql)
-- and create_shop_order_with_fulfillment (its Joko-Fulfillment sibling,
-- called from inside create_shop_cart_atomic when p_commission is not
-- null) each allow-list the exact JSON keys the application may insert
-- into shop_orders — anything else raises 'Unsupported order
-- field'/'Unsupported checkout field'. Identical bodies to the
-- currently-live versions (20261203090200_cart_atomic_order_type_fields.sql
-- — itself a verbatim copy of 20261120202038_shop_cart_recovery.sql with
-- the digital-ordering order_type/table_number/prep_status/prep_updated_at
-- keys added — / 20261105185404_shop_order_fulfillment_atomic.sql) with the
-- seven delivery_* keys added to each allow-list on top. Omitting this step
-- would repeat exactly the bug shipping_amount_xof etc. hit in
-- 20261129070000_shop_orders_shipping_quote_columns.sql: every physical
-- checkout that includes a delivery address would 503.
create or replace function public.create_shop_cart_atomic(
  p_attempt uuid, p_fingerprint text, p_order jsonb, p_items jsonb,
  p_discount uuid, p_gift_card uuid, p_gift_balance integer, p_commission integer
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_project uuid := (p_order->>'project_id')::uuid;
  v_id uuid := gen_random_uuid();
  v_quantity integer;
  v_stock record;
  v_tracked boolean;
  v_attempt public.shop_cart_order_attempts%rowtype;
  v_order public.shop_orders%rowtype;
  v_result jsonb;
  v_keys text;
  v_columns text;
  v_gift_amount integer := coalesce((p_order->>'gift_card_amount_xof')::integer,0);
begin
  if v_project is null or p_attempt is null or p_fingerprint is null
    or p_fingerprint !~ '^[0-9a-f]{64}$'
    or jsonb_typeof(p_order) is distinct from 'object'
    or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(p_items) not between 1 and 24
    or p_order->>'status' is distinct from 'pending'
    or nullif(p_order->>'order_number','') is null then
    raise exception 'Invalid cart checkout';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('shop-cart:' || v_project::text || ':' || p_attempt::text,0));
  select * into v_attempt from public.shop_cart_order_attempts
    where project_id=v_project and attempt_id=p_attempt;
  if found then
    if v_attempt.fingerprint <> p_fingerprint then raise exception using errcode='P4001', message='Checkout details changed'; end if;
    return jsonb_build_object('id',v_attempt.order_id,'order_number',v_attempt.order_number,'replayed',true);
  end if;

  if exists (select 1 from public.shop_cart_closed_attempts where project_id=v_project and attempt_id=p_attempt) then
    raise exception using errcode='P4003', message='Checkout attempt is closed';
  end if;

  if exists (select 1 from jsonb_object_keys(p_order) k where not (k = any(array[
    'project_id','product_id','product_name','price_label','quantity','customer_name','customer_phone','customer_note',
    'payment_preference','status','channel','order_number','is_gift','recipient_name','recipient_phone','gift_message','recipient_email','gift_public_id',
    'customer_email','customer_user_id','product_upc','product_sku','discount_code','discount_percent','affiliate_code','gift_card_code',
    'gift_card_amount_xof','amount_xof_before_discount','amount_xof','buyer_country_code','shipping_option_id','shipping_option_label',
    'shipping_amount_xof','shipping_eta_min_days','shipping_eta_max_days','shipping_corridor','shipping_trust_label','shipping_quote_version',
    'order_type','table_number','prep_status','prep_updated_at',
    'delivery_recipient_name','delivery_phone','delivery_country_code','delivery_city','delivery_address_line','delivery_landmark','delivery_instructions'
  ]))) then raise exception 'Unsupported order field'; end if;

  select sum(i.quantity)::integer into v_quantity from jsonb_to_recordset(p_items) i(product_id uuid, quantity integer);
  if v_quantity is distinct from (p_order->>'quantity')::integer or exists (
     select 1 from jsonb_to_recordset(p_items) i(product_id uuid, quantity integer)
     where i.product_id is null or i.quantity is null or i.quantity not between 1 and 20
  ) then raise exception 'Invalid cart items'; end if;

  -- Lock in product order so overlapping carts cannot race on stock.
  for v_stock in
    select i.product_id, sum(i.quantity)::integer as quantity
    from jsonb_to_recordset(p_items) i(product_id uuid, quantity integer)
    group by i.product_id order by i.product_id
  loop
    select p.track_stock into v_tracked from public.project_products p
      where p.project_id=v_project and p.id=v_stock.product_id and p.is_active for update;
    if not found then raise exception using errcode='P4002', message='Product unavailable'; end if;
    if v_tracked then
      insert into public.shop_cart_stock_reservations(order_id,project_id,product_id,quantity)
        values(v_id,v_project,v_stock.product_id,v_stock.quantity);
    end if;
    if not exists (select 1 from public.decrement_product_stock_atomic(v_stock.product_id,v_stock.quantity) s where s.ok)
      then raise exception using errcode='P4002', message='Insufficient stock'; end if;
  end loop;

  -- Every variant must belong to the selected product and store. Product locks
  -- above are always taken first; variant locks use the same deterministic order.
  if exists (
    select 1 from jsonb_to_recordset(p_items) i(product_id uuid,variant_id uuid)
    join public.project_products p on p.id=i.product_id
    where (p.has_variants and i.variant_id is null) or
      (i.variant_id is not null and not exists (
        select 1 from public.project_product_variants v where v.id=i.variant_id
          and v.product_id=i.product_id and v.project_id=v_project and v.is_active
      ))
  ) then raise exception using errcode='P4002', message='Variant unavailable for cart checkout'; end if;
  for v_stock in
    select i.product_id,i.variant_id,sum(i.quantity)::integer as quantity
    from jsonb_to_recordset(p_items) i(product_id uuid,variant_id uuid,quantity integer)
    where i.variant_id is not null group by i.product_id,i.variant_id order by i.product_id,i.variant_id
  loop
    select v.stock_qty is not null into v_tracked from public.project_product_variants v
      where v.id=v_stock.variant_id and v.product_id=v_stock.product_id and v.project_id=v_project and v.is_active for update;
    if not found then raise exception using errcode='P4002', message='Variant unavailable'; end if;
    if v_tracked then
      update public.project_product_variants set stock_qty=stock_qty-v_stock.quantity
        where id=v_stock.variant_id and stock_qty>=v_stock.quantity;
      if not found then raise exception using errcode='P4002', message='Insufficient variant stock'; end if;
      insert into public.shop_cart_stock_reservations(order_id,project_id,product_id,variant_id,quantity)
        values(v_id,v_project,v_stock.product_id,v_stock.variant_id,v_stock.quantity);
    end if;
  end loop;

  if p_discount is not null then
    update public.shop_discount_codes d set uses_count=d.uses_count+1,updated_at=now()
      where d.id=p_discount and d.project_id=v_project and d.is_active
        and d.code=p_order->>'discount_code' and d.percent_off=(p_order->>'discount_percent')::integer
        and (d.starts_at is null or d.starts_at<=now()) and (d.ends_at is null or d.ends_at>=now())
        and (d.max_uses is null or d.uses_count<d.max_uses);
    if not found then
      raise exception using errcode='P4002', message='Discount changed';
    end if;
  end if;
  if v_gift_amount > 0 then
    update public.shop_gift_cards
      set balance_xof=balance_xof-v_gift_amount,
          status=case when balance_xof=v_gift_amount then 'depleted' else 'active' end, updated_at=now()
      where id=p_gift_card and project_id=v_project and code=p_order->>'gift_card_code'
        and status='active' and balance_xof=p_gift_balance and balance_xof>=v_gift_amount
        and (expires_at is null or expires_at>now());
    if not found then raise exception using errcode='P4002', message='Gift card changed'; end if;
  end if;

  p_order := p_order || jsonb_build_object('id',v_id);
  if p_commission is not null then
    v_result := public.create_shop_order_with_fulfillment(p_order,p_commission);
  else
    select string_agg(format('%I',k), ',' order by k),string_agg(format('r.%I',k), ',' order by k)
      into v_keys,v_columns from jsonb_object_keys(p_order) k;
    execute format('insert into public.shop_orders (%s) select %s from jsonb_populate_record(null::public.shop_orders,$1) r returning *',v_keys,v_columns)
      into strict v_order using p_order;
    v_result := jsonb_build_object('id',v_order.id,'order_number',v_order.order_number,'gift_public_id',v_order.gift_public_id);
  end if;
  if (v_result->>'id')::uuid is distinct from v_id then raise exception 'Cart order was not saved'; end if;

  insert into public.shop_order_items(order_id,project_id,product_id,variant_id,variant_name,product_name,product_upc,product_sku,
    price_label,price_xof,quantity,line_amount_xof,sort_order)
  select v_id,v_project,i.product_id,i.variant_id,i.variant_name,i.product_name,i.product_upc,i.product_sku,i.price_label,i.price_xof,i.quantity,i.line_amount_xof,i.sort_order
    from jsonb_to_recordset(p_items) i(product_id uuid,variant_id uuid,variant_name text,product_name text,product_upc text,
      product_sku text,price_label text,price_xof integer,quantity integer,line_amount_xof integer,sort_order integer);

  insert into public.shop_cart_order_attempts(project_id,attempt_id,fingerprint,order_id,order_number,stock_snapshot_version)
    values(v_project,p_attempt,p_fingerprint,v_id,p_order->>'order_number',1);
  return v_result || jsonb_build_object('replayed',false);
end;
$$;
revoke all on function public.create_shop_cart_atomic(uuid,text,jsonb,jsonb,uuid,uuid,integer,integer) from public, anon, authenticated;
grant execute on function public.create_shop_cart_atomic(uuid,text,jsonb,jsonb,uuid,uuid,integer,integer) to service_role;

create or replace function public.create_shop_order_with_fulfillment(
  p_order jsonb, p_commission_xof integer
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_order public.shop_orders%rowtype;
  v_option public.shop_shipping_options%rowtype;
  v_fulfillment public.shop_fulfillment_orders%rowtype;
  v_columns text;
  v_values text;
  v_id uuid;
begin
  if jsonb_typeof(p_order) is distinct from 'object' or p_commission_xof is null or p_commission_xof < 0 then
    raise exception 'Invalid fulfillment checkout.';
  end if;
  -- Only server-generated checkout fields; quote identifiers as well. Omitted
  -- columns retain their real database defaults, including gift_public_id.
  if exists (select 1 from jsonb_object_keys(p_order) k where k <> all(array[
    'id','project_id','product_id','product_name','price_label','quantity',
    'customer_name','customer_phone','customer_note','payment_preference',
    'status','channel','order_number','is_gift','recipient_name','recipient_phone',
    'gift_message','recipient_email','gift_public_id','customer_email','customer_user_id','product_upc','product_sku',
    'discount_code','discount_percent','affiliate_code','gift_card_code',
    'gift_card_amount_xof','amount_xof_before_discount','amount_xof',
    'buyer_country_code','shipping_option_id','shipping_option_label','shipping_amount_xof',
    'delivery_recipient_name','delivery_phone','delivery_country_code','delivery_city','delivery_address_line','delivery_landmark','delivery_instructions'
  ])) then raise exception 'Unsupported checkout field.'; end if;
  v_id := (p_order->>'id')::uuid;
  if v_id is null or p_order->>'project_id' is null or p_order->>'shipping_option_id' is null then
    raise exception 'Fulfillment checkout identity required.';
  end if;
  -- Serializes retries with the SAME checkout id. A fresh cart submission is
  -- still a new order; this does not claim request-wide checkout idempotency.
  perform pg_advisory_xact_lock(hashtextextended('shop-fulfillment:' || v_id::text, 0));
  select * into v_order from public.shop_orders where id = v_id for update;
  if found then
    select * into v_fulfillment from public.shop_fulfillment_orders where order_id = v_id;
    if not found or not (to_jsonb(v_order) @> p_order)
      or v_fulfillment.project_id <> v_order.project_id
      or v_fulfillment.shipping_option_id is distinct from v_order.shipping_option_id
      or v_fulfillment.commission_xof <> p_commission_xof then
      raise exception 'Checkout retry conflicts with existing order; manual reconciliation required.';
    end if;
    -- Never update/reset an existing human-recorded delivery status or note.
  else
    select * into v_option from public.shop_shipping_options
      where id = (p_order->>'shipping_option_id')::uuid
        and project_id = (p_order->>'project_id')::uuid
        and active and fulfillment_type = 'joko_fulfillment' for share;
    if not found then raise exception 'Fulfillment shipping option unavailable.'; end if;
    if (p_order->>'shipping_amount_xof')::integer is distinct from v_option.amount_xof
      or p_commission_xof <> round(greatest(coalesce((p_order->>'amount_xof')::numeric, 0) - v_option.amount_xof, 0)
          * coalesce(v_option.commission_bps, 1500) / 10000)::integer then
      raise exception 'Fulfillment pricing changed; refresh checkout.';
    end if;
    select string_agg(format('%I', k), ', ' order by k),
           string_agg(format('r.%I', k), ', ' order by k)
      into v_columns, v_values from jsonb_object_keys(p_order) k;
    execute format('insert into public.shop_orders (%s) select %s from jsonb_populate_record(null::public.shop_orders, $1) r returning *', v_columns, v_values)
      into v_order using p_order;
    insert into public.shop_fulfillment_orders(order_id, project_id, shipping_option_id, commission_xof)
      values(v_order.id, v_order.project_id, v_order.shipping_option_id, p_commission_xof);
  end if;
  return jsonb_build_object('id', v_order.id, 'order_number', to_jsonb(v_order)->'order_number',
    'gift_public_id', to_jsonb(v_order)->'gift_public_id');
end;
$$;
revoke all on function public.create_shop_order_with_fulfillment(jsonb, integer) from public, anon, authenticated;
grant execute on function public.create_shop_order_with_fulfillment(jsonb, integer) to service_role;

notify pgrst, 'reload schema';
