-- Kebu Mail — per-employee mailboxes under a business's domain
-- (e.g. amina@companyname.<verified-domain>), distinct from the existing
-- department-style SHARED mailboxes (support@, shipping@) and from the
-- all-active-member-visible 'business' type (hello@, orders@).
--
-- Confirmed before writing this: docs/product/KEBU-MAIL.md's own data-model
-- sketch only ever anticipated mailboxes.mailbox_type in
-- ('personal','business','shared') — there is no existing mailbox type
-- scoped to exactly one named employee. mailboxes.owner_user_id already
-- exists and already means "the one person this mailbox belongs to" for
-- 'personal' mailboxes; this migration reuses that same column/meaning for
-- the new 'employee' type rather than inventing a parallel concept, and
-- reuses the already-real business_members table (confirmed the only
-- employee/team-membership table in the codebase — grep for a separate
-- "employees" table found none) as the source of truth for who is an
-- employee of which business.
--
-- Mirrors the two established patterns in this same file set:
--  - 20261020010000_kebu_business_mailbox_insert_repair.sql for the INSERT
--    policy shape (an additional permissive policy, business-admin gated
--    via can_manage_business_mail(), personal mailbox creation untouched).
--  - 20261027030000_kebu_mail_shared_access.sql for extending
--    can_access_mailbox()/can_send_mailbox() with a new branch while
--    leaving 'personal'/'business'/'shared' branches byte-for-byte
--    unchanged, and for keeping mailboxes' own SELECT/UPDATE policies as
--    direct inline expressions (never can_access_mailbox(id) itself — that
--    self-referential call broke INSERT ... RETURNING for every mailbox
--    type, as that migration's own comment explains; this migration does
--    not repeat that mistake).
--
-- Access model (confirmed against KEBU-MAIL.md's "one person, multiple
-- addresses" framing and the existing 'business'-type precedent of
-- requiring *active* business_members, not just mailbox ownership): an
-- employee mailbox is visible/sendable by (a) its owner, but only while
-- they are still an ACTIVE member of the owning business -- an employee
-- removed from the business (business_members.status <> 'active') loses
-- read/send access on their own former address the next request, the same
-- way every other business-scoped mailbox type already behaves -- or (b)
-- a business mail admin (can_manage_business_mail), for oversight and
-- offboarding/reassignment, matching the task's explicit permission model
-- ("scoped to only that employee, and admins").

alter table public.mailboxes drop constraint if exists mailboxes_mailbox_type_check;
alter table public.mailboxes add constraint mailboxes_mailbox_type_check
  check (mailbox_type in ('personal', 'business', 'shared', 'employee'));

alter table public.mailboxes drop constraint if exists mailboxes_check;
alter table public.mailboxes add constraint mailboxes_check
  check (
    (mailbox_type = 'personal' and owner_user_id is not null and business_id is null)
    or (mailbox_type in ('business', 'shared') and business_id is not null)
    or (mailbox_type = 'employee' and owner_user_id is not null and business_id is not null)
  );

-- At most one active employee mailbox per (business, person) -- an admin
-- reassigning/renaming an employee's address deactivates the old row first
-- (same is_active-scoped-uniqueness shape as mailboxes_one_personal_per_user
-- from m1), it does not pile up duplicates silently.
create unique index if not exists mailboxes_one_active_employee_per_business_user
  on public.mailboxes(business_id, owner_user_id)
  where mailbox_type = 'employee' and is_active = true;

-- True exactly when p_user_id is a currently-active member of p_business_id
-- -- the same freshness check already applied inline for 'business'
-- mailboxes everywhere else in this file set, pulled into one helper so the
-- employee branches below (JS mirror included) stay in lockstep with it.
create or replace function public.is_active_business_member(p_business_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.business_members bm
    where bm.business_id = p_business_id
      and bm.user_id = p_user_id
      and bm.status = 'active'
  );
$$;

revoke all on function public.is_active_business_member(uuid, uuid) from public, anon;
grant execute on function public.is_active_business_member(uuid, uuid) to authenticated, service_role;

-- INSERT: a business mail admin assigns the address, naming the employee it
-- belongs to. Mirrors the business/shared INSERT policy from
-- 20261020010000, with the added requirement (enforced here, not only in
-- the application layer) that owner_user_id actually be an active member of
-- the same business -- an admin cannot create an "employee" mailbox pointed
-- at an outsider or a removed member.
drop policy if exists "Business mail admins create employee mailboxes" on public.mailboxes;
create policy "Business mail admins create employee mailboxes"
  on public.mailboxes for insert
  with check (
    mailbox_type = 'employee'
    and business_id is not null
    and owner_user_id is not null
    and public.can_manage_business_mail(business_id)
    and public.is_active_business_member(business_id, owner_user_id)
  );

-- can_access_mailbox()/can_send_mailbox(): add the 'employee' branch only.
-- 'personal'/'business'/'shared' branches below are byte-for-byte what
-- 20261027030000_kebu_mail_shared_access.sql already defined.
create or replace function public.can_access_mailbox(p_mailbox_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.mailboxes mb
    where mb.id = p_mailbox_id
      and mb.is_active = true
      and (
        (mb.mailbox_type = 'personal' and mb.owner_user_id = auth.uid())
        or (
          mb.mailbox_type = 'business' and mb.business_id is not null and exists (
            select 1 from public.business_members bm
            where bm.business_id = mb.business_id and bm.user_id = auth.uid() and bm.status = 'active'
          )
        )
        or (
          mb.mailbox_type = 'shared' and mb.business_id is not null and (
            public.can_manage_business_mail(mb.business_id)
            or exists (
              select 1 from public.mail_shared_access msa
              where msa.mailbox_id = mb.id and msa.user_id = auth.uid()
            )
          )
        )
        or (
          mb.mailbox_type = 'employee' and mb.business_id is not null and (
            public.can_manage_business_mail(mb.business_id)
            or (
              mb.owner_user_id = auth.uid()
              and public.is_active_business_member(mb.business_id, auth.uid())
            )
          )
        )
      )
  );
$$;

create or replace function public.can_send_mailbox(p_mailbox_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.mailboxes mb
    where mb.id = p_mailbox_id
      and mb.is_active = true
      and (
        (mb.mailbox_type = 'personal' and mb.owner_user_id = auth.uid() and mb.business_id is null)
        or (
          mb.mailbox_type = 'business' and mb.business_id is not null
          and public.can_manage_business_mail(mb.business_id)
        )
        or (
          mb.mailbox_type = 'shared' and mb.business_id is not null and (
            public.can_manage_business_mail(mb.business_id)
            or exists (
              select 1 from public.mail_shared_access msa
              where msa.mailbox_id = mb.id and msa.user_id = auth.uid()
            )
          )
        )
        or (
          mb.mailbox_type = 'employee' and mb.business_id is not null and (
            public.can_manage_business_mail(mb.business_id)
            or (
              mb.owner_user_id = auth.uid()
              and public.is_active_business_member(mb.business_id, auth.uid())
            )
          )
        )
      )
  );
$$;

-- mailboxes' own SELECT policy stays a direct inline expression over the
-- candidate row's own columns (see the long comment in
-- 20261027030000_kebu_mail_shared_access.sql for exactly why
-- can_access_mailbox(id) cannot be used here) -- only the 'employee' branch
-- is new; 'personal'/'business'/'shared' are unchanged from that migration.
drop policy if exists "Users read own personal mailboxes" on public.mailboxes;
create policy "Users read own personal mailboxes"
  on public.mailboxes for select
  using (
    (mailbox_type = 'personal' and owner_user_id = auth.uid())
    or (
      mailbox_type = 'business' and business_id is not null and exists (
        select 1 from public.business_members bm
        where bm.business_id = mailboxes.business_id and bm.user_id = auth.uid() and bm.status = 'active'
      )
    )
    or (
      mailbox_type = 'shared' and business_id is not null and (
        public.can_manage_business_mail(mailboxes.business_id)
        or exists (
          select 1 from public.mail_shared_access msa
          where msa.mailbox_id = mailboxes.id and msa.user_id = auth.uid()
        )
      )
    )
    or (
      mailbox_type = 'employee' and business_id is not null and (
        public.can_manage_business_mail(mailboxes.business_id)
        or (
          owner_user_id = auth.uid()
          and public.is_active_business_member(mailboxes.business_id, auth.uid())
        )
      )
    )
  );

-- UPDATE: a business mail admin can manage any mailbox under the business
-- (unchanged), and now the employee themself can also update their own
-- mailbox's own display fields (e.g. display name) while still active --
-- symmetric with how a personal-mailbox owner can already update theirs.
drop policy if exists "Users update accessible mailboxes" on public.mailboxes;
create policy "Users update accessible mailboxes"
  on public.mailboxes for update
  using (
    (mailbox_type = 'personal' and owner_user_id = auth.uid() and business_id is null)
    or (
      mailbox_type = 'employee' and owner_user_id = auth.uid()
      and public.is_active_business_member(business_id, auth.uid())
    )
    or (business_id is not null and public.can_manage_business_mail(business_id))
  )
  with check (
    (mailbox_type = 'personal' and owner_user_id = auth.uid() and business_id is null)
    or (
      mailbox_type = 'employee' and owner_user_id = auth.uid()
      and public.is_active_business_member(business_id, auth.uid())
    )
    or (business_id is not null and public.can_manage_business_mail(business_id))
  );
