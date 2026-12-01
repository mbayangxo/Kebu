-- Kebu POS: staff device enrollment and register permissions.
--
-- Generalizes the Yanmay retail-integration device-auth pattern
-- (docs/decisions/yanmay-retail-integration-audit.md; see
-- lib/yanmay/retail-locations.ts + the retail_devices/retail_staff_assignments
-- migrations on branch yanmay/food-intelligence-retail, not yet merged into
-- this branch) to ANY Kebu business's existing Shop project — not just food
-- retail. Same discipline: a random 32-byte device token lives only in an
-- httpOnly/secure/sameSite cookie on the register's browser; only its SHA-256
-- hash is ever persisted (credential_hash). A register needs BOTH an enrolled
-- device (the browser) AND a signed-in staff member with register access
-- (founder/administrator always; store_manager/employee only with an explicit
-- grant) — two factors, same as Yanmay's retail_checkout_device.

create table public.pos_devices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 80),
  credential_hash text not null unique check (credential_hash ~ '^[0-9a-f]{64}$'),
  enrolled_by uuid not null references auth.users(id) on delete set null,
  enrolled_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_seen_at timestamptz
);
create index pos_devices_business_idx on public.pos_devices (business_id);
create index pos_devices_project_idx on public.pos_devices (project_id);

alter table public.pos_devices enable row level security;
revoke all on public.pos_devices from public, anon, authenticated;
grant select (id, business_id, project_id, label, enrolled_at, revoked_at, last_seen_at),
  insert, update (revoked_at, last_seen_at)
  on public.pos_devices to authenticated;

create policy pos_devices_admin_read on public.pos_devices for select to authenticated using (
  exists (
    select 1 from public.business_members m where m.business_id = pos_devices.business_id
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator')
  )
);
create policy pos_devices_admin_enroll on public.pos_devices for insert to authenticated with check (
  revoked_at is null and exists (
    select 1 from public.business_members m where m.business_id = pos_devices.business_id
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator')
  ) and exists (
    select 1 from public.projects p where p.id = pos_devices.project_id and p.business_id = pos_devices.business_id
  )
);
create policy pos_devices_admin_revoke on public.pos_devices for update to authenticated using (
  revoked_at is null and exists (
    select 1 from public.business_members m where m.business_id = pos_devices.business_id
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator')
  )
) with check (
  exists (
    select 1 from public.business_members m where m.business_id = pos_devices.business_id
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator')
  )
);

-- Store-level register permission for staff who are not founder/administrator
-- (those two roles always have register access on every project of their
-- business — see pos_authorize_register below).
create table public.pos_staff_assignments (
  business_id uuid not null references public.businesses(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  capability text not null default 'register' check (capability in ('register')),
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (project_id, user_id, capability)
);
create index pos_staff_assignments_membership_idx on public.pos_staff_assignments (business_id, user_id);

alter table public.pos_staff_assignments enable row level security;
revoke all on public.pos_staff_assignments from public, anon, authenticated;
grant select, insert, delete on public.pos_staff_assignments to authenticated;

create policy pos_staff_assignments_admin on public.pos_staff_assignments for all to authenticated
using (
  exists (
    select 1 from public.business_members m where m.business_id = pos_staff_assignments.business_id
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator')
  )
) with check (
  exists (
    select 1 from public.business_members m where m.business_id = pos_staff_assignments.business_id
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator')
  ) and exists (
    select 1 from public.projects p where p.id = pos_staff_assignments.project_id and p.business_id = pos_staff_assignments.business_id
  )
);
create policy pos_staff_assignments_read_own on public.pos_staff_assignments for select to authenticated using (
  user_id = (select auth.uid())
);

-- Active business members eligible to be granted register access (admin UI roster).
create function public.pos_staff_roster(p_business uuid)
returns table(user_id uuid, email text, role text)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, m.role
  from public.business_members m join auth.users u on u.id = m.user_id
  where m.business_id = p_business and m.status = 'active' and exists (
    select 1 from public.business_members a where a.business_id = p_business
      and a.user_id = (select auth.uid()) and a.status = 'active' and a.role in ('founder', 'administrator')
  )
  order by u.email, m.user_id
$$;
revoke all on function public.pos_staff_roster(uuid) from public, anon;
grant execute on function public.pos_staff_roster(uuid) to authenticated;

-- Does this browser (fingerprint) already hold an active, non-revoked
-- enrollment for this business? Used by the enrollment page to block a
-- double-enroll and to show "this browser is enrolled" state. Admin-only,
-- like Yanmay's retail_device_is_active.
create function public.pos_device_is_active(p_business uuid, p_fingerprint text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.pos_devices d
    where d.business_id = p_business and d.credential_hash = p_fingerprint and d.revoked_at is null
      and exists (
        select 1 from public.business_members m where m.business_id = p_business
          and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator')
      )
  )
$$;
revoke all on function public.pos_device_is_active(uuid, text) from public, anon;
grant execute on function public.pos_device_is_active(uuid, text) to authenticated;

-- The real authorization check a register performs on every request: the
-- device must be enrolled and active, AND the signed-in caller (auth.uid())
-- must be allowed to run that register — founder/administrator always, or an
-- explicit pos_staff_assignments grant for that device's project. Returns the
-- device row (never a boolean) so callers get project_id in one trip; raises
-- on any failure so callers cannot mistake "denied" for "no active cart".
create function public.pos_authorize_register(p_business uuid, p_fingerprint text)
returns public.pos_devices
language plpgsql stable security definer set search_path = '' as $$
declare v_device public.pos_devices;
begin
  select d.* into v_device from public.pos_devices d
    join public.projects p on p.id = d.project_id and p.business_id = d.business_id
  where d.business_id = p_business and d.credential_hash = p_fingerprint and d.revoked_at is null;
  if not found then
    raise exception 'Register device is not enrolled or has been revoked' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.business_members m where m.business_id = p_business
      and m.user_id = (select auth.uid()) and m.status = 'active'
      and (m.role in ('founder', 'administrator') or exists (
        select 1 from public.pos_staff_assignments a
          where a.project_id = v_device.project_id and a.user_id = m.user_id and a.capability = 'register'
      ))
  ) then
    raise exception 'This staff member cannot use this register' using errcode = '42501';
  end if;
  return v_device;
end $$;
revoke all on function public.pos_authorize_register(uuid, text) from public, anon, authenticated;
grant execute on function public.pos_authorize_register(uuid, text) to authenticated;

notify pgrst, 'reload schema';
