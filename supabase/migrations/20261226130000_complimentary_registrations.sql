create table public.complimentary_registrations (
  event_key text not null check (length(event_key) between 1 and 80),
  receipt_digest text not null check (receipt_digest ~ '^[0-9a-f]{64}$'),
  answers jsonb not null check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 4096),
  created_at timestamptz not null default now(),
  primary key (event_key, receipt_digest)
);
alter table public.complimentary_registrations enable row level security;
revoke all on public.complimentary_registrations from public, anon, authenticated, service_role;
grant select, insert on public.complimentary_registrations to service_role;
