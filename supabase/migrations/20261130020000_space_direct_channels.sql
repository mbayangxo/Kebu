-- Real 1:1 chat between accepted friend connections. /chat's space_channels
-- previously supported exactly two shapes: an owner-only personal channel
-- (business_id null, visible only to created_by) and a whole-business-team
-- channel (business_id set, visible to every active member) — no concept
-- of "a conversation between exactly these two people." This adds a third
-- shape, 'direct', via a participants table rather than overloading
-- created_by/business_id, since a direct channel has no single "owner"
-- and no business.

alter table public.space_channels add column kind text check (kind in ('personal', 'business', 'direct'));
update public.space_channels set kind = case when business_id is not null then 'business' else 'personal' end where kind is null;
alter table public.space_channels alter column kind set not null;
-- kind = 'business' iff business_id is set; both 'personal' and 'direct'
-- channels are never attached to a business.
alter table public.space_channels add constraint space_channels_kind_business_shape check ((kind = 'business') = (business_id is not null));

-- Existing callers (app/api/chat/route.ts's create_channel action) never
-- send `kind` — it still shouldn't be able to, 'direct' is never
-- client-settable (see the column-level revoke below and the RPC further
-- down, which is the only writer of 'direct' rows). This trigger derives
-- it from business_id exactly like before, now explicit instead of a bare
-- column default (a default can't tell "omitted" from "explicitly sent",
-- which matters once a column may legitimately be omitted for one reason
-- (old behavior) and forbidden for another (direct is privileged)).
create or replace function private.derive_space_channel_kind()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.kind is null then
    new.kind := case when new.business_id is not null then 'business' else 'personal' end;
  end if;
  return new;
end;
$$;
revoke all on function private.derive_space_channel_kind() from public;
drop trigger if exists derive_space_channel_kind on public.space_channels;
create trigger derive_space_channel_kind before insert on public.space_channels
for each row execute function private.derive_space_channel_kind();

-- A bare column-level REVOKE cannot narrow a pre-existing table-level
-- grant (Postgres only consults column privileges when no table-level
-- privilege already covers the action) — this table has always relied on
-- the broad `alter default privileges ... grant all on tables to
-- authenticated` bootstrap rather than its own explicit grants, so the
-- table-level INSERT has to be revoked outright and re-granted as an
-- explicit column allowlist that leaves `kind` out, matching the
-- convention job_listings/job_applications already use. `room_id` is
-- included — app/api/rooms/route.ts's existing room-chat-channel creation
-- sends it (confirmed by reading that call site, not assumed); narrowing
-- the grant without it would have silently broken Kebu Rooms chat.
revoke insert on public.space_channels from authenticated;
grant insert (created_by, business_id, room_id, name) on public.space_channels to authenticated;

create table public.space_channel_participants (
  channel_id uuid not null references public.space_channels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);
create index space_channel_participants_user_idx on public.space_channel_participants (user_id);

alter table public.space_channel_participants enable row level security;
revoke all on public.space_channel_participants from anon, authenticated;
grant select on public.space_channel_participants to authenticated;

-- A policy on space_channel_participants cannot subquery
-- space_channel_participants itself to answer "is auth.uid() a fellow
-- participant" — Postgres detects that as infinite recursion (confirmed
-- by actually hitting it while verifying this migration, not assumed).
-- This SECURITY DEFINER helper breaks the recursion the same way
-- private.is_active_business_admin() already does for business_members:
-- it runs with the function owner's privileges, so the query inside it is
-- never itself subject to this table's RLS.
create or replace function private.is_space_direct_participant(p_channel_id uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.space_channel_participants
    where channel_id = p_channel_id and user_id = auth.uid()
  );
$$;
revoke all on function private.is_space_direct_participant(uuid) from public, anon;
grant execute on function private.is_space_direct_participant(uuid) to authenticated;

-- Visible to a fellow participant of the same channel, not only your own
-- row — the chat UI needs to know who else is in a direct channel to show
-- their name. Rows are only ever written by space_start_direct_channel
-- below (SECURITY DEFINER, bypassing these grants), never directly by
-- `authenticated` — there is deliberately no INSERT/UPDATE/DELETE grant
-- here, so membership can't be forged or self-added.
create policy "Participants read their channel's participants"
  on public.space_channel_participants for select to authenticated
  using (private.is_space_direct_participant(channel_id));

-- Extend the three existing space_channels policies and the two
-- space_messages policies with a direct-channel-participant branch,
-- additively (OR), alongside the existing created_by/business_member
-- branches — personal and business channel access is unchanged.
drop policy if exists "Members read channels" on public.space_channels;
create policy "Members read channels" on public.space_channels for select using (
  created_by = auth.uid()
  or (
    business_id is not null and exists (
      select 1 from public.business_members m where m.business_id = space_channels.business_id and m.user_id = auth.uid() and m.status = 'active'
    )
  )
  or (
    kind = 'direct' and private.is_space_direct_participant(space_channels.id)
  )
);

drop policy if exists "Members update channels" on public.space_channels;
create policy "Members update channels" on public.space_channels for update using (
  created_by = auth.uid()
  or (
    business_id is not null and exists (
      select 1 from public.business_members m where m.business_id = space_channels.business_id and m.user_id = auth.uid() and m.status = 'active'
    )
  )
  or (
    kind = 'direct' and private.is_space_direct_participant(space_channels.id)
  )
);

drop policy if exists "Members read messages" on public.space_messages;
create policy "Members read messages" on public.space_messages for select using (
  exists (
    select 1 from public.space_channels c
    where c.id = space_messages.channel_id
      and (
        c.created_by = auth.uid()
        or (
          c.business_id is not null and exists (
            select 1 from public.business_members m where m.business_id = c.business_id and m.user_id = auth.uid() and m.status = 'active'
          )
        )
        or (
          c.kind = 'direct' and private.is_space_direct_participant(c.id)
        )
      )
  )
);

drop policy if exists "Members send messages" on public.space_messages;
create policy "Members send messages" on public.space_messages for insert with check (
  author_id = auth.uid()
  and exists (
    select 1 from public.space_channels c
    where c.id = space_messages.channel_id
      and (
        c.created_by = auth.uid()
        or (
          c.business_id is not null and exists (
            select 1 from public.business_members m where m.business_id = c.business_id and m.user_id = auth.uid() and m.status = 'active'
          )
        )
        or (
          c.kind = 'direct' and private.is_space_direct_participant(c.id)
        )
      )
  )
);

-- Start (or find the existing) 1:1 conversation with another user. Real
-- RLS alone can't express "exactly these two people, created atomically,
-- deduplicated, and only between two users with an accepted connection" —
-- SECURITY DEFINER is the established pattern for that kind of
-- cross-table, must-be-atomic precondition elsewhere in this codebase
-- (e.g. liguey_propose_interview). Idempotent: calling it again for the
-- same pair returns the same channel id rather than creating a duplicate.
create or replace function public.space_start_direct_channel(p_other_user uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  existing uuid;
  new_channel uuid;
  u uuid;
begin
  if me is null then
    raise exception 'Sign in required.';
  end if;
  if p_other_user is null or p_other_user = me then
    raise exception 'Choose a real, different Kebu person to message.';
  end if;
  if not exists (
    select 1 from public.personal_connections
    where status = 'accepted'
      and (
        (requester_id = me and addressee_id = p_other_user)
        or (requester_id = p_other_user and addressee_id = me)
      )
  ) then
    raise exception 'You can only message accepted connections.';
  end if;

  -- Consistent lock ordering across the pair serializes two concurrent
  -- "start chatting" requests for the same two people (same convention as
  -- liguey_propose_interview's participant locking).
  for u in select x from unnest(array[me, p_other_user]) x order by x loop
    perform pg_advisory_xact_lock(hashtextextended('space-direct-channel:' || u::text, 0));
  end loop;

  select c.id into existing
  from public.space_channels c
  where c.kind = 'direct'
    and exists (select 1 from public.space_channel_participants p1 where p1.channel_id = c.id and p1.user_id = me)
    and exists (select 1 from public.space_channel_participants p2 where p2.channel_id = c.id and p2.user_id = p_other_user)
  limit 1;
  if existing is not null then
    return existing;
  end if;

  new_channel := gen_random_uuid();
  insert into public.space_channels (id, created_by, business_id, kind, name)
    values (new_channel, me, null, 'direct', 'Direct message');
  insert into public.space_channel_participants (channel_id, user_id) values (new_channel, me), (new_channel, p_other_user);
  return new_channel;
end;
$$;
revoke all on function public.space_start_direct_channel(uuid) from public, anon;
grant execute on function public.space_start_direct_channel(uuid) to authenticated;

notify pgrst, 'reload schema';
