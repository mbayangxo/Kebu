-- Promotes two legacy pieces into the canonical, executable migration set,
-- confirmed needed by a real from-scratch replay against a local Supabase
-- CLI stack, which fails at 20260920095000_studio_campaign_workspace_rls.sql
-- with "relation public.studio_campaign_projects does not exist" without
-- both:
--
-- 1. public.business_brand_kits — the base table from
--    migrations_archive/legacy/064_creation_stack_slices.sql's "S3: brand
--    kit" section (deliberately deferred when this session's earlier
--    20260919232950_shop_orders_and_items.sql promotion took only that
--    file's "C4: product variants" section — business_brand_kits was not
--    needed yet at that point in the chain; it is needed now).
-- 2. migrations_archive/legacy/076_brand_dna_campaign_projects.sql in
--    full — Brand DNA columns on business_brand_kits + the Creative
--    Director studio_campaign_projects table, which depends on it.
--
-- Content below is each source verbatim, in dependency order.

-- 064_creation_stack_slices.sql — "S3: brand kit" section
create table if not exists public.business_brand_kits (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete set null,
  name text not null default 'Brand kit' check (char_length(trim(name)) between 1 and 120),
  logo_url text not null default '' check (char_length(logo_url) <= 500),
  primary_color text not null default '#0F0D33' check (char_length(primary_color) <= 40),
  accent_color text not null default '#E05A2B' check (char_length(accent_color) <= 40),
  background_color text not null default '#FAFAF8' check (char_length(background_color) <= 40),
  text_color text not null default '#0F0D33' check (char_length(text_color) <= 40),
  font_display text not null default 'Fraunces' check (char_length(font_display) <= 80),
  font_body text not null default 'system-ui' check (char_length(font_body) <= 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists business_brand_kits_owner_idx
  on public.business_brand_kits (owner_id, updated_at desc);
create index if not exists business_brand_kits_business_idx
  on public.business_brand_kits (business_id) where business_id is not null;

alter table public.business_brand_kits enable row level security;

drop policy if exists "Owners manage business_brand_kits" on public.business_brand_kits;
create policy "Owners manage business_brand_kits"
  on public.business_brand_kits for all
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop trigger if exists business_brand_kits_set_updated_at on public.business_brand_kits;
create trigger business_brand_kits_set_updated_at
  before update on public.business_brand_kits
  for each row execute function public.set_updated_at();

alter table public.project_products
  add column if not exists create_design_id uuid references public.create_designs(id) on delete set null;

-- 076_brand_dna_campaign_projects.sql
alter table public.business_brand_kits
  add column if not exists tagline text not null default ''
    check (char_length(tagline) <= 200),
  add column if not exists photography_style text not null default ''
    check (char_length(photography_style) <= 400),
  add column if not exists voice_tone text not null default ''
    check (char_length(voice_tone) <= 400),
  add column if not exists languages text[] not null default '{}'::text[],
  add column if not exists customer_notes text not null default ''
    check (char_length(customer_notes) <= 1000),
  add column if not exists products_notes text not null default ''
    check (char_length(products_notes) <= 1000),
  add column if not exists visual_rules text not null default ''
    check (char_length(visual_rules) <= 1000),
  add column if not exists approved_imagery jsonb not null default '[]'::jsonb,
  add column if not exists dna_version int not null default 1
    check (dna_version >= 1 and dna_version <= 100);

comment on column public.business_brand_kits.photography_style is
  'Brand DNA: how products/people should be photographed';
comment on column public.business_brand_kits.voice_tone is
  'Brand DNA: writing/speaking voice for captions and copy';
comment on column public.business_brand_kits.visual_rules is
  'Brand DNA: do/don''t visual rules for Studio/Builder/Shop AI';

create table if not exists public.studio_campaign_projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete set null,
  brand_kit_id uuid references public.business_brand_kits(id) on delete set null,
  title text not null check (char_length(trim(title)) between 1 and 120),
  brief text not null default '' check (char_length(brief) <= 2000),
  goal text not null default '' check (char_length(goal) <= 400),
  status text not null default 'draft'
    check (status in ('draft', 'active', 'launched', 'archived')),
  /** Moodboard / visual direction — single source of truth for the campaign */
  mood jsonb not null default '{}'::jsonb,
  design_ids uuid[] not null default '{}'::uuid[],
  video_project_ids uuid[] not null default '{}'::uuid[],
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists studio_campaign_projects_owner_idx
  on public.studio_campaign_projects (owner_id, updated_at desc);
create index if not exists studio_campaign_projects_business_idx
  on public.studio_campaign_projects (business_id)
  where business_id is not null;

alter table public.studio_campaign_projects enable row level security;

drop policy if exists "Owners manage studio_campaign_projects" on public.studio_campaign_projects;
create policy "Owners manage studio_campaign_projects"
  on public.studio_campaign_projects for all
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

grant select, insert, update, delete on public.studio_campaign_projects to authenticated;
grant all on public.studio_campaign_projects to service_role;

drop trigger if exists studio_campaign_projects_set_updated_at on public.studio_campaign_projects;
create trigger studio_campaign_projects_set_updated_at
  before update on public.studio_campaign_projects
  for each row execute function public.set_updated_at();
