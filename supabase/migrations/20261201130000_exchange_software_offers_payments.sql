-- Exchange software offers: real payment + access grant.
--
-- 20261129060000's comment said "acceptance never grants access or initiates
-- a charge" — true at the time, but that left the UI admitting no payment is
-- ever taken and software access never turns on. This migration closes that
-- gap using the SAME rails and law already used everywhere else in Kebu
-- (lib/payments/kebu-checkout.ts -> Paystack/Stripe/etc, confirmed only by a
-- verified webhook — see lib/payments/mark-purchase-paid.ts): never mark
-- anything paid or grant access optimistically from the browser.
--
-- State model: `state` stays the offer/decision lifecycle (offered / accepted
-- / declined / withdrawn) exactly as before. `payment_status` and
-- `access_granted_at` are new and track fulfillment separately:
--   - is_free offers skip straight from 'unpaid' to 'paid' the moment the
--     buyer accepts (no charge is ever attempted — honest "$0 means no PSP
--     call", not "charge 0").
--   - paid offers go 'unpaid' -> 'awaiting_payment' (buyer accepted, Kebu
--     Checkout started) -> 'paid' (a verified PSP webhook confirmed it) or
--     'failed'. `access_granted_at` is only ever set by the same atomic,
--     service-role-only function a webhook calls — never by the accept step.

alter table public.exchange_software_offers
  add column is_free boolean not null default false,
  add column payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid','awaiting_payment','paid','failed')),
  add column payment_provider text
    check (payment_provider is null or payment_provider in ('card','stripe','free')),
  add column provider_reference text,
  add column provider_payment_id text,
  add column access_granted_at timestamptz;

-- Replace the old "price must be at least 1" rule: free offers must carry
-- monthly_xof = 0 (never a nonzero price silently treated as free, never a
-- "charge 0" attempt), paid offers keep the original > 0 rule.
alter table public.exchange_software_offers drop constraint if exists exchange_software_offers_monthly_xof_check;
alter table public.exchange_software_offers add constraint exchange_software_offers_price_check
  check ((is_free and monthly_xof = 0) or (not is_free and monthly_xof > 0));

-- One active payment reference per offer; used by the webhook dispatcher to
-- find the right row (lib/payments/mark-purchase-paid.ts), exactly like
-- shop_orders.provider_reference / creative_asset_library.provider_reference.
create unique index exchange_software_offers_provider_reference_idx
  on public.exchange_software_offers (provider_reference)
  where provider_reference is not null;

-- --- exchange_offer_software: add the explicit is_free path (requirement #4) ---
drop function if exists public.exchange_offer_software(uuid,text,text,integer,text);
create function public.exchange_offer_software(company uuid, recipient text, title text, monthly integer, conditions text, free boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid; v_monthly integer;
begin
 if not exists(select from public.business_members where business_id=company and user_id=auth.uid() and status='active' and role in ('founder','cofounder')) then raise insufficient_privilege; end if;
 -- Free is explicit and absolute: whatever price was typed is ignored, never charged.
 v_monthly := case when free then 0 else monthly end;
 insert into public.exchange_software_offers(seller,buyer,seller_label,buyer_label,product,terms,monthly_xof,is_free)
 select s.id,b.id,s.legal_name,b.legal_name,trim(title),trim(conditions),v_monthly,free
 from public.businesses s, public.businesses b where s.id=company and b.public_kebu_id=trim(recipient) and b.id<>s.id returning id into strict result;
 return result;
end $$;

-- --- exchange_decide_software: decline/withdraw unchanged; a free offer's
-- acceptance now also grants access atomically; a paid offer's acceptance
-- must go through exchange_accept_paid_software_offer instead (so access can
-- never be granted before a real payment confirms it) ---
create or replace function public.exchange_decide_software(company uuid, offer uuid, decision text)
returns void language plpgsql security definer set search_path='' as $$
declare v_free boolean;
begin
 if not exists(select from public.business_members where business_id=company and user_id=auth.uid() and status='active' and role in ('founder','cofounder')) then raise insufficient_privilege; end if;
 if decision='accepted' then
   select is_free into v_free from public.exchange_software_offers where id=offer and buyer=company and state='offered';
   if v_free is null then raise exception 'Offer unavailable'; end if;
   if not v_free then raise exception 'Paid offers must be accepted through the payment flow'; end if;
   update public.exchange_software_offers
     set state='accepted', decided_at=now(), decided_by=auth.uid(),
         payment_status='paid', payment_provider='free', access_granted_at=now()
   where id=offer and buyer=company and state='offered';
   if not found then raise exception 'Offer unavailable'; end if;
   return;
 end if;
 update public.exchange_software_offers set state=decision, decided_at=now(), decided_by=auth.uid()
 where id=offer and state='offered' and ((buyer=company and decision='declined') or (seller=company and decision='withdrawn'));
 if not found then raise exception 'Offer unavailable'; end if;
end $$;

-- --- exchange_accept_paid_software_offer: atomically claim a paid offer for
-- checkout (buyer only, must not be free). Also doubles as the "retry
-- payment" step: a previously 'accepted' offer whose payment came back
-- 'failed' (card declined etc.) can claim a fresh reference and try again,
-- rather than being stuck forever with no way to pay. Called by
-- lib/marketplace/exchange-software.ts right before starting a real Kebu
-- Checkout session; never grants access itself. ---
create function public.exchange_accept_paid_software_offer(company uuid, offer uuid, reference text)
returns table(seller uuid, buyer uuid, product text, monthly_xof integer, seller_label text, buyer_label text)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare v_row public.exchange_software_offers%rowtype;
begin
 if not exists(select from public.business_members where business_id=company and user_id=auth.uid() and status='active' and role in ('founder','cofounder')) then raise insufficient_privilege; end if;
 if nullif(btrim(reference),'') is null then raise exception 'payment reference is required'; end if;
 update public.exchange_software_offers
   set state='accepted', decided_at=now(), decided_by=auth.uid(),
       payment_status='awaiting_payment', provider_reference=reference
 where id=offer and buyer=company and is_free=false
   and (state='offered' or (state='accepted' and payment_status='failed'))
 returning * into v_row;
 if not found then raise exception 'Offer unavailable'; end if;
 return query select v_row.seller, v_row.buyer, v_row.product, v_row.monthly_xof, v_row.seller_label, v_row.buyer_label;
end $$;

revoke all on function public.exchange_offer_software(uuid,text,text,integer,text,boolean),public.exchange_decide_software(uuid,uuid,text),public.exchange_accept_paid_software_offer(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.exchange_offer_software(uuid,text,text,integer,text,boolean),public.exchange_decide_software(uuid,uuid,text),public.exchange_accept_paid_software_offer(uuid,uuid,text) to authenticated;

-- --- Payment ledger — the B2B equivalent of shop_payment_ledger_events /
-- developer_payouts: an append-only record of what each software offer
-- actually paid, which seller it is owed to. Shop's ledger is FK'd to a
-- Shop `project`, and developer_payouts to a `developer_profile` — neither
-- fits a business-to-business software offer with no project or developer
-- profile involved, so this reuses the exact same event shape
-- (rail/event_type/provider/provider_reference/meta), keyed to the offer
-- and the two real businesses instead. ---
create table public.exchange_software_payment_ledger (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.exchange_software_offers(id) on delete cascade,
  seller uuid not null references public.businesses(id),
  buyer uuid not null references public.businesses(id),
  rail text not null check (rail in ('card','stripe','free','manual')),
  event_type text not null check (event_type in ('paid','failed')),
  amount_xof integer not null check (amount_xof >= 0),
  provider text not null default '' check (char_length(provider) <= 40),
  provider_reference text not null default '' check (char_length(provider_reference) <= 200),
  provider_payment_id text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index exchange_software_ledger_offer_idx on public.exchange_software_payment_ledger (offer_id, created_at desc);
create index exchange_software_ledger_seller_idx on public.exchange_software_payment_ledger (seller, created_at desc);
alter table public.exchange_software_payment_ledger enable row level security;
revoke all on public.exchange_software_payment_ledger from public,anon,authenticated;
grant select on public.exchange_software_payment_ledger to authenticated;
create policy founders_read_software_ledger on public.exchange_software_payment_ledger for select to authenticated using
(exists(select 1 from public.business_members m where m.business_id in (seller,buyer) and m.user_id=(select auth.uid()) and m.status='active' and m.role in ('founder','cofounder')));
-- Inserts only from exchange_mark_software_offer_paid (service-role only, below).

-- --- exchange_mark_software_offer_paid: the service-role-only, atomic,
-- idempotent completion step every PSP webhook calls through
-- lib/payments/mark-purchase-paid.ts — exactly complete_shop_payment's own
-- law ("paid only after a verified webhook; never from the browser"),
-- applied to this table. Writes the ledger row and is the ONLY function
-- that ever sets access_granted_at for a paid offer. ---
create function public.exchange_mark_software_offer_paid(p_reference text, p_payment_id text default null, p_provider text default null)
returns table(offer_id uuid, seller uuid, buyer uuid, already_paid boolean)
language plpgsql security definer set search_path='' as $$
declare v_row public.exchange_software_offers%rowtype;
begin
 if nullif(btrim(p_reference),'') is null then raise exception 'payment reference is required'; end if;
 select * into v_row from public.exchange_software_offers where provider_reference=p_reference for update;
 if not found then return; end if;

 if v_row.payment_status='paid' then
   return query select v_row.id, v_row.seller, v_row.buyer, true;
   return;
 end if;

 update public.exchange_software_offers
   set payment_status='paid',
       payment_provider=coalesce(p_provider, payment_provider),
       provider_payment_id=coalesce(nullif(btrim(p_payment_id),''), provider_payment_id),
       access_granted_at=now()
 where id=v_row.id;

 insert into public.exchange_software_payment_ledger(offer_id,seller,buyer,rail,event_type,amount_xof,provider,provider_reference,provider_payment_id,meta)
 values (
   v_row.id, v_row.seller, v_row.buyer,
   case when p_provider in ('card','stripe') then p_provider else 'manual' end,
   'paid', v_row.monthly_xof, coalesce(p_provider,''), p_reference, p_payment_id,
   jsonb_build_object('product', v_row.product)
 );

 return query select v_row.id, v_row.seller, v_row.buyer, false;
end $$;

-- --- exchange_mark_software_offer_failed: records a declined/failed charge
-- without ever touching access_granted_at (requirement: a failed payment
-- must NOT grant access). ---
create function public.exchange_mark_software_offer_failed(p_reference text, p_reason text default null)
returns void language plpgsql security definer set search_path='' as $$
declare v_row public.exchange_software_offers%rowtype;
begin
 if nullif(btrim(p_reference),'') is null then raise exception 'payment reference is required'; end if;
 select * into v_row from public.exchange_software_offers where provider_reference=p_reference for update;
 if not found or v_row.payment_status='paid' then return; end if;

 update public.exchange_software_offers set payment_status='failed' where id=v_row.id;

 insert into public.exchange_software_payment_ledger(offer_id,seller,buyer,rail,event_type,amount_xof,provider,provider_reference,meta)
 values (v_row.id, v_row.seller, v_row.buyer, coalesce(v_row.payment_provider,'manual'), 'failed', v_row.monthly_xof,
   coalesce(v_row.payment_provider,''), p_reference, jsonb_build_object('reason', p_reason));
end $$;

revoke all on function public.exchange_mark_software_offer_paid(text,text,text),public.exchange_mark_software_offer_failed(text,text) from public,anon,authenticated;
grant execute on function public.exchange_mark_software_offer_paid(text,text,text),public.exchange_mark_software_offer_failed(text,text) to service_role;
