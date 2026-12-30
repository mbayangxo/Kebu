-- Campaign A/B comparison stores customer-entered figures for designs linked to a campaign.
-- Design and campaign visibility, workspace and linked-design membership are checked on writes.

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
  on public.studio_ad_variant_metrics for all to authenticated
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and exists (
      select 1
      from public.studio_campaign_projects campaign
      join public.create_designs design on design.id = studio_ad_variant_metrics.design_id
      where campaign.id = studio_ad_variant_metrics.campaign_id
        and campaign.owner_id = auth.uid()
        and campaign.business_id is not distinct from studio_ad_variant_metrics.business_id
        and design.business_id is not distinct from campaign.business_id
        and design.id = any(campaign.design_ids)
    )
  );

revoke all on public.studio_ad_variant_metrics from public, anon;
grant select, insert, update, delete on public.studio_ad_variant_metrics to authenticated;
grant all on public.studio_ad_variant_metrics to service_role;

drop trigger if exists studio_ad_variant_metrics_set_updated_at on public.studio_ad_variant_metrics;
create trigger studio_ad_variant_metrics_set_updated_at
  before update on public.studio_ad_variant_metrics
  for each row execute function public.set_updated_at();
