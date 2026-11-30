/**
 * Behavioral proof for migration 20261129120000_shop_assistant_widget.sql's
 * RLS against a real, disposable local PostgreSQL database. Proves: the
 * project owner can read their shop's Yande transcript; an active business
 * team member with a shop role can read it too; a stranger (no ownership,
 * no business membership) cannot read any of it, even knowing the project id.
 */
// @ts-expect-error — @types/pg is not in devDependencies; pg itself is present
import { Pool, type PoolClient } from "pg";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, afterAll, beforeAll } from "vitest";
import { LOCAL_URL, isLocalPgReachable } from "../search/db/local-pg";

const MIGRATION = readFileSync(
  join(__dirname, "../../supabase/migrations/20261129120000_shop_assistant_widget.sql"),
  "utf8",
);

const owner = "11111111-1111-4111-8111-111111111111";
const teamMember = "22222222-2222-4222-8222-222222222222";
const stranger = "33333333-3333-4333-8333-333333333333";

type Db = { pool: Pool; adminPool: Pool; name: string };

async function createDb(): Promise<Db> {
  const name = `_kebu_assistant_rls_test_${Math.random().toString(36).slice(2, 10)}`;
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
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$
    `);
    await c.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
      END $$`);
    await c.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role`);
    await c.query(`GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role`);
    await c.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role`);

    // Minimal real shapes the migration's policies reference.
    await c.query(`
      CREATE TABLE public.projects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        business_id uuid
      )
    `);
    await c.query(`
      CREATE TABLE public.business_members (
        business_id uuid NOT NULL,
        user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        status text NOT NULL,
        role text NOT NULL
      )
    `);
    await c.query(`CREATE TABLE public.mailboxes (id uuid PRIMARY KEY DEFAULT gen_random_uuid())`);
    await c.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON public.projects, public.business_members, public.mailboxes TO authenticated, service_role`);

    await c.query(MIGRATION);
  } finally {
    c.release();
  }
  return { pool, adminPool, name };
}

async function dropDb(db: Db): Promise<void> {
  await db.pool.end();
  await db.adminPool.query(`DROP DATABASE IF EXISTS "${db.name}" WITH (FORCE)`);
  await db.adminPool.end();
}

async function asUser(db: Db, userId: string, sql: string, params: unknown[] = []) {
  const c = await db.pool.connect();
  try {
    await c.query("RESET ROLE");
    await c.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [userId]);
    await c.query("SET ROLE authenticated");
    return await c.query(sql, params);
  } finally {
    await c.query("RESET ROLE");
    c.release();
  }
}

async function asService(db: Db, sql: string, params: unknown[] = []) {
  const c = await db.pool.connect();
  try {
    await c.query("RESET ROLE");
    await c.query("SET ROLE service_role");
    return await c.query(sql, params);
  } finally {
    await c.query("RESET ROLE");
    c.release();
  }
}

const reachable = await isLocalPgReachable();
const businessId = "44444444-4444-4444-8444-444444444444";

describe.skipIf(!reachable)("shop_assistant_messages RLS (migration 20261129120000, real Postgres)", () => {
  let db: Db;
  let projectId: string;

  beforeAll(async () => {
    db = await createDb();
    await db.pool.query("INSERT INTO auth.users(id) VALUES ($1), ($2), ($3)", [owner, teamMember, stranger]);
    const proj = await asService(db, "INSERT INTO public.projects(owner_id, business_id) VALUES ($1, $2) RETURNING id", [owner, businessId]);
    projectId = proj.rows[0].id;
    await asService(db, "INSERT INTO public.business_members(business_id, user_id, status, role) VALUES ($1, $2, 'active', 'manager')", [businessId, teamMember]);

    await asService(
      db,
      `INSERT INTO public.shop_assistant_messages(project_id, session_id, role, content)
       VALUES ($1, gen_random_uuid(), 'visitor', 'Do you ship to Dakar?')`,
      [projectId],
    );
  });

  afterAll(async () => {
    if (db) await dropDb(db);
  });

  it("the owner can read the transcript", async () => {
    const res = await asUser(db, owner, "SELECT * FROM public.shop_assistant_messages WHERE project_id = $1", [projectId]);
    expect(res.rows.length).toBe(1);
  });

  it("an active business team member with a shop role can read the transcript", async () => {
    const res = await asUser(db, teamMember, "SELECT * FROM public.shop_assistant_messages WHERE project_id = $1", [projectId]);
    expect(res.rows.length).toBe(1);
  });

  it("a stranger cannot read the transcript", async () => {
    const res = await asUser(db, stranger, "SELECT * FROM public.shop_assistant_messages WHERE project_id = $1", [projectId]);
    expect(res.rows.length).toBe(0);
  });

  it("a plain authenticated client cannot insert directly (writes are service-role only)", async () => {
    await expect(
      asUser(
        db,
        owner,
        `INSERT INTO public.shop_assistant_messages(project_id, session_id, role, content) VALUES ($1, gen_random_uuid(), 'visitor', 'hi')`,
        [projectId],
      ),
    ).rejects.toThrow();
  });
});
