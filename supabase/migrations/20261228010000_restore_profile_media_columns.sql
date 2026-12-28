-- Restore only the missing profile fields from legacy 025. Campaign tables already have canonical migrations.

alter table public.user_profiles
  add column if not exists avatar_url text check (avatar_url is null or char_length(avatar_url) <= 500);

alter table public.businesses
  add column if not exists logo_url text not null default '' check (char_length(logo_url) <= 500);
notify pgrst, 'reload schema';
