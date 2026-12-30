-- Creative Review Room records decisions on native designs through existing design access.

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
    and (
      derived_from_id is null or exists (
        select 1 from public.studio_creative_review_items parent
        where parent.id = studio_creative_review_items.derived_from_id
      )
    )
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

revoke all on public.studio_creative_review_items from public, anon, authenticated;
grant select, delete on public.studio_creative_review_items to authenticated;
grant insert (design_id, group_id, derived_from_id, created_by)
  on public.studio_creative_review_items to authenticated;
grant update (decision, decision_note, decided_by, decided_at, is_favorite, archived_at, locked_layer_ids)
  on public.studio_creative_review_items to authenticated;
grant all on public.studio_creative_review_items to service_role;

drop trigger if exists studio_creative_review_items_set_updated_at on public.studio_creative_review_items;
create trigger studio_creative_review_items_set_updated_at
  before update on public.studio_creative_review_items
  for each row execute function public.set_updated_at();

-- Preserve the authenticated actor and the database timestamp for each decision.
create or replace function public.studio_creative_stamp_review_decision()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is not null and
    (new.decision, new.decision_note, new.decided_by, new.decided_at)
      is distinct from (old.decision, old.decision_note, old.decided_by, old.decided_at)
  then
    new.decided_by := case when new.decision = 'pending' then null else auth.uid() end;
    new.decided_at := case when new.decision = 'pending' then null else now() end;
  end if;
  return new;
end;
$$;

drop trigger if exists studio_creative_review_items_stamp_decision on public.studio_creative_review_items;
create trigger studio_creative_review_items_stamp_decision
  before update of decision, decision_note, decided_by, decided_at on public.studio_creative_review_items
  for each row execute function public.studio_creative_stamp_review_decision();

notify pgrst, 'reload schema';
