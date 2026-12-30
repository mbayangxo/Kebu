-- The existing OUEST House section is a page-root leaf in Builder and KCD.
insert into public.kcd_node_types
  (type, storage_type, version, placement, allowed_children, max_children, overridable)
values
  ('legacy-section:ouest-house', 'ouest-house', 1, 'root', '{}'::text[], null,
   array['brandName', 'kicker', 'mission', 'spreads', 'volumeLabel'])
on conflict (type) do nothing;
