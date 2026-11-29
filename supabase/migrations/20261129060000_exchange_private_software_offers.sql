-- Commercial proposals only: acceptance never grants access or initiates a charge.
create table public.exchange_software_offers (
 id uuid primary key default gen_random_uuid(),
 seller uuid not null references public.businesses(id),
 buyer uuid not null references public.businesses(id),
 seller_label text not null, buyer_label text not null,
 product text not null check(length(trim(product)) between 2 and 100),
 terms text not null check(length(trim(terms)) between 10 and 1500),
 monthly_xof integer not null check(monthly_xof > 0),
 state text not null default 'offered' check(state in ('offered','accepted','declined','withdrawn')),
 created_at timestamptz not null default now(),
 decided_at timestamptz, decided_by uuid,
 check(seller <> buyer)
);
create unique index exchange_one_pending_offer on public.exchange_software_offers(seller,buyer,lower(trim(product))) where state='offered';
create index exchange_software_buyer on public.exchange_software_offers(buyer,created_at desc);
create index exchange_software_seller on public.exchange_software_offers(seller,created_at desc);
alter table public.exchange_software_offers enable row level security;
revoke all on public.exchange_software_offers from public,anon,authenticated;
grant select on public.exchange_software_offers to authenticated;
create policy founders_read_offers on public.exchange_software_offers for select to authenticated using
(exists(select 1 from public.business_members m where m.business_id in (seller,buyer) and m.user_id=(select auth.uid()) and m.status='active' and m.role in ('founder','cofounder')));

create function public.exchange_offer_software(company uuid, recipient text, title text, monthly integer, conditions text)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if not exists(select from public.business_members where business_id=company and user_id=auth.uid() and status='active' and role in ('founder','cofounder')) then raise insufficient_privilege; end if;
 insert into public.exchange_software_offers(seller,buyer,seller_label,buyer_label,product,terms,monthly_xof)
 select s.id,b.id,s.legal_name,b.legal_name,trim(title),trim(conditions),monthly
 from public.businesses s, public.businesses b where s.id=company and b.public_kebu_id=trim(recipient) and b.id<>s.id returning id into strict result;
 return result;
end $$;

create function public.exchange_decide_software(company uuid, offer uuid, decision text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.business_members where business_id=company and user_id=auth.uid() and status='active' and role in ('founder','cofounder')) then raise insufficient_privilege; end if;
 update public.exchange_software_offers set state=decision, decided_at=now(), decided_by=auth.uid()
 where id=offer and state='offered' and ((buyer=company and decision in ('accepted','declined')) or (seller=company and decision='withdrawn'));
 if not found then raise exception 'Offer unavailable'; end if;
end $$;
revoke all on function public.exchange_offer_software(uuid,text,text,integer,text),public.exchange_decide_software(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.exchange_offer_software(uuid,text,text,integer,text),public.exchange_decide_software(uuid,uuid,text) to authenticated;
