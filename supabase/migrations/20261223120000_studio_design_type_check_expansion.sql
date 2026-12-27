-- Repair: `create_designs_design_type_check` was last widened on 2026-09-20
-- (20260920114000_studio_design_type_alignment.sql) to 9 design types.
-- `STUDIO_DESIGN_TYPES` in lib/studio/canvas-document.ts has since grown to
-- 30 types, and Studio's own "Formats" picker (STUDIO_CREATE_PRESETS,
-- app/studio/new/page.tsx) already offers all 30 as "Open canvas" buttons.
--
-- Every type not in the 2026-09-20 list — pitch_deck_slide, proposal,
-- resume, invoice, digital_planner, menu, tiktok_video_cover, linkedin_post,
-- linkedin_banner, pinterest_pin, twitter_post, youtube_thumbnail,
-- youtube_banner, spotify_banner, album_cover, book_cover, invitation,
-- newsletter, certificate_landscape, email_header, postcard, lesson_plan —
-- currently fails this check constraint with Postgres error 23514 the
-- instant a real user clicks that format: app/api/create/designs/route.ts
-- maps 23514 to "This design format is not enabled in Studio yet.". Verified
-- directly against a running local Postgres before this migration was
-- written (`\d+ create_designs`), not inferred from the TypeScript side
-- alone. The in-memory canvas builder (blankCanvasForPreset) and its tests
-- (tests/studio/create-presets.test.ts) never exercised the real insert, so
-- this drift was never caught: a real, verified regression — not a
-- hypothetical gap — stopped and repaired before any new Studio format
-- (including the AI-generated presentation deck added alongside this
-- migration, which saves as design_type 'pitch_deck_slide') is built on top
-- of it.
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
        'lesson_plan'::text
      ]
    )
  );
