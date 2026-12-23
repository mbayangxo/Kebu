-- Allow validated 3D packages (.kebu-space.json: environments, object kits,
-- animations) in the site-assets bucket. The upload route only stores a file
-- after it passes the 3D space schemas (lib/create/space-package.ts).
-- Adds one MIME type; keeps every existing one. Safe to re-run. No RLS change.
update storage.buckets
set allowed_mime_types = (
  select array_agg(distinct m order by m)
  from unnest(coalesce(allowed_mime_types, array[]::text[]) || array['application/json']) as m
)
where id = 'site-assets'
  and allowed_mime_types is not null
  and not ('application/json' = any(allowed_mime_types));
