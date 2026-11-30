/**
 * Behavioral proof for migration 20261129121000_joko_wallet.sql against a
 * real, disposable local PostgreSQL database (same approach as
 * tests/shop/customer-account-rls.local-pg.test.ts) — not a JS mock. Proves:
 *  - a fresh wallet starts at 0 and a debit against it is refused (not a
 *    silent negative balance, not an exception that would 500 the request);
 *  - a credit followed by a debit within balance succeeds atomically and
 *    writes exactly one ledger row per call;
 *  - the same idempotency_key is never applied twice, even if called twice
 *    in a row — the second call reports already_applied and the balance is
 *    unchanged by it;
 *  - RLS: the wallet owner can read their own wallet/ledger; a different
 *    authenticated user cannot read someone else's.
 */
// @ts-expect-error — @types/pg is not in devDependencies; pg itself is present
import { Pool, type PoolClient } from "pg";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, afterAll, beforeAll } from "vitest";
import { LOCAL_URL, isLocalPgReachable } from "../search/db/local-pg";

const MIGRATION = readFileSync(
  join(__dirname, "../../supabase/migrations/20261129121000_joko_wallet.sql"),
  "utf8",
);

const buyer1 = "11111111-1111-4111-8111-111111111111";
const buyer2 = "22222222-2222-4222-8222-222222222222";

type Db = { pool: Pool; adminPool: Pool; name: string };

async function createDb(): Promise<Db> {
  const name = `_kebu_joko_wallet_test_${Math.random().toString(36).slice(2, 10)}`;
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

    // Minimal real shop_orders shape — only what the FK needs.
    await c.query(`CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid())`);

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

describe.skipIf(!reachable)("JOKO wallet ledger (migration 20261129121000, real Postgres)", () => {
  let db: Db;

  beforeAll(async () => {
    db = await createDb();
    await db.pool.query("INSERT INTO auth.users(id) VALUES ($1), ($2)", [buyer1, buyer2]);
  });

  afterAll(async () => {
    if (db) await dropDb(db);
  });

  it("refuses a debit against a balance of 0 without raising", async () => {
    const res = await asService(
      db,
      `SELECT * FROM public.joko_wallet_apply_ledger($1, $2, $3, null, null)`,
      [buyer1, -10, "shop_quick_buy"],
    );
    expect(res.rows[0].applied).toBe(false);
    expect(Number(res.rows[0].balance_cauris)).toBe(0);

    const ledger = await asService(db, `SELECT count(*) FROM public.joko_wallet_ledger WHERE owner_id = $1`, [buyer1]);
    expect(Number(ledger.rows[0].count)).toBe(0);
  });

  it("credits then debits within balance, writing one ledger row per call", async () => {
    const credit = await asService(
      db,
      `SELECT * FROM public.joko_wallet_apply_ledger($1, $2, $3, null, null)`,
      [buyer1, 100, "test_topup"],
    );
    expect(credit.rows[0].applied).toBe(true);
    expect(Number(credit.rows[0].balance_cauris)).toBe(100);

    const debit = await asService(
      db,
      `SELECT * FROM public.joko_wallet_apply_ledger($1, $2, $3, null, $4)`,
      [buyer1, -30, "shop_quick_buy", "quick-buy:order-1"],
    );
    expect(debit.rows[0].applied).toBe(true);
    expect(Number(debit.rows[0].balance_cauris)).toBe(70);

    const ledger = await asService(db, `SELECT count(*) FROM public.joko_wallet_ledger WHERE owner_id = $1`, [buyer1]);
    expect(Number(ledger.rows[0].count)).toBe(2);
  });

  it("never applies the same idempotency key twice", async () => {
    const first = await asService(
      db,
      `SELECT * FROM public.joko_wallet_apply_ledger($1, $2, $3, null, $4)`,
      [buyer1, -5, "shop_quick_buy", "quick-buy:order-dup"],
    );
    expect(first.rows[0].applied).toBe(true);
    expect(first.rows[0].already_applied).toBe(false);
    const balanceAfterFirst = Number(first.rows[0].balance_cauris);

    const second = await asService(
      db,
      `SELECT * FROM public.joko_wallet_apply_ledger($1, $2, $3, null, $4)`,
      [buyer1, -5, "shop_quick_buy", "quick-buy:order-dup"],
    );
    expect(second.rows[0].already_applied).toBe(true);
    expect(Number(second.rows[0].balance_cauris)).toBe(balanceAfterFirst);

    const ledger = await asService(
      db,
      `SELECT count(*) FROM public.joko_wallet_ledger WHERE owner_id = $1 AND idempotency_key = $2`,
      [buyer1, "quick-buy:order-dup"],
    );
    expect(Number(ledger.rows[0].count)).toBe(1);
  });

  it("RLS: a user can read their own wallet and ledger but not another user's", async () => {
    await asService(db, `SELECT public.joko_wallet_apply_ledger($1, $2, $3, null, null)`, [buyer2, 50, "test_topup"]);

    const ownWallet = await asUser(db, buyer1, `SELECT balance_cauris FROM public.joko_wallets WHERE owner_id = $1`, [buyer1]);
    expect(ownWallet.rows.length).toBe(1);

    const othersWallet = await asUser(db, buyer1, `SELECT balance_cauris FROM public.joko_wallets WHERE owner_id = $1`, [buyer2]);
    expect(othersWallet.rows.length).toBe(0);

    const ownLedger = await asUser(db, buyer2, `SELECT * FROM public.joko_wallet_ledger WHERE owner_id = $1`, [buyer2]);
    expect(ownLedger.rows.length).toBeGreaterThan(0);

    const othersLedger = await asUser(db, buyer1, `SELECT * FROM public.joko_wallet_ledger WHERE owner_id = $1`, [buyer2]);
    expect(othersLedger.rows.length).toBe(0);
  });

  it("a plain authenticated client cannot call the ledger RPC directly (service_role only)", async () => {
    await expect(
      asUser(db, buyer1, `SELECT public.joko_wallet_apply_ledger($1, $2, $3, null, null)`, [buyer1, 10, "test_topup"]),
    ).rejects.toThrow();
  });
});
