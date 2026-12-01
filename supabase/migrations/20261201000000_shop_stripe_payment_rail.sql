-- Add Stripe as a second, additive card rail alongside Paystack.
--
-- Scope decision: Paystack's own merchant registration covers Nigeria, Ghana,
-- South Africa and Kenya. Stripe serves merchants Paystack cannot register —
-- starting with a real US (New York) storefront. This does not change any
-- existing Paystack/Wave/PayPal/JOKO behavior for merchants already on those
-- rails; it only teaches the shared completion/ledger/payout plumbing a new
-- provider name ('stripe'), reusing complete_shop_payment exactly as every
-- other rail already does — never a parallel completion path.

-- 1. Allow 'stripe' in the payment_provider column (migrations_archive/legacy/
--    051_shop_payment_providers.sql created this check with the original rail
--    list; this is the first migration to extend it).
do $$
begin
  if exists (
    select 1 from pg_constraint where conname = 'shop_orders_payment_provider_check'
  ) then
    alter table public.shop_orders drop constraint shop_orders_payment_provider_check;
  end if;
  alter table public.shop_orders
    add constraint shop_orders_payment_provider_check
    check (
      payment_provider is null
      or payment_provider in (
        'joko', 'paypal', 'paystack', 'stripe', 'wave', 'orange_money', 'manual'
      )
    );
end $$;

-- 1b. Allow 'stripe' in shop_payment_ledger_events.rail (docs/migrations-to-apply/
--     068_shop_payment_ledger.sql created this check with the original rail list).
do $$
begin
  if exists (
    select 1 from pg_constraint where conname = 'shop_payment_ledger_events_rail_check'
  ) then
    alter table public.shop_payment_ledger_events drop constraint shop_payment_ledger_events_rail_check;
  end if;
  alter table public.shop_payment_ledger_events
    add constraint shop_payment_ledger_events_rail_check
    check (rail in (
      'joko', 'wave', 'paystack', 'stripe', 'paypal', 'orange_money',
      'whatsapp', 'cod', 'mobile_money', 'card', 'manual', 'unknown'
    ));
end $$;

-- 2. complete_shop_payment: identical body to the currently-live version
--    (supabase/migrations/20261130120000_cart_checkout_skips_reservation_commit.sql,
--    which fixed the cart-origin webhook/reservation gap) with 'stripe' added
--    to the ledger rail mapping so a Stripe-paid order's ledger row records
--    rail='stripe' instead of falling into 'unknown'. Everything else —
--    the joko_reference match, the NULL-tolerant commit_shop_checkout call,
--    the idempotency guard, the metadata checks — is untouched.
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
    case when p_provider in ('wave','paypal','joko','orange_money','paystack','stripe') then p_provider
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

-- 3. Stripe money lands in Kebu's own Stripe account, not the seller's —
--    exactly like Paystack/Wave/Orange Money/PayPal/JOKO (see
--    supabase/migrations/20261103180000_shop_seller_balance_and_payouts.sql).
--    Add it to the Kebu-controlled rail list so shop_seller_balance credits
--    the seller for Stripe sales and payout requests work the same way.
create or replace function public.shop_kebu_controlled_rails()
returns text[]
language sql
immutable
as $$
  select array['paystack', 'stripe', 'wave', 'orange_money', 'paypal', 'joko']::text[];
$$;

notify pgrst, 'reload schema';
