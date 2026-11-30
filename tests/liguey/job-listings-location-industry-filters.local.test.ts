/**
 * Real-SQL verification of
 * supabase/migrations/20261130030000_job_listings_location_industry_filters.sql
 * — real country_code/city columns on job_listings (location/industry
 * filtering for K066's public discovery). Loopback PGlite fixture only.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
type Db = { exec: (sql: string) => Promise<unknown>; query: <T = Record<string, unknown>>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }>; close: () => Promise<void> };

const founder = "11111111-1111-4111-8111-111111111111";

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
    create or replace function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at = now(); return new; end$$;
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
    insert into auth.users(id) values ('${founder}');
  `);
  await db.exec(readFileSync(resolve("supabase/migrations/20261016190000_liguey_job_listings_applications.sql"), "utf8"));
  await db.exec(readFileSync(resolve("supabase/migrations/20261130030000_job_listings_location_industry_filters.sql"), "utf8"));
  return db;
}

async function asUser(db: Db, userId: string, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${userId}'; set role authenticated;`);
  return db.query(sql, params);
}

async function seedBusiness(db: Db) {
  await db.exec(`reset role;`);
  const business = await db.query(`insert into public.businesses(created_by) values ('${founder}') returning id`);
  const businessId = business.rows[0].id as string;
  await db.exec(`insert into public.business_members(business_id,user_id,role,status) values ('${businessId}','${founder}','founder','active');`);
  return businessId;
}

describe.skipIf(!root)("job_listings — country_code/city (real RLS)", () => {
  it("a manager can create a listing with a real country code and city", async () => {
    const db = await openDb();
    const businessId = await seedBusiness(db);
    await asUser(db, founder,
      `insert into job_listings(business_id, public_id, title, employment_type, status, created_by, country_code, city)
       values ($1, $2, 'Community translator', 'contract', 'draft', $3, $4, $5)`,
      [businessId, "job_" + Math.random().toString(36).slice(2), founder, "SN", "Dakar"]);
    const row = await asUser(db, founder, `select country_code, city from job_listings where business_id = $1`, [businessId]);
    expect(row.rows[0]).toMatchObject({ country_code: "SN", city: "Dakar" });
    await db.close();
  }, 30_000);

  it("rejects a malformed country code", async () => {
    const db = await openDb();
    const businessId = await seedBusiness(db);
    await expect(asUser(db, founder,
      `insert into job_listings(business_id, public_id, title, employment_type, status, created_by, country_code) values ($1, $2, 'Role', 'contract', 'draft', $3, 'Senegal')`,
      [businessId, "job_" + Math.random().toString(36).slice(2), founder]),
    ).rejects.toThrow();
    await db.close();
  }, 30_000);

  it("country_code defaults to null and city defaults to '' when omitted", async () => {
    const db = await openDb();
    const businessId = await seedBusiness(db);
    await asUser(db, founder,
      `insert into job_listings(business_id, public_id, title, employment_type, status, created_by) values ($1, $2, 'Role', 'contract', 'draft', $3)`,
      [businessId, "job_" + Math.random().toString(36).slice(2), founder]);
    const row = await asUser(db, founder, `select country_code, city from job_listings where business_id = $1`, [businessId]);
    expect(row.rows[0]).toMatchObject({ country_code: null, city: "" });
    await db.close();
  }, 30_000);

  it("a manager can update country_code/city on an existing listing", async () => {
    const db = await openDb();
    const businessId = await seedBusiness(db);
    const created = await asUser(db, founder,
      `insert into job_listings(business_id, public_id, title, employment_type, status, created_by) values ($1, $2, 'Role', 'contract', 'draft', $3) returning id`,
      [businessId, "job_" + Math.random().toString(36).slice(2), founder]);
    const id = created.rows[0].id as string;
    await asUser(db, founder, `update job_listings set country_code = $2, city = $3 where id = $1`, [id, "CI", "Abidjan"]);
    const row = await asUser(db, founder, `select country_code, city from job_listings where id = $1`, [id]);
    expect(row.rows[0]).toMatchObject({ country_code: "CI", city: "Abidjan" });
    await db.close();
  }, 30_000);

  it("filtering published listings by country and city (service role, as the real public discovery route does) returns only matches", async () => {
    const db = await openDb();
    const businessId = await seedBusiness(db);
    const makeListing = (country: string, city: string, status: string) => asUser(db, founder,
      `insert into job_listings(business_id, public_id, title, employment_type, status, created_by, country_code, city) values ($1, $2, 'Role', 'contract', $3, $4, $5, $6)`,
      [businessId, "job_" + Math.random().toString(36).slice(2), status, founder, country, city]);
    await makeListing("SN", "Dakar", "published");
    await makeListing("SN", "Thies", "published");
    await makeListing("CI", "Abidjan", "published");
    await makeListing("SN", "Dakar", "draft"); // never surfaced to discovery regardless of filters

    await db.exec("set role service_role;");
    const byCountry = await db.query(`select city from job_listings where status = 'published' and country_code = 'SN' order by city`);
    expect(byCountry.rows.map((r) => r.city)).toEqual(["Dakar", "Thies"]);

    const byCity = await db.query(`select country_code from job_listings where status = 'published' and city ilike $1`, ["%dakar%"]);
    expect(byCity.rows).toHaveLength(1);
    await db.close();
  }, 30_000);
});
