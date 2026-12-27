-- The scheduled drops section is a leaf available at page root in Builder.
insert into public.kcd_node_types
  (type, storage_type, version, placement, allowed_children, max_children, overridable)
values
  ('legacy-section:scheduled-drops', 'scheduled-drops', 1, 'root', '{}'::text[], null, '{}'::text[])
on conflict (type) do nothing;

-- Preserve all previously allowed gallery overrides when enabling per-device items.
update public.kcd_node_types
set overridable = array_append(overridable, 'items')
where type = 'legacy-section:gallery' and not ('items' = any(overridable));
