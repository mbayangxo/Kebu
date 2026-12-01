-- Shop payouts, part 2:
--  1. linked_payout_accounts — a merchant can save a real bank/mobile-money
--     destination once and reuse it, instead of retyping it on every withdrawal.
--  2. "Cash out at a Joko agent" — a new shop_payout_requests method that issues
--     a real redemption code (random, unique, time-limited) instead of a bank/
--     mobile-money destination. Honest scope: this builds the real request +
--     code issuance + validated redemption bookkeeping. It stops, by design, at
--     "an agent (today: Kebu ops, standing in for the not-yet-built physical
--     agent network) confirms the redemption" — no physical agent terminal
--     network exists yet, same documented boundary as the Joko Partner API gap
--     in docs/decisions/2026-09-08-joko-partner-api-align.md. request_shop_payout
--     (money ACTUALLY reaching a bank/mobile-money account, or an agent actually
--     handing over cash) still requires a live payment-rail credential this
--     sandbox does not have; see markShopPayoutPaid for the same honest
--     "an operator confirms it happened outside the app" pattern already used
--     for bank/mobile-money payouts.

create table if not exists public.linked_payout_accounts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  method text not null check (method in ('wave', 'orange_money', 'bank_transfer')),
  account_holder_name text not null check (char_length(trim(account_holder_name)) between 1 and 120),
  account_number text not null check (char_length(trim(account_number)) between 4 and 34),
  provider_label text check (provider_label is null or char_length(provider_label) <= 80),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);

create index if not exists linked_payout_accounts_project_idx
  on public.linked_payout_accounts (project_id, created_at desc)
  where archived_at is null;

alter table public.linked_payout_accounts enable row level security;

drop policy if exists "Owners manage linked payout accounts" on public.linked_payout_accounts;
create policy "Owners manage linked payout accounts"
  on public.linked_payout_accounts for all
  using (
    exists (
      select 1 from public.projects p
      where p.id = linked_payout_accounts.project_id and p.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = linked_payout_accounts.project_id and p.owner_id = auth.uid()
    )
  );

revoke all on public.linked_payout_accounts from public, anon;
grant select, insert, update, delete on public.linked_payout_accounts to authenticated;
grant all on public.linked_payout_accounts to service_role;

-- --- Agent cash-out -----------------------------------------------------

alter table public.shop_payout_requests
  drop constraint if exists shop_payout_requests_method_check;
alter table public.shop_payout_requests
  add constraint shop_payout_requests_method_check
  check (method in ('wave', 'orange_money', 'bank_transfer', 'manual', 'agent_cash_pickup'));

alter table public.shop_payout_requests
  add column if not exists linked_payout_account_id uuid references public.linked_payout_accounts(id) on delete set null,
  add column if not exists redemption_code text,
  add column if not exists code_expires_at timestamptz;

alter table public.shop_payout_requests
  add constraint shop_payout_requests_redemption_code_format
  check (redemption_code is null or redemption_code ~ '^JK-[A-Z0-9]{8}$');

create unique index if not exists shop_payout_requests_redemption_code_idx
  on public.shop_payout_requests (redemption_code)
  where redemption_code is not null;

comment on column public.shop_payout_requests.redemption_code is
  'Only set for method = agent_cash_pickup. Presented at a physical Joko agent location.';

-- Supersedes the 20261103180000 version to also accept agent_cash_pickup and issue
-- a real, unique, time-limited redemption code for it (no destination phone/account
-- number needed — the merchant's own name on the request is what the agent checks).
create or replace function public.request_shop_payout(
  p_project_id uuid,
  p_requested_by uuid,
  p_amount_xof integer,
  p_method text,
  p_destination_phone text,
  p_destination_account_name text,
  p_linked_payout_account_id uuid default null
)
returns public.shop_payout_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance record;
  v_row public.shop_payout_requests%rowtype;
  v_code text;
  v_attempt int := 0;
begin
  if p_amount_xof is null or p_amount_xof <= 0 then
    raise exception 'Payout amount must be greater than zero.';
  end if;
  if p_method not in ('wave', 'orange_money', 'bank_transfer', 'manual', 'agent_cash_pickup') then
    raise exception 'Unsupported payout method.';
  end if;
  if nullif(btrim(p_destination_account_name), '') is null then
    raise exception 'A name for this withdrawal is required.';
  end if;
  if p_method != 'agent_cash_pickup' and nullif(btrim(p_destination_phone), '') is null then
    raise exception 'A destination phone/account is required.';
  end if;

  if p_linked_payout_account_id is not null then
    if not exists (
      select 1 from public.linked_payout_accounts a
      where a.id = p_linked_payout_account_id
        and a.project_id = p_project_id
        and a.archived_at is null
    ) then
      raise exception 'Saved payout account not found for this shop.';
    end if;
  end if;

  -- Serialize concurrent payout requests for this project within this transaction only.
  perform pg_advisory_xact_lock(hashtext('shop_payout:' || p_project_id::text));

  select * into v_balance from public.shop_seller_balance(p_project_id);

  if p_amount_xof > v_balance.available_xof then
    raise exception 'Requested amount (% XOF) exceeds available balance (% XOF).',
      p_amount_xof, v_balance.available_xof;
  end if;

  if p_method = 'agent_cash_pickup' then
    loop
      v_attempt := v_attempt + 1;
      v_code := 'JK-' || upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 8));
      begin
        insert into public.shop_payout_requests (
          project_id, requested_by, amount_xof, method,
          destination_phone, destination_account_name,
          linked_payout_account_id, redemption_code, code_expires_at
        ) values (
          p_project_id, p_requested_by, p_amount_xof, p_method,
          coalesce(nullif(btrim(p_destination_phone), ''), 'N/A — agent pickup'),
          btrim(p_destination_account_name),
          null, v_code, now() + interval '7 days'
        )
        returning * into v_row;
        exit;
      exception when unique_violation then
        if v_attempt >= 5 then
          raise exception 'Could not generate a unique redemption code — try again.';
        end if;
      end;
    end loop;
  else
    insert into public.shop_payout_requests (
      project_id, requested_by, amount_xof, method, destination_phone, destination_account_name,
      linked_payout_account_id
    ) values (
      p_project_id, p_requested_by, p_amount_xof, p_method,
      btrim(p_destination_phone), btrim(p_destination_account_name),
      p_linked_payout_account_id
    )
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

revoke all on function public.request_shop_payout(uuid, uuid, integer, text, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.request_shop_payout(uuid, uuid, integer, text, text, text, uuid)
  to service_role;

-- Old 6-arg signature is now shadowed by overload resolution ambiguity risk — drop it so
-- every caller moves to the 7-arg form (the TS layer always passes all 7).
drop function if exists public.request_shop_payout(uuid, uuid, integer, text, text, text);

-- Confirm a real agent-location redemption (today: a Kebu ops action standing in for a
-- physical agent terminal — see migration header). Service-role only, same trust boundary
-- as markShopPayoutPaid: the caller must already have verified the operator's access.
create or replace function public.redeem_shop_agent_cashout(
  p_code text,
  p_redeemed_by uuid,
  p_note text default null
)
returns public.shop_payout_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.shop_payout_requests%rowtype;
begin
  select * into v_row
  from public.shop_payout_requests
  where redemption_code = upper(btrim(p_code))
    and method = 'agent_cash_pickup'
  for update;

  if v_row.id is null then
    raise exception 'Redemption code not found.';
  end if;

  if v_row.status not in ('requested', 'processing') then
    raise exception 'This redemption was already %.', v_row.status;
  end if;

  if v_row.code_expires_at is not null and v_row.code_expires_at < now() then
    -- A RAISE here would roll back this very UPDATE (same statement), silently
    -- leaving the request stuck as "requested" forever. Persist the failure and
    -- return it instead — the caller checks the returned status, same contract
    -- as the success path below.
    update public.shop_payout_requests
      set status = 'failed', failure_reason = 'Redemption code expired before an agent confirmed it.',
          processed_at = now(), processed_by = p_redeemed_by
      where id = v_row.id
      returning * into v_row;
    return v_row;
  end if;

  update public.shop_payout_requests
    set status = 'paid', processed_at = now(), processed_by = p_redeemed_by,
        note = coalesce(nullif(btrim(p_note), ''), note)
    where id = v_row.id
    returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.redeem_shop_agent_cashout(text, uuid, text) from public, anon, authenticated;
grant execute on function public.redeem_shop_agent_cashout(text, uuid, text) to service_role;

notify pgrst, 'reload schema';
