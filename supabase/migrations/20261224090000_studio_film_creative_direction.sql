-- Film Creative Direction & Visual Development (KEBU_STUDIO-PROFESSIONAL-DEPARTMENTS-ROADMAP.md §1).
-- Hierarchy: production -> season -> episode -> scene -> shot, with characters and locations
-- as cross-cutting entities a scene/shot can reference and style-override. Visual Bible fields
-- (cinematography, lighting, colour, costume, character styling, hair/makeup, production design,
-- props, locations, sound, VFX, continuity) are stored as a jsonb per-category map on each node;
-- app-layer Zod schemas (lib/studio/film-creative-direction.ts) validate shape and compute
-- inheritance/override resolution — the SQL layer owns ownership, hierarchy-level integrity and RLS,
-- the same split every other jsonb-backed Studio/Builder table in this codebase already uses.

create table public.studio_production_nodes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  parent_id uuid references public.studio_production_nodes(id) on delete cascade,
  level text not null check (level in ('production','season','episode','scene','shot')),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  order_key text not null default 'a',
  visual_bible jsonb not null default '{}'::jsonb check (jsonb_typeof(visual_bible) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index studio_production_nodes_parent on public.studio_production_nodes(parent_id);
create index studio_production_nodes_owner on public.studio_production_nodes(owner_id) where business_id is null;
create index studio_production_nodes_business on public.studio_production_nodes(business_id) where business_id is not null;

-- Hierarchy-level integrity: a node's level must be exactly one step below its parent's, and a
-- "production" (the root) must have no parent. Enforced here, not only in the app layer, because
-- a corrupt hierarchy would silently break every Visual Bible inheritance computation downstream.
create function public.guard_studio_production_node() returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  parent_level text;
  parent_owner uuid;
  parent_business uuid;
  expected_child text;
begin
  if new.parent_id is null then
    if new.level <> 'production' then
      raise exception 'Only a production may have no parent' using errcode = '23514';
    end if;
    return new;
  end if;
  select level, owner_id, business_id into parent_level, parent_owner, parent_business
    from public.studio_production_nodes where id = new.parent_id;
  if parent_level is null then
    raise exception 'Parent node not found' using errcode = '23514';
  end if;
  if parent_owner is distinct from new.owner_id or parent_business is distinct from new.business_id then
    raise exception 'A node must stay in its parent''s own workspace' using errcode = '23514';
  end if;
  expected_child := case parent_level
    when 'production' then 'season' when 'season' then 'episode'
    when 'episode' then 'scene' when 'scene' then 'shot' else null end;
  if expected_child is null or new.level <> expected_child then
    raise exception 'A % may not be the child of a %', new.level, parent_level using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger studio_production_node_guard before insert or update of parent_id, level, owner_id, business_id
  on public.studio_production_nodes for each row execute function public.guard_studio_production_node();
create trigger studio_production_node_touch before update on public.studio_production_nodes
  for each row execute function public.set_updated_at();

alter table public.studio_production_nodes enable row level security;
create policy studio_production_nodes_read on public.studio_production_nodes for select to authenticated
using ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_production_nodes.business_id and m.user_id = (select auth.uid()) and m.status = 'active'));
create policy studio_production_nodes_write on public.studio_production_nodes for all to authenticated
using ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_production_nodes.business_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder','administrator','developer','designer')))
with check ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_production_nodes.business_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder','administrator','developer','designer')));

revoke all on public.studio_production_nodes from public, anon, authenticated;
grant select on public.studio_production_nodes to authenticated;
grant insert (owner_id,business_id,parent_id,level,title,order_key,visual_bible) on public.studio_production_nodes to authenticated;
grant update (title,order_key,visual_bible,parent_id,level) on public.studio_production_nodes to authenticated;
grant delete on public.studio_production_nodes to authenticated;

-- Character and Location: permanent, cross-cutting entities a production's scenes/shots reference.
create table public.studio_characters (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  production_id uuid not null references public.studio_production_nodes(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  profile jsonb not null default '{}'::jsonb check (jsonb_typeof(profile) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index studio_characters_production on public.studio_characters(production_id);

create table public.studio_locations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  production_id uuid not null references public.studio_production_nodes(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  profile jsonb not null default '{}'::jsonb check (jsonb_typeof(profile) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index studio_locations_production on public.studio_locations(production_id);

create function public.guard_studio_character_or_location() returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  root_level text; root_owner uuid; root_business uuid;
begin
  select level, owner_id, business_id into root_level, root_owner, root_business
    from public.studio_production_nodes where id = new.production_id;
  if root_level is distinct from 'production' then
    raise exception 'Must reference a production (the hierarchy root), not a %', coalesce(root_level, 'missing node') using errcode = '23514';
  end if;
  if root_owner is distinct from new.owner_id or root_business is distinct from new.business_id then
    raise exception 'Must stay in its production''s own workspace' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger studio_character_guard before insert or update of production_id, owner_id, business_id
  on public.studio_characters for each row execute function public.guard_studio_character_or_location();
create trigger studio_location_guard before insert or update of production_id, owner_id, business_id
  on public.studio_locations for each row execute function public.guard_studio_character_or_location();
create trigger studio_characters_touch before update on public.studio_characters for each row execute function public.set_updated_at();
create trigger studio_locations_touch before update on public.studio_locations for each row execute function public.set_updated_at();

alter table public.studio_characters enable row level security;
alter table public.studio_locations enable row level security;
create policy studio_characters_read on public.studio_characters for select to authenticated
using ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_characters.business_id and m.user_id = (select auth.uid()) and m.status = 'active'));
create policy studio_characters_write on public.studio_characters for all to authenticated
using ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_characters.business_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder','administrator','developer','designer')))
with check ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_characters.business_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder','administrator','developer','designer')));
create policy studio_locations_read on public.studio_locations for select to authenticated
using ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_locations.business_id and m.user_id = (select auth.uid()) and m.status = 'active'));
create policy studio_locations_write on public.studio_locations for all to authenticated
using ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_locations.business_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder','administrator','developer','designer')))
with check ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_locations.business_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder','administrator','developer','designer')));

revoke all on public.studio_characters from public, anon, authenticated;
grant select on public.studio_characters to authenticated;
grant insert (owner_id,business_id,production_id,name,profile) on public.studio_characters to authenticated;
grant update (name,profile) on public.studio_characters to authenticated;
grant delete on public.studio_characters to authenticated;
revoke all on public.studio_locations from public, anon, authenticated;
grant select on public.studio_locations to authenticated;
grant insert (owner_id,business_id,production_id,name,profile) on public.studio_locations to authenticated;
grant update (name,profile) on public.studio_locations to authenticated;
grant delete on public.studio_locations to authenticated;

-- A character or location's per-scene/shot styling override — "individual styling per scene/shot"
-- (roadmap §1's Character Visual Bible bullet) without duplicating the character/location's own
-- permanent profile. One row per (node, character) or (node, location) pair.
create table public.studio_character_assignments (
  id uuid primary key default gen_random_uuid(),
  node_id uuid not null references public.studio_production_nodes(id) on delete cascade,
  character_id uuid not null references public.studio_characters(id) on delete cascade,
  styling_override jsonb not null default '{}'::jsonb check (jsonb_typeof(styling_override) = 'object'),
  continuity_notes text not null default '' check (char_length(continuity_notes) <= 2000),
  unique (node_id, character_id)
);
create table public.studio_location_assignments (
  id uuid primary key default gen_random_uuid(),
  node_id uuid not null references public.studio_production_nodes(id) on delete cascade,
  location_id uuid not null references public.studio_locations(id) on delete cascade,
  styling_override jsonb not null default '{}'::jsonb check (jsonb_typeof(styling_override) = 'object'),
  continuity_notes text not null default '' check (char_length(continuity_notes) <= 2000),
  unique (node_id, location_id)
);
create index studio_character_assignments_node on public.studio_character_assignments(node_id);
create index studio_location_assignments_node on public.studio_location_assignments(node_id);

-- Both the node and the character/location must already share the same production and workspace —
-- checked once here rather than trusted to the caller, so an assignment can never cross productions.
create function public.guard_studio_assignment_scope(p_node_id uuid, p_entity_production uuid) returns void language plpgsql security invoker set search_path = '' as $$
declare node_root uuid;
begin
  with recursive up(id, parent_id) as (
    select id, parent_id from public.studio_production_nodes where id = p_node_id
    union all select n.id, n.parent_id from public.studio_production_nodes n join up on n.id = up.parent_id
  ) select id into node_root from up where parent_id is null;
  if node_root is distinct from p_entity_production then
    raise exception 'The node and the character/location must belong to the same production' using errcode = '23514';
  end if;
end;
$$;
create function public.guard_studio_character_assignment() returns trigger language plpgsql security invoker set search_path = '' as $$
declare entity_production uuid;
begin
  select production_id into entity_production from public.studio_characters where id = new.character_id;
  perform public.guard_studio_assignment_scope(new.node_id, entity_production);
  return new;
end;
$$;
create function public.guard_studio_location_assignment() returns trigger language plpgsql security invoker set search_path = '' as $$
declare entity_production uuid;
begin
  select production_id into entity_production from public.studio_locations where id = new.location_id;
  perform public.guard_studio_assignment_scope(new.node_id, entity_production);
  return new;
end;
$$;
create trigger studio_character_assignment_guard before insert or update of node_id, character_id
  on public.studio_character_assignments for each row execute function public.guard_studio_character_assignment();
create trigger studio_location_assignment_guard before insert or update of node_id, location_id
  on public.studio_location_assignments for each row execute function public.guard_studio_location_assignment();

alter table public.studio_character_assignments enable row level security;
alter table public.studio_location_assignments enable row level security;
-- Assignment access rides on the node's own workspace (assignments have no owner/business column of
-- their own — they are always reached through a node the caller can already read/write).
create policy studio_character_assignments_read on public.studio_character_assignments for select to authenticated
using (exists (select 1 from public.studio_production_nodes n where n.id = studio_character_assignments.node_id and (
  (n.business_id is null and n.owner_id = (select auth.uid())) or exists (
    select 1 from public.business_members m where m.business_id = n.business_id and m.user_id = (select auth.uid()) and m.status = 'active'))));
create policy studio_character_assignments_write on public.studio_character_assignments for all to authenticated
using (exists (select 1 from public.studio_production_nodes n where n.id = studio_character_assignments.node_id and (
  (n.business_id is null and n.owner_id = (select auth.uid())) or exists (
    select 1 from public.business_members m where m.business_id = n.business_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder','administrator','developer','designer')))))
with check (exists (select 1 from public.studio_production_nodes n where n.id = studio_character_assignments.node_id and (
  (n.business_id is null and n.owner_id = (select auth.uid())) or exists (
    select 1 from public.business_members m where m.business_id = n.business_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder','administrator','developer','designer')))));
create policy studio_location_assignments_read on public.studio_location_assignments for select to authenticated
using (exists (select 1 from public.studio_production_nodes n where n.id = studio_location_assignments.node_id and (
  (n.business_id is null and n.owner_id = (select auth.uid())) or exists (
    select 1 from public.business_members m where m.business_id = n.business_id and m.user_id = (select auth.uid()) and m.status = 'active'))));
create policy studio_location_assignments_write on public.studio_location_assignments for all to authenticated
using (exists (select 1 from public.studio_production_nodes n where n.id = studio_location_assignments.node_id and (
  (n.business_id is null and n.owner_id = (select auth.uid())) or exists (
    select 1 from public.business_members m where m.business_id = n.business_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder','administrator','developer','designer')))))
with check (exists (select 1 from public.studio_production_nodes n where n.id = studio_location_assignments.node_id and (
  (n.business_id is null and n.owner_id = (select auth.uid())) or exists (
    select 1 from public.business_members m where m.business_id = n.business_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder','administrator','developer','designer')))));

revoke all on public.studio_character_assignments from public, anon, authenticated;
grant select, insert, update, delete on public.studio_character_assignments to authenticated;
revoke all on public.studio_location_assignments from public, anon, authenticated;
grant select, insert, update, delete on public.studio_location_assignments to authenticated;

-- Script Intelligence: a Yandé-proposed breakdown is a reviewable Proposal, never auto-applied —
-- "accepted" is set only once a human has turned it into real nodes/characters/locations.
create table public.studio_script_breakdowns (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  production_id uuid references public.studio_production_nodes(id) on delete cascade,
  script_text text not null check (char_length(script_text) between 1 and 60000),
  status text not null default 'draft' check (status in ('draft','proposed','accepted','dismissed')),
  proposal jsonb not null default '{}'::jsonb check (jsonb_typeof(proposal) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index studio_script_breakdowns_production on public.studio_script_breakdowns(production_id);
create trigger studio_script_breakdowns_touch before update on public.studio_script_breakdowns for each row execute function public.set_updated_at();

alter table public.studio_script_breakdowns enable row level security;
create policy studio_script_breakdowns_read on public.studio_script_breakdowns for select to authenticated
using ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_script_breakdowns.business_id and m.user_id = (select auth.uid()) and m.status = 'active'));
create policy studio_script_breakdowns_write on public.studio_script_breakdowns for all to authenticated
using ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_script_breakdowns.business_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder','administrator','developer','designer')))
with check ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_script_breakdowns.business_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder','administrator','developer','designer')));

revoke all on public.studio_script_breakdowns from public, anon, authenticated;
grant select on public.studio_script_breakdowns to authenticated;
grant insert (owner_id,business_id,production_id,script_text,status,proposal) on public.studio_script_breakdowns to authenticated;
grant update (status,proposal) on public.studio_script_breakdowns to authenticated;
grant delete on public.studio_script_breakdowns to authenticated;
