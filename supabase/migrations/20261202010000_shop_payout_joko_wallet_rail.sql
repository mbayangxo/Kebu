-- Shop payouts: add 'joko_wallet' as a second automated rail alongside the
-- 'bank_transfer' Paystack automation (migration 20261201002000). A seller can
-- now cash out through JOKO's own, already-built wallet + physical agent
-- network (see lib/shop/joko-wallet-payout.ts) instead of Kebu needing a fake
-- agent network of its own.
--
-- No new column: a 'joko_wallet' linked_payout_accounts row reuses the existing
-- account_number column to hold the seller's JOKO-linked phone number — exactly
-- the same way 'wave'/'orange_money' rows already store a phone number there.
-- This migration only widens the two method CHECK constraints and the
-- request_shop_payout() method whitelist to accept the new value; it does not
-- enable anything by itself — the automated payout code path
-- (lib/shop/joko-wallet-payout.ts) is additionally gated by the
-- JOKO_WALLET_PAYOUTS_ENABLED environment variable, which defaults to off. With
-- it off (the default), this value simply behaves like any other manual-payout
-- method: a seller can request it, and an admin confirms it by hand via
-- mark-paid/mark-failed, same as 'wave'/'orange_money' today.

alter table public.shop_payout_requests
  drop constraint if exists shop_payout_requests_method_check;
alter table public.shop_payout_requests
  add constraint shop_payout_requests_method_check
  check (method in ('wave', 'orange_money', 'bank_transfer', 'manual', 'agent_cash_pickup', 'joko_wallet'));

alter table public.linked_payout_accounts
  drop constraint if exists linked_payout_accounts_method_check;
alter table public.linked_payout_accounts
  add constraint linked_payout_accounts_method_check
  check (method in ('wave', 'orange_money', 'bank_transfer', 'joko_wallet'));

-- Supersedes the 20261130000000 version to also accept 'joko_wallet'. Identical
-- body otherwise — same signature, same locking, same balance check.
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
  if p_method not in ('wave', 'orange_money', 'bank_transfer', 'manual', 'agent_cash_pickup', 'joko_wallet') then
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

notify pgrst, 'reload schema';
