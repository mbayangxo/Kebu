-- Opportunity OS: user intake + hope/stories (personalization before recommendations)

create table if not exists public.opportunity_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  main_goal text check (char_length(main_goal) <= 80),
  goals text[] not null default '{}',
  interest_paths text[] not null default '{}',
  resource_needs text[] not null default '{}',
  starting_budget_band text check (
    starting_budget_band is null or starting_budget_band in (
      'under_50k', '50k_500k', '500k_5m', '5m_plus', 'not_sure'
    )
  ),
  preferred_country_codes text[] not null default '{}',
  enjoy_doing text not null default '' check (char_length(enjoy_doing) <= 500),
  intake_complete boolean not null default false,
  intake_version text not null default 'v1',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.opportunity_profiles enable row level security;

drop policy if exists "Users manage own opportunity profile" on public.opportunity_profiles;
create policy "Users manage own opportunity profile"
  on public.opportunity_profiles for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
grant select, insert, update, delete on public.opportunity_profiles to authenticated;
-- Studio S4: AI campaign generation history (prompt → design ids)
-- Depends on: create_designs (022 / 064)

create table if not exists public.studio_generation_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  prompt text not null check (char_length(trim(prompt)) between 8 and 800),
  business_name text not null default '' check (char_length(business_name) <= 120),
  used_ai boolean not null default false,
  fallback boolean not null default false,
  design_ids uuid[] not null default '{}',
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists studio_generation_runs_owner_idx
  on public.studio_generation_runs (owner_id, created_at desc);

alter table public.studio_generation_runs enable row level security;

drop policy if exists "Owners manage studio_generation_runs" on public.studio_generation_runs;
create policy "Owners manage studio_generation_runs"
  on public.studio_generation_runs for all
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

grant select, insert, update, delete on public.studio_generation_runs to authenticated;
grant all on public.studio_generation_runs to service_role;
