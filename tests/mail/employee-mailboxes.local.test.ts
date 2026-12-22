/**
 * Real-SQL verification of 20261201002000_kebu_mail_employee_mailboxes.sql
 * — per-employee mailboxes under a business's verified domain (e.g.
 * amina@companyname.com), distinct from a department-style shared mailbox
 * (support@, many members) and from the business-wide 'business' type
 * (hello@, visible to every active member). Applies the real migration
 * chain verbatim (not reimplemented) against a genuine Postgres engine
 * (PGlite) and exercises it exactly as the app's RLS-scoped client would.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
type Db = { exec: (sql: string) => Promise<unknown>; query: <T = Record<string, unknown>>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }>; close: () => Promise<void> };

const founder = "11111111-1111-4111-8111-111111111111";
const employeeA = "22222222-2222-4222-8222-222222222222";
const employeeB = "33333333-3333-4333-8333-333333333333";
const outsider = "44444444-4444-4444-8444-444444444444";

const MAIL_MIGRATIONS = [
  "20260920084000_kebu_mail_m1.sql",
  "20260920091000_kebu_mail_m2.sql",
  "20260920121000_kebu_business_mail_m3.sql",
  "20261020010000_kebu_business_mailbox_insert_repair.sql",
  "20261027030000_kebu_mail_shared_access.sql",
  "20261201002000_kebu_mail_employee_mailboxes.sql",
];

async function openDb(): Promise<Db> {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const { pgcrypto } = await import(pathToFileURL(resolve(root!, "dist/contrib/pgcrypto.js")).href);
  const db: Db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create extension if not exists pgcrypto;
    create schema auth;
    create table auth.users(id uuid primary key, email text, created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    do $$begin
      if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
      if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
      if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
    end$$;
    alter default privileges in schema public grant all on tables to authenticated,anon,service_role;
    grant usage on schema public, auth to authenticated, anon, service_role;
    grant execute on all functions in schema auth to authenticated, anon, service_role;
    create table public.businesses(id uuid primary key default gen_random_uuid(), created_by uuid not null references auth.users(id));
    create table public.business_members(
      id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
      user_id uuid not null references auth.users(id) on delete cascade,
      role text not null check (role in ('founder','cofounder','beneficial_owner','director','administrator','finance_manager','store_manager','developer','designer','employee','accountant','legal_representative','viewer')),
      status text not null default 'active' check (status in ('pending','active','removed')),
      unique(business_id,user_id)
    );
    alter table public.business_members enable row level security;
    create policy "members select own" on public.business_members for select using (user_id = auth.uid());
    create table public.site_domains(id uuid primary key default gen_random_uuid());
    insert into auth.users(id) values ('${founder}'),('${employeeA}'),('${employeeB}'),('${outsider}');
  `);
  for (const migration of MAIL_MIGRATIONS) {
    await db.exec(readFileSync(resolve("supabase/migrations", migration), "utf8"));
  }
  return db;
}

async function asUser(db: Db, userId: string, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${userId}'; set role authenticated;`);
  return db.query(sql, params);
}

async function asService(db: Db, sql: string, params: unknown[] = []) {
  await db.exec("reset role; set role service_role;");
  return db.query(sql, params);
}

async function seedBusiness(db: Db): Promise<string> {
  const business = await asService(db, "insert into public.businesses(created_by) values ($1) returning id", [founder]);
  const businessId = business.rows[0].id as string;
  await asService(
    db,
    `insert into public.business_members(business_id,user_id,role,status) values
       ($1,$2,'founder','active'), ($1,$3,'employee','active'), ($1,$4,'employee','active')`,
    [businessId, founder, employeeA, employeeB],
  );
  return businessId;
}

describe.skipIf(!root)("Kebu Mail employee mailboxes (real RLS)", () => {
  it("a business mail admin (founder) can create an employee mailbox for an active teammate", async () => {
    const db = await openDb();
    const businessId = await seedBusiness(db);
    const created = await asUser(
      db, founder,
      "insert into public.mailboxes(business_id, mailbox_type, address, display_name, owner_user_id) values ($1,'employee','amina@biz.test','Amina',$2) returning id, owner_user_id",
      [businessId, employeeA],
    );
    expect(created.rows).toHaveLength(1);
    expect(created.rows[0].owner_user_id).toBe(employeeA);
    await db.close();
  }, 30_000);

  it("a plain employee (not an admin-tier role) cannot create an employee mailbox for anyone", async () => {
    const db = await openDb();
    const businessId = await seedBusiness(db);
    await expect(
      asUser(
        db, employeeA,
        "insert into public.mailboxes(business_id, mailbox_type, address, display_name, owner_user_id) values ($1,'employee','amina@biz.test','Amina',$2)",
        [businessId, employeeA],
      ),
    ).rejects.toThrow(/row-level security policy/i);
    await db.close();
  }, 30_000);

  it("an admin cannot assign an employee mailbox to someone who isn't an active member of the business", async () => {
    const db = await openDb();
    const businessId = await seedBusiness(db);
    await expect(
      asUser(
        db, founder,
        "insert into public.mailboxes(business_id, mailbox_type, address, display_name, owner_user_id) values ($1,'employee','ghost@biz.test','Ghost',$2)",
        [businessId, outsider],
      ),
    ).rejects.toThrow(/row-level security policy/i);
    await db.close();
  }, 30_000);

  it("an outsider with no business relationship at all cannot create an employee mailbox for themselves", async () => {
    const db = await openDb();
    const businessId = await seedBusiness(db);
    await expect(
      asUser(
        db, outsider,
        "insert into public.mailboxes(business_id, mailbox_type, address, display_name, owner_user_id) values ($1,'employee','ghost@biz.test','Ghost',$2)",
        [businessId, outsider],
      ),
    ).rejects.toThrow(/row-level security policy/i);
    await db.close();
  }, 30_000);

  it("the owning employee can read and send from their own employee mailbox", async () => {
    const db = await openDb();
    const businessId = await seedBusiness(db);
    const mailbox = await asService(
      db,
      "insert into public.mailboxes(business_id, mailbox_type, address, display_name, owner_user_id) values ($1,'employee','amina@biz.test','Amina',$2) returning id",
      [businessId, employeeA],
    );
    const mailboxId = mailbox.rows[0].id as string;
    await asService(db, "insert into public.mail_threads(mailbox_id, subject) values ($1,'t')", [mailboxId]);

    const read = await asUser(db, employeeA, "select id from public.mail_threads where mailbox_id=$1", [mailboxId]);
    expect(read.rows).toHaveLength(1);

    const sent = await asUser(
      db, employeeA,
      `insert into public.mail_messages(mailbox_id, thread_id, direction, folder, from_address, to_addresses, subject)
       values ($1, (select id from public.mail_threads where mailbox_id=$1 limit 1), 'outbound', 'sent', 'amina@biz.test', array['customer@example.com'], 'Hi')
       returning id`,
      [mailboxId],
    );
    expect(sent.rows).toHaveLength(1);
    await db.close();
  }, 30_000);

  it("a different employee cannot read or send from a teammate's employee mailbox (correctly scoped to only that employee)", async () => {
    const db = await openDb();
    const businessId = await seedBusiness(db);
    const mailbox = await asService(
      db,
      "insert into public.mailboxes(business_id, mailbox_type, address, display_name, owner_user_id) values ($1,'employee','amina@biz.test','Amina',$2) returning id",
      [businessId, employeeA],
    );
    const mailboxId = mailbox.rows[0].id as string;
    await asService(db, "insert into public.mail_threads(mailbox_id, subject) values ($1,'t')", [mailboxId]);

    const mailboxRow = await asUser(db, employeeB, "select id from public.mailboxes where id=$1", [mailboxId]);
    expect(mailboxRow.rows).toHaveLength(0);
    const threads = await asUser(db, employeeB, "select id from public.mail_threads where mailbox_id=$1", [mailboxId]);
    expect(threads.rows).toHaveLength(0);
    await expect(
      asUser(
        db, employeeB,
        "insert into public.mail_threads(mailbox_id, subject) values ($1,'intrusion')",
        [mailboxId],
      ),
    ).rejects.toThrow(/row-level security policy/i);
    await db.close();
  }, 30_000);

  it("a business mail admin (founder) can read and manage an employee's mailbox for oversight", async () => {
    const db = await openDb();
    const businessId = await seedBusiness(db);
    const mailbox = await asService(
      db,
      "insert into public.mailboxes(business_id, mailbox_type, address, display_name, owner_user_id) values ($1,'employee','amina@biz.test','Amina',$2) returning id",
      [businessId, employeeA],
    );
    const mailboxId = mailbox.rows[0].id as string;
    await asService(db, "insert into public.mail_threads(mailbox_id, subject) values ($1,'t')", [mailboxId]);

    const read = await asUser(db, founder, "select id from public.mail_threads where mailbox_id=$1", [mailboxId]);
    expect(read.rows).toHaveLength(1);
    const mailboxRow = await asUser(db, founder, "select id from public.mailboxes where id=$1", [mailboxId]);
    expect(mailboxRow.rows).toHaveLength(1);
    await db.close();
  }, 30_000);

  it("removing the employee from the business revokes their own employee mailbox access immediately", async () => {
    const db = await openDb();
    const businessId = await seedBusiness(db);
    const mailbox = await asService(
      db,
      "insert into public.mailboxes(business_id, mailbox_type, address, display_name, owner_user_id) values ($1,'employee','amina@biz.test','Amina',$2) returning id",
      [businessId, employeeA],
    );
    const mailboxId = mailbox.rows[0].id as string;

    const before = await asUser(db, employeeA, "select id from public.mailboxes where id=$1", [mailboxId]);
    expect(before.rows).toHaveLength(1);

    await asService(db, "update public.business_members set status='removed' where business_id=$1 and user_id=$2", [businessId, employeeA]);

    const after = await asUser(db, employeeA, "select id from public.mailboxes where id=$1", [mailboxId]);
    expect(after.rows).toHaveLength(0);
    await db.close();
  }, 30_000);

  it("an employee mailbox owner is not automatically granted access to a shared mailbox, and a shared-mailbox member is not automatically granted access to an unrelated employee's mailbox (no cross-type leak)", async () => {
    const db = await openDb();
    const businessId = await seedBusiness(db);
    const employeeMailbox = await asService(
      db,
      "insert into public.mailboxes(business_id, mailbox_type, address, display_name, owner_user_id) values ($1,'employee','amina@biz.test','Amina',$2) returning id",
      [businessId, employeeA],
    );
    const sharedMailbox = await asService(
      db,
      "insert into public.mailboxes(business_id, mailbox_type, address, display_name, owner_user_id) values ($1,'shared','support@biz.test','Support',null) returning id",
      [businessId],
    );
    await asUser(db, founder, "insert into public.mail_shared_access(mailbox_id,user_id,role,added_by) values ($1,$2,'member',$3)", [sharedMailbox.rows[0].id, employeeB, founder]);

    // employeeA owns an employee mailbox but was never granted shared access.
    const employeeSeesShared = await asUser(db, employeeA, "select id from public.mailboxes where id=$1", [sharedMailbox.rows[0].id]);
    expect(employeeSeesShared.rows).toHaveLength(0);

    // employeeB has shared-mailbox access but is not the owner of the employee mailbox.
    const sharedMemberSeesEmployee = await asUser(db, employeeB, "select id from public.mailboxes where id=$1", [employeeMailbox.rows[0].id]);
    expect(sharedMemberSeesEmployee.rows).toHaveLength(0);
    await db.close();
  }, 30_000);

  it("at most one active employee mailbox per person per business (unique constraint)", async () => {
    const db = await openDb();
    const businessId = await seedBusiness(db);
    await asUser(
      db, founder,
      "insert into public.mailboxes(business_id, mailbox_type, address, display_name, owner_user_id) values ($1,'employee','amina@biz.test','Amina',$2)",
      [businessId, employeeA],
    );
    await expect(
      asUser(
        db, founder,
        "insert into public.mailboxes(business_id, mailbox_type, address, display_name, owner_user_id) values ($1,'employee','amina2@biz.test','Amina Two',$2)",
        [businessId, employeeA],
      ),
    ).rejects.toThrow(/duplicate key|unique constraint/i);
    await db.close();
  }, 30_000);

  it("existing 'shared' (department) mailbox visibility for all granted members is unaffected by this migration", async () => {
    const db = await openDb();
    const businessId = await seedBusiness(db);
    const sharedMailbox = await asService(
      db,
      "insert into public.mailboxes(business_id, mailbox_type, address, display_name, owner_user_id) values ($1,'shared','support@biz.test','Support',null) returning id",
      [businessId],
    );
    const mailboxId = sharedMailbox.rows[0].id as string;
    await asUser(db, founder, "insert into public.mail_shared_access(mailbox_id,user_id,role,added_by) values ($1,$2,'member',$3)", [mailboxId, employeeA, founder]);
    await asUser(db, founder, "insert into public.mail_shared_access(mailbox_id,user_id,role,added_by) values ($1,$2,'member',$3)", [mailboxId, employeeB, founder]);

    const seenByA = await asUser(db, employeeA, "select id from public.mailboxes where id=$1", [mailboxId]);
    const seenByB = await asUser(db, employeeB, "select id from public.mailboxes where id=$1", [mailboxId]);
    expect(seenByA.rows).toHaveLength(1);
    expect(seenByB.rows).toHaveLength(1);
    await db.close();
  }, 30_000);
});
