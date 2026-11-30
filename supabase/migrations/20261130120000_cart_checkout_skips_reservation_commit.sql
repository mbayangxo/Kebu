-- Fix: cart-origin orders paid via a payment-provider webhook (Wave, Paystack,
-- JOKO) were hitting "checkout reservation expired or could not be committed"
-- on every single attempt, forever — the payment was taken by the provider but
-- the order could never be marked paid, no ledger row was written and the
-- seller's balance never reflected it.
--
-- Root cause: complete_shop_payment() unconditionally calls
-- commit_shop_checkout(), which looks up a row in shop_checkout_reservations by
-- order_id. That table/flow belongs to the single-item "buy now" checkout only
-- (app/api/public/sites/[subdomain]/orders/route.ts -> reserveShopCheckout at
-- order creation -> commit_shop_checkout at payment time -> stock is decremented
-- only on commit). The cart checkout RPC, create_shop_cart_atomic
-- (supabase/migrations/20261120060705_shop_cart_atomic_order.sql and its
-- successor 20261120202038_shop_cart_recovery.sql), never writes a
-- shop_checkout_reservations row: it decrements stock immediately, at order
-- creation, via decrement_product_stock_atomic, and tracks what to restore on
-- cancellation in the unrelated shop_cart_stock_reservations table instead.
-- So for every cart-origin order, commit_shop_checkout's lookup always misses,
-- returned false, and complete_shop_payment treated that exactly like a real
-- "reservation expired" failure and raised — even though there was never a
-- reservation to commit and the stock impact had already happened.
--
-- shop_checkout_reservations has exactly one producer (reserve_shop_checkout,
-- called synchronously while creating a single-item order; the order row is
-- deleted if that reservation fails) and exactly one consumer besides
-- commit_shop_checkout (release_shop_checkout, used by that same route's
-- failure/cancellation paths). Nothing else — no refund code, no other
-- cancellation path — reads this table. So "no row found" can only mean one
-- thing today: this order was never put through the reservation flow, i.e. it
-- is cart-origin and its stock was already committed at creation. A genuinely
-- expired/released single-item reservation still leaves its row behind (with
-- status 'expired'/'released'/'committed'), so that failure path is untouched.
--
-- Fix (smallest correct change, keeps the table's one real guarantee intact):
-- commit_shop_checkout now returns NULL — not false — when no reservation row
-- exists at all, distinguishing "never reservation-tracked" from "reservation
-- existed but lapsed". complete_shop_payment only raises on an explicit
-- false (a real, expired/unavailable single-item reservation); NULL now means
-- "nothing to commit here, proceed" and true is unchanged. No change to the
-- cart/decrement-at-creation model, no new reservation bookkeeping added for
-- cart orders — the thing that was wrong was this uniform check, not the
-- table's absence of cart data.

create or replace function public.commit_shop_checkout(p_order_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare r public.shop_checkout_reservations%rowtype;
begin
  select * into r from public.shop_checkout_reservations where order_id=p_order_id for update;
  if not found then return null; end if;
  if r.status='committed' then return true; end if;
  if r.status<>'active' or r.expires_at<=now() then
    if r.status='active' then update public.shop_checkout_reservations set status='expired',released_at=now() where id=r.id; end if;
    return false;
  end if;

  if exists(select 1 from public.project_products where id=r.product_id and track_stock=true) then
    update public.project_products set stock_qty=stock_qty-r.quantity,updated_at=now()
     where id=r.product_id and coalesce(stock_qty,0)>=r.quantity;
    if not found then return false; end if;
  end if;

  if r.discount_id is not null then
    update public.shop_discount_codes set uses_count=uses_count+1,updated_at=now()
     where id=r.discount_id and is_active=true
       and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>=now())
       and (max_uses is null or uses_count<max_uses);
    if not found then raise exception 'reserved discount unavailable at commit'; end if;
  end if;

  update public.shop_checkout_reservations
     set status='committed',committed_at=now()
   where id=r.id;
  return true;
end;
$$;
revoke all on function public.commit_shop_checkout(uuid) from public,anon,authenticated;
grant execute on function public.commit_shop_checkout(uuid) to service_role;

create or replace function public.complete_shop_payment(
  p_reference text,
  p_provider text,
  p_payment_id text default null,
  p_expected_order_id uuid default null,
  p_expected_project_id uuid default null,
  p_expected_amount_xof integer default null
)
returns table(order_id uuid, project_id uuid, already_paid boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.shop_orders%rowtype;
  v_committed boolean;
begin
  if nullif(btrim(p_reference), '') is null or nullif(btrim(p_provider), '') is null then
    raise exception 'payment reference and provider are required';
  end if;

  if p_provider = 'joko' then
    select * into v_order
      from public.shop_orders
     where joko_reference = p_reference
     for update;
  else
    select * into v_order
      from public.shop_orders
     where provider_reference = p_reference
       and payment_provider = p_provider
     for update;
  end if;

  if not found then
    return;
  end if;

  if p_expected_order_id is not null and v_order.id <> p_expected_order_id then
    raise exception 'payment order metadata mismatch';
  end if;
  if p_expected_project_id is not null and v_order.project_id <> p_expected_project_id then
    raise exception 'payment project metadata mismatch';
  end if;
  if p_expected_amount_xof is not null and v_order.amount_xof is distinct from p_expected_amount_xof then
    raise exception 'payment amount metadata mismatch';
  end if;

  if v_order.payment_status = 'paid' then
    return query select v_order.id, v_order.project_id, true;
    return;
  end if;

  -- NULL = this order was never reservation-tracked (cart-origin: stock was
  -- already committed at creation by create_shop_cart_atomic) -> nothing to
  -- commit, proceed. FALSE = a real single-item reservation existed but
  -- lapsed/could not be committed -> still a hard failure.
  v_committed := public.commit_shop_checkout(v_order.id);
  if v_committed is false then
    raise exception 'checkout reservation expired or could not be committed';
  end if;

  update public.shop_orders
     set payment_status = 'paid',
         status = 'contacted',
         provider_payment_id = coalesce(nullif(btrim(p_payment_id), ''), provider_payment_id),
         joko_payment_id = case when p_provider = 'joko'
           then coalesce(nullif(btrim(p_payment_id), ''), joko_payment_id)
           else joko_payment_id end,
         payment_provider = coalesce(payment_provider, p_provider),
         updated_at = now()
   where id = v_order.id;

  insert into public.shop_payment_ledger_events(
    project_id, order_id, rail, event_type, amount_xof, currency,
    provider, provider_reference, meta
  ) values (
    v_order.project_id, v_order.id,
    case when p_provider in ('wave','paypal','joko','orange_money','paystack') then p_provider
         when p_provider = 'card' then 'paystack'
         else 'unknown' end,
    'paid', v_order.amount_xof, case when p_provider = 'joko' then 'CAURIS' else 'XOF' end,
    p_provider, p_reference,
    jsonb_build_object('paymentId', p_payment_id)
  );

  return query select v_order.id, v_order.project_id, false;
end;
$$;

revoke all on function public.complete_shop_payment(text,text,text,uuid,uuid,integer)
  from public, anon, authenticated;
grant execute on function public.complete_shop_payment(text,text,text,uuid,uuid,integer)
  to service_role;

notify pgrst, 'reload schema';
