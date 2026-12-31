-- Restores the 'site-assets' storage bucket (and its RLS policies), which is
-- referenced by 30+ files across the app (avatars, business logos, Liguey
-- listing photos, Build-It-For-Me's draft-photo/style-reference upload,
-- per-project section/product image uploads, etc. -- grep "site-assets") but
-- has had NO creation statement anywhere in supabase/migrations/ since this
-- repo moved from sequential migration numbers to timestamped filenames.
--
-- Confirmed by direct query against a freshly-rebuilt local Supabase stack
-- (`select id from storage.buckets`): the bucket genuinely does not exist.
-- Every affected upload route fails with the exact, still-present error
-- string "Apply migration 023 for uploads." (app/api/create/draft-photos/
-- route.ts and others) -- a real, accurate reference to
-- supabase/migrations_archive/legacy/023_site_assets_bucket.sql, which this
-- repo's own "preserve immutable historical migration names" rule kept
-- archived rather than deleted, but which was never re-applied as a current,
-- committed migration after the archival. A second legacy migration,
-- .../legacy/034_site_assets_upload_mimes.sql, later expanded the bucket's
-- file-size cap and MIME allowlist (images -> + audio/video) without
-- touching the RLS policies 023 created ("Does not change RLS", its own
-- comment). This migration ports both forward verbatim as the single
-- current source of truth: 034's final bucket config (public bucket, 50MB
-- cap, the full MIME allowlist) plus 023's four owner-scoped RLS policies,
-- unchanged.
--
-- Found and fixed while demonstrating Build It For Me's reference-analysis /
-- screenshot-upload / dynamic-generation capabilities on a real, freshly
-- re-created local Supabase stack for the May Lecor creative benchmark --
-- exactly the kind of gap a fresh-environment rebuild (D49) exists to catch,
-- one that a long-lived hosted/QA project (which already has this bucket
-- from before the archival) would never surface.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'site-assets',
  'site-assets',
  true,
  52428800,
  array[
    'image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/x-png', 'image/webp', 'image/gif',
    'image/x-icon', 'image/vnd.microsoft.icon',
    'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/webm',
    'video/mp4', 'video/webm', 'video/quicktime'
  ]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Owners upload site assets" on storage.objects;
create policy "Owners upload site assets"
  on storage.objects for insert
  with check (
    bucket_id = 'site-assets'
    and auth.uid() is not null
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Owners update site assets" on storage.objects;
create policy "Owners update site assets"
  on storage.objects for update
  using (
    bucket_id = 'site-assets'
    and auth.uid() is not null
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Public read site assets" on storage.objects;
create policy "Public read site assets"
  on storage.objects for select
  using (bucket_id = 'site-assets');

drop policy if exists "Owners delete site assets" on storage.objects;
create policy "Owners delete site assets"
  on storage.objects for delete
  using (
    bucket_id = 'site-assets'
    and auth.uid() is not null
    and (storage.foldername(name))[1] = auth.uid()::text
  );
