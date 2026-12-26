/**
 * Disposable, fully local PostgreSQL database for real tests on the native
 * AI generation infra's media-job rollout — not hosted Supabase (unreachable
 * from this sandbox) and not production. Builds the real, trimmed
 * public.creative_generation_runs DDL + RLS from
 * supabase/migrations/20261026001108_creative_generation_pipeline.sql
 * (the original, unmodified function bodies — every test proves the
 * rollout's "before" state too), plus businesses/business_members/
 * account_ai_usage_events/projects trimmed to the columns these functions
 * read, then applies the real, unmodified rollout file so tests exercise
 * exactly what would ship. Same convention as
 * tests/studio/db/creative-assets-review-local-pg.ts.
 */
import { readFileSync } from "fs";
import { join } from "path";
// @ts-expect-error — @types/pg is not in devDependencies; pg itself is present
import { Pool, type PoolClient } from "pg";

export const LOCAL_URL = process.env.LOCAL_PG_TEST_URL ?? "postgres://postgres:localtest@127.0.0.1:5432/postgres";
const ROLLOUT_FILE = join(__dirname, "../../../supabase/rollouts/creative-generation-media-jobs.sql");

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

export async function createCreativeGenerationMediaTestDb(): Promise<Db> {
  const name = `_kebu_media_gen_test_${Math.random().toString(36).slice(2, 10)}`;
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

    // Real businesses/business_members DDL, trimmed (as in brand-kit-local-pg.ts).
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
        role text NOT NULL DEFAULT 'employee',
        status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'removed')),
        UNIQUE (business_id, user_id)
      )
    `);

    // Real projects DDL, trimmed to what can_generate_target('builder',...) and
    // reserve_account_ai_generation read.
    await c.query(`
      CREATE TABLE public.projects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        document_schema_version text
      )
    `);

    // Minimal stub tables so CREATE FUNCTION for the unchanged 'studio' branch of
    // private.can_generate_target compiles (LANGUAGE SQL functions are validated
    // against the catalog at creation time) — no test exercises this branch.
    await c.query(`
      CREATE TABLE public.create_designs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        business_id uuid REFERENCES public.businesses(id) ON DELETE SET NULL
      )
    `);
    await c.query(`
      CREATE TABLE public.studio_design_collaborators (
        design_id uuid NOT NULL REFERENCES public.create_designs(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        status text NOT NULL DEFAULT 'active',
        role text NOT NULL DEFAULT 'viewer'
      )
    `);

    // Real account_ai_usage_events DDL (20261010134141_atomic_account_ai_reservations.sql), trimmed.
    await c.query(`
      CREATE TABLE public.account_ai_usage_events (
        id uuid PRIMARY KEY,
        owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
        action text NOT NULL,
        meta jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    // Real creative_generation_runs DDL (20261026001108_creative_generation_pipeline.sql),
    // with its ORIGINAL, unmodified target_kind/state CHECKs — every test proves the
    // rollout's "before" state (media rejected) too, before applying the rollout.
    await c.query(`
      CREATE TABLE public.creative_generation_runs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        target_kind text NOT NULL CHECK(target_kind IN ('builder', 'studio')),
        target_id uuid NOT NULL,
        request_key uuid NOT NULL,
        state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued', 'working', 'awaiting_approval', 'ready', 'needs_attention', 'needs_rebase', 'cancelled', 'accepted')),
        phase text NOT NULL DEFAULT 'planning' CHECK(phase IN ('planning', 'generating', 'checking', 'reviewing', 'repairing')),
        revision integer NOT NULL DEFAULT 0,
        lease_token uuid, lease_until timestamptz,
        call_started boolean NOT NULL DEFAULT false,
        data jsonb NOT NULL CHECK(jsonb_typeof(data) = 'object'),
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(actor_id, target_kind, target_id, request_key)
      )
    `);
    await c.query(`ALTER TABLE public.creative_generation_runs ENABLE ROW LEVEL SECURITY`);
    await c.query(`REVOKE ALL ON public.creative_generation_runs FROM public, anon, authenticated`);
    await c.query(`GRANT SELECT ON public.creative_generation_runs TO authenticated`);
    await c.query(`GRANT ALL ON public.creative_generation_runs TO service_role`);

    // The exact original can_generate_target (builder/studio only — pre-rollout).
    await c.query(`
      CREATE FUNCTION private.can_generate_target(p_kind text, p_id uuid, p_actor uuid) RETURNS boolean
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
        SELECT p_actor IS NOT NULL AND CASE WHEN p_kind = 'builder' THEN
          EXISTS(SELECT 1 FROM public.projects WHERE id = p_id AND owner_id = p_actor AND document_schema_version = 'kcd-1')
        WHEN p_kind = 'studio' THEN false
        ELSE false END;
      $$
    `);
    await c.query(`REVOKE ALL ON FUNCTION private.can_generate_target(text, uuid, uuid) FROM public, anon, authenticated`);
    await c.query(`GRANT EXECUTE ON FUNCTION private.can_generate_target(text, uuid, uuid) TO service_role`);

    // The exact original reserve_account_ai_generation (no 'media_generate' action yet).
    await c.query(`
      CREATE FUNCTION public.reserve_account_ai_generation(
        p_owner uuid, p_project uuid, p_id uuid, p_limit integer, p_action text
      ) RETURNS boolean
      LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
      DECLARE v_count bigint;
      BEGIN
        IF p_owner IS NULL OR p_id IS NULL OR p_limit IS NULL OR p_limit < 0
           OR p_action IS NULL OR p_action NOT IN ('website_ai_generate', 'website_ai_improve', 'studio_generate') THEN
          RAISE EXCEPTION 'Invalid reservation' USING errcode = '22023';
        END IF;
        IF p_project IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.projects WHERE id = p_project AND owner_id = p_owner) THEN
          RAISE EXCEPTION 'Site not found' USING errcode = '42501';
        END IF;
        IF EXISTS(SELECT 1 FROM public.account_ai_usage_events WHERE id = p_id) THEN RETURN false; END IF;
        SELECT count(*) INTO v_count FROM public.account_ai_usage_events
          WHERE owner_id = p_owner AND created_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
        IF p_limit > 0 AND v_count >= p_limit THEN RETURN false; END IF;
        INSERT INTO public.account_ai_usage_events(id, owner_id, project_id, action, meta)
          VALUES(p_id, p_owner, p_project, p_action, jsonb_build_object('gateway', 'account-v1', 'state', 'reserved-attempt'));
        RETURN true;
      END$$
    `);

    return { pool, adminPool, name };
  } finally {
    c.release();
  }
}

/** Applies the real, unmodified rollout file (supabase/rollouts/creative-generation-media-jobs.sql). */
export async function applyMediaGenerationRollout(db: Db): Promise<void> {
  const sql = readFileSync(ROLLOUT_FILE, "utf8");
  await db.pool.query(sql);
}

export async function dropCreativeGenerationMediaTestDb(db: Db | null): Promise<void> {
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
