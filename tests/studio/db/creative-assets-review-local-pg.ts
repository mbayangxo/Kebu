/**
 * Disposable, fully local PostgreSQL database for real tests on the Creative Assets
 * Marketplace quality-review rollout — not hosted Supabase (unreachable from this
 * sandbox) and not production. Builds the real table DDL and RLS from
 * supabase/migrations/20261020030000_studio_creative_assets_marketplace.sql and
 * supabase/migrations/20260920014500_harden_support_access.sql (trimmed to the columns
 * this rollout reads/writes), then applies the real, unmodified rollout file so tests
 * exercise exactly what would ship. Same convention as tests/search/db/local-pg.ts and
 * tests/studio/db/brand-kit-local-pg.ts.
 */
import { readFileSync } from "fs";
import { join } from "path";
// @ts-expect-error — @types/pg is not in devDependencies; pg itself is present
import { Pool, type PoolClient } from "pg";
import type { PgClient } from "./brand-kit-local-pg";

export const LOCAL_URL = process.env.LOCAL_PG_TEST_URL ?? "postgres://postgres:localtest@127.0.0.1:5432/postgres";
const ROLLOUT_FILE = join(__dirname, "../../../supabase/rollouts/creative-assets-marketplace-review.sql");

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

export async function createCreativeAssetsTestDb(): Promise<Db> {
  const name = `_kebu_creative_review_test_${Math.random().toString(36).slice(2, 10)}`;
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

    // Same auth.uid() shim as tests/studio/db/brand-kit-local-pg.ts (Supabase's own local-dev technique).
    await c.query(`
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
      LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$
    `);

    await c.query(`CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN NEW.updated_at = now(); RETURN NEW; END; $$`);

    // Real developer_profiles DDL (20261020030000), trimmed to what this rollout reads.
    await c.query(`
      CREATE TABLE public.developer_profiles (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        display_name text NOT NULL,
        status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (user_id)
      )
    `);
    await c.query(`ALTER TABLE public.developer_profiles ENABLE ROW LEVEL SECURITY`);
    await c.query(`CREATE POLICY "Developers read own profile" ON public.developer_profiles FOR SELECT USING (auth.uid() = user_id)`);
    await c.query(`CREATE POLICY "Public read approved developer profiles" ON public.developer_profiles FOR SELECT USING (status = 'approved' OR auth.uid() = user_id)`);

    // Real marketplace_creative_assets DDL (20261020030000), trimmed to columns this rollout touches.
    await c.query(`
      CREATE TABLE public.marketplace_creative_assets (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        developer_id uuid NOT NULL REFERENCES public.developer_profiles(id) ON DELETE CASCADE,
        slug text NOT NULL UNIQUE,
        kind text NOT NULL CHECK (kind IN ('photo', 'font', 'pattern', 'texture')),
        name text NOT NULL,
        price_cents integer NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
        acquire_count integer NOT NULL DEFAULT 0,
        status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await c.query(`CREATE TRIGGER marketplace_creative_assets_set_updated_at BEFORE UPDATE ON public.marketplace_creative_assets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()`);
    await c.query(`ALTER TABLE public.marketplace_creative_assets ENABLE ROW LEVEL SECURITY`);
    // The exact, original policies this rollout touches — proves the "before" state too.
    await c.query(`
      CREATE POLICY "Public read published creative assets" ON public.marketplace_creative_assets FOR SELECT
        USING (status = 'published' OR EXISTS (
          SELECT 1 FROM public.developer_profiles dp WHERE dp.id = marketplace_creative_assets.developer_id AND dp.user_id = auth.uid()
        ))
    `);
    // The real write policy (20261020030000 + the free-only price_cents=0 check from
    // 20261021030002) — needed so a developer's own direct UPDATE actually reaches the
    // trigger instead of being refused by RLS first; that's the realistic attack shape
    // the trigger defends against.
    await c.query(`
      CREATE POLICY "Approved developers manage own creative assets" ON public.marketplace_creative_assets FOR ALL
        USING (EXISTS (
          SELECT 1 FROM public.developer_profiles dp
          WHERE dp.id = marketplace_creative_assets.developer_id AND dp.user_id = auth.uid() AND dp.status = 'approved'
        ))
        WITH CHECK (EXISTS (
          SELECT 1 FROM public.developer_profiles dp
          WHERE dp.id = marketplace_creative_assets.developer_id AND dp.user_id = auth.uid() AND dp.status = 'approved'
        ) AND price_cents = 0)
    `);

    // Real platform_staff_roles + privileged_audit_events DDL (20260920014500), trimmed.
    await c.query(`
      CREATE TABLE public.platform_staff_roles (
        user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        role text NOT NULL CHECK (role IN ('support', 'operations', 'admin', 'security')),
        active boolean NOT NULL DEFAULT true,
        PRIMARY KEY (user_id, role)
      )
    `);
    await c.query(`
      CREATE TABLE public.privileged_audit_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        actor_user_id uuid REFERENCES auth.users(id),
        actor_role text,
        action text NOT NULL,
        project_id uuid,
        support_session_id uuid,
        reason text,
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    return { pool, adminPool, name };
  } finally {
    c.release();
  }
}

/** Applies the real, unmodified rollout file (supabase/rollouts/creative-assets-marketplace-review.sql). */
export async function applyCreativeAssetsReviewRollout(db: Db): Promise<void> {
  const sql = readFileSync(ROLLOUT_FILE, "utf8");
  await db.pool.query(sql);
}

export async function dropCreativeAssetsTestDb(db: Db | null): Promise<void> {
  if (!db) return;
  try {
    await db.pool.end();
    // Allow PostgreSQL to finish closing clients without killing a live socket.
    await db.adminPool.query(`DROP DATABASE IF EXISTS "${db.name}"`);
  } finally {
    await db.adminPool.end();
  }
}

/** Runs `work` as if signed in as `userId` — same technique as brand-kit-local-pg.ts's asUser. */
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
