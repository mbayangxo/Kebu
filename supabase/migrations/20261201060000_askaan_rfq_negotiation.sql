-- Askaan B2B negotiation / request-for-quote (RFQ).
--
-- Today's audit found Askaan (app/b2b/page.tsx, app/api/b2b/directory) is a plain,
-- read-only supplier directory: businesses publish a profile, other businesses browse
-- it, and any deal happens off-platform over WhatsApp/email with nothing recorded.
-- This adds the missing negotiation capability the product vision describes: a buyer
-- business can send a real RFQ (product/service, quantity, target price, terms) to a
-- seller business found in the directory, the seller can counter, accept or decline,
-- and either side can keep countering across multiple rounds until one side accepts
-- or declines. It is modeled as a real negotiation thread (one row per round, not a
-- single request/response pair) so the full back-and-forth history is preserved.
--
-- This is NOT Exchange (exchange_software_offers, 20261129060000). Exchange is a
-- narrower, founder-to-founder private software term sheet with no counter-offer
-- rounds. Askaan RFQ is the general goods/services negotiation surface for the public
-- directory; see docs/product/KEBU-ASKAAN-EXCHANGE-RELATIONSHIP.md. Separate tables,
-- separate functions, Exchange is untouched.
--
-- Mutation only ever happens through the two SECURITY DEFINER functions below
-- (askaan_create_rfq, askaan_respond_rfq), which hold the turn-taking and state-machine
-- rules atomically under a row lock — mirroring exchange_offer_software /
-- exchange_decide_software's own shape. authenticated only ever gets SELECT on the
-- tables themselves (enforced by REVOKE/GRANT, not just RLS), so there is no raw-insert
-- path that could bypass "whose turn is it" or write to a closed thread.

create table public.askaan_rfq_threads (
  id uuid primary key default gen_random_uuid(),
  buyer_business_id uuid not null references public.businesses(id),
  seller_business_id uuid not null references public.businesses(id),
  product_or_service text not null check (char_length(trim(product_or_service)) between 2 and 160),
  status text not null default 'open' check (status in ('open', 'accepted', 'declined')),
  round_count integer not null default 1 check (round_count >= 1),
  last_sender_business_id uuid not null references public.businesses(id),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  check (buyer_business_id <> seller_business_id)
);

-- One open negotiation per buyer/seller/product at a time — matches
-- exchange_software_offers' exchange_one_pending_offer convention.
create unique index askaan_rfq_one_open_thread
  on public.askaan_rfq_threads (buyer_business_id, seller_business_id, lower(trim(product_or_service)))
  where status = 'open';
create index askaan_rfq_threads_buyer_idx on public.askaan_rfq_threads (buyer_business_id, updated_at desc);
create index askaan_rfq_threads_seller_idx on public.askaan_rfq_threads (seller_business_id, updated_at desc);

alter table public.askaan_rfq_threads enable row level security;
revoke all on public.askaan_rfq_threads from public, anon, authenticated;
grant select on public.askaan_rfq_threads to authenticated;

create policy askaan_rfq_threads_parties_read on public.askaan_rfq_threads for select to authenticated using (
  exists (
    select 1 from public.business_members m
    where m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.business_id in (askaan_rfq_threads.buyer_business_id, askaan_rfq_threads.seller_business_id)
  )
);

create table public.askaan_rfq_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.askaan_rfq_threads(id) on delete cascade,
  round_number integer not null check (round_number >= 1),
  sender_business_id uuid not null references public.businesses(id),
  sender_user_id uuid not null references auth.users(id) on delete restrict,
  kind text not null check (kind in ('request', 'counter', 'accept', 'decline')),
  quantity integer check (quantity is null or quantity > 0),
  unit text check (unit is null or char_length(trim(unit)) between 1 and 40),
  target_price_minor bigint check (target_price_minor is null or target_price_minor >= 0),
  currency text not null default 'XOF' check (currency ~ '^[A-Z]{3}$'),
  terms text check (terms is null or char_length(terms) <= 2000),
  note text check (note is null or char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  unique (thread_id, round_number),
  -- A request or counter always carries real quote terms; a decision (accept/decline)
  -- does not have to restate them.
  check (
    (kind in ('request', 'counter') and quantity is not null and target_price_minor is not null and terms is not null)
    or kind in ('accept', 'decline')
  )
);

create index askaan_rfq_messages_thread_idx on public.askaan_rfq_messages (thread_id, round_number);

alter table public.askaan_rfq_messages enable row level security;
revoke all on public.askaan_rfq_messages from public, anon, authenticated;
grant select on public.askaan_rfq_messages to authenticated;

create policy askaan_rfq_messages_parties_read on public.askaan_rfq_messages for select to authenticated using (
  exists (
    select 1 from public.askaan_rfq_threads t
    join public.business_members m on m.business_id in (t.buyer_business_id, t.seller_business_id)
    where t.id = askaan_rfq_messages.thread_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  )
);

-- Buyer opens a negotiation with a seller found in the Askaan directory, by the
-- seller's public Kebu ID.
create function public.askaan_create_rfq(
  p_buyer_business uuid,
  p_seller_kebu_id text,
  p_product text,
  p_quantity integer,
  p_unit text,
  p_target_price_minor bigint,
  p_currency text,
  p_terms text,
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seller uuid;
  v_thread uuid;
begin
  if not exists (
    select 1 from public.business_members
    where business_id = p_buyer_business
      and user_id = auth.uid()
      and status = 'active'
      and role <> 'viewer'
  ) then
    raise insufficient_privilege using message = 'Not an active member of the buyer business.';
  end if;

  if p_quantity is null or p_quantity <= 0 or p_target_price_minor is null or p_target_price_minor < 0
    or trim(coalesce(p_terms, '')) = '' or trim(coalesce(p_product, '')) = '' then
    raise exception 'An RFQ needs a product/service, quantity, target price and terms.';
  end if;

  select id into v_seller from public.businesses where public_kebu_id = trim(p_seller_kebu_id);
  if v_seller is null then
    raise exception 'Seller business not found.';
  end if;
  if v_seller = p_buyer_business then
    raise exception 'Cannot send an RFQ to your own business.';
  end if;

  insert into public.askaan_rfq_threads (
    buyer_business_id, seller_business_id, product_or_service,
    status, round_count, last_sender_business_id, created_by
  ) values (
    p_buyer_business, v_seller, trim(p_product),
    'open', 1, p_buyer_business, auth.uid()
  ) returning id into strict v_thread;

  insert into public.askaan_rfq_messages (
    thread_id, round_number, sender_business_id, sender_user_id, kind,
    quantity, unit, target_price_minor, currency, terms, note
  ) values (
    v_thread, 1, p_buyer_business, auth.uid(), 'request',
    p_quantity, nullif(trim(coalesce(p_unit, '')), ''), p_target_price_minor,
    coalesce(upper(trim(p_currency)), 'XOF'), trim(p_terms), nullif(trim(coalesce(p_note, '')), '')
  );

  return v_thread;
end;
$$;
revoke all on function public.askaan_create_rfq(uuid, text, text, integer, text, bigint, text, text, text) from public, anon;
grant execute on function public.askaan_create_rfq(uuid, text, text, integer, text, bigint, text, text, text) to authenticated;

-- Seller (or buyer, on later rounds) counters, accepts or declines — strictly
-- alternating turns, enforced here, not left to the client.
create function public.askaan_respond_rfq(
  p_acting_business uuid,
  p_thread uuid,
  p_action text,
  p_quantity integer,
  p_unit text,
  p_target_price_minor bigint,
  p_currency text,
  p_terms text,
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_thread public.askaan_rfq_threads;
  v_message uuid;
  v_next_round integer;
  v_new_status text;
begin
  if p_action not in ('counter', 'accept', 'decline') then
    raise exception 'Invalid action.';
  end if;

  if not exists (
    select 1 from public.business_members
    where business_id = p_acting_business
      and user_id = auth.uid()
      and status = 'active'
      and role <> 'viewer'
  ) then
    raise insufficient_privilege using message = 'Not an active member of the acting business.';
  end if;

  select * into v_thread
  from public.askaan_rfq_threads
  where id = p_thread
    and status = 'open'
    and (buyer_business_id = p_acting_business or seller_business_id = p_acting_business)
  for update;

  if not found then
    raise exception 'Negotiation not found, or already closed.';
  end if;

  if v_thread.last_sender_business_id = p_acting_business then
    raise exception 'Waiting on the other business to respond.';
  end if;

  if p_action = 'counter' and (
    p_quantity is null or p_quantity <= 0
    or p_target_price_minor is null or p_target_price_minor < 0
    or trim(coalesce(p_terms, '')) = ''
  ) then
    raise exception 'A counter-offer needs quantity, target price and terms.';
  end if;

  v_next_round := v_thread.round_count + 1;
  v_new_status := case p_action when 'accept' then 'accepted' when 'decline' then 'declined' else 'open' end;

  insert into public.askaan_rfq_messages (
    thread_id, round_number, sender_business_id, sender_user_id, kind,
    quantity, unit, target_price_minor, currency, terms, note
  ) values (
    p_thread, v_next_round, p_acting_business, auth.uid(),
    p_action,
    p_quantity, nullif(trim(coalesce(p_unit, '')), ''), p_target_price_minor,
    coalesce(upper(trim(p_currency)), 'XOF'),
    nullif(trim(coalesce(p_terms, '')), ''), nullif(trim(coalesce(p_note, '')), '')
  ) returning id into strict v_message;

  update public.askaan_rfq_threads
  set round_count = v_next_round,
      last_sender_business_id = p_acting_business,
      status = v_new_status,
      last_message_at = now(),
      updated_at = now()
  where id = p_thread;

  return v_message;
end;
$$;
revoke all on function public.askaan_respond_rfq(uuid, uuid, text, integer, text, bigint, text, text, text) from public, anon;
grant execute on function public.askaan_respond_rfq(uuid, uuid, text, integer, text, bigint, text, text, text) to authenticated;
