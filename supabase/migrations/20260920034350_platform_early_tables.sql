-- public.platform_events, public.platform_usage_daily and
-- public.user_notifications are indexed/policied by the very next
-- migration, 20260920034500_track_b_acceptance_hardening.sql, but none of
-- the three is actually CREATEd until
-- 20260920040000_platform_durability.sql, five minutes later by canonical
-- timestamp. Confirmed by a real from-scratch replay against a local
-- Supabase CLI stack ("relation ... does not exist" for each in turn): on
-- the hosted project all three tables must have existed before 034500 was
-- applied there, out of the canonical timestamp order those two migration
-- files now carry — the same class of ordering gap as
-- 20260919204300_define_touch_updated_at.sql, this session.
--
-- Defines only these three tables + their indexes/RLS/policies (copied
-- verbatim from platform_durability.sql's own definitions), via `create
-- table if not exists`, so that migration's own identical statements are a
-- safe no-op when it runs five minutes later. The rest of that migration
-- (platform_jobs, feature flags, the claim_platform_jobs()/
-- increment_platform_usage() functions) is unaffected and still created
-- there, in its own place in the chain.
create table if not exists public.platform_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (char_length(event_type) between 3 and 120),
  aggregate_type text,
  aggregate_id uuid,
  project_id uuid references public.projects(id) on delete set null,
  actor_user_id uuid references auth.users(id) on delete set null,
  idempotency_key text unique,
  payload jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);
create index if not exists platform_events_project_time_idx on public.platform_events(project_id, occurred_at desc);
create index if not exists platform_events_type_time_idx on public.platform_events(event_type, occurred_at desc);

create table if not exists public.platform_usage_daily (
  usage_date date not null default current_date,
  project_id uuid not null references public.projects(id) on delete cascade,
  metric text not null check (char_length(metric) between 1 and 80),
  quantity bigint not null default 0 check (quantity >= 0),
  updated_at timestamptz not null default now(),
  primary key (usage_date, project_id, metric)
);

create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  kind text not null,
  title text not null check (char_length(title) between 1 and 160),
  body text not null default '',
  action_url text,
  metadata jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists user_notifications_user_time_idx on public.user_notifications(user_id, created_at desc);

alter table public.platform_events enable row level security;
alter table public.platform_usage_daily enable row level security;
alter table public.user_notifications enable row level security;

revoke all on public.platform_events, public.platform_usage_daily from public, anon, authenticated;
grant all on public.platform_events, public.platform_usage_daily to service_role;

revoke all on public.user_notifications from public, anon;
grant select, update on public.user_notifications to authenticated;
grant all on public.user_notifications to service_role;

-- Not creating the "Users read own notifications" / "Users mark own
-- notifications read" policies here: platform_durability.sql creates them
-- itself, five minutes later, WITHOUT a defensive `drop policy if exists`
-- first (unlike every other policy in this codebase) — so creating them
-- here too would make that migration's own create policy fail with
-- "policy already exists" instead of succeeding as a safe no-op. Nothing
-- before platform_durability.sql runs needs the policies to already
-- exist, only the table/RLS-enabled state for FK references and the one
-- early index.
