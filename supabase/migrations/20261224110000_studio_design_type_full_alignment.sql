-- Real root-cause fix, found while building the Social Media & Content Studio "resize for
-- platform" feature: create_designs' design_type CHECK constraint was last widened in
-- 20260920114000_studio_design_type_alignment.sql to 9 values (poster, social_square, flyer,
-- instagram_post, instagram_story, facebook_post, whatsapp_status, banner, business_card), but
-- lib/studio/canvas-document.ts's STUDIO_DESIGN_TYPES (the single source of truth the Zod schema
-- and every Studio UI screen already use) has grown to 30 values since. Inserting a design with
-- e.g. design_type = 'youtube_thumbnail' or 'tiktok_video_cover' — both already offered by the
-- real "Resize for" UI this session shipped, and by Studio's own existing template library
-- (lib/studio/templates.ts) — passes Zod validation but would be REJECTED by a real Postgres
-- with this constraint applied. This is exactly the "never move past a broken dependency"
-- case: fixed at the root (the constraint), not by narrowing the application's own type list to
-- match the stale database, which would silently break already-shipped UI.
--
-- Also adds 'lookbook' and 'tech_pack' (Product & Fashion Studio, roadmap §7 — "technical
-- design/tech packs, lookbooks"): both are just named presets over the existing multi-page
-- canvas model (CanvasDocument.pages already supports up to 20 pages), not a new document type,
-- so no other schema change is needed to make them real, usable multi-page documents today.
--
-- Cross-branch note (found 2026-12-25, before this migration had been consolidated anywhere):
-- two siblings independently hit and independently fixed the exact same drift this same
-- session. `feature/ai-native-builder-studio` has its own three migrations
-- (20261223120000_studio_design_type_check_expansion.sql,
-- 20261224020000_studio_moodboard_design_type.sql,
-- 20261224030000_studio_magazine_design_type.sql) ending with the same 31 original values plus
-- 'moodboard' and 'magazine'. `feature/advertising-campaign-studio` added a 'billboard_landscape'
-- STUDIO_DESIGN_TYPES value in TypeScript with no migration yet. Because every one of these
-- migrations does `drop constraint` + `add constraint` with its own hardcoded array (not an
-- incremental `ADD VALUE`), filename-sorted replay order matters: whichever migration applies
-- LAST wins outright, and if its array is not a superset of every earlier one, it silently
-- un-widens the constraint for a sibling's already-shipped design type. This migration's
-- timestamp (20261224110000) sorts after all three of theirs, so — rather than leave a landmine
-- for whoever consolidates these branches — its array is kept as the full known UNION across
-- all three branches' design types, 'billboard_landscape' included defensively even though it
-- isn't in this branch's own STUDIO_DESIGN_TYPES yet (a CHECK constraint only restricts what the
-- database allows; allowing a value the app doesn't request yet is harmless, and saves a fourth
-- near-identical migration once that branch's own value needs it). If a later branch adds yet
-- another design type with its own `drop + recreate` migration timestamped before this one, it
-- will still need to re-include everything already listed here — that is a one-line addition
-- for whoever writes it, not a design flaw in this approach; Postgres has no incremental
-- "ADD VALUE to a CHECK list" — only `ADD VALUE` for a real `ENUM` type would avoid this, which
-- this column intentionally is not (it is backed by the same plain Zod string union the whole
-- rest of the Studio design-type system already uses, not a database enum).

alter table public.create_designs
  drop constraint if exists create_designs_design_type_check;

alter table public.create_designs
  add constraint create_designs_design_type_check
  check (
    design_type = any (
      array[
        'poster'::text,
        'social_square'::text,
        'flyer'::text,
        'instagram_post'::text,
        'instagram_story'::text,
        'facebook_post'::text,
        'whatsapp_status'::text,
        'banner'::text,
        'business_card'::text,
        'tiktok_video_cover'::text,
        'linkedin_post'::text,
        'linkedin_banner'::text,
        'pinterest_pin'::text,
        'twitter_post'::text,
        'youtube_thumbnail'::text,
        'youtube_banner'::text,
        'menu'::text,
        'pitch_deck_slide'::text,
        'proposal'::text,
        'resume'::text,
        'invoice'::text,
        'digital_planner'::text,
        'spotify_banner'::text,
        'album_cover'::text,
        'book_cover'::text,
        'invitation'::text,
        'newsletter'::text,
        'certificate_landscape'::text,
        'email_header'::text,
        'postcard'::text,
        'lesson_plan'::text,
        'lookbook'::text,
        'tech_pack'::text,
        'moodboard'::text,
        'magazine'::text,
        'billboard_landscape'::text
      ]
    )
  );
