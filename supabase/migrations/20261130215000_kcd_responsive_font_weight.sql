-- Allow the native text inspector to persist device-level font weight in KCD.
update public.kcd_node_types
set overridable = array_append(overridable, 'fontWeight')
where type = 'text' and version = 1 and not ('fontWeight' = any(overridable));
