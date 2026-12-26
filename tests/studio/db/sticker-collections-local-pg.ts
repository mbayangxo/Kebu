/**
 * Disposable, fully local PostgreSQL database for real RLS tests on
 * studio_sticker_collections — not hosted Supabase (unreachable from this sandbox) and
 * not production. Builds businesses/business_members (same trimmed real DDL as
 * tests/studio/db/brand-kit-local-pg.ts) then applies the real, unmodified rollout file
 * (supabase/rollouts/sticker-collections.sql) so tests exercise exactly what would ship.
 */
import { readFileSync } from "fs";
import { join } from "path";
// @ts-expect-error — @types/pg is not in devDependencies; pg itself is present
import { Pool, type PoolClient } from "pg";
import type { PgClient } from "./brand-kit-local-pg";

export const LOCAL_URL = process.env.LOCAL_PG_TEST_URL ?? "postgres://postgres:localtest@127.0.0.1:5432/postgres";
const ROLLOUT_FILE = join(__dirname, "../../../supabase/rollouts/sticker-collections.sql");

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

export async function createStickerCollectionsTestDb(): Promise<Db> {
  const name = `_kebu_sticker_collections_test_${Math.random().toString(36).slice(2, 10)}`;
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
    await c.query(`
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
      LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$
    `);
    await c.query(`CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN NEW.updated_at = now(); RETURN NEW; END; $$`);

    // Real businesses/business_members DDL, trimmed — same as brand-kit-local-pg.ts.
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
        role text NOT NULL CHECK (role IN (
          'founder', 'cofounder', 'beneficial_owner', 'director', 'administrator',
          'finance_manager', 'store_manager', 'manager', 'creative', 'developer',
          'designer', 'employee', 'accountant', 'legal_representative', 'viewer'
        )),
        status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'removed')),
        UNIQUE (business_id, user_id)
      )
    `);

    return { pool, adminPool, name };
  } finally {
    c.release();
  }
}

/** Applies the real, unmodified rollout file (supabase/rollouts/sticker-collections.sql). */
export async function applyStickerCollectionsRollout(db: Db): Promise<void> {
  const sql = readFileSync(ROLLOUT_FILE, "utf8");
  await db.pool.query(sql);
}

export async function dropStickerCollectionsTestDb(db: Db | null): Promise<void> {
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
