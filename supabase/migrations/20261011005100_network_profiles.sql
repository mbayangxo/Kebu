-- Promotes supabase/migrations_archive/legacy/002_network.sql — network
-- profiles for the First-Order Collective — into the canonical, executable
-- migration set. It was never promoted before this; confirmed by a real
-- from-scratch replay against a local Supabase CLI stack, which fails at
-- 20261011005205_network_profile_ownership.sql with "relation
-- public.network_profiles does not exist" without this.
--
-- Content below is the legacy file verbatim (table is unqualified
-- `network_profiles`/`user_profiles` in the original, resolving to
-- `public.` via the default search_path, same as the rest of this file).

create table if not exists network_profiles (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references user_profiles(id) on delete set null,
  name text not null,
  initials text generated always as (
    upper(left(name, 1)) || upper(left(split_part(name, ' ', 2), 1))
  ) stored,
  location text not null,
  country text not null,
  sector text not null,
  headline text not null,
  building text not null,
  offering text not null,
  looking_for text[] default '{}',
  stage text check (stage in ('Idea', 'Early stage', 'Growing', 'Established')),
  languages text[] default '{}',
  is_visible boolean default true,
  is_verified boolean default false,
  contact_count integer default 0,
  joined_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Indexes
create index if not exists network_profiles_country_idx on network_profiles(country);
create index if not exists network_profiles_sector_idx on network_profiles(sector);
create index if not exists network_profiles_looking_for_idx on network_profiles using gin(looking_for);
create index if not exists network_profiles_visible_idx on network_profiles(is_visible);

-- Row Level Security
alter table network_profiles enable row level security;

drop policy if exists "Anyone can read visible network profiles" on network_profiles;
create policy "Anyone can read visible network profiles"
  on network_profiles for select
  using (is_visible = true);

drop policy if exists "Users can insert their own network profile" on network_profiles;
create policy "Users can insert their own network profile"
  on network_profiles for insert
  with check (auth.uid() = user_id or user_id is null);

drop policy if exists "Users can update their own network profile" on network_profiles;
create policy "Users can update their own network profile"
  on network_profiles for update
  using (auth.uid() = user_id);

drop trigger if exists network_profiles_updated_at on network_profiles;
create trigger network_profiles_updated_at
  before update on network_profiles
  for each row execute function update_updated_at();
