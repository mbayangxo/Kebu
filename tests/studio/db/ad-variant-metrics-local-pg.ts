import { waitForDatabaseDisconnect } from "../../creative-core/native-postgres-cleanup";
/**
 * Disposable, fully local PostgreSQL database for real tests on
 * supabase/migrations/20261229010000_studio_ad_variant_metrics.sql — Advertising & Campaign Studio's basic A/B
 * variant-comparison table. Same disposable-database convention as
 * tests/studio/db/campaign-dependency-cleanup-local-pg.ts, trimmed to the real parent-table
 * shapes this migration's own foreign keys and trigger need (businesses, create_designs,
 * studio_campaign_projects, public.set_updated_at()).
 */
import { readFileSync } from "fs";
import { join } from "path";
// @ts-expect-error — @types/pg is not in devDependencies; pg itself is present
import { Pool, type PoolClient } from "pg";

export const LOCAL_URL = process.env.LOCAL_PG_TEST_URL ?? "postgres://postgres:localtest@127.0.0.1:5432/postgres";
const MIGRATION_FILE = join(__dirname, "../../../supabase/migrations/20261229010000_studio_ad_variant_metrics.sql");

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

export async function createAdVariantMetricsTestDb(): Promise<Db> {
  const name = `_kebu_ad_variant_test_${Math.random().toString(36).slice(2, 10)}`;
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
    // The real shared trigger function studio_campaign_projects and this new table both use.
    await c.query(`
      CREATE OR REPLACE FUNCTION public.set_updated_at() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$
    `);

    await c.query(`
      CREATE TABLE public.businesses (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await c.query(`
      CREATE TABLE public.create_designs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        business_id uuid REFERENCES public.businesses(id) ON DELETE SET NULL,
        title text NOT NULL DEFAULT 'Design',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await c.query(`
      CREATE TABLE public.studio_campaign_projects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        business_id uuid REFERENCES public.businesses(id) ON DELETE SET NULL,
        title text NOT NULL DEFAULT 'Campaign',
        design_ids uuid[] NOT NULL DEFAULT '{}',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    return { pool, adminPool, name };
  } finally {
    c.release();
  }
}

/** Applies the real, unmodified migration. */
export async function applyAdVariantMetricsMigration(db: Db): Promise<void> {
  const sql = readFileSync(MIGRATION_FILE, "utf8");
  await db.pool.query(sql);
}

export async function dropAdVariantMetricsTestDb(db: Db | null): Promise<void> {
  if (!db) return;
  try {
    await db.pool.end();
    await waitForDatabaseDisconnect(db.adminPool, db.name);
    await db.adminPool.query(`DROP DATABASE IF EXISTS "${db.name}"`);
  } finally {
    await db.adminPool.end();
  }
}
