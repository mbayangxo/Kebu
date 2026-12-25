-- PREPARED, NOT APPLIED. Extends the existing Studio Creative Assets Marketplace
-- (supabase/migrations/20261020030000_studio_creative_assets_marketplace.sql) to
-- cover three new kinds whose "file" IS structured data, not a downloadable URL:
-- `motion_preset` (a saved Builder motion/interaction/parallax combination, the
-- exact shape lib/creative-core/creative-preset.ts already defines and validates),
-- `component` (a Kebu Code reusable component definition, the exact shape
-- lib/kebu-code/components.ts's componentDraftSchema already defines and
-- validates), and `ad_template` (a saved Advertising & Campaign Studio layout
-- archetype + starter copy/colors, the exact shape lib/studio/ad-concepts.ts's
-- adTemplatePayloadSchema already defines and validates — an ad template is an
-- Asset per the roadmap's §9 Aesthetics-vs-Assets distinction, never an
-- Aesthetic). Section G: "reusable animated sections... motion presets...
-- custom components... [§4] ad templates/creative resources are Assets."
-- Extends the existing table; does not duplicate it.
--
-- Same "prepared, not applied — owner approval needed" discipline as every other
-- file in this directory, including the one this builds on top of
-- (creative-assets-marketplace-review.sql, also still not applied as of this
-- writing per docs/STUDIO-IMMERSIVE-CHECKLIST.md). This file does not assume that
-- rollout has been applied: the kind vocabulary below is fully self-contained
-- (restates the original four plus that rollout's seven, plus these three), so it
-- applies correctly whether or not that one has been promoted yet.
--
-- Why a new, separate payload column rather than overloading file_url: file_url
-- is NOT NULL on every existing row and every existing read path
-- (lib/studio/creative-assets-marketplace.ts's ASSET_COLUMNS) assumes it is a
-- fetchable URL. A JSON payload is a fundamentally different shape (a validated,
-- structured record consumed via code, not a GET request) — storing it as a
-- fake "data:" URL in file_url would be a quiet type confusion, not a real fix.
-- `payload` stays out of the shared ASSET_COLUMNS select list, same precedent as
-- `license_type`/`reviewed_by`/`rejection_reason` above: every existing listing
-- read keeps working unchanged whether or not this rollout has been applied.
--
-- Rollback: see the statement block at the end (commented).

-- 1. The new payload column. Nullable — every existing (file-based) row keeps
--    payload = null and is completely unaffected.
alter table public.marketplace_creative_assets add column if not exists payload jsonb;

-- 2. Exactly one of file_url/payload must be set, never both and never neither.
--    Existing rows (file_url not null, payload null) already satisfy this.
alter table public.marketplace_creative_assets drop constraint if exists marketplace_creative_assets_payload_shape_check;
alter table public.marketplace_creative_assets add constraint marketplace_creative_assets_payload_shape_check
  check ((file_url is not null) <> (payload is not null));

-- 3. file_url itself must become nullable for a payload-only row to be possible —
--    the base migration declared it `not null`.
alter table public.marketplace_creative_assets alter column file_url drop not null;

-- 4. Widen the kind vocabulary to add motion_preset/component/ad_template,
--    restating the full real list so this applies correctly on its own.
alter table public.marketplace_creative_assets drop constraint if exists marketplace_creative_assets_kind_check;
alter table public.marketplace_creative_assets add constraint marketplace_creative_assets_kind_check
  check (kind in (
    'photo', 'font', 'pattern', 'texture',
    'model', 'environment', 'animation', 'transition', 'template', 'sticker', 'effect',
    'motion_preset', 'component', 'ad_template'
  ));

-- Rollback (uncomment to revert; restores the exact prior state):
-- alter table public.marketplace_creative_assets drop constraint if exists marketplace_creative_assets_kind_check;
-- alter table public.marketplace_creative_assets add constraint marketplace_creative_assets_kind_check
--   check (kind in (
--     'photo', 'font', 'pattern', 'texture',
--     'model', 'environment', 'animation', 'transition', 'template', 'sticker', 'effect'
--   ));
-- alter table public.marketplace_creative_assets alter column file_url set not null;
-- alter table public.marketplace_creative_assets drop constraint if exists marketplace_creative_assets_payload_shape_check;
-- alter table public.marketplace_creative_assets drop column if exists payload;
