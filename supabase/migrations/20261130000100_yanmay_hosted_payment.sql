create function public.retail_checkout_payment_state(tenant uuid, fingerprint text, mode text, checkout uuid)
returns table(total_cents bigint, paid boolean, can_start boolean)
language sql stable security definer set search_path='' as $$
  select c.total_cents, s.checkout_id is not null,
    c.created_at > now() - interval '30 minutes' and s.checkout_id is null
  from public.retail_checkout_device(tenant,fingerprint,mode) d
  join public.retail_checkouts c on c.device_id=d.id and c.business_id=tenant and c.id=checkout
  left join public.retail_settlements s on s.checkout_id=c.id
$$;
revoke all on function public.retail_checkout_payment_state(uuid,text,text,uuid) from public;
grant execute on function public.retail_checkout_payment_state(uuid,text,text,uuid) to anon,authenticated;

create function public.retail_record_stripe_payment(tenant uuid, checkout uuid, reference text, cents bigint)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  insert into public.retail_settlements(checkout_id,provider,provider_reference,paid_cents,currency)
  select c.id,'stripe_checkout_test',reference,cents,'USD'
  from public.retail_checkouts c
  where c.id=checkout and c.business_id=tenant and c.total_cents=cents
  on conflict do nothing;

  return exists (
    select 1 from public.retail_settlements s
    join public.retail_checkouts c on c.id=s.checkout_id and c.business_id=tenant
    where s.checkout_id=checkout and s.provider='stripe_checkout_test'
      and s.provider_reference=reference and s.paid_cents=cents and s.currency='USD'
  );
end $$;
revoke all on function public.retail_record_stripe_payment(uuid,uuid,text,bigint) from public,anon,authenticated;
grant execute on function public.retail_record_stripe_payment(uuid,uuid,text,bigint) to service_role;
