-- PREPARED, NOT APPLIED. Collection management for the Emoji & Sticker Studio
-- (lib/studio/sticker-kit.ts, lib/studio/sticker-animation.ts). A new table, not a
-- reuse of an unrelated one — nothing existing in this codebase models "a named,
-- ordered set of authored parametric stickers" (creative_asset_library is a bought-
-- asset ownership record, not an authoring workspace; create_designs is a general
-- canvas document, not this spec's closed vocabulary).
--
-- RLS follows the now-corrected sharing model from
-- supabase/rollouts/business-brand-kits-team-sharing.sql, not the original owner-only
-- business_brand_kits policy it replaced: a business-scoped collection is readable by
-- any active member of that business from the start, so this doesn't reintroduce the
-- same "shared in name only" bug in a new table. Writes stay owner-only, same as that
-- rollout's write scope (who else may edit a shared collection is the same open
-- product question already flagged there, not re-decided here).
--
-- No payment/checkout code anywhere near this — a collection has no price_cents. It
-- becomes sellable only by publishing one of its stickers into
-- marketplace_creative_assets (kind='sticker'), which already goes through the
-- existing, unmodified acquire/checkout path.
--
-- Rollback: see the statement block at the end (commented).

create table if not exists public.studio_sticker_collections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete set null,
  name text not null default 'My stickers' check (char_length(trim(name)) between 1 and 80),
  -- Each item is {id, spec: StickerSpec, animation: StickerAnimation, label}. Validated by
  -- stickerSpecSchema/STICKER_ANIMATIONS in the application layer on every write; the
  -- database only bounds the overall shape and size so a malformed write can't bloat a row.
  items jsonb not null default '[]'::jsonb
    check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 200 and octet_length(items::text) <= 500000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_studio_sticker_collections_owner
  on public.studio_sticker_collections(owner_id, updated_at desc);
create index if not exists idx_studio_sticker_collections_business
  on public.studio_sticker_collections(business_id) where business_id is not null;

-- Reuses the existing public.set_updated_at() (supabase/migrations_archive/legacy/004_create_projects.sql
-- and others already define it) rather than a second copy.
drop trigger if exists studio_sticker_collections_set_updated_at on public.studio_sticker_collections;
create trigger studio_sticker_collections_set_updated_at
  before update on public.studio_sticker_collections
  for each row execute function public.set_updated_at();

alter table public.studio_sticker_collections enable row level security;

create or replace function private.can_read_sticker_collection(p_owner_id uuid, p_business_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and (
    p_owner_id = auth.uid()
    or (
      p_business_id is not null
      and exists (
        select 1 from public.business_members m
        where m.business_id = p_business_id and m.user_id = auth.uid() and m.status = 'active'
      )
    )
  );
$$;
revoke all on function private.can_read_sticker_collection(uuid, uuid) from public, anon;
grant execute on function private.can_read_sticker_collection(uuid, uuid) to authenticated;

drop policy if exists "Business team reads shared sticker collections" on public.studio_sticker_collections;
create policy "Business team reads shared sticker collections" on public.studio_sticker_collections
  for select
  using (private.can_read_sticker_collection(owner_id, business_id));

drop policy if exists "Owners write sticker collections" on public.studio_sticker_collections;
create policy "Owners write sticker collections" on public.studio_sticker_collections
  for insert
  with check (owner_id = auth.uid());

drop policy if exists "Owners update sticker collections" on public.studio_sticker_collections;
create policy "Owners update sticker collections" on public.studio_sticker_collections
  for update
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "Owners delete sticker collections" on public.studio_sticker_collections;
create policy "Owners delete sticker collections" on public.studio_sticker_collections
  for delete
  using (owner_id = auth.uid());

grant select, insert, update, delete on public.studio_sticker_collections to authenticated;
notify pgrst, 'reload schema';

-- Rollback:
-- drop table if exists public.studio_sticker_collections;
-- drop function if exists private.can_read_sticker_collection(uuid, uuid);
