-- PREPARED, NOT APPLIED. Creative Review Room — roadmap phase 3K
-- (docs/product/KEBU-STUDIO-PROFESSIONAL-DEPARTMENTS-ROADMAP.md §12's "Professional Creative
-- Review"). First real slice of the shared Creative Evolution Engine's review surface: "One
-- shared review workspace across every Studio product, Builder, and Creative Director."
--
-- Deliberately NOT a per-product table. Every Studio product that generates ad concepts,
-- photography, presentations, etc. already stores its output as a public.create_designs row
-- (confirmed by audit: Advertising & Campaign Studio's generate-ads route inserts ad concepts
-- into create_designs the same way every other Studio product does). This table keys off
-- design_id, so one real review workspace already covers every current and future Studio
-- product that uses create_designs — no product-specific column, no per-product duplication.
--
-- Reuses the EXISTING design-access helpers from
-- supabase/migrations/20260922012000_fix_studio_design_rls_recursion.sql
-- (public.can_access_studio_design(design_id, 'viewer'|'editor'),
-- public.is_studio_design_owner(design_id)) rather than re-deriving the owner/collaborator
-- EXISTS checks a third time. Read access (viewing the review queue) follows the same rule as
-- viewing the design itself; making a DECISION (approve/reject/favorite/archive/lock) requires
-- 'editor' access — a viewer-role collaborator can see the queue but not decide, matching that
-- role's existing meaning everywhere else in this codebase. Hard delete is owner-only; an
-- editor who wants to retract a reviewed item uses archived_at instead, which preserves the
-- decision history the Taste Lab (roadmap §12, not yet built) will eventually learn from.
--
-- "Rejection is never auto-interpreted as regenerate" (hard requirement, not a nuance, per the
-- roadmap's own wording): this table and lib/studio/creative-review.ts's functions ONLY ever
-- write decision/decision_note/is_favorite/archived_at/locked_layer_ids. Nothing here, or in
-- the function that writes a decision, calls any AI generation function — see
-- lib/studio/creative-review.ts's own module doc and
-- tests/studio/creative-review-no-auto-regenerate.test.ts's static import-graph check, which
-- makes that a tested, structural guarantee rather than an unenforced design intention.
--
-- group_id / derived_from_id model creative branching + version history: siblings generated in
-- the same batch (e.g. Advertising & Campaign Studio's own N-distinct-concepts call) share one
-- group_id — reusing the exact same id already threaded through
-- CanvasDocument.adCreative.conceptGroupId and studio_ad_variant_metrics, not a second grouping
-- scheme. derived_from_id points at the specific item a later revision/branch grew out of,
-- enabling side-by-side comparison and "preserve approved elements during revision" (via
-- locked_layer_ids) between a parent item and its branch.
--
-- Rollback: see the statement block at the end (commented).

create table if not exists public.studio_creative_review_items (
  id uuid primary key default gen_random_uuid(),
  design_id uuid not null references public.create_designs(id) on delete cascade,
  -- Shares the batch's own conceptGroupId (or equivalent) when this item was generated
  -- alongside siblings; null for a one-off, ungrouped item.
  group_id text check (group_id is null or char_length(group_id) <= 120),
  -- Branch/version parent, if this item is a revision of a previously reviewed one.
  derived_from_id uuid references public.studio_creative_review_items(id) on delete set null,
  decision text not null default 'pending' check (decision in ('pending', 'approved', 'rejected')),
  -- "A professional can record *why* a decision works or fails" — real text, not a fabricated
  -- auto-generated explanation. Feeds Creative Taste Lab (roadmap §12) once that is built;
  -- stored now so no decision history is lost waiting on that later slice.
  decision_note text not null default '' check (char_length(decision_note) <= 1000),
  is_favorite boolean not null default false,
  archived_at timestamptz,
  -- Partial approval / element-level locking: the CanvasLayer ids (lib/studio/canvas-document.ts's
  -- own id shape — up to 40 chars each) a reviewer wants preserved across a later revision.
  -- "Preserve approved elements during revision wherever technically possible" (§12) is honored
  -- by a revision generator reading this field, not by anything in this migration itself.
  locked_layer_ids jsonb not null default '[]'::jsonb check (jsonb_typeof(locked_layer_ids) = 'array'),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A decision timestamp without an actual decision (still 'pending') would be a contradictory,
  -- un-auditable state — keep the two in lockstep at the database layer, not only in app code.
  check ((decision = 'pending') = (decided_at is null))
);

create index if not exists studio_creative_review_items_design_idx
  on public.studio_creative_review_items (design_id, created_at desc);
create index if not exists studio_creative_review_items_group_idx
  on public.studio_creative_review_items (group_id) where group_id is not null;
create index if not exists studio_creative_review_items_derived_from_idx
  on public.studio_creative_review_items (derived_from_id) where derived_from_id is not null;

alter table public.studio_creative_review_items enable row level security;

drop policy if exists "Design viewers read review items" on public.studio_creative_review_items;
create policy "Design viewers read review items"
  on public.studio_creative_review_items for select to authenticated
  using (public.can_access_studio_design(design_id, 'viewer'));

drop policy if exists "Design editors create review items" on public.studio_creative_review_items;
create policy "Design editors create review items"
  on public.studio_creative_review_items for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and public.can_access_studio_design(design_id, 'editor')
  );

drop policy if exists "Design editors update review items" on public.studio_creative_review_items;
create policy "Design editors update review items"
  on public.studio_creative_review_items for update to authenticated
  using (public.can_access_studio_design(design_id, 'editor'))
  with check (public.can_access_studio_design(design_id, 'editor'));

drop policy if exists "Design owners delete review items" on public.studio_creative_review_items;
create policy "Design owners delete review items"
  on public.studio_creative_review_items for delete to authenticated
  using (public.is_studio_design_owner(design_id));

grant select, insert, update, delete on public.studio_creative_review_items to authenticated;
grant all on public.studio_creative_review_items to service_role;

drop trigger if exists studio_creative_review_items_set_updated_at on public.studio_creative_review_items;
create trigger studio_creative_review_items_set_updated_at
  before update on public.studio_creative_review_items
  for each row execute function public.set_updated_at();

notify pgrst, 'reload schema';

-- Rollback (uncomment to revert):
-- drop trigger if exists studio_creative_review_items_set_updated_at on public.studio_creative_review_items;
-- drop table if exists public.studio_creative_review_items;
