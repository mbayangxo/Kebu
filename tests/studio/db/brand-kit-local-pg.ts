/**
 * Disposable, fully local PostgreSQL database for real RLS tests on
 * `business_brand_kits` and its new permission/version tables — not hosted
 * Supabase QA (unreachable from this sandbox) and not production. Builds
 * the real table DDL and the original owner-only RLS policy
 * (supabase/migrations_archive/legacy/064_creation_stack_slices.sql), plus
 * `businesses`/`business_members` (supabase/migrations_archive/legacy/005_kebu_id_draft_business.sql,
 * trimmed to the columns this policy reads), against a genuine PostgreSQL
 * engine — RLS is not something a JS mock can prove. `applyBrandKitPermissionsRollout`
 * then applies the real, unmodified rollout file so tests exercise exactly
 * what would ship.
 */
import { readFileSync } from "fs";
import { join } from "path";
// @ts-expect-error — @types/pg is not in devDependencies; pg itself is present
import { Pool, type PoolClient } from "pg";

export const LOCAL_URL = process.env.LOCAL_PG_TEST_URL ?? "postgres://postgres:localtest@127.0.0.1:5432/postgres";
const ROLLOUT_FILE = join(__dirname, "../../../supabase/rollouts/business-brand-kit-permissions.sql");

export type Db = { pool: Pool; adminPool: Pool; name: string };

let reachable: boolean | null = null;
export async function isLocalPgReachable(): Promise<boolean> {
  if (reachable !== null) return reachable;
  const probe = new Pool({ connectionString: LOCAL_URL, max: 1, connectionTimeoutMillis: 1500 });
  try {
    await probe.query("select 1");
    reachable = true;
  } catch {
    reachable = false;
  } finally {
    await probe.end().catch(() => {});
  }
  return reachable;
}

export async function createBrandKitTestDb(): Promise<Db> {
  const name = `_kebu_brand_kit_test_${Math.random().toString(36).slice(2, 10)}`;
  const adminPool = new Pool({ connectionString: LOCAL_URL, max: 2 });
  await adminPool.query(`CREATE DATABASE "${name}"`);
  const url = LOCAL_URL.replace(/\/[^/?]+(\?.*)?$/, `/${name}$1`);
  const pool = new Pool({ connectionString: url, max: 4 });
  const c: PoolClient = await pool.connect();
  try {
    await c.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);
    await c.query(`CREATE SCHEMA IF NOT EXISTS auth`);
    await c.query(`CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid())`);
    await c.query(`CREATE SCHEMA IF NOT EXISTS private`);

    await c.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
      END $$`);
    await c.query(`GRANT USAGE ON SCHEMA public, private TO anon, authenticated, service_role`);
    await c.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role`);
    await c.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON ROUTINES TO anon, authenticated, service_role`);

    // auth.uid(): the real Supabase helper, driven here by a per-connection setting so each
    // simulated "signed-in user" in a test is just a SET LOCAL away — the same technique
    // Supabase's own local dev stack uses for RLS tests.
    await c.query(`
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
      LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$
    `);

    // Real businesses DDL, trimmed to what this policy reads (supabase/migrations_archive/legacy/005_kebu_id_draft_business.sql).
    await c.query(`
      CREATE TABLE public.businesses (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    // Real business_members DDL + role check (005 + 055_team_invites_demo_orders.sql +
    // this rollout's own 'brand_manager' addition), trimmed to the columns the
    // authorization functions read.
    await c.query(`
      CREATE TABLE public.business_members (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        role text NOT NULL CHECK (role IN (
          'founder', 'cofounder', 'beneficial_owner', 'director', 'administrator',
          'finance_manager', 'store_manager', 'manager', 'creative', 'brand_manager',
          'developer', 'designer', 'employee', 'accountant', 'legal_representative', 'viewer'
        )),
        status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'removed')),
        UNIQUE (business_id, user_id)
      )
    `);

    // Real business_brand_kits DDL (064_creation_stack_slices.sql + 20260920120000_brand_spaces.sql's
    // added columns, trimmed to what the RLS policy, trigger and restore RPC touch).
    await c.query(`
      CREATE TABLE public.business_brand_kits (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        business_id uuid REFERENCES public.businesses(id) ON DELETE SET NULL,
        name text NOT NULL DEFAULT 'Brand kit',
        logo_url text NOT NULL DEFAULT '',
        primary_color text NOT NULL DEFAULT '#0F0D33',
        accent_color text NOT NULL DEFAULT '#E05A2B',
        background_color text NOT NULL DEFAULT '#FAFAF8',
        text_color text NOT NULL DEFAULT '#0F0D33',
        font_display text NOT NULL DEFAULT 'Fraunces',
        font_body text NOT NULL DEFAULT 'system-ui',
        logos jsonb NOT NULL DEFAULT '[]'::jsonb,
        color_roles jsonb NOT NULL DEFAULT '{}'::jsonb,
        typography_roles jsonb NOT NULL DEFAULT '{}'::jsonb,
        imagery_rules jsonb NOT NULL DEFAULT '{}'::jsonb,
        voice_rules jsonb NOT NULL DEFAULT '{}'::jsonb,
        approved_asset_ids uuid[] NOT NULL DEFAULT '{}',
        is_default boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await c.query(`ALTER TABLE public.business_brand_kits ENABLE ROW LEVEL SECURITY`);

    // The exact, original owner-only policy this rollout replaces — every test file in this
    // repo's db-test convention proves the "before" state too, so a false pass can't hide here.
    await c.query(`
      CREATE POLICY "Owners manage business_brand_kits" ON public.business_brand_kits FOR ALL
        USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid())
    `);

    return { pool, adminPool, name };
  } finally {
    c.release();
  }
}

/** Applies the real, unmodified rollout file (supabase/rollouts/business-brand-kit-permissions.sql). */
export async function applyBrandKitPermissionsRollout(db: Db): Promise<void> {
  const sql = readFileSync(ROLLOUT_FILE, "utf8");
  await db.pool.query(sql);
}

export async function dropBrandKitTestDb(db: Db | null): Promise<void> {
  if (!db) return;
  try {
    await db.pool.end();
    // Allow PostgreSQL to finish closing clients without killing a live socket.
    await db.adminPool.query(`DROP DATABASE IF EXISTS "${db.name}"`);
  } finally {
    await db.adminPool.end();
  }
}

/** Minimal, concretely-typed slice of `pg`'s query result — `pg` itself ships no types here. */
export type PgRows = { rows: Array<Record<string, unknown>>; rowCount: number | null };
export type PgClient = { query: (sql: string, params?: unknown[]) => Promise<PgRows> };

/** Runs `work` as if signed in as `userId` (sets the same JWT claim PostgREST/Supabase sets). */
export async function asUser<T>(db: Db, userId: string | null, work: (client: PgClient) => Promise<T>): Promise<T> {
  const client: PoolClient = await db.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL ROLE authenticated");
    await client.query(`SET LOCAL request.jwt.claim.sub = '${userId ?? ""}'`);
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
