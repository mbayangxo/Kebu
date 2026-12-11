/**
 * Real-SQL verification of business_capabilities RLS and its admin-grant
 * RPC (20261204000100_business_capabilities.sql), applied verbatim against
 * PGlite — not a reimplementation. Same convention as
 * tests/shop/joko-fulfillment-rls.local-pg.test.ts.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
type Db = {
  exec: (sql: string) => Promise<unknown>;
  query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<{ rows: T[] }>;
  close: () => Promise<void>;
};

const founder = "11111111-1111-4111-8111-111111111111";
const stranger = "22222222-2222-4222-8222-222222222222";

const SCHEMA_FIXTURE = `
  create extension if not exists pgcrypto;
  create schema auth;
  create table auth.users(id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  do $$begin
    if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
    if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
    if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
  end$$;
  alter default privileges in schema public grant all on tables to authenticated, anon, service_role;
  alter default privileges in schema public grant execute on functions to authenticated, anon, service_role;
  grant usage on schema public, auth to authenticated, anon, service_role;
  grant execute on all functions in schema auth to authenticated, anon, service_role;

  create table public.businesses (id uuid primary key default gen_random_uuid(), category text not null default 'food');
  create table public.business_members (
    business_id uuid not null references public.businesses(id),
    user_id uuid not null references auth.users(id),
    role text not null default 'founder',
    status text not null default 'active',
    primary key (business_id, user_id)
  );
`;

async function openDb(): Promise<Db> {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const { pgcrypto } = await import(pathToFileURL(resolve(root!, "dist/contrib/pgcrypto.js")).href);
  const db: Db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SCHEMA_FIXTURE);
  await db.exec(`insert into auth.users(id) values ('${founder}'), ('${stranger}');`);
  await db.exec(readFileSync(resolve("supabase/migrations/20261204000100_business_capabilities.sql"), "utf8"));
  return db;
}

async function asUser<T = Record<string, unknown>>(db: Db, userId: string, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${userId}'; set role authenticated;`);
  return db.query<T>(sql, params);
}

async function asService<T = Record<string, unknown>>(db: Db, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set role service_role;`);
  return db.query<T>(sql, params);
}

async function makeBusiness(db: Db, category = "food") {
  const [{ id }] = (await asService<{ id: string }>(db, "insert into public.businesses(category) values ($1) returning id", [category])).rows;
  await asService(db, "insert into public.business_members(business_id,user_id,role) values ($1,$2,'founder')", [id, founder]);
  return id;
}

describe.skipIf(!root)("business_capabilities RLS + grant_business_capability (local fixture)", () => {
  it("business_capability_eligible is true for a food/manufacturing/agriculture/health business, false otherwise", async () => {
    const db = await openDb();
    const food = await makeBusiness(db, "food");
    const retail = await makeBusiness(db, "retail");
    const eligible = await asService<{ ok: boolean }>(db, "select public.business_capability_eligible($1,'inventory_lots') as ok", [food]);
    const ineligible = await asService<{ ok: boolean }>(db, "select public.business_capability_eligible($1,'inventory_lots') as ok", [retail]);
    expect(eligible.rows[0]?.ok).toBe(true);
    expect(ineligible.rows[0]?.ok).toBe(false);
    await db.close();
  }, 30_000);

  it("grant_business_capability refuses to activate an ineligible business, even for service_role", async () => {
    const db = await openDb();
    const retail = await makeBusiness(db, "retail");
    await expect(
      asService(db, "select * from public.grant_business_capability($1,'inventory_lots','active','looks eligible but is not')", [retail]),
    ).rejects.toThrow(/not eligible/i);
    await db.close();
  }, 30_000);

  it("grant_business_capability activates an eligible business, and business_has_capability then reports it active", async () => {
    const db = await openDb();
    const food = await makeBusiness(db, "food");
    const before = await asService<{ ok: boolean }>(db, "select public.business_has_capability($1,'inventory_lots') as ok", [food]);
    expect(before.rows[0]?.ok).toBe(false);

    const granted = await asService<{ status: string; business_id: string }>(
      db,
      "select * from public.grant_business_capability($1,'inventory_lots','active','reviewed the category and the business plan')",
      [food],
    );
    expect(granted.rows[0]?.status).toBe("active");

    const after = await asService<{ ok: boolean }>(db, "select public.business_has_capability($1,'inventory_lots') as ok", [food]);
    expect(after.rows[0]?.ok).toBe(true);
    await db.close();
  }, 30_000);

  it("a member can read their own business's capability rows, including a 'denied' decision", async () => {
    const db = await openDb();
    const food = await makeBusiness(db, "food");
    await asService(db, "select * from public.grant_business_capability($1,'manufacturing','denied','not reviewed yet')", [food]);
    const read = await asUser<{ status: string }>(db, founder, "select status from public.business_capabilities where business_id=$1 and capability_key='manufacturing'", [food]);
    expect(read.rows).toHaveLength(1);
    expect(read.rows[0]?.status).toBe("denied");
    await db.close();
  }, 30_000);

  it("hides one business's capability rows from a member of a different business", async () => {
    const db = await openDb();
    const food = await makeBusiness(db, "food");
    await asService(db, "select * from public.grant_business_capability($1,'inventory_lots','active')", [food]);
    const other = await makeBusiness(db, "food");
    await asService(db, "insert into public.business_members(business_id,user_id,role) values ($1,$2,'founder')", [other, stranger]);
    const read = await asUser<{ id: string }>(db, stranger, "select business_id as id from public.business_capabilities where business_id=$1", [food]);
    expect(read.rows).toHaveLength(0);
    await db.close();
  }, 30_000);

  it("a founder can never grant or edit their own business's capability row — only service_role can", async () => {
    const db = await openDb();
    const food = await makeBusiness(db, "food");
    await expect(
      asUser(
        db,
        founder,
        "insert into public.business_capabilities(business_id,capability_key,status) values ($1,'inventory_lots','active') returning business_id",
        [food],
      ),
    ).rejects.toThrow(/permission denied|row-level security/i);

    await asService(db, "select * from public.grant_business_capability($1,'inventory_lots','active')", [food]);
    await expect(
      asUser(db, founder, "update public.business_capabilities set status='denied' where business_id=$1 and capability_key='inventory_lots' returning business_id", [food]),
    ).rejects.toThrow(/permission denied|row-level security/i);
    const stillActive = await asService<{ status: string }>(db, "select status from public.business_capabilities where business_id=$1 and capability_key='inventory_lots'", [food]);
    expect(stillActive.rows[0]?.status).toBe("active");
    await db.close();
  }, 30_000);

  it("grant_business_capability can suspend an already-active capability without re-checking eligibility", async () => {
    const db = await openDb();
    const food = await makeBusiness(db, "food");
    await asService(db, "select * from public.grant_business_capability($1,'inventory_lots','active')", [food]);
    // Category changes after the grant (e.g. re-registered) — suspend must
    // still work even though business_capability_eligible would now be false.
    await asService(db, "update public.businesses set category='retail' where id=$1", [food]);
    const suspended = await asService<{ status: string }>(
      db,
      "select status from public.grant_business_capability($1,'inventory_lots','suspended','category changed')",
      [food],
    );
    expect(suspended.rows[0]?.status).toBe("suspended");
    const after = await asService<{ ok: boolean }>(db, "select public.business_has_capability($1,'inventory_lots') as ok", [food]);
    expect(after.rows[0]?.ok).toBe(false);
    await db.close();
  }, 30_000);
});
