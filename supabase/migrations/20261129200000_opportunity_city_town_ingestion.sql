-- Opportunity OS: city/town granularity for listings, and ingestion
-- provenance for the automated daily grants/scholarships/competitions
-- ingest job (app/api/cron/opportunity-ingest). Forward-only ALTER against
-- the existing live `opportunities` table (created by archived legacy
-- migration 001; see supabase/MIGRATION_HISTORY.md).

alter table public.opportunities
  add column if not exists city text,
  add column if not exists town text,
  add column if not exists ingestion_source text not null default 'manual_seed'
    check (ingestion_source in ('manual_seed', 'daily_ingest')),
  add column if not exists ingested_at timestamptz;

comment on column public.opportunities.city is
  'Optional city-level location, when the source program is specific to one city (e.g. a municipal grant). Null for national/continental programs.';
comment on column public.opportunities.town is
  'Optional town-level location, finer than city, when the source is explicit about it. Null when not applicable.';
comment on column public.opportunities.ingestion_source is
  'How this row entered the table: manual_seed (admin seed endpoint) or daily_ingest (automated cron, see app/api/cron/opportunity-ingest).';
comment on column public.opportunities.ingested_at is
  'Last time the automated daily ingest job wrote/confirmed this row. Null for rows never touched by the ingest job.';

create index if not exists opportunities_city_idx on public.opportunities (city);
create index if not exists opportunities_town_idx on public.opportunities (town);
create index if not exists opportunities_ingestion_source_idx on public.opportunities (ingestion_source);
