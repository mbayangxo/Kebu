-- Promotes supabase/migrations_archive/legacy/087_site_password.sql —
-- optional password gate on published shops — into the canonical,
-- executable migration set. It was never promoted before this; confirmed
-- by a real from-scratch replay against a local Supabase CLI stack, which
-- fails at 20261125070000_builder_site_visibility.sql with "column
-- site_password_enabled does not exist" without this.
--
-- Content below is the legacy file verbatim (uppercase/unqualified
-- `projects`, matching the original, resolving to `public.projects` via
-- the default search_path).

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS site_password_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS site_password_hash TEXT;

COMMENT ON COLUMN projects.site_password_enabled IS 'When true, visitors must enter a password before viewing the published shop.';
COMMENT ON COLUMN projects.site_password_hash IS 'bcrypt hash (cost 10) of the shop password. NULL when no password is set.';
