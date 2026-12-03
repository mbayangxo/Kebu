-- Project collaboration: invite-by-email flow for public.project_members.
--
-- public.project_members and its RLS (owner / admin / editor / viewer, gated through
-- public.can_access_project) already exist as of 20260920033000_project_tenancy_authorization.sql
-- and 20260920034500_track_b_acceptance_hardening.sql. Nothing in the application ever wrote to
-- that table: there was no way for an admin to actually add a collaborator. This migration adds
-- the missing invite/accept path, mirroring the business_invites / accept_business_invite pattern
-- (20261116015115_company_team_invite_atomic.sql) already used for business team membership, so
-- Kebu has one consistent "invite by email, accept atomically" shape instead of two.

create table if not exists public.project_invites (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin', 'editor', 'viewer')),
  token text not null unique,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid references auth.users(id) on delete set null,
  message text,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists project_invites_project_idx on public.project_invites(project_id);
create index if not exists project_invites_email_idx on public.project_invites(lower(email));
create index if not exists project_invites_pending_idx
  on public.project_invites(project_id, status) where status = 'pending';

alter table public.project_invites enable row level security;

-- Only an owner/admin of the project may see or manage its invites (can_access_project treats
-- the owner as rank 'owner' >= 'admin', so this covers both without a separate owner clause).
drop policy if exists "Project admins read invites" on public.project_invites;
create policy "Project admins read invites"
  on public.project_invites for select
  using (public.can_access_project(project_id, 'admin'));

drop policy if exists "Project admins create invites" on public.project_invites;
create policy "Project admins create invites"
  on public.project_invites for insert
  with check (
    invited_by = (select auth.uid())
    and status = 'pending'
    and accepted_user_id is null
    and accepted_at is null
    and public.can_access_project(project_id, 'admin')
  );

-- Only a pending invite may be revoked, and only into the 'revoked' terminal state — the Data
-- API must never be used to repoint an invite at a different identity or role (see the trigger
-- below, which belt-and-suspenders enforces the same rule against direct SQL updates too).
drop policy if exists "Project admins revoke invites" on public.project_invites;
create policy "Project admins revoke invites"
  on public.project_invites for update
  using (status = 'pending' and public.can_access_project(project_id, 'admin'))
  with check (
    status = 'revoked'
    and accepted_user_id is null
    and accepted_at is null
    and public.can_access_project(project_id, 'admin')
  );

create schema if not exists private;
grant usage on schema private to authenticated;

create or replace function private.keep_project_invite_identity()
returns trigger language plpgsql set search_path = '' as $$
begin
  if row(new.project_id, new.email, new.role, new.token, new.invited_by, new.expires_at)
     is distinct from row(old.project_id, old.email, old.role, old.token, old.invited_by, old.expires_at) then
    raise exception 'Revoke this invitation and create a new one to change its identity or role.';
  end if;
  return new;
end
$$;
revoke all on function private.keep_project_invite_identity() from public, anon, authenticated;

drop trigger if exists project_invites_keep_identity on public.project_invites;
create trigger project_invites_keep_identity
  before update on public.project_invites
  for each row execute function private.keep_project_invite_identity();

drop trigger if exists project_invites_set_updated_at on public.project_invites;
create trigger project_invites_set_updated_at
  before update on public.project_invites
  for each row execute function public.set_updated_at();

-- Accept, membership upsert and audit are one transaction, exactly like
-- private.accept_business_invite — no caller-supplied identity/email, no partial state.
create or replace function private.accept_project_invite(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_email text;
  invitation public.project_invites%rowtype;
  membership public.project_members%rowtype;
  proj public.projects%rowtype;
  inviter_ok boolean;
begin
  if actor is null then
    return jsonb_build_object('ok', false, 'status', 401, 'error', 'Sign in required.');
  end if;

  select lower(trim(email)) into actor_email from auth.users
  where id = actor and email_confirmed_at is not null;
  if actor_email is null then
    return jsonb_build_object('ok', false, 'status', 403, 'error',
      'Confirm your account email before accepting an invitation.');
  end if;

  select * into invitation from public.project_invites where token = p_token for update;
  if not found or lower(trim(invitation.email)) <> actor_email then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'Invitation not found for this account.');
  end if;

  select * into proj from public.projects where id = invitation.project_id;
  if not found then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'This project no longer exists.');
  end if;
  if proj.owner_id = actor then
    return jsonb_build_object('ok', false, 'status', 409, 'error', 'You already own this project.');
  end if;

  -- Serializes two invitations (or an invite racing a removal) for the same project/account.
  perform pg_advisory_xact_lock(hashtextextended(invitation.project_id::text || ':' || actor::text, 0));
  select * into membership from public.project_members
  where project_id = invitation.project_id and user_id = actor for update;

  if invitation.status = 'accepted' then
    if invitation.accepted_user_id = actor and membership.user_id is not null then
      return jsonb_build_object('ok', true, 'projectId', invitation.project_id, 'role', membership.role);
    end if;
    return jsonb_build_object('ok', false, 'status', 409, 'error',
      'Invitation was already used. Ask for a new invitation.');
  end if;
  if invitation.status <> 'pending' then
    return jsonb_build_object('ok', false, 'status', 410, 'error', 'Invitation is no longer available.');
  end if;
  if invitation.expires_at <= clock_timestamp() then
    update public.project_invites set status = 'expired' where id = invitation.id;
    return jsonb_build_object('ok', false, 'status', 410, 'error', 'Invitation expired.');
  end if;

  -- The inviter must still be able to grant this access (owner, or an active admin member) —
  -- a demoted/removed admin's old invites stop working the moment they lose admin rights.
  inviter_ok := (proj.owner_id = invitation.invited_by) or exists (
    select 1 from public.project_members pm
    where pm.project_id = invitation.project_id and pm.user_id = invitation.invited_by and pm.role = 'admin'
  );
  if not inviter_ok then
    return jsonb_build_object('ok', false, 'status', 403, 'error', 'The inviter can no longer grant this access.');
  end if;

  if membership.user_id is null then
    insert into public.project_members(project_id, user_id, role, invited_by)
    values (invitation.project_id, actor, invitation.role, invitation.invited_by)
    returning * into membership;
  else
    update public.project_members set role = invitation.role, updated_at = clock_timestamp()
    where project_id = membership.project_id and user_id = membership.user_id
    returning * into membership;
  end if;

  update public.project_invites set status = 'accepted', accepted_at = clock_timestamp(), accepted_user_id = actor
  where id = invitation.id;

  insert into public.platform_events(event_type, aggregate_type, aggregate_id, project_id, actor_user_id, payload)
  values ('project.collaborator_invite_accepted', 'project', invitation.project_id, invitation.project_id, actor,
          jsonb_build_object('inviteId', invitation.id, 'role', membership.role));

  return jsonb_build_object('ok', true, 'projectId', invitation.project_id, 'role', membership.role);
end
$$;
revoke all on function private.accept_project_invite(text) from public, anon;
grant execute on function private.accept_project_invite(text) to authenticated;

create or replace function public.accept_project_invite(p_token text)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.accept_project_invite(p_token);
$$;
revoke all on function public.accept_project_invite(text) from public, anon;
grant execute on function public.accept_project_invite(text) to authenticated;

notify pgrst, 'reload schema';
