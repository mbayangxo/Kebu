-- Transactional email outbox (receipts first). Every message Kebu sends to a buyer is
-- recorded here exactly once per (dedupe_key), so a retried or duplicated payment
-- webhook can never send two receipts. Until a real provider is switched on
-- (EMAIL_TRANSPORT=resend + RESEND_API_KEY + RECEIPT_FROM_EMAIL), messages are only
-- captured here (transport 'test', status 'captured') — the initial test email service.
-- Server-only: RLS on with no policies; anon/authenticated have no access.
create table if not exists public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('order_received', 'payment_confirmed')),
  dedupe_key text not null unique check (char_length(dedupe_key) between 8 and 200),
  project_id uuid references public.projects(id) on delete set null,
  order_id uuid references public.shop_orders(id) on delete set null,
  to_email text not null check (char_length(to_email) between 3 and 254),
  subject text not null check (char_length(subject) between 1 and 200),
  html text not null check (char_length(html) <= 200000),
  text_body text not null default '' check (char_length(text_body) <= 50000),
  transport text not null check (transport in ('test', 'resend')),
  status text not null default 'captured' check (status in ('captured', 'sent', 'failed')),
  error text check (error is null or char_length(error) <= 1000),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists email_outbox_order_idx on public.email_outbox (order_id, kind);
create index if not exists email_outbox_project_created_idx on public.email_outbox (project_id, created_at desc);

alter table public.email_outbox enable row level security;
revoke all on public.email_outbox from public, anon, authenticated;
grant all on public.email_outbox to service_role;
