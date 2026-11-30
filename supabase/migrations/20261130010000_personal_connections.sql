-- Root-cause fix: `personal_connections` has been referenced by real,
-- shipped application code since the Sep 20 commit that added it
-- (app/api/people/connections/route.ts, app/api/people/find/route.ts,
-- app/api/library/shares/route.ts) but a migration creating the table was
-- never written — confirmed by grep across every migration file, and by
-- a live read-only check against the designated QA Supabase project
-- (skqnxyaeimvbyrmdfzvk), where the table genuinely does not exist. Every
-- one of those routes has been unconditionally broken against any real
-- database since the day it shipped. This migration is that missing table,
-- built strictly to the shape those three already-written call sites
-- expect (confirmed by reading their actual queries, not guessed).

create schema if not exists private;

create table public.personal_connections (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users(id) on delete cascade,
  addressee_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'blocked')),
  requested_at timestamptz not null default now(),
  responded_at timestamptz,
  updated_at timestamptz not null default now(),
  check (requester_id <> addressee_id)
);

-- One connection per unordered pair, regardless of who requested whom —
-- the app-level "does a connection already exist" check in
-- app/api/people/connections/route.ts races on exactly this, so the
-- database needs to be the real backstop, not just that check.
create unique index personal_connections_unique_pair
  on public.personal_connections (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create index personal_connections_requester_idx on public.personal_connections (requester_id, status);
create index personal_connections_addressee_idx on public.personal_connections (addressee_id, status);

drop trigger if exists personal_connections_set_updated_at on public.personal_connections;
create trigger personal_connections_set_updated_at
  before update on public.personal_connections
  for each row execute function public.set_updated_at();

-- status always starts 'pending' and requested_at/responded_at are never
-- client-supplied, regardless of what the insert payload contains (the
-- existing POST route happens to always send status: "pending" anyway,
-- but this is the real guarantee, not an incidental one) — same
-- "the DB trigger stamps it, not the client" convention as
-- job_applications.decided_at/decided_by.
create or replace function private.guard_personal_connection_insert()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.status := 'pending';
    new.requested_at := now();
    new.responded_at := null;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_personal_connection_insert() from public;
drop trigger if exists guard_personal_connection_insert on public.personal_connections;
create trigger guard_personal_connection_insert before insert on public.personal_connections
for each row execute function private.guard_personal_connection_insert();

-- Identity (who/whom) can never be reassigned after creation, and the only
-- status transitions allowed are: the addressee accepting/declining a
-- pending request, or either party blocking (from any state) — enforced
-- here, not just hoped for by the API route, which performs no such check
-- itself today.
create or replace function private.guard_personal_connection_transition()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if new.id is distinct from old.id
      or new.requester_id is distinct from old.requester_id
      or new.addressee_id is distinct from old.addressee_id
      or new.requested_at is distinct from old.requested_at
    then
      raise exception 'A connection''s identity cannot be changed.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status then
      if new.status = 'blocked' then
        if auth.uid() not in (old.requester_id, old.addressee_id) then
          raise exception 'Not allowed.' using errcode = '42501';
        end if;
      elsif old.status = 'pending' and new.status in ('accepted', 'declined') then
        if auth.uid() is distinct from old.addressee_id then
          raise exception 'Only the recipient can respond to this request.' using errcode = '42501';
        end if;
      else
        raise exception 'That connection change is not allowed.' using errcode = '42501';
      end if;
      new.responded_at := now();
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_personal_connection_transition() from public;
drop trigger if exists guard_personal_connection_transition on public.personal_connections;
create trigger guard_personal_connection_transition before update on public.personal_connections
for each row execute function private.guard_personal_connection_transition();

alter table public.personal_connections enable row level security;

create policy "Either side reads their own connections"
  on public.personal_connections for select to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

create policy "A user requests a connection as themselves"
  on public.personal_connections for insert to authenticated
  with check (requester_id = auth.uid());

create policy "Either side updates their own connection"
  on public.personal_connections for update to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid())
  with check (requester_id = auth.uid() or addressee_id = auth.uid());

-- Either side can remove the row outright — the requester cancelling a
-- still-pending request, or either party ending an existing connection
-- (the DELETE route has no status restriction, by design).
create policy "Either side removes their own connection"
  on public.personal_connections for delete to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

revoke all on public.personal_connections from anon;
revoke insert, update, delete on public.personal_connections from authenticated;
grant select on public.personal_connections to authenticated;
grant insert (requester_id, addressee_id, status) on public.personal_connections to authenticated;
grant update (status) on public.personal_connections to authenticated;
grant delete on public.personal_connections to authenticated;
grant select on public.personal_connections to service_role;

notify pgrst, 'reload schema';
