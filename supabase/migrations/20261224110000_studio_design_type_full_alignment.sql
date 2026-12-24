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
        'tech_pack'::text
      ]
    )
  );
