/**
 * Proves public.consume_digital_download (promoted verbatim from
 * supabase/migrations_archive/legacy/101_security_remediation_atomic_commerce.sql into
 * supabase/migrations/20261105235900_promote_security_remediation_atomic_commerce.sql) cannot
 * be used to redeem a digital download more times than were purchased, under two genuinely
 * concurrent, independent PostgreSQL sessions — not two sequential calls on one connection,
 * and not a reimplementation of the function's logic.
 *
 * The function body is one statement:
 *   UPDATE shop_digital_downloads d SET download_count = d.download_count + 1
 *   FROM shop_orders o
 *   WHERE d.token = $1 AND o.id = d.order_id AND o.payment_status = 'paid'
 *     AND d.expires_at > now() AND d.download_count < d.max_downloads
 *   RETURNING ...
 * Postgres resolves the WHERE clause and the row's write lock together: whichever of two
 * concurrent callers reaches the row first holds its lock until it commits; the other blocks
 * on that same lock and, once unblocked, re-evaluates "download_count < max_downloads"
 * against the now-committed row — so it can never also match once the limit has been used
 * up. This suite forces that exact race (one session held open mid-transaction while a
 * second, fully independent session fires the same real RPC) and proves only one of the two
 * ever consumes the single allowed download.
 *
 * Required env var: DATABASE_URL (admin postgres:// URL to a disposable local Postgres this
 * test owns — never a hosted/production database). Self-skips otherwise.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
// @ts-expect-error — @types/pg not in devDependencies; pg itself is present
import { Pool, type PoolClient } from "pg";

const ADMIN_URL = process.env.DATABASE_URL;
const SKIP = !ADMIN_URL;

const DB_NAME = `_kebtest_digital_dl_race_${Math.random().toString(36).slice(2, 10)}`;
const REPO_ROOT = join(__dirname, "../..");
const sql = (p: string) => readFileSync(join(REPO_ROOT, p), "utf8");

function disposableDbUrl(adminUrl: string): string {
  return adminUrl.replace(/\/[^/?]+(\?.*)?$/, `/${DB_NAME}$1`);
}

let adminPool: Pool;
let pool: Pool;
let projectId: string;

type ConsumeRow = { id: string; order_id: string; project_id: string; product_id: string; file_path: string; file_name: string };

async function consume(c: Pool | PoolClient, token: string): Promise<ConsumeRow[]> {
  const res = await c.query(`SELECT * FROM public.consume_digital_download($1)`, [token]);
  return res.rows as ConsumeRow[];
}

async function createPaidOrderWithDownload(maxDownloads: number): Promise<string> {
  const token = randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "");
  const order = await pool.query(
    `INSERT INTO public.shop_orders (project_id, payment_status) VALUES ($1, 'paid') RETURNING id`,
    [projectId],
  );
  await pool.query(
    `INSERT INTO public.shop_digital_downloads (order_id, project_id, product_id, token, file_path, expires_at, max_downloads)
     VALUES ($1, $2, gen_random_uuid(), $3, 'files/a.pdf', now() + interval '1 day', $4)`,
    [order.rows[0].id, projectId, token, maxDownloads],
  );
  return token;
}

describe.skipIf(SKIP)("consume_digital_download — concurrent redemption safety (real Postgres)", () => {
  beforeAll(async () => {
    adminPool = new Pool({ connectionString: ADMIN_URL, max: 2 });
    await adminPool.query(`CREATE DATABASE "${DB_NAME}"`);
    pool = new Pool({ connectionString: disposableDbUrl(ADMIN_URL!), max: 20 });
    const c = await pool.connect();
    try {
      await c.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);
      await c.query(`CREATE SCHEMA IF NOT EXISTS auth`);
      await c.query(`CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid())`);
      await c.query(`
        CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$
      `);
      await c.query(`
        DO $$ BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
        END $$`);
      await c.query(`GRANT USAGE ON SCHEMA public, auth TO authenticated, service_role, anon`);
      await c.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO authenticated, service_role`);
      await c.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON ROUTINES TO authenticated, service_role`);

      // Minimal real-shaped fixture — only what 098/101 and this test need.
      await c.query(`
        CREATE TABLE public.projects (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE
        )
      `);
      await c.query(`
        CREATE TABLE public.shop_orders (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          project_id uuid REFERENCES public.projects(id),
          payment_status text NOT NULL DEFAULT 'unpaid'
        )
      `);
      await c.query(`
        CREATE TABLE public.project_products (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          project_id uuid NOT NULL REFERENCES public.projects(id),
          track_stock boolean NOT NULL DEFAULT false,
          stock_qty integer,
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await c.query(`
        CREATE TABLE public.shop_discount_codes (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          project_id uuid NOT NULL,
          is_active boolean NOT NULL DEFAULT true,
          starts_at timestamptz, ends_at timestamptz,
          max_uses integer, uses_count integer NOT NULL DEFAULT 0,
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      await c.query(`
        CREATE TABLE public.email_flow_enrollments (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          status text NOT NULL DEFAULT 'active',
          next_step_at timestamptz NOT NULL DEFAULT now()
        )
      `);

      // The two real promoted migrations, verbatim, in the real supabase/migrations/ order —
      // 098 (shop_digital_downloads) must run before 101 (which indexes it).
      await c.query(sql("supabase/migrations/20261105235800_promote_shop_digital_downloads.sql"));
      await c.query(sql("supabase/migrations/20261105235900_promote_security_remediation_atomic_commerce.sql"));

      await c.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role`);
      await c.query(`GRANT ALL ON public.shop_digital_downloads TO service_role`);

      const owner = await c.query(`INSERT INTO auth.users DEFAULT VALUES RETURNING id`);
      const proj = await c.query(`INSERT INTO public.projects (owner_id) VALUES ($1) RETURNING id`, [owner.rows[0].id]);
      projectId = proj.rows[0].id;
    } finally {
      c.release();
    }
  }, 60_000);

  afterAll(async () => {
    await pool?.end();
    await adminPool?.query(`DROP DATABASE IF EXISTS "${DB_NAME}"`).catch(() => {});
    await adminPool?.end();
  });

  it("two genuinely concurrent redemptions of a single-download allowance: exactly one succeeds", async () => {
    const token = await createPaidOrderWithDownload(1);

    // Session A: hold the row locked inside an explicit, uncommitted transaction on its
    // own dedicated connection — not the pool's implicit per-query transactions.
    const sessionA = await pool.connect();
    await sessionA.query("BEGIN");
    const aPromise = consume(sessionA, token);

    // Session B: a second, fully independent connection fires the exact same real RPC
    // concurrently. It must block behind A's row lock, not race past it.
    const sessionB = await pool.connect();
    let bSettled = false;
    const bPromise = consume(sessionB, token).then((r) => {
      bSettled = true;
      return r;
    });

    // Give B a real chance to have reached and blocked on the lock before A commits — if
    // consume_digital_download were not atomic, B would already have raced past by now.
    await new Promise((resolveWait) => setTimeout(resolveWait, 300));
    expect(bSettled).toBe(false);

    const aRows = await aPromise;
    await sessionA.query("COMMIT");
    sessionA.release();

    const bRows = await bPromise;
    sessionB.release();

    const successes = [aRows, bRows].filter((r) => r.length === 1);
    const refusals = [aRows, bRows].filter((r) => r.length === 0);
    expect(successes).toHaveLength(1);
    expect(refusals).toHaveLength(1);

    const finalCount = await pool.query(`SELECT download_count FROM public.shop_digital_downloads WHERE token = $1`, [token]);
    expect(finalCount.rows[0].download_count).toBe(1); // not 2 — never over-redeemed.
  });

  it("ten genuinely concurrent redemptions of a two-download allowance: exactly two succeed", async () => {
    const token = await createPaidOrderWithDownload(2);

    const sessions = await Promise.all(Array.from({ length: 10 }, () => pool.connect()));
    try {
      const results = await Promise.all(sessions.map((s: PoolClient) => consume(s, token)));
      const successes = results.filter((r: ConsumeRow[]) => r.length === 1);
      expect(successes).toHaveLength(2);

      const finalCount = await pool.query(`SELECT download_count FROM public.shop_digital_downloads WHERE token = $1`, [token]);
      expect(finalCount.rows[0].download_count).toBe(2);
    } finally {
      for (const s of sessions) s.release();
    }
  });

  it("a sequential retry past the limit behaves identically to the concurrent case (complements it)", async () => {
    const token = await createPaidOrderWithDownload(1);
    expect((await consume(pool, token)).length).toBe(1);
    expect((await consume(pool, token)).length).toBe(0);
    expect((await consume(pool, token)).length).toBe(0);
  });
});
