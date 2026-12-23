-- Both 20260920034500_track_b_acceptance_hardening.sql (guarded with
-- `drop policy if exists` first) and 20260920040000_platform_durability.sql
-- (NOT guarded) create the exact same two policies on
-- public.user_notifications: "Users read own notifications" and "Users
-- mark own notifications read". On the hosted project these two
-- migrations' own underlying tables/policies must have come into
-- existence in a different real order than their canonical timestamps now
-- suggest, so this collision never happened there. A real from-scratch
-- replay against a local Supabase CLI stack hits it directly: 034500 runs
-- first and succeeds, then 040000's own unguarded `create policy` calls
-- fail with "policy already exists". Dropping both here, between the two,
-- makes 040000's creates normal, successful (re-)creates rather than
-- errors — same end state either way, since both migrations define each
-- policy identically.
drop policy if exists "Users read own notifications" on public.user_notifications;
drop policy if exists "Users mark own notifications read" on public.user_notifications;
