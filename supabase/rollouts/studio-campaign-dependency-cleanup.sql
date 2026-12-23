-- PREPARED, NOT APPLIED. Closes a real data-integrity gap in Creative Director
-- campaigns: dangling references to deleted designs/video projects.
--
-- Audit (mandate item 5, "cross-workspace continuity: ... dependency tracking"):
-- public.studio_campaign_projects.design_ids and .video_project_ids are plain
-- `uuid[]` columns with NO foreign key and NO cleanup trigger anywhere in
-- supabase/migrations/ or supabase/migrations_archive/legacy/ (confirmed by
-- grepping every migration file for both column names and for any trigger
-- referencing them — none exists). Postgres cannot put a real FK on individual
-- array elements, so today, deleting a design or video project that a campaign
-- references leaves its id sitting in that campaign's array forever:
-- * app/api/studio/campaigns/[id]/route.ts's GET already tolerates this
--   gracefully today (it resolves design_ids via `.in("id", ...)`, so a
--   deleted id simply yields fewer rows back) — this is NOT a crash or a
--   currently-visible bug, which is why it does not take priority over the
--   metadata fix the same way a live regression would.
-- * But nothing ever removes the stale id from the array itself, so a
--   campaign's own design_ids/video_project_ids count silently drifts from
--   reality forever, and any future UI that trusts array length (e.g. "3
--   designs in this campaign") would be wrong indefinitely.
--
-- NOTE ON studio_campaign_projects / studio_video_projects RLS: earlier in
-- this audit this file was going to also re-fix business-team-sharing RLS on
-- studio_campaign_projects, suspecting a third instance of the same bug class
-- already fixed once for business_brand_kits. That was wrong — re-checking
-- supabase/migrations/ (not just the archived legacy/076 and /075 files)
-- shows both studio_campaign_projects (20260920095000_studio_campaign_workspace_rls.sql)
-- and studio_video_projects (20260920093000_studio_video_workspace_rls.sql)
-- already carry the correct, already-applied business_members-based
-- read/write policies. No RLS change is included here — this file is scoped
-- to the dependency-cleanup gap only, which is real and still open.
--
-- Fix: two AFTER DELETE triggers (SECURITY DEFINER, following the existing
-- set_updated_at()-style trigger-function convention and the array_remove()
-- idiom already used in supabase/migrations/20261003023326_kcd_page_lifecycle_ops.sql)
-- that strip a deleted design's/video project's id out of every campaign
-- array that references it. SECURITY DEFINER is required here, not just
-- convenient: the user deleting a design may not hold UPDATE rights on the
-- campaign row that references it (e.g. a "creative" role teammate can delete
-- their own design per create_designs' owner/editor-collaborator policy, but
-- studio_campaign_projects' update policy requires owner/founder/
-- administrator/creative on that specific campaign's business) — the cleanup
-- must happen regardless of who did the deleting.
--
-- Verified locally against real PostgreSQL 16 (not PGlite): deleting a design
-- or video project referenced by a campaign strips exactly that id from the
-- campaign's array and leaves every other id untouched; deleting an
-- unreferenced design/video project touches no campaign row at all. See
-- tests/studio/campaign-dependency-cleanup.db.test.ts.
--
-- Apply only with owner approval, to QA first.

create or replace function private.strip_deleted_design_from_campaigns()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.studio_campaign_projects
  set design_ids = array_remove(design_ids, old.id),
      updated_at = now()
  where old.id = any (design_ids);
  return old;
end;
$$;

drop trigger if exists studio_campaign_projects_design_cleanup on public.create_designs;
create trigger studio_campaign_projects_design_cleanup
  after delete on public.create_designs
  for each row execute function private.strip_deleted_design_from_campaigns();

create or replace function private.strip_deleted_video_from_campaigns()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.studio_campaign_projects
  set video_project_ids = array_remove(video_project_ids, old.id),
      updated_at = now()
  where old.id = any (video_project_ids);
  return old;
end;
$$;

drop trigger if exists studio_campaign_projects_video_cleanup on public.studio_video_projects;
create trigger studio_campaign_projects_video_cleanup
  after delete on public.studio_video_projects
  for each row execute function private.strip_deleted_video_from_campaigns();

notify pgrst, 'reload schema';

-- Rollback (restores the pre-fix state: no cleanup triggers):
--
-- drop trigger if exists studio_campaign_projects_design_cleanup on public.create_designs;
-- drop trigger if exists studio_campaign_projects_video_cleanup on public.studio_video_projects;
-- drop function if exists private.strip_deleted_design_from_campaigns();
-- drop function if exists private.strip_deleted_video_from_campaigns();
