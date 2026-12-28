-- Restore missing 010/035/036/038 schema on clean installations only.
do $restore$
begin
if to_regclass('public.site_subscriptions') is null then
create table if not exists public.site_subscriptions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'past_due', 'cancelled', 'expired')),
  amount_usd_cents integer not null default 400 check (amount_usd_cents >= 0),
  currency text not null default 'USD',
  period_start timestamptz,
  period_end timestamptz,
  joko_reference text,
  joko_payment_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists site_subscriptions_project_status_idx
  on public.site_subscriptions (project_id, status, period_end desc);

create index if not exists site_subscriptions_owner_idx
  on public.site_subscriptions (owner_id, created_at desc);
alter table public.site_subscriptions
  add column tier text not null default 'free',
  add column plan text not null default 'monthly',
  add column billing_interval text not null default 'monthly',
  add column autopay_enabled boolean not null default false,
  add column next_billing_at timestamptz,
  add column pending_checkout_url text,
  add column last_renewal_attempt_at timestamptz;
alter table public.site_subscriptions enable row level security;
revoke all on public.site_subscriptions from anon, authenticated, public;
grant select, insert on public.site_subscriptions to authenticated;
create policy subscription_owner_read on public.site_subscriptions for select to authenticated
  using (owner_id = auth.uid());
create policy subscription_owner_free on public.site_subscriptions for insert to authenticated
  with check (owner_id = auth.uid() and status = 'active' and tier = 'free'
    and amount_usd_cents = 0 and currency = 'USD' and not autopay_enabled
    and joko_payment_id is null and pending_checkout_url is null and next_billing_at is null
    and last_renewal_attempt_at is null and joko_reference = 'kebu-free-' || left(project_id::text,8)
    and exists (select from public.projects p where p.id = project_id and p.owner_id = auth.uid()));
end if;
end $restore$;
notify pgrst,'reload schema';
