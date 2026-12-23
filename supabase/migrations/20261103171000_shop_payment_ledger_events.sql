-- public.shop_payment_ledger_events is used by
-- 20260920012000_complete_shop_payment_atomically.sql (already earlier in
-- this chain) and a dozen later canonical migrations, but — unlike every
-- other gap this session has promoted — it is never CREATEd by ANY
-- migration file in this repository, canonical or archived legacy.
-- Confirmed by a real from-scratch replay against a local Supabase CLI
-- stack ("relation public.shop_payment_ledger_events does not exist"),
-- and by grepping every migrations_archive/legacy/*.sql file for its
-- name: no match. lib/shop/payment-ledger.ts's own recordPaymentLedgerEvent()
-- comment ("Table may be missing until migration 068") points at a
-- migration number that was never actually committed to this repository
-- either (migrations_archive/legacy/ jumps from 066 straight to 069/070 —
-- no 067 or 068 file exists) — this table was created directly on the
-- hosted project, out of band, like 20260919204300_define_touch_updated_at.sql's
-- touch_updated_at() earlier in this session.
--
-- Reconstructed (not "verbatim", since no source file exists) from every
-- real read/write site, not guessed: lib/shop/payment-ledger.ts's own
-- recordPaymentLedgerEvent() insert (project_id, order_id, rail,
-- event_type, amount_xof, currency, provider, provider_reference, meta)
-- and 20260920012000_complete_shop_payment_atomically.sql's identical SQL
-- insert give the exact column list and types; rail/event_type are kept
-- as plain `text` (not a CHECK-constrained enum) because
-- lib/shop/payment-ledger.ts's own PaymentLedgerRail/PaymentLedgerEventType
-- TypeScript unions are the real, evolving source of truth for which
-- values are valid, and a second, independently-maintained SQL CHECK list
-- would drift from it exactly the way this table's own absence already
-- shows a schema can drift from the code that depends on it. Indexes match
-- the real query shapes seen across every canonical migration that reads
-- this table (by project_id, filtered by event_type and/or rail).
create table if not exists public.shop_payment_ledger_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  order_id uuid references public.shop_orders(id) on delete set null,
  rail text not null,
  event_type text not null,
  amount_xof bigint,
  currency text not null default 'XOF',
  provider text,
  provider_reference text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists shop_payment_ledger_events_project_idx
  on public.shop_payment_ledger_events (project_id, created_at desc);
create index if not exists shop_payment_ledger_events_project_type_idx
  on public.shop_payment_ledger_events (project_id, event_type, rail);
create index if not exists shop_payment_ledger_events_order_idx
  on public.shop_payment_ledger_events (order_id)
  where order_id is not null;

alter table public.shop_payment_ledger_events enable row level security;

-- Written only by SECURITY DEFINER functions (complete_shop_payment and
-- siblings) and recordPaymentLedgerEvent() via the service-role client —
-- never directly by a browser session. Owners may read their own
-- project's ledger (e.g. for the seller balance screen's own detail view).
revoke all on public.shop_payment_ledger_events from public, anon, authenticated;
grant select on public.shop_payment_ledger_events to authenticated;
grant all on public.shop_payment_ledger_events to service_role;

drop policy if exists "Owners read shop_payment_ledger_events" on public.shop_payment_ledger_events;
create policy "Owners read shop_payment_ledger_events"
  on public.shop_payment_ledger_events for select
  using (
    exists (
      select 1 from public.projects p
      where p.id = shop_payment_ledger_events.project_id and p.owner_id = auth.uid()
    )
  );
