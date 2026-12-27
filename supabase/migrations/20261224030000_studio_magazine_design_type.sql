-- Adds the new `magazine` Studio design type (STUDIO_DESIGN_TYPES in
-- lib/studio/canvas-document.ts — multi-page editorial/catalog spreads) to
-- create_designs_design_type_check, in the same change as the TypeScript
-- addition — the same drift already fixed twice this session
-- (20261223120000, 20261224020000), caught proactively this time rather
-- than rediscovered as a separate bug.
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
        'moodboard'::text,
        'magazine'::text
      ]
    )
  );
