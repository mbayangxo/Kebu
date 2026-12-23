-- Promotes two small legacy column additions to public.projects into the
-- canonical, executable migration set. Both were never promoted before
-- this; confirmed by a real from-scratch replay against a local Supabase
-- CLI stack, which fails at
-- 20261005065838_kcd_transactional_publish.sql's kcd_publish_source()
-- function with "column p.seo does not exist" (site_chrome is read by the
-- same function one column further along).
--
-- 013_site_seo_settings.sql
alter table public.projects add column if not exists seo jsonb not null default '{}'::jsonb;

-- 065_site_chrome.sql
alter table public.projects
  add column if not exists site_chrome jsonb not null default '{}'::jsonb;

comment on column public.projects.site_chrome is
  'Universal header (navigation) + footer props applied to every page when enabled.';
