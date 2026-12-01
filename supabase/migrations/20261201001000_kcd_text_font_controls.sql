update public.kcd_node_types
set overridable = array(
  select distinct key
  from unnest(overridable || array['fontFamily', 'fontWeight']) as keys(key)
  order by key
)
where type = 'text' and version = 1;
