-- PREPARED, NOT APPLIED. Lets a business-scoped Video Studio project
-- remember which Brand Kit applies to it, per the owner's own December
-- clarification: "Brand kits must be business-scoped, shared across
-- design/photo/video/motion/3D/Builder/commerce." Audited which surfaces
-- actually apply a kit before building (grepped `brandKitToTheme`/
-- `brand_kit_id` across the whole app): real coverage exists for the
-- Builder (`app/api/studio/brand-kit/apply-to-project`) and Campaigns
-- (`studio_campaign_projects.brand_kit_id`, AI-generation prompts). Video
-- had none at all.
--
-- Scope, deliberately narrow and stated here rather than discovered
-- mid-batch: this column and the route built against it let the editor
-- know which kit is "the" brand for this video and resolve its palette for
-- display — it does NOT touch `composition` or rewrite any existing clip's
-- styling. A video composition holds many independently-positioned,
-- already-styled clips (`lib/studio/composition.ts`); a blanket rewrite
-- risks breaking a caption or title deliberately styled against its own
-- background, the same reasoning `apply-to-project` does NOT follow for
-- the Builder's single global theme object. The safer, non-destructive
-- shape: remember the kit, surface its colors/fonts as quick reference for
-- *new* styling choices going forward (the editor UI copies a swatch's hex
-- to the clipboard on click — nothing is auto-applied).
--
-- Same shape as `source_design_id` (20260920092000_studio_video_workspace_link.sql):
-- a plain nullable FK column added to an existing, already-RLS-protected
-- table. No RLS change needed here — writing this column goes through
-- `studio_video_projects`' own, already-applied UPDATE policy
-- (supabase/migrations/20260920093000_studio_video_workspace_rls.sql: the
-- project's own owner, or a founder/administrator in its business), not
-- through Brand Kit write-permission. Reading which kit is valid to
-- attach goes through the kit's own read scope
-- (private.can_read_business_brand_kit, once
-- supabase/rollouts/business-brand-kit-permissions.sql is applied — until
-- then, same owner-only SELECT every kit already has).
--
-- `on delete set null`, matching every other kit-reference column in this
-- codebase (`business_brand_kits` itself has none, but
-- `studio_campaign_projects.brand_kit_id` and the new
-- `business_brand_kit_versions.brand_kit_id` both use `set null`): deleting
-- a kit must never cascade-delete the video project that happened to
-- reference it.
--
-- Verified locally against real PostgreSQL 16 (not PGlite):
-- tests/studio/video-brand-kit-rollout.db.test.ts.
--
-- Apply only with owner approval, to QA first.

alter table public.studio_video_projects
  add column if not exists brand_kit_id uuid references public.business_brand_kits(id) on delete set null;

create index if not exists studio_video_projects_brand_kit_idx
  on public.studio_video_projects (brand_kit_id) where brand_kit_id is not null;

-- Rollback:
-- drop index if exists public.studio_video_projects_brand_kit_idx;
-- alter table public.studio_video_projects drop column if exists brand_kit_id;
