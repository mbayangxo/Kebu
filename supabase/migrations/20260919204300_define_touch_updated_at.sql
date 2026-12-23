-- public.touch_updated_at() is ALTERed (search_path hardening) by the very
-- next migration, 20260919204303_harden_public_database_boundaries.sql,
-- which assumes it already exists — but it was never created by ANY
-- migration file in this repository, canonical or archived legacy.
-- Confirmed by a real from-scratch replay against a local Supabase CLI
-- stack ("function public.touch_updated_at() does not exist"): unlike this
-- session's other promotions, this one was never captured in a committed
-- migration at all — it must have been created directly on the hosted
-- project, out of band, at some point before 20260919204303 was authored
-- and applied there.
--
-- No trigger in this repository actually invokes touch_updated_at() by
-- that bare name (grepped the full canonical + legacy migration set), so
-- this is not reconstructing hidden behavior other code depends on — it
-- defines the same trivial, standard updated_at trigger idiom already
-- used (under the names set_updated_at()/update_updated_at()) by every
-- other promoted table in this chain, so the hardening ALTER that follows
-- has a real function to harden, matching what the hosted project already
-- has.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
