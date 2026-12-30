-- Scoped UGC intake reuses the Campaign Studio review queue.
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


alter table public.studio_ugc_submissions add column if not exists media_object_key text;
drop policy if exists "Owners review studio_ugc_submissions" on public.studio_ugc_submissions;
drop policy if exists "Submitters manage their own studio_ugc_submissions" on public.studio_ugc_submissions;
drop policy if exists "Submitters view their own studio_ugc_submissions" on public.studio_ugc_submissions;
drop policy if exists "Submitters insert their own studio_ugc_submissions" on public.studio_ugc_submissions;
create policy studio_ugc_read on public.studio_ugc_submissions for select to authenticated
using (owner_id = (select auth.uid()) or submitter_user_id = (select auth.uid()));
create policy studio_ugc_review on public.studio_ugc_submissions for update to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()) and reviewed_by = (select auth.uid()));

revoke all on public.studio_ugc_submissions from public, anon, authenticated;
grant select on public.studio_ugc_submissions to authenticated;
grant update (status, rejection_reason, reviewed_by, reviewed_at)
  on public.studio_ugc_submissions to authenticated;
grant all on public.studio_ugc_submissions to service_role;

drop trigger if exists studio_ugc_submissions_set_updated_at on public.studio_ugc_submissions;
create trigger studio_ugc_submissions_set_updated_at
  before update on public.studio_ugc_submissions
  for each row execute function public.set_updated_at();

create table public.studio_ugc_invitations (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.studio_campaign_projects(id) on delete cascade,
  invited_email text not null check (char_length(invited_email) between 3 and 254),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at timestamptz,
  revoked_at timestamptz
);
alter table public.studio_ugc_invitations enable row level security;
revoke all on public.studio_ugc_invitations from public, anon, authenticated;
grant select, insert, update on public.studio_ugc_invitations to service_role;

insert into storage.buckets(id, name, public, file_size_limit)
values ('studio-ugc-private', 'studio-ugc-private', false, 26214400);
create policy studio_ugc_private_objects on storage.objects as restrictive for all to anon, authenticated
using (bucket_id <> 'studio-ugc-private') with check (bucket_id <> 'studio-ugc-private');

create function public.accept_studio_ugc_invitation(
  p_invitation uuid, p_campaign uuid, p_submitter uuid, p_email text,
  p_submission uuid, p_name text, p_contact text, p_object text, p_kind text
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  invitation public.studio_ugc_invitations%rowtype;
  campaign public.studio_campaign_projects%rowtype;
begin
  select * into invitation from public.studio_ugc_invitations
    where id = p_invitation and campaign_id = p_campaign and invited_email = lower(p_email)
      and used_at is null and revoked_at is null and expires_at > now()
    for update;
  if not found then return null; end if;
  select * into campaign from public.studio_campaign_projects where id = p_campaign;
  if not found or campaign.owner_id = p_submitter then return null; end if;
  if p_object is distinct from (p_campaign::text || '/' || p_submission::text)
     or p_kind is null or p_kind not in ('image', 'video') then return null; end if;

  insert into public.studio_ugc_submissions(
    id, owner_id, business_id, campaign_id, submitter_user_id, submitter_name,
    submitter_contact, media_url, media_object_key, media_kind, consent_text
  ) values (
    p_submission, campaign.owner_id, campaign.business_id, p_campaign, p_submitter, p_name,
    p_contact, '/api/studio/campaigns/' || p_campaign || '/ugc-submissions/' || p_submission || '/media',
    p_object, p_kind, 'I confirm I own or have the right to share this photo/video, and I give this business permission to use it in their advertising.'
  );
  update public.studio_ugc_invitations set used_at = now() where id = invitation.id;
  return p_submission;
end;
$$;
revoke all on function public.accept_studio_ugc_invitation(uuid,uuid,uuid,text,uuid,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.accept_studio_ugc_invitation(uuid,uuid,uuid,text,uuid,text,text,text,text)
  to service_role;
