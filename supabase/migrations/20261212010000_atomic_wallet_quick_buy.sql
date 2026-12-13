-- One transaction owns inventory, buyer debit and seller payment. Existing
-- attempts from other checkout paths must never authorize a new wallet debit.
create or replace function public.shop_wallet_receipt(p_attempt uuid, p_buyer uuid, p_fingerprint text)
returns jsonb language sql security invoker set search_path='' as $$
  select jsonb_build_object('id',o.id,'order_number',o.order_number,'replayed',true,
    'amount_xof',o.amount_xof,'paid_cauris',-l.amount_cauris,'balance_cauris',w.balance_cauris)
  from public.shop_cart_order_attempts a
  join public.shop_orders o on o.id=a.order_id and o.project_id=a.project_id
  join public.joko_wallet_ledger l on l.order_id=o.id and l.owner_id=p_buyer
    and l.idempotency_key='quick-buy:'||o.id::text and l.reason='shop_quick_buy' and l.amount_cauris<0
  join public.joko_wallets w on w.owner_id=p_buyer
  where a.attempt_id=p_attempt and a.fingerprint=p_fingerprint and o.customer_user_id=p_buyer
    and o.payment_status='paid' and o.payment_provider='joko'
$$;
revoke all on function public.shop_wallet_receipt(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.shop_wallet_receipt(uuid,uuid,text) to service_role;

create or replace function public.buy_shop_cart_with_wallet(
  p_attempt uuid,p_fingerprint text,p_order jsonb,p_items jsonb,p_cauris numeric
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  buyer uuid := (p_order->>'customer_user_id')::uuid;
  project uuid := (p_order->>'project_id')::uuid;
  total integer := (p_order->>'amount_xof')::integer;
  cart jsonb;
  oid_shop uuid;
  ref text;
  debit record;
  paid record;
  receipt jsonb;
begin
  if buyer is null or project is null or total is null or total<=0 or p_cauris is null
    or p_cauris<=0 or p_cauris>10000000 or round(p_cauris,2)<>p_cauris
    or p_order->>'payment_preference' is distinct from 'joko'
    or p_order->>'channel' is distinct from 'web'
    or jsonb_array_length(p_items) is distinct from 1
    or (p_items->0->>'line_amount_xof')::integer is distinct from total then
    raise exception 'Invalid wallet purchase';
  end if;
  cart := public.create_shop_cart_atomic(p_attempt,p_fingerprint,p_order,p_items,null,null,null,null);
  oid_shop := (cart->>'id')::uuid;
  if (cart->>'replayed')::boolean then
    receipt := public.shop_wallet_receipt(p_attempt,buyer,p_fingerprint);
    if receipt is null or (receipt->>'id')::uuid is distinct from oid_shop then
      raise exception using errcode='P4001',message='Wallet receipt unavailable';
    end if;
    return receipt;
  end if;
  ref := 'shop_order_'||replace(oid_shop::text,'-','');
  update public.shop_orders set joko_reference=ref where id=oid_shop and project_id=project
    and customer_user_id=buyer and amount_xof=total and status='pending';
  if not found then raise exception 'Invalid wallet order'; end if;
  select * into strict debit from public.joko_wallet_apply_ledger(
    buyer,-p_cauris,'shop_quick_buy',oid_shop,'quick-buy:'||oid_shop::text);
  if debit.applied is not true then
    raise exception using errcode='P4004',message='Insufficient wallet balance';
  end if;
  if debit.already_applied is not false then raise exception 'Unexpected wallet replay'; end if;
  select * into strict paid from public.complete_shop_payment(ref,'joko',null,oid_shop,project,total);
  if paid.order_id is distinct from oid_shop or paid.already_paid is not false then
    raise exception 'Wallet settlement failed';
  end if;
  return cart || jsonb_build_object('paid_cauris',p_cauris,'balance_cauris',debit.balance_cauris);
end;
$$;
revoke all on function public.buy_shop_cart_with_wallet(uuid,text,jsonb,jsonb,numeric) from public,anon,authenticated;
grant execute on function public.buy_shop_cart_with_wallet(uuid,text,jsonb,jsonb,numeric) to service_role;
