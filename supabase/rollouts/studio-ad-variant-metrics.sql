-- PREPARED, NOT APPLIED. Advertising & Campaign Studio — basic A/B variant comparison
-- (queue item #6 / roadmap §4's honestly-disclosed remaining scope, item 2: "basic A/B
-- tracking beyond a single generate-ads call — even a simple variant-comparison record, not a
-- full analytics platform").
--
-- This sandbox has no live ad-impression/click pixel pipeline connected to any real ad
-- platform, so this is deliberately NOT automatic analytics collection, which would be a real
-- "fake functionality" risk (claiming to measure real ad performance with no actual tracking
-- in place). Instead: a real, persisted, per-variant record a user fills in from their own ad
-- platform's dashboard (Meta Ads Manager, TikTok Ads, Google Ads, …), so Advertising & Campaign
-- Studio can show a real side-by-side comparison of the concepts it generated — genuinely one
-- record per variant, genuinely a real best-performer calculation, honestly not a tracking
-- pixel this codebase does not have anywhere to receive from.
--
-- One row per generated design (= one variant). `concept_group_id` mirrors the
-- CanvasDocument's own `adCreative.conceptGroupId` (lib/studio/canvas-document.ts) so every
-- design generated together in one generate-ads call groups naturally — no separate
-- "experiment" table needed for this first slice.
--
-- Same "prepared, not applied — owner approval needed" discipline as every other file in this
-- directory.
--
-- Rollback: see the statement block at the end (commented).

create table if not exists public.studio_ad_variant_metrics (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete set null,
  campaign_id uuid not null references public.studio_campaign_projects(id) on delete cascade,
  design_id uuid not null references public.create_designs(id) on delete cascade,
  concept_group_id text not null default '' check (char_length(concept_group_id) <= 80),
  -- A user's own real-world numbers from wherever they actually ran this ad — not collected by
  -- this codebase. Non-negative; clicks/conversions bounded sanely to catch a typo, not a real
  -- ad's realistic volume.
  impressions bigint not null default 0 check (impressions >= 0 and impressions <= 1000000000),
  clicks bigint not null default 0 check (clicks >= 0 and clicks <= 1000000000),
  conversions bigint not null default 0 check (conversions >= 0 and conversions <= 1000000000),
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (design_id)
);

create index if not exists studio_ad_variant_metrics_owner_idx
  on public.studio_ad_variant_metrics (owner_id, updated_at desc);
create index if not exists studio_ad_variant_metrics_campaign_idx
  on public.studio_ad_variant_metrics (campaign_id);
create index if not exists studio_ad_variant_metrics_concept_group_idx
  on public.studio_ad_variant_metrics (concept_group_id) where concept_group_id <> '';

alter table public.studio_ad_variant_metrics enable row level security;

drop policy if exists "Owners manage studio_ad_variant_metrics" on public.studio_ad_variant_metrics;
create policy "Owners manage studio_ad_variant_metrics"
  on public.studio_ad_variant_metrics for all
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

grant select, insert, update, delete on public.studio_ad_variant_metrics to authenticated;
grant all on public.studio_ad_variant_metrics to service_role;

drop trigger if exists studio_ad_variant_metrics_set_updated_at on public.studio_ad_variant_metrics;
create trigger studio_ad_variant_metrics_set_updated_at
  before update on public.studio_ad_variant_metrics
  for each row execute function public.set_updated_at();

-- Rollback (uncomment to revert):
-- drop trigger if exists studio_ad_variant_metrics_set_updated_at on public.studio_ad_variant_metrics;
-- drop table if exists public.studio_ad_variant_metrics;
