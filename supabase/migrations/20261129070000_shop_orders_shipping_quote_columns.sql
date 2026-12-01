-- Real bug, found by driving an actual end-to-end cart checkout against a
-- fresh database built strictly from this repo's migration history (the
-- founder's "actual purchase" gate — scripts/verify-shop-purchase-local-ui.mjs).
--
-- lib/shop/cart-order.ts's createCartOrder() computes an informational
-- cross-border shipping estimate (lib/shop/shipping-corridors.ts,
-- quoteShippingCorridor()) whenever the buyer has no seller-configured
-- shipping option selected, and writes it onto the order as
-- shipping_amount_xof / shipping_eta_min_days / shipping_eta_max_days /
-- shipping_corridor / shipping_trust_label / shipping_quote_version. Both
-- public.create_shop_cart_atomic() (20261120060705_shop_cart_atomic_order.sql)
-- and public.create_shop_cart_atomic()'s cart-recovery sibling
-- (20261120202038_shop_cart_recovery.sql) explicitly allow-list all six of
-- those keys and insert them with a dynamic
--   insert into public.shop_orders (<json keys>) select <json keys> from
--   jsonb_populate_record(null::public.shop_orders, p_order) ...
-- — i.e. the INSERT's target column list is taken directly from the JSON
-- keys the application sent, not from the table's real columns.
--
-- No migration anywhere in supabase/migrations/ or
-- supabase/migrations_archive/legacy/ ever added these six columns to
-- shop_orders (only shipping_option_id/shipping_option_label exist, from
-- 20261103135000_shop_shipping_options.sql). So on a database built only
-- from this migration history, that dynamic INSERT fails outright with
-- "column \"shipping_corridor\" of relation \"shop_orders\" does not exist"
-- (confirmed live against a real PGlite replay of the real migrations) —
-- cart checkout 503s for EVERY buyer who doesn't pick a seller-configured
-- shipping option, which in practice is every buyer, since no seller has
-- shipping options configured by default and the buyer-country field
-- defaults to "SN" client-side, always triggering a quote. This is the
-- single highest-traffic path in the whole purchase flow.
alter table public.shop_orders
  add column if not exists shipping_amount_xof integer check (shipping_amount_xof is null or shipping_amount_xof >= 0),
  add column if not exists shipping_eta_min_days integer check (shipping_eta_min_days is null or shipping_eta_min_days >= 0),
  add column if not exists shipping_eta_max_days integer check (shipping_eta_max_days is null or shipping_eta_max_days >= 0),
  add column if not exists shipping_corridor text,
  add column if not exists shipping_trust_label text,
  add column if not exists shipping_quote_version text;

notify pgrst, 'reload schema';
