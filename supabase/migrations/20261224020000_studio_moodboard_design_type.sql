-- Adds the new `moodboard` Studio design type (STUDIO_DESIGN_TYPES in
-- lib/studio/canvas-document.ts) to create_designs_design_type_check.
--
-- Same drift this project already found and fixed once this session
-- (20261223120000_studio_design_type_check_expansion.sql): the check
-- constraint only ever allows exactly the design types listed in SQL, so
-- a new TypeScript design type is unusable — Postgres error 23514, mapped
-- by app/api/create/designs/route.ts to "This design format is not
-- enabled in Studio yet." — until the constraint is widened here too.
-- Written and verified in the same motion as the TS-side addition this
-- time, not discovered afterward as a separate bug.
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
        'moodboard'::text
      ]
    )
  );
