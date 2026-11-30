-- Kebu-held JOKO/Cauris wallet balance a buyer can spend instantly in Shop
-- ("Quick buy with JOKO wallet"). Same honest, ledger-only design already
-- shipped for public.reach_wallets (Reach's own Cauris ad-spend wallet) --
-- a real, row-locked, auditable balance, never a number the UI invents.
-- Funding this balance from a real money rail (mobile money, JOKO's own
-- top-up) is separate future work; until then balances start at 0 and
-- quick-buy correctly falls back to normal checkout for everyone.

create table if not exists public.joko_wallets (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  balance_cauris numeric(14, 2) not null default 0
    check (balance_cauris >= 0 and balance_cauris <= 10000000),
  updated_at timestamptz not null default now()
);

create table if not exists public.joko_wallet_ledger (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  amount_cauris numeric(14, 2) not null check (amount_cauris <> 0),
  reason text not null check (char_length(trim(reason)) between 1 and 120),
  order_id uuid references public.shop_orders(id) on delete set null,
  idempotency_key text check (char_length(idempotency_key) <= 160),
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists joko_wallet_ledger_owner_idx
  on public.joko_wallet_ledger (owner_id, created_at desc);

create unique index if not exists joko_wallet_ledger_idempotency_idx
  on public.joko_wallet_ledger (owner_id, idempotency_key)
  where idempotency_key is not null;

alter table public.joko_wallets enable row level security;
alter table public.joko_wallet_ledger enable row level security;

drop policy if exists "Owners read joko wallet" on public.joko_wallets;
create policy "Owners read joko wallet"
  on public.joko_wallets for select
  using (owner_id = auth.uid());

drop policy if exists "Owners read joko wallet ledger" on public.joko_wallet_ledger;
create policy "Owners read joko wallet ledger"
  on public.joko_wallet_ledger for select
  using (owner_id = auth.uid());

-- All balance mutations go through joko_wallet_apply_ledger() (service-role only) --
-- never a direct client UPDATE/INSERT, so a stray client call can never move money.

grant select on public.joko_wallets to authenticated;
grant select on public.joko_wallet_ledger to authenticated;
grant all on public.joko_wallets to service_role;
grant all on public.joko_wallet_ledger to service_role;

/**
 * Atomically read-or-create the wallet row, lock it, apply a signed Cauris
 * amount (credit > 0, debit < 0), and record the ledger entry — all inside
 * one row lock so two concurrent quick-buys (or a quick-buy racing a top-up)
 * can never both read a stale balance. A debit that would take the balance
 * below 0 is refused (p_applied = false, balance unchanged) instead of
 * raising, so a caller can cleanly fall back to normal checkout.
 *
 * Idempotent when p_idempotency_key is given: a second call with the same
 * (owner_id, idempotency_key) returns the already-applied result without
 * re-charging — the same guard pattern as complete_shop_payment's
 * reference-based idempotency.
 */
create or replace function public.joko_wallet_apply_ledger(
  p_owner_id uuid,
  p_amount_cauris numeric,
  p_reason text,
  p_order_id uuid default null,
  p_idempotency_key text default null
)
returns table(balance_cauris numeric, applied boolean, already_applied boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.joko_wallet_ledger%rowtype;
  v_balance numeric(14, 2);
  v_next numeric(14, 2);
begin
  if p_amount_cauris is null or p_amount_cauris = 0 then
    raise exception 'amount_cauris must be non-zero';
  end if;
  if nullif(btrim(p_reason), '') is null then
    raise exception 'reason is required';
  end if;

  if p_idempotency_key is not null then
    select * into v_existing
      from public.joko_wallet_ledger
     where owner_id = p_owner_id and idempotency_key = p_idempotency_key;
    if found then
      select w.balance_cauris into v_balance from public.joko_wallets w where w.owner_id = p_owner_id;
      return query select coalesce(v_balance, 0), true, true;
      return;
    end if;
  end if;

  insert into public.joko_wallets (owner_id, balance_cauris)
  values (p_owner_id, 0)
  on conflict (owner_id) do nothing;

  select w.balance_cauris into v_balance
    from public.joko_wallets w
   where w.owner_id = p_owner_id
   for update;

  v_next := v_balance + p_amount_cauris;
  if v_next < 0 then
    return query select v_balance, false, false;
    return;
  end if;

  update public.joko_wallets set balance_cauris = v_next, updated_at = now() where owner_id = p_owner_id;

  insert into public.joko_wallet_ledger (owner_id, amount_cauris, reason, order_id, idempotency_key)
  values (p_owner_id, p_amount_cauris, p_reason, p_order_id, p_idempotency_key);

  return query select v_next, true, false;
end;
$$;

revoke all on function public.joko_wallet_apply_ledger(uuid, numeric, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.joko_wallet_apply_ledger(uuid, numeric, text, uuid, text)
  to service_role;

notify pgrst, 'reload schema';
