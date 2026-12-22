-- Slice 2 of the Dec 17 "delivery addresses, digital checkout, automatic
-- receipts" continuation: automatic receipt on payment completion.
--
-- Repo-wide grep for sendReceiptEmail/generateReceipt/receipt_url before
-- writing this migration found nothing tied to shop_orders — no shop
-- customer ever received any receipt (email, in-app view or download) once
-- their physical order was marked paid. (The buyer-immutable receipt rows
-- on the digital-asset/template marketplaces are a separate, already-real
-- system and are untouched by this migration.)
--
-- No new receipt-number scheme: shop_orders.order_number (already allocated
-- at checkout by allocateShopOrderNumber()) IS the receipt reference — see
-- lib/shop/receipt.ts.
--
-- receipt_emailed_at is the idempotency marker for the one real side effect
-- this slice adds: a receipt email sent through the SAME real Resend sender
-- every other Shop customer notification already uses
-- (lib/email/send-campaign.ts, gated by RESEND_API_KEY — never a fake
-- send). Every payment rail's webhook (joko/wave/paystack/stripe/paypal)
-- can and does redeliver the same "paid" event more than once in practice
-- (this is also exercised directly by
-- tests/shop/receipt-email.test.ts's duplicate-webhook case); without this
-- column a replayed webhook would re-email the customer a receipt every
-- time it redelivers.
alter table public.shop_orders
  add column if not exists receipt_emailed_at timestamptz;

-- No RLS change: this column is written only by the service-role webhook
-- handlers (never by a buyer or merchant directly) and is covered by the
-- same existing "Owners read/update shop_orders" and "Customers read own
-- shop_orders" row policies as every other shop_orders column.

notify pgrst, 'reload schema';
