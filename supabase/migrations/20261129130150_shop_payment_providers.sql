-- Promotes supabase/migrations_archive/legacy/
-- 051_shop_payment_providers.sql — generic shop payment provider fields
-- (PayPal / Paystack / Wave / …) — into the canonical, executable
-- migration set. It was never promoted before this; confirmed by a real
-- from-scratch replay against a local Supabase CLI stack, which fails
-- right after 20261129130200_kebu_pos_catalog_and_checkout.sql with
-- "column payment_provider does not exist" without this.
--
-- Deliberately NOT promoted here: legacy 047 (shop_product_stock), 048
-- (shop_customer_accounts), 049 (shop_wishlists), 050 (shop_messaging) —
-- 051's own "Apply after APPLY_SHOP_ORDERS through 048-050" comment is
-- about this repository's historical hosted-apply sequencing, not a real
-- dependency: 051 only alters shop_orders.payment_provider/
-- provider_reference/provider_payment_id, independent of what 047-050
-- add elsewhere. None of 047-050 is needed by anything in the canonical
-- chain up to this point; promoting them is a separate, later concern if
-- and when something canonical actually requires one of them.
--
-- Content below is 051 verbatim.

alter table public.shop_orders
  add column if not exists payment_provider text,
  add column if not exists provider_reference text,
  add column if not exists provider_payment_id text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'shop_orders_payment_provider_check'
  ) then
    alter table public.shop_orders
      add constraint shop_orders_payment_provider_check
      check (
        payment_provider is null
        or payment_provider in (
          'joko', 'paypal', 'paystack', 'wave', 'orange_money', 'manual'
        )
      );
  end if;
end $$;

create unique index if not exists shop_orders_provider_reference_uidx
  on public.shop_orders (payment_provider, provider_reference)
  where provider_reference is not null and payment_provider is not null;

create index if not exists shop_orders_provider_reference_lookup_idx
  on public.shop_orders (provider_reference)
  where provider_reference is not null;

-- Backfill JOKO rows into generic columns when present
update public.shop_orders
set
  payment_provider = coalesce(payment_provider, 'joko'),
  provider_reference = coalesce(provider_reference, joko_reference),
  provider_payment_id = coalesce(provider_payment_id, joko_payment_id)
where joko_reference is not null
  and payment_provider is null;
