import { waitForDatabaseDisconnect } from "../../creative-core/native-postgres-cleanup";
/**
 * Disposable, fully local PostgreSQL database for real tests on
 * supabase/rollouts/creative-assets-marketplace-payload-kinds.sql — the
 * motion_preset/component payload-asset extension. Builds the real table DDL
 * from supabase/migrations/20261020030000_studio_creative_assets_marketplace.sql
 * (this time including file_url, since this rollout's own ALTER COLUMN
 * file_url DROP NOT NULL needs the real column and its real NOT NULL to
 * exist first — a separate, self-contained harness rather than extending
 * creative-assets-review-local-pg.ts's own trimmed DDL, which deliberately
 * omits file_url and whose existing tests insert rows without it; adding
 * file_url there would silently break those already-passing tests). Same
 * disposable-database/auth-stub convention as that file and
 * tests/search/db/local-pg.ts.
 */
import { readFileSync } from "fs";
import { join } from "path";
// @ts-expect-error — @types/pg is not in devDependencies; pg itself is present
import { Pool, type PoolClient } from "pg";

export const LOCAL_URL = process.env.LOCAL_PG_TEST_URL ?? "postgres://postgres:localtest@127.0.0.1:5432/postgres";
const ROLLOUT_FILE = join(__dirname, "../../../supabase/rollouts/creative-assets-marketplace-payload-kinds.sql");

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

export async function createCreativeAssetsPayloadTestDb(): Promise<Db> {
  const name = `_kebu_creative_payload_test_${Math.random().toString(36).slice(2, 10)}`;
  const adminPool = new Pool({ connectionString: LOCAL_URL, max: 2 });
  await adminPool.query(`CREATE DATABASE "${name}"`);
  const url = LOCAL_URL.replace(/\/[^/?]+(\?.*)?$/, `/${name}$1`);
  const pool = new Pool({ connectionString: url, max: 4 });
  const c: PoolClient = await pool.connect();
  try {
    await c.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);
    await c.query(`CREATE SCHEMA IF NOT EXISTS auth`);
    await c.query(`CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid())`);

    await c.query(`CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN NEW.updated_at = now(); RETURN NEW; END; $$`);

    // Real developer_profiles DDL (20261020030000), trimmed to what this rollout needs.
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

    // The real marketplace_creative_assets DDL (20261020030000), in full — this
    // rollout's own ALTER statements (drop/add constraint, alter column, add
    // column) need the real starting shape, file_url included.
    await c.query(`
      CREATE TABLE public.marketplace_creative_assets (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        developer_id uuid NOT NULL REFERENCES public.developer_profiles(id) ON DELETE CASCADE,
        slug text NOT NULL UNIQUE,
        kind text NOT NULL CHECK (kind IN ('photo', 'font', 'pattern', 'texture')),
        name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
        description text CHECK (description IS NULL OR char_length(description) <= 500),
        category text,
        tags text[] NOT NULL DEFAULT '{}',
        file_url text NOT NULL,
        preview_url text,
        license_note text NOT NULL DEFAULT 'Free to use in your Kebu designs.',
        price_cents integer NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
        acquire_count integer NOT NULL DEFAULT 0 CHECK (acquire_count >= 0),
        status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await c.query(`CREATE TRIGGER marketplace_creative_assets_set_updated_at BEFORE UPDATE ON public.marketplace_creative_assets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()`);

    return { pool, adminPool, name };
  } finally {
    c.release();
  }
}

export async function applyCreativeAssetsPayloadRollout(db: Db): Promise<void> {
  const sql = readFileSync(ROLLOUT_FILE, "utf8");
  await db.pool.query(sql);
}

export async function dropCreativeAssetsPayloadTestDb(db: Db | null): Promise<void> {
  if (!db) return;
  try {
    await db.pool.end();
    await waitForDatabaseDisconnect(db.adminPool, db.name);
    await db.adminPool.query(`DROP DATABASE IF EXISTS "${db.name}"`);
  } finally {
    await db.adminPool.end();
  }
}
