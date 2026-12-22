/**
 * Real-SQL verification of the Slice 0 location-model reconciliation
 * (20261204000000_business_locations_reconciliation.sql), applied verbatim
 * against PGlite on top of the two real pre-existing migrations it
 * reconciles — not a reimplementation. Same convention as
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
  create table public.projects (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references auth.users(id),
    business_id uuid references public.businesses(id),
    title text not null default ''
  );
`;

async function openDb(): Promise<Db> {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const { pgcrypto } = await import(pathToFileURL(resolve(root!, "dist/contrib/pgcrypto.js")).href);
  const db: Db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SCHEMA_FIXTURE);
  await db.exec(`insert into auth.users(id) values ('${founder}');`);

  // The two real, pre-existing migrations this reconciliation touches —
  // applied verbatim, in the same order supabase/migrations/ would run them.
  await db.exec(readFileSync(resolve("supabase/migrations/20261125000100_yanmay_retail_locations.sql"), "utf8"));
  await db.exec(readFileSync(resolve("supabase/migrations/20261129130100_kebu_pos_devices_and_staff.sql"), "utf8"));
  return db;
}

async function asService<T = Record<string, unknown>>(db: Db, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set role service_role;`);
  return db.query<T>(sql, params);
}

describe.skipIf(!root)("business_locations reconciliation (20261204000000, local fixture)", () => {
  it("backfills a business_locations row and pos_devices.location_id for a pre-existing device enrolled before this migration", async () => {
    const db = await openDb();
    const [{ id: businessId }] = (await asService<{ id: string }>(db, "insert into public.businesses(category) values ('food') returning id")).rows;
    await asService(db, "insert into public.business_members(business_id,user_id,role) values ($1,$2,'founder')", [businessId, founder]);
    const [{ id: projectId }] = (
      await asService<{ id: string }>(db, "insert into public.projects(owner_id,business_id,title) values ($1,$2,'Downtown Store') returning id", [founder, businessId])
    ).rows;
    // Enrolled directly, as the real pre-existing pos_devices migration shape allows,
    // before pos_devices.location_id existed — this is the real pre-existing-data case.
    await asService(
      db,
      "insert into public.pos_devices(business_id,project_id,label,credential_hash,enrolled_by) values ($1,$2,'Register 1',repeat('a',64),$3)",
      [businessId, projectId, founder],
    );

    // Apply the reconciliation migration on top of this pre-existing row
    // (as the schema owner, not as the service_role session used above).
    await db.exec(`reset role;`);
    await db.exec(readFileSync(resolve("supabase/migrations/20261204000000_business_locations_reconciliation.sql"), "utf8"));

    const device = await asService<{ location_id: string | null }>(db, "select location_id from public.pos_devices where business_id=$1", [businessId]);
    expect(device.rows[0]?.location_id).not.toBeNull();

    const location = await asService<{ name: string; location_type: string; business_id: string }>(
      db,
      "select name, location_type, business_id from public.business_locations where id=$1",
      [device.rows[0]!.location_id],
    );
    expect(location.rows).toHaveLength(1);
    expect(location.rows[0]?.business_id).toBe(businessId);
    expect(location.rows[0]?.location_type).toBe("retail");
    expect(location.rows[0]?.name).toContain("Downtown Store");
    await db.close();
  }, 30_000);

  it("retail_locations no longer exists — business_locations is the one canonical table — and location_type defaults to 'retail'", async () => {
    const db = await openDb();
    await db.exec(readFileSync(resolve("supabase/migrations/20261204000000_business_locations_reconciliation.sql"), "utf8"));
    await expect(db.query("select * from public.retail_locations limit 1")).rejects.toThrow(/does not exist/i);

    const [{ id: businessId }] = (await asService<{ id: string }>(db, "insert into public.businesses(category) values ('food') returning id")).rows;
    const loc = await asService<{ location_type: string }>(
      db,
      "insert into public.business_locations(business_id,code,name,address,timezone) values ($1,'LOC1','Main','123 Main St','Africa/Dakar') returning location_type",
      [businessId],
    );
    expect(loc.rows[0]?.location_type).toBe("retail");
    await db.close();
  }, 30_000);

  it("pos_devices enrollment rejects a location_id from another business", async () => {
    const db = await openDb();
    await db.exec(readFileSync(resolve("supabase/migrations/20261204000000_business_locations_reconciliation.sql"), "utf8"));
    const [{ id: businessA }] = (await asService<{ id: string }>(db, "insert into public.businesses(category) values ('food') returning id")).rows;
    const [{ id: businessB }] = (await asService<{ id: string }>(db, "insert into public.businesses(category) values ('food') returning id")).rows;
    await asService(db, "insert into public.business_members(business_id,user_id,role) values ($1,$2,'founder')", [businessA, founder]);
    const [{ id: projectId }] = (
      await asService<{ id: string }>(db, "insert into public.projects(owner_id,business_id,title) values ($1,$2,'A Store') returning id", [founder, businessA])
    ).rows;
    const [{ id: otherLocation }] = (
      await asService<{ id: string }>(
        db,
        "insert into public.business_locations(business_id,code,name,address,timezone) values ($1,'B1','B Store','1 B St','Africa/Dakar') returning id",
        [businessB],
      )
    ).rows;

    await db.exec(`reset role; set request.jwt.claim.sub = '${founder}'; set role authenticated;`);
    await expect(
      db.query(
        "insert into public.pos_devices(business_id,project_id,label,credential_hash,enrolled_by,location_id) values ($1,$2,'Register 1',repeat('b',64),$3,$4)",
        [businessA, projectId, founder, otherLocation],
      ),
    ).rejects.toThrow(/permission denied|row-level security/i);
    await db.close();
  }, 30_000);
});
