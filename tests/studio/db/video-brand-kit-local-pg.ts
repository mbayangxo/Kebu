/**
 * Disposable, fully local PostgreSQL database proving
 * supabase/rollouts/studio-video-brand-kit.sql's new `brand_kit_id` column
 * on `studio_video_projects` behaves correctly under that table's real,
 * already-applied RLS (supabase/migrations/20260920093000_studio_video_workspace_rls.sql)
 * — not hosted Supabase QA (unreachable from this sandbox) and not
 * production. Mirrors the conventions in tests/studio/db/brand-kit-local-pg.ts.
 */
import { readFileSync } from "fs";
import { join } from "path";
// @ts-expect-error — @types/pg is not in devDependencies; pg itself is present
import { Pool, type PoolClient } from "pg";

export const LOCAL_URL = process.env.LOCAL_PG_TEST_URL ?? "postgres://postgres:localtest@127.0.0.1:5432/postgres";
const ROLLOUT_FILE = join(__dirname, "../../../supabase/rollouts/studio-video-brand-kit.sql");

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

export async function createVideoBrandKitTestDb(): Promise<Db> {
  const name = `_kebu_video_brand_kit_test_${Math.random().toString(36).slice(2, 10)}`;
  const adminPool = new Pool({ connectionString: LOCAL_URL, max: 2 });
  await adminPool.query(`CREATE DATABASE "${name}"`);
  const url = LOCAL_URL.replace(/\/[^/?]+(\?.*)?$/, `/${name}$1`);
  const pool = new Pool({ connectionString: url, max: 4 });
  const c: PoolClient = await pool.connect();
  try {
    await c.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);
    await c.query(`CREATE SCHEMA IF NOT EXISTS auth`);
    await c.query(`CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid())`);
    await c.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
      END $$`);
    await c.query(`GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role`);
    await c.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role`);

    await c.query(`
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
      LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$
    `);

    await c.query(`
      CREATE TABLE public.businesses (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await c.query(`
      CREATE TABLE public.business_members (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        role text NOT NULL CHECK (role IN ('founder', 'administrator', 'employee', 'viewer')),
        status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'removed')),
        UNIQUE (business_id, user_id)
      )
    `);
    // Minimal business_brand_kits — just enough for the FK the new column adds.
    await c.query(`
      CREATE TABLE public.business_brand_kits (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        business_id uuid REFERENCES public.businesses(id) ON DELETE SET NULL,
        name text NOT NULL DEFAULT 'Brand kit'
      )
    `);

    // Real studio_video_projects DDL (075_studio_video_projects.sql +
    // 20260920092000_studio_video_workspace_link.sql's business_id column),
    // trimmed, with the exact, already-applied RLS from
    // 20260920093000_studio_video_workspace_rls.sql.
    await c.query(`
      CREATE TABLE public.studio_video_projects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        business_id uuid REFERENCES public.businesses(id) ON DELETE SET NULL,
        title text NOT NULL DEFAULT 'Untitled'
      )
    `);
    await c.query(`ALTER TABLE public.studio_video_projects ENABLE ROW LEVEL SECURITY`);
    await c.query(`
      CREATE POLICY "Users read scoped studio video projects" ON public.studio_video_projects FOR SELECT
      USING (
        (business_id IS NULL AND owner_id = auth.uid())
        OR (business_id IS NOT NULL AND EXISTS (
          SELECT 1 FROM public.business_members bm WHERE bm.business_id = studio_video_projects.business_id AND bm.user_id = auth.uid() AND bm.status = 'active'
        ))
      )
    `);
    await c.query(`
      CREATE POLICY "Users update scoped studio video projects" ON public.studio_video_projects FOR UPDATE
      USING (
        (business_id IS NULL AND owner_id = auth.uid())
        OR (business_id IS NOT NULL AND EXISTS (
          SELECT 1 FROM public.business_members bm WHERE bm.business_id = studio_video_projects.business_id AND bm.user_id = auth.uid() AND bm.status = 'active'
            AND (studio_video_projects.owner_id = auth.uid() OR bm.role IN ('founder', 'administrator'))
        ))
      )
      WITH CHECK (
        (business_id IS NULL AND owner_id = auth.uid())
        OR (business_id IS NOT NULL AND EXISTS (
          SELECT 1 FROM public.business_members bm WHERE bm.business_id = studio_video_projects.business_id AND bm.user_id = auth.uid() AND bm.status = 'active'
            AND (studio_video_projects.owner_id = auth.uid() OR bm.role IN ('founder', 'administrator'))
        ))
      )
    `);

    return { pool, adminPool, name };
  } finally {
    c.release();
  }
}

/** Applies the real, unmodified rollout file (supabase/rollouts/studio-video-brand-kit.sql). */
export async function applyVideoBrandKitRollout(db: Db): Promise<void> {
  const sql = readFileSync(ROLLOUT_FILE, "utf8");
  await db.pool.query(sql);
}

export async function dropVideoBrandKitTestDb(db: Db | null): Promise<void> {
  if (!db) return;
  try {
    await db.pool.end();
    // Allow PostgreSQL to finish closing clients without killing a live socket.
    await db.adminPool.query(`DROP DATABASE IF EXISTS "${db.name}"`);
  } finally {
    await db.adminPool.end();
  }
}

export type PgRows = { rows: Array<Record<string, unknown>>; rowCount: number | null };
export type PgClient = { query: (sql: string, params?: unknown[]) => Promise<PgRows> };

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
