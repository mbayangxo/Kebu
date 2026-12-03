-- Closes a real gap: retail_settlements (20261126000600_yanmay_kitchen_queue.sql)
-- grants insert only to service_role, for a trusted payment-reconciliation
-- process that was never built. Card-present and reverse-ATM acceptance are a
-- separate, much larger slice (provider sandbox integration, hardware
-- acceptance — see docs/decisions/yanmay-retail-integration-audit.md, slices
-- 08-09) and are explicitly NOT added here. Until that lands, every checkout
-- this register prices is a dead end: app/retail-order/[id]/[mode]/checkout-
-- form.tsx literally tells the cashier "Payment is unavailable. This cart has
-- been priced and has no payment or kitchen ticket.", and
-- retail_kitchen_queue can never return a ticket, because nothing ever
-- inserts a matching settlement row.
--
-- Cash is a real, first-class payment method at a staffed register — not a
-- placeholder for card acceptance — so this wires that one path for real.
-- Reuses the exact authorization already enforced to price a cart
-- (retail_checkout_device(tenant, fingerprint, 'register')): an enrolled,
-- non-revoked register device, operated by a staff member with 'register'
-- capability for that store (or a founder/administrator). 'register' is a
-- literal here, never taken from the caller, so a kiosk device can never
-- reach this function — self-service checkout is untouched (see
-- tests/yanmay/retail-kiosk.spec.ts).

create function public.retail_settle_checkout_cash(
  tenant uuid, fingerprint text, checkout uuid, tendered_cents bigint
)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  device public.retail_devices;
  order_row public.retail_checkouts;
  settlement public.retail_settlements;
begin
  device := public.retail_checkout_device(tenant, fingerprint, 'register');

  select * into order_row from public.retail_checkouts
    where id = checkout and business_id = tenant and location_id = device.location_id
    for update;
  if not found then raise exception 'Checkout unavailable for this register' using errcode='22023'; end if;

  if tendered_cents is null or tendered_cents < order_row.total_cents or tendered_cents > 100000000
  then raise exception 'Cash tendered must cover the total due' using errcode='22023'; end if;

  -- Idempotent: a retry (network hiccup, double-tap) after the first insert
  -- succeeded returns the original settlement instead of failing or double-
  -- charging. A checkout already settled by a different provider is a real
  -- conflict, not a retry, and is rejected below.
  insert into public.retail_settlements(checkout_id, provider, provider_reference, paid_cents, currency)
  values (checkout, 'cash', checkout::text, order_row.total_cents, 'USD')
  on conflict (checkout_id) do nothing;

  select * into settlement from public.retail_settlements where checkout_id = checkout;
  if settlement.provider is distinct from 'cash' then
    raise exception 'This checkout was already settled by another payment method' using errcode='22023';
  end if;

  return jsonb_build_object(
    'checkout_id', settlement.checkout_id,
    'paid_cents', settlement.paid_cents,
    'change_cents', tendered_cents - settlement.paid_cents
  );
end
$$;
revoke all on function public.retail_settle_checkout_cash(uuid,text,uuid,bigint) from public, anon;
grant execute on function public.retail_settle_checkout_cash(uuid,text,uuid,bigint) to authenticated;

notify pgrst, 'reload schema';
