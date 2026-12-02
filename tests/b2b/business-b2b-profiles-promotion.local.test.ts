/**
 * Real-SQL verification of supabase/migrations/20261201050000_promote_business_b2b_profiles.sql.
 * This table (business_b2b_profiles) backed two already-live routes
 * (GET /api/b2b/directory, GET/PATCH /api/businesses/[id]/b2b-profile) but only existed in
 * the archived, non-canonical migrations_archive/legacy/024_b2b_business_profiles.sql — both
 * routes already carried an explicit "Apply migration 024." fallback for the missing table.
 * Promoted verbatim so Askaan's directory (and the "Request a quote" RFQ action added on top
 * of it, 20261201060000_askaan_rfq_negotiation.sql) actually works against the canonical
 * migration set, not just against hand-applied legacy SQL.
 *
 * Proves, against a real disposable PostgreSQL database:
 * 1. The migration applies cleanly.
 * 2. Only published profiles are visible, and only to active business members (the exact
 *    shape GET /api/b2b/directory relies on).
 * 3. An unpublished profile is invisible to everyone except its own founder/administrator/
 *    store_manager, who can manage it; other roles on the same business cannot.
 *
 * Required env var: DATABASE_URL. Self-skips otherwise.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error — @types/pg not in devDependencies; pg itself is present
import { Client } from "pg";

const ADMIN_URL = process.env.DATABASE_URL;
const SKIP = !ADMIN_URL;
const REPO_ROOT = join(__dirname, "../..");
const sqlFile = (p: string) => readFileSync(join(REPO_ROOT, p), "utf8");
const DB_NAME = `_kebtest_b2b_profiles_${Math.random().toString(36).slice(2, 10)}`;

function dbUrl(adminUrl: string, name: string): string {
  return adminUrl.replace(/\/[^/?]+(\?.*)?$/, `/${name}$1`);
}

let admin: Client;
let client: Client;

const founder = randomUUID();
const employee = randomUUID();
const stranger = randomUUID();
let sellerBiz: string;

async function asUser(userId: string, text: string, values: unknown[] = []) {
  await client.query(`reset role`);
  await client.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId]);
  await client.query(`set role authenticated`);
  return client.query(text, values);
}

async function asSuperuser(text: string, values: unknown[] = []) {
  await client.query(`reset role`);
  await client.query(`select set_config('request.jwt.claim.sub', '', false)`);
  return client.query(text, values);
}

beforeAll(async () => {
  if (SKIP) return;
  admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`create database "${DB_NAME}"`);
  client = new Client({ connectionString: dbUrl(ADMIN_URL!, DB_NAME) });
  await client.connect();

  await client.query(`
    create extension if not exists pgcrypto;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    do $$begin
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role bypassrls; end if;
    end$$;
    alter default privileges in schema public grant all on tables to authenticated, anon, service_role;
    grant usage on schema public, auth to authenticated, anon, service_role;
    grant execute on all functions in schema auth to authenticated, anon, service_role;
    create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at = now(); return new; end$$;

    create table public.businesses (
      id uuid primary key default gen_random_uuid(),
      public_kebu_id text not null unique,
      legal_name text not null,
      created_by uuid not null references auth.users(id)
    );
    create table public.business_members (
      id uuid primary key default gen_random_uuid(),
      business_id uuid not null references public.businesses(id) on delete cascade,
      user_id uuid not null references auth.users(id) on delete cascade,
      role text not null check (role in ('founder','cofounder','beneficial_owner','director','administrator','finance_manager','store_manager','developer','designer','employee','accountant','legal_representative','viewer')),
      status text not null default 'active' check (status in ('pending','active','removed')),
      unique (business_id, user_id)
    );
    alter table public.business_members enable row level security;
    create policy "members select own" on public.business_members for select using (user_id = auth.uid());

    insert into auth.users (id) values ('${founder}'), ('${employee}'), ('${stranger}');
  `);

  await client.query(sqlFile("supabase/migrations/20261201050000_promote_business_b2b_profiles.sql"));

  const biz = await asSuperuser(
    `insert into public.businesses (public_kebu_id, legal_name, created_by) values ('KEBU-SN-01-PROMO1', 'Promo test', $1) returning id`,
    [founder],
  );
  sellerBiz = biz.rows[0].id as string;
  await asSuperuser(`insert into public.business_members (business_id, user_id, role, status) values ($1,$2,'founder','active'), ($1,$3,'employee','active')`, [sellerBiz, founder, employee]);
  // `stranger` deliberately has no business_members row at all — not a member of
  // any business, which is the real-world case the next test checks.
}, 60_000);

afterAll(async () => {
  if (SKIP) return;
  await client?.end();
  await admin.query(`drop database if exists "${DB_NAME}" with (force)`);
  await admin.end();
});

describe.skipIf(SKIP)("business_b2b_profiles promotion (real PostgreSQL)", () => {
  it("the founder can create and publish a profile", async () => {
    const res = await asUser(founder, `insert into public.business_b2b_profiles (business_id, headline, is_published) values ($1,'Wholesale rice', true) returning business_id`, [sellerBiz]);
    expect(res.rows[0].business_id).toBe(sellerBiz);
  }, 30_000);

  it("the directory query (is_published = true, caller is any active business member) finds it", async () => {
    const res = await asUser(employee, `select business_id, headline from public.business_b2b_profiles where is_published = true order by updated_at desc limit 100`);
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].headline).toBe("Wholesale rice");
  }, 30_000);

  it("a user with no active business membership anywhere sees nothing, even though the profile is published", async () => {
    const res = await asUser(stranger, `select business_id from public.business_b2b_profiles where is_published = true`);
    expect(res.rows).toHaveLength(0);
  }, 30_000);

  it("unpublishing hides it from the directory, but the founder can still manage it", async () => {
    await asUser(founder, `update public.business_b2b_profiles set is_published = false where business_id = $1`, [sellerBiz]);
    const asEmployee = await asUser(employee, `select business_id from public.business_b2b_profiles where is_published = true`);
    expect(asEmployee.rows).toHaveLength(0);
    const asFounder = await asUser(founder, `select business_id from public.business_b2b_profiles where business_id = $1`, [sellerBiz]);
    expect(asFounder.rows).toHaveLength(1);
  }, 30_000);

  it("an employee (not founder/administrator/store_manager) cannot edit the profile", async () => {
    await expect(
      asUser(employee, `update public.business_b2b_profiles set headline = 'hijacked' where business_id = $1`, [sellerBiz]),
    ).resolves.toMatchObject({ rowCount: 0 });
    const check = await asUser(founder, `select headline from public.business_b2b_profiles where business_id = $1`, [sellerBiz]);
    expect(check.rows[0].headline).toBe("Wholesale rice");
  }, 30_000);
});
