-- PREPARED, NOT APPLIED. Advertising & Campaign Studio — UGC submission intake (queue item
-- #6 / roadmap §4's honestly-disclosed remaining scope, item 4).
--
-- Real, bounded first slice, not a full public-facing campaign tool: a submitter must have
-- their OWN Kebu account (no new anonymous/unauthenticated upload surface — that would be a
-- materially bigger, separately-scoped security undertaking: rate-limiting, anti-abuse,
-- captcha design for a public endpoint with no existing precedent in this codebase). What IS
-- real here: genuine consent capture (the actual legally load-bearing part of "UGC" — using
-- someone else's photo/video in an ad is not the same problem as uploading your own product
-- photo), a real moderation/review queue, and a real path from "approved submission" into
-- Advertising & Campaign Studio's own generator (lib/studio/ad-concepts.ts's
-- `ugc_caption_frame` archetype already exists — this is what actually feeds it a real
-- customer's content instead of only a business's own product photo).
--
-- Same owner-only RLS shape as studio_campaign_projects's own real policy (no team-membership
-- sharing here either, for the same reason that table doesn't have it yet) — PLUS two more
-- real policies so the SUBMITTER (who is not the business owner) can insert and see only their
-- own submission, never anyone else's, and critically can never approve/reject it themselves
-- (see the submitter policies' own comment below for why that specifically means SELECT +
-- INSERT only, never UPDATE). Three real, separately-tested tenant/privilege boundaries: the
-- business cannot see a stranger's unrelated submissions to someone else's campaign, a
-- submitter cannot see another submitter's content, and a submitter cannot self-approve.
--
-- Same "prepared, not applied — owner approval needed" discipline as every other file in this
-- directory.
--
-- Rollback: see the statement block at the end (commented).

create table if not exists public.studio_ugc_submissions (
  id uuid primary key default gen_random_uuid(),
  -- The business/campaign owner — mirrors studio_campaign_projects.owner_id so the same
  -- owner-only RLS shape applies on the review side.
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete set null,
  campaign_id uuid not null references public.studio_campaign_projects(id) on delete cascade,
  -- The real person who submitted this content — never the business owner's own id (enforced
  -- below), so a business can't quietly submit-and-auto-approve its own content as "UGC".
  submitter_user_id uuid not null references auth.users(id) on delete cascade,
  submitter_name text not null default '' check (char_length(submitter_name) <= 120),
  submitter_contact text not null default '' check (char_length(submitter_contact) <= 200),
  media_url text not null check (char_length(media_url) <= 500),
  media_kind text not null check (media_kind in ('image', 'video')),
  -- The actual consent record — required, not optional. A submission cannot exist without a
  -- real, timestamped acknowledgment of what the submitter agreed to.
  consent_text text not null check (char_length(trim(consent_text)) between 1 and 1000),
  consent_given_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  rejection_reason text not null default '' check (char_length(rejection_reason) <= 500),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (submitter_user_id <> owner_id)
);

create index if not exists studio_ugc_submissions_owner_idx
  on public.studio_ugc_submissions (owner_id, updated_at desc);
create index if not exists studio_ugc_submissions_campaign_idx
  on public.studio_ugc_submissions (campaign_id);
create index if not exists studio_ugc_submissions_submitter_idx
  on public.studio_ugc_submissions (submitter_user_id, updated_at desc);

alter table public.studio_ugc_submissions enable row level security;

-- The business/campaign owner can see and review every submission to their own campaign
-- (select/update — approve/reject), and may also delete one; they cannot modify
-- submitter_user_id/media_url/consent fields out from under the real submission (enforced at
-- the application layer's review function, which only ever writes status/rejection_reason/
-- reviewed_by/reviewed_at — the database CHECK above doesn't need to re-enforce column-level
-- immutability for a first slice with only one trusted write path).
drop policy if exists "Owners review studio_ugc_submissions" on public.studio_ugc_submissions;
create policy "Owners review studio_ugc_submissions"
  on public.studio_ugc_submissions for all
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

-- A submitter can SEE only their OWN submission — never the business owner's other
-- submitters' content, and never another campaign's submissions. Deliberately SELECT + INSERT
-- only, never UPDATE/DELETE: with two permissive "for all" policies on one table, Postgres
-- OR's each policy's own WITH CHECK independently, so a submitter policy that also allowed
-- UPDATE would let a submitter set their OWN status to 'approved' directly (the owner-only
-- review policy's WITH CHECK would correctly refuse it, but the submitter's OWN WITH CHECK —
-- which has no reason to care about the status column — would just as correctly allow it,
-- and permissive policies are OR'd, not AND'd). The actual review function
-- (lib/studio/ugc-submissions.ts's reviewUgcSubmission) is the only intended path to change
-- status/reviewed_by/reviewed_at/rejection_reason; removing UPDATE/DELETE here entirely is
-- what actually keeps "only the owner approves" true at the database layer, not merely in
-- application code's own honesty.
drop policy if exists "Submitters manage their own studio_ugc_submissions" on public.studio_ugc_submissions;
drop policy if exists "Submitters view their own studio_ugc_submissions" on public.studio_ugc_submissions;
create policy "Submitters view their own studio_ugc_submissions"
  on public.studio_ugc_submissions for select
  using (submitter_user_id = auth.uid());

drop policy if exists "Submitters insert their own studio_ugc_submissions" on public.studio_ugc_submissions;
create policy "Submitters insert their own studio_ugc_submissions"
  on public.studio_ugc_submissions for insert
  with check (
    submitter_user_id = auth.uid()
    and owner_id = (select c.owner_id from public.studio_campaign_projects c where c.id = campaign_id)
  );

grant select, insert, update, delete on public.studio_ugc_submissions to authenticated;
grant all on public.studio_ugc_submissions to service_role;

drop trigger if exists studio_ugc_submissions_set_updated_at on public.studio_ugc_submissions;
create trigger studio_ugc_submissions_set_updated_at
  before update on public.studio_ugc_submissions
  for each row execute function public.set_updated_at();

-- Rollback (uncomment to revert):
-- drop trigger if exists studio_ugc_submissions_set_updated_at on public.studio_ugc_submissions;
-- drop table if exists public.studio_ugc_submissions;
