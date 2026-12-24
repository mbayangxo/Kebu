-- Reusable animation/effect presets (item 12) — a private per-user saved-presets library the
-- Builder inspector saves to and applies from, and the Asset Marketplace can build its own
-- discovery/listing/categorization layer on top of. Local-only migration; not applied to any
-- hosted project this session.
create table public.creative_presets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  source_type text not null check (length(source_type) between 1 and 64),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index creative_presets_owner on public.creative_presets(owner_id, created_at desc);
alter table public.creative_presets enable row level security;
revoke all on public.creative_presets from public, anon, authenticated;
grant select, insert, update, delete on public.creative_presets to service_role;
notify pgrst, 'reload schema';
