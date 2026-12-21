-- Match the four legacy root sections in the Builder component registry.
insert into public.kcd_node_types
  (type, storage_type, version, placement, allowed_children, max_children, overridable)
select 'legacy-section:' || kind, kind, 1, 'root', '{}'::text[], null, '{}'::text[]
from unnest(array['community','crt-screen','direction-grid','editorial-cover']) as kinds(kind)
on conflict (type) do nothing;

-- Preserve existing overrides when adding responsive form and gallery settings.
update public.kcd_node_types as t
set overridable = array(
  select distinct key from unnest(t.overridable || additions.keys) as fields(key) order by key
)
from (values
  ('legacy-section:form', array['buttonLabel','successMessage']),
  ('legacy-section:gallery', array['creativeWorld'])
) as additions(kind, keys)
where t.type = additions.kind;
