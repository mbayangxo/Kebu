-- Creative Director / Business Creative Hub (roadmap §3) and TAAR's receiving side (§2).
-- A shared creative-planning board — references (TAAR imports or direct uploads),
-- annotations, concepts, storyboards, shot lists, colour palettes, production notes —
-- reachable from Builder, Studio and Code alike: one workspace, not three copies.
-- Items are a single jsonb array rather than N child tables: the roadmap names many distinct
-- item kinds (reference/annotation/concept/storyboard/shot-list/palette/note) that all share the
-- same board-level ownership, ordering and RLS, and nothing here needs its own foreign keys the
-- way a production hierarchy node does — the lighter, single-table shape already used by other
-- flexible Studio records (e.g. studio_production_nodes.visual_bible) fits better than six tables.
create table public.studio_creative_director_boards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  title text not null default 'Untitled board' check (char_length(btrim(title)) between 1 and 160),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index studio_cd_boards_owner on public.studio_creative_director_boards(owner_id) where business_id is null;
create index studio_cd_boards_business on public.studio_creative_director_boards(business_id) where business_id is not null;
create trigger studio_cd_boards_touch before update on public.studio_creative_director_boards
  for each row execute function public.set_updated_at();

alter table public.studio_creative_director_boards enable row level security;
create policy studio_cd_boards_read on public.studio_creative_director_boards for select to authenticated
using ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_creative_director_boards.business_id and m.user_id = (select auth.uid()) and m.status = 'active'));
create policy studio_cd_boards_write on public.studio_creative_director_boards for all to authenticated
using ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_creative_director_boards.business_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder','administrator','developer','designer')))
with check ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_creative_director_boards.business_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder','administrator','developer','designer')));

create policy studio_cd_boards_insert_owner on public.studio_creative_director_boards as restrictive for insert to authenticated with check (owner_id = (select auth.uid()));
revoke all on public.studio_creative_director_boards from public, anon, authenticated;
grant select on public.studio_creative_director_boards to authenticated;
grant insert (owner_id,business_id,title,items) on public.studio_creative_director_boards to authenticated;
grant update (title,items) on public.studio_creative_director_boards to authenticated;
grant delete on public.studio_creative_director_boards to authenticated;
