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
  ref := 'wallet:'||oid_shop::text;
  select * into strict debit from public.joko_wallet_apply_ledger(
    buyer,-p_cauris,'shop_quick_buy',oid_shop,'quick-buy:'||oid_shop::text);
  if debit.applied is not true then
    raise exception using errcode='P4004',message='Insufficient wallet balance';
  end if;
  if debit.already_applied is not false then raise exception 'Unexpected wallet replay'; end if;
  -- The cart already owns its stock. Hosted single-item reservations are not
  -- involved. Only internal purchases settle in XOF against the Cauris debit.
  update public.shop_orders set payment_status='paid',status='contacted',
    payment_provider='joko', updated_at=now()
    where id=oid_shop and project_id=project and customer_user_id=buyer
      and amount_xof=total and status='pending' and coalesce(payment_status,'unpaid')='unpaid';
  if not found then raise exception 'Wallet settlement failed'; end if;
  insert into public.shop_payment_ledger_events(project_id,order_id,rail,event_type,amount_xof,currency,provider,provider_reference,meta)
    values(project,oid_shop,'joko','paid',total,'XOF','joko',ref,jsonb_build_object('wallet_cauris',p_cauris));
  return cart || jsonb_build_object('paid_cauris',p_cauris,'balance_cauris',debit.balance_cauris);
end;
$$;
revoke all on function public.buy_shop_cart_with_wallet(uuid,text,jsonb,jsonb,numeric) from public,anon,authenticated;
grant execute on function public.buy_shop_cart_with_wallet(uuid,text,jsonb,jsonb,numeric) to service_role;

-- A manual provider reference cannot stand in for an internal wallet credit.
create or replace function public.guard_wallet_refund() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.event_type='refunded' and exists(select 1 from public.joko_wallet_ledger
    where order_id=new.order_id and reason='shop_quick_buy')
    and not exists(select 1 from public.joko_wallet_ledger l where l.order_id=new.order_id
      and l.reason='shop_wallet_refund' and l.idempotency_key=new.provider_reference
      and (l.meta->>'amount_xof')::integer=new.amount_xof) then
    raise exception 'Use JOKKO wallet refund';
  end if;
  return new;
end $$;
revoke all on function public.guard_wallet_refund() from public,anon,authenticated;
create or replace trigger guard_wallet_refund before insert on public.shop_payment_ledger_events
for each row execute function public.guard_wallet_refund();

create or replace function public.refund_shop_wallet(p_order uuid,p_request uuid,p_amount integer,p_reason text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  o public.shop_orders%rowtype;
  prior public.joko_wallet_ledger%rowtype;
  original numeric;
  refunded bigint;
  credit numeric;
  k text := 'wallet-refund:'||p_request::text;
  result record;
  receipt jsonb;
begin
  if p_request is null or p_amount is null or p_amount<=0 or nullif(trim(p_reason),'') is null then
    raise exception 'Invalid refund';
  end if;
  select * into strict o from public.shop_orders where id=p_order for update;
  perform pg_advisory_xact_lock(hashtext('shop_payout:'||o.project_id::text));
  select * into prior from public.joko_wallet_ledger where owner_id=o.customer_user_id and idempotency_key=k;
  if found then
    if prior.order_id is distinct from p_order or prior.reason<>'shop_wallet_refund'
       or (prior.meta->>'amount_xof')::integer is distinct from p_amount then
      raise exception 'Conflicting request';
    end if;
    return prior.meta || jsonb_build_object('replayed',true);
  end if;
  if o.payment_status is distinct from 'paid' or o.payment_provider is distinct from 'joko'
    or not exists(select 1 from public.shop_payment_ledger_events where order_id=p_order
      and project_id=o.project_id and event_type='paid' and rail='joko' and currency='XOF'
      and amount_xof=o.amount_xof and provider_reference='wallet:'||p_order::text) then
    raise exception 'Missing settled wallet purchase';
  end if;
  select -amount_cauris into strict original from public.joko_wallet_ledger
    where order_id=p_order and owner_id=o.customer_user_id and reason='shop_quick_buy'
      and idempotency_key='quick-buy:'||p_order::text and amount_cauris<0;
  select coalesce(sum(amount_xof),0) into refunded from public.shop_payment_ledger_events
    where order_id=p_order and event_type='refunded';
  if refunded+p_amount>o.amount_xof then raise exception 'Refund exceeds remaining purchase'; end if;
  -- Round cumulative entitlement rather than rounding each partial separately.
  credit := round(original*(refunded+p_amount)/o.amount_xof,2)-round(original*refunded/o.amount_xof,2);
  if credit<=0 or (refunded+p_amount<o.amount_xof and round(original*(refunded+p_amount)/o.amount_xof,2)>=original)
    then raise exception 'Refund cannot be represented in Cauris'; end if;
  select * into strict result from public.joko_wallet_apply_ledger(o.customer_user_id,credit,'shop_wallet_refund',p_order,k);
  if result.applied is not true or result.already_applied is not false then raise exception 'Credit failed'; end if;
  receipt:=jsonb_build_object('amount_xof',p_amount,'credited_cauris',credit,'remaining_xof',o.amount_xof-refunded-p_amount,'request_id',p_request);
  update public.joko_wallet_ledger set meta=receipt where owner_id=o.customer_user_id and idempotency_key=k;
  insert into public.shop_payment_ledger_events(project_id,order_id,rail,event_type,amount_xof,currency,provider,provider_reference,meta)
    values(o.project_id,p_order,'joko','refunded',p_amount,'XOF','joko',k,receipt||jsonb_build_object('reason',left(p_reason,500)));
  if refunded+p_amount=o.amount_xof then
    update public.shop_orders set payment_status='refunded',updated_at=now() where id=p_order;
  end if;
  insert into public.user_notifications(user_id,project_id,kind,title,body,metadata)
    values(o.customer_user_id,o.project_id,'wallet_refund','JOKKO refund received',
      format('%s Cauris returned to your wallet for order %s.',credit,o.order_number),receipt||jsonb_build_object('order_id',p_order));
  return receipt || jsonb_build_object('replayed',false);
end $$;
revoke all on function public.refund_shop_wallet(uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.refund_shop_wallet(uuid,uuid,integer,text) to service_role;
notify pgrst,'reload schema';
