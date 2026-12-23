-- Promotes supabase/migrations_archive/legacy/027_afrique_id.sql into the
-- canonical, executable migration set. It was never promoted before this;
-- 20260919101805_enforce_opportunity_verified_access.sql already references
-- public.afrique_ids directly (confirmed by a real from-scratch replay
-- against a local Supabase CLI stack, which fails with "relation
-- public.afrique_ids does not exist" without this). Given an early
-- timestamp so it runs before that migration and before
-- 20260919234857_prevent_afrique_id_self_verification.sql /
-- 20260919234936_restrict_afrique_id_reads_to_owner.sql, which also harden
-- this table's RLS and must find it already created.
--
-- public.set_updated_at() is used by this table's trigger but — exactly
-- the same pre-existing gap 20261016180000_liguey_worker_profiles.sql's own
-- header comment already documents for its own tables — is not defined
-- this early in the canonical chain (only much later, in that migration).
-- Defined here too, via `create or replace`, byte-for-byte identical to
-- that migration's own copy (and to the archived
-- supabase/migrations_archive/legacy/004_create_projects.sql definition
-- that migration verified against), so re-defining it later is a no-op,
-- not a conflict.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.afrique_ids (
  user_id uuid primary key references auth.users(id) on delete cascade,
  public_afrique_id text not null unique check (char_length(public_afrique_id) between 12 and 24),
  country_code char(2) not null,
  eligibility_status text not null default 'unverified' check (
    eligibility_status in (
      'unverified', 'pending', 'verified', 'rejected', 'expired', 'suspended', 'manual_review'
    )
  ),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists afrique_ids_public_id_idx on public.afrique_ids (public_afrique_id);

alter table public.afrique_ids enable row level security;

drop policy if exists "Users read own Afrique ID" on public.afrique_ids;
create policy "Users read own Afrique ID"
  on public.afrique_ids for select
  using (auth.uid() = user_id);

drop policy if exists "Users insert own Afrique ID" on public.afrique_ids;
create policy "Users insert own Afrique ID"
  on public.afrique_ids for insert
  with check (auth.uid() = user_id);

drop policy if exists "Public read verified Afrique ID cards" on public.afrique_ids;
create policy "Public read verified Afrique ID cards"
  on public.afrique_ids for select
  using (eligibility_status = 'verified');

drop trigger if exists afrique_ids_set_updated_at on public.afrique_ids;
create trigger afrique_ids_set_updated_at
  before update on public.afrique_ids
  for each row execute function public.set_updated_at();

drop policy if exists "Users request Afrique ID verification" on public.afrique_ids;
create policy "Users request Afrique ID verification"
  on public.afrique_ids for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and eligibility_status = 'pending');

grant select, insert, update on public.afrique_ids to authenticated;
