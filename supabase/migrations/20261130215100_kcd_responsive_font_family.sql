-- Persist the native text typeface override on individual responsive elements.
update public.kcd_node_types
set overridable = array_append(overridable, 'fontFamily')
where type = 'text' and version = 1 and not ('fontFamily' = any(overridable));
