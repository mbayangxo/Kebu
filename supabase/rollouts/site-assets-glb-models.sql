-- PREPARED, NOT APPLIED. Allows GLB 3D models in the public `site-assets` bucket.
--
-- Scope, deliberately narrow:
-- * Adds the single MIME type `model/gltf-binary` to site-assets.allowed_mime_types.
--   Existing entries are kept as they are on the target (no list is re-asserted),
--   and the statement is idempotent.
-- * No change to file_size_limit (the bucket already allows 50 MB; the app caps
--   GLB at 25 MB and validates the glTF signature before storage, see
--   lib/create/glb-validate.ts). No change to `public`, RLS, policies or any other
--   bucket, and nothing payment-related.
-- * Tenant authorization stays in /api/projects/[id]/assets/upload (editor access,
--   objects stored under the project owner's folder).
--
-- Apply only with owner approval, to QA first, then
-- set NEXT_PUBLIC_KEBU_MODEL_UPLOADS=enabled for that environment.
-- Rollback: see the statement at the end (commented).

update storage.buckets
set allowed_mime_types = array(
  select distinct m from unnest(coalesce(allowed_mime_types, array[]::text[]) || array['model/gltf-binary']) as m
  order by m
)
where id = 'site-assets'
  and allowed_mime_types is not null             -- null already means "any type"; leave it
  and not ('model/gltf-binary' = any(allowed_mime_types));

-- Rollback:
-- update storage.buckets
-- set allowed_mime_types = array_remove(allowed_mime_types, 'model/gltf-binary')
-- where id = 'site-assets';
