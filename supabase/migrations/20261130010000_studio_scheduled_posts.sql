-- Studio content scheduling: a user picks a real Studio-created asset (a design
-- or a multi-track video project), writes a real caption, and picks a real future
-- date/time. A cron route later marks it "due" and attempts delivery.
--
-- Loosely linked to studio_campaign_projects (the existing "board" that already
-- groups a campaign's design_ids + video_project_ids + moodboard — see
-- lib/studio/campaign-project.ts) via campaign_id, which is intentionally NOT a
-- hard foreign key: that table's base creation migration is still one of the
-- docs/migrations-to-apply bundles rather than a supabase/migrations/ file on
-- every environment, so a hard FK here could fail to apply where it is missing.
-- The app layer validates campaign_id against a real row when one is supplied.
--
-- Honest scope: this builds the real queue end to end. Actually posting to
-- Instagram/Facebook/TikTok needs real OAuth developer-app credentials from each
-- platform that only the founder can obtain by registering apps there — this
-- sandbox cannot build working auto-posting without them. The cron route below
-- marks each platform's attempt as a clearly logged "no connected account" state,
-- the same honest pattern as the agent-cash-out and video-export money/transfer
-- boundaries elsewhere in this migration set — never a fabricated "posted".

create table if not exists public.scheduled_posts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete set null,
  studio_design_id uuid references public.create_designs(id) on delete cascade,
  studio_video_project_id uuid references public.studio_video_projects(id) on delete cascade,
  campaign_id uuid,
  caption text not null default '' check (char_length(caption) <= 2200),
  platforms text[] not null,
  scheduled_at timestamptz not null,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'due', 'publishing', 'posted', 'partially_posted', 'failed', 'cancelled')),
  -- Per platform: {status: 'pending'|'no_connected_account'|'posted'|'failed', attemptedAt, error}
  platform_results jsonb not null default '{}'::jsonb,
  last_attempt_at timestamptz,
  error text check (error is null or char_length(error) <= 2000),
  created_by uuid not null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint scheduled_posts_exactly_one_asset check (
    (studio_design_id is not null)::int + (studio_video_project_id is not null)::int = 1
  ),
  constraint scheduled_posts_platforms_shape check (
    array_length(platforms, 1) between 1 and 6
    and platforms <@ array['instagram', 'facebook', 'tiktok']::text[]
  )
);

create index if not exists scheduled_posts_due_idx
  on public.scheduled_posts (scheduled_at)
  where status = 'scheduled';

create index if not exists scheduled_posts_owner_idx
  on public.scheduled_posts (owner_id, scheduled_at desc);

create index if not exists scheduled_posts_business_idx
  on public.scheduled_posts (business_id, scheduled_at desc)
  where business_id is not null;

drop trigger if exists scheduled_posts_set_updated_at on public.scheduled_posts;
create trigger scheduled_posts_set_updated_at
  before update on public.scheduled_posts
  for each row execute function public.set_updated_at();

alter table public.scheduled_posts enable row level security;

-- Same Personal Kebu vs Business Kebu boundary as studio_video_projects/studio_campaign_projects.
drop policy if exists "Users read scoped scheduled posts" on public.scheduled_posts;
create policy "Users read scoped scheduled posts"
  on public.scheduled_posts for select
  using (
    (business_id is null and owner_id = auth.uid())
    or (
      business_id is not null and exists (
        select 1 from public.business_members bm
        where bm.business_id = scheduled_posts.business_id
          and bm.user_id = auth.uid()
          and bm.status = 'active'
      )
    )
  );

drop policy if exists "Users create scoped scheduled posts" on public.scheduled_posts;
create policy "Users create scoped scheduled posts"
  on public.scheduled_posts for insert
  with check (
    created_by = auth.uid()
    and (
      (business_id is null and owner_id = auth.uid())
      or (
        business_id is not null and exists (
          select 1 from public.business_members bm
          where bm.business_id = scheduled_posts.business_id
            and bm.user_id = auth.uid()
            and bm.status = 'active'
        )
      )
    )
  );

drop policy if exists "Users update scoped scheduled posts" on public.scheduled_posts;
create policy "Users update scoped scheduled posts"
  on public.scheduled_posts for update
  using (
    (business_id is null and owner_id = auth.uid())
    or (
      business_id is not null and exists (
        select 1 from public.business_members bm
        where bm.business_id = scheduled_posts.business_id
          and bm.user_id = auth.uid()
          and bm.status = 'active'
      )
    )
  )
  with check (
    (business_id is null and owner_id = auth.uid())
    or (
      business_id is not null and exists (
        select 1 from public.business_members bm
        where bm.business_id = scheduled_posts.business_id
          and bm.user_id = auth.uid()
          and bm.status = 'active'
      )
    )
  );

drop policy if exists "Users delete scoped scheduled posts" on public.scheduled_posts;
create policy "Users delete scoped scheduled posts"
  on public.scheduled_posts for delete
  using (
    (business_id is null and owner_id = auth.uid())
    or (
      business_id is not null and exists (
        select 1 from public.business_members bm
        where bm.business_id = scheduled_posts.business_id
          and bm.user_id = auth.uid()
          and bm.status = 'active'
          and bm.role in ('founder', 'administrator')
      )
    )
  );

revoke all on public.scheduled_posts from public, anon;
grant select, insert, update, delete on public.scheduled_posts to authenticated;
grant all on public.scheduled_posts to service_role;

-- Atomic claim for the cron route: flips exactly the rows that are actually due,
-- from 'scheduled' to 'due', and returns them — so two overlapping cron runs can
-- never both attempt-deliver the same post (same FOR UPDATE SKIP LOCKED shape as
-- claim_platform_jobs elsewhere in this codebase).
create or replace function public.claim_due_scheduled_posts(p_limit integer default 25)
returns setof public.scheduled_posts
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  update public.scheduled_posts
  set status = 'due'
  where id in (
    select id from public.scheduled_posts
    where status = 'scheduled' and scheduled_at <= now()
    order by scheduled_at
    limit greatest(1, least(p_limit, 100))
    for update skip locked
  )
  returning *;
end;
$$;

revoke all on function public.claim_due_scheduled_posts(integer) from public, anon, authenticated;
grant execute on function public.claim_due_scheduled_posts(integer) to service_role;

notify pgrst, 'reload schema';
