-- PREPARED, NOT APPLIED. Extends the EXISTING, already-applied studio_design_comments table
-- (supabase/migrations/20261222070000_studio_design_comments.sql) with one nullable column so
-- the same real, RLS-backed annotation feed also covers Creative Review Room's "video
-- timestamp feedback" (roadmap §12) — not a second annotation table. studio_design_comments
-- already has anchor_x/anchor_y for an image pin; this adds the video-equivalent, a point in
-- time rather than a point in space. A comment may carry an image anchor, a video timestamp,
-- both (e.g. a note on a moving element at a specific frame), or neither (a general note).
--
-- Purely additive: no existing row, policy, trigger or API behavior changes. The existing
-- comments API (app/api/create/designs/[id]/comments/*) and lib/studio/design-comments.ts
-- already validate/pass through every other field unchanged; this rollout only widens the
-- table and the Zod schema to accept the new optional field.
--
-- Rollback: see the statement block at the end (commented).

alter table public.studio_design_comments
  add column if not exists timestamp_seconds numeric(10, 3)
    check (timestamp_seconds is null or timestamp_seconds >= 0);

notify pgrst, 'reload schema';

-- Rollback (uncomment to revert):
-- alter table public.studio_design_comments drop column if exists timestamp_seconds;
