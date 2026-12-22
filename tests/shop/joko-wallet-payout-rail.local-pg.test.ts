/**
 * Behavioral proof for migration 20261202010000_shop_payout_joko_wallet_rail.sql
 * against a real, disposable local PostgreSQL database (same approach as
 * tests/shop/joko-wallet.local-pg.test.ts) — not a JS mock. The orchestration
 * logic (lib/shop/joko-wallet-payout.ts) is covered by
 * tests/shop/joko-wallet-payout.test.ts; THIS file proves the actual CHECK
 * constraints and request_shop_payout() SQL function genuinely accept the new
 * 'joko_wallet' method end to end, and that the pre-existing methods this
 * migration widens (not replaces) still work exactly as before.
 *
 * Applies the real, unmodified migration files in their real order:
 *   docs/migrations-to-apply/068_shop_payment_ledger.sql
 *   supabase/migrations/20261103180000_shop_seller_balance_and_payouts.sql
 *   supabase/migrations/20261130000000_shop_payout_linked_accounts_and_agent_cashout.sql
 *   supabase/migrations/20261201002500_shop_payout_automated_transfer_paystack.sql
 *   supabase/migrations/20261202010000_shop_payout_joko_wallet_rail.sql
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-expect-error — @types/pg is not in devDependencies; pg itself is present
import { Pool, type PoolClient } from "pg";
import { describe, expect, it, afterAll, beforeAll } from "vitest";
import { LOCAL_URL, isLocalPgReachable } from "../search/db/local-pg";

const REPO_ROOT = join(__dirname, "../..");
const sql = (p: string) => readFileSync(join(REPO_ROOT, p), "utf8");

type Db = { pool: Pool; adminPool: Pool; name: string };

const MIGRATIONS = {
  ledger: sql("docs/migrations-to-apply/068_shop_payment_ledger.sql"),
  balanceAndPayouts: sql("supabase/migrations/20261103180000_shop_seller_balance_and_payouts.sql"),
  linkedAccounts: sql("supabase/migrations/20261130000000_shop_payout_linked_accounts_and_agent_cashout.sql"),
  paystackColumns: sql("supabase/migrations/20261201002500_shop_payout_automated_transfer_paystack.sql"),
  jokoWalletRail: sql("supabase/migrations/20261202010000_shop_payout_joko_wallet_rail.sql"),
};

async function createDb(): Promise<Db> {
  const name = `_kebu_joko_wallet_payout_rail_${Math.random().toString(36).slice(2, 10)}`;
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
    await c.query(`GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role`);
    await c.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role`);
    await c.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role`);

    // Minimal real projects/shop_orders stand-ins — only what the FKs need.
    await c.query(`
      CREATE TABLE public.projects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        title text NOT NULL DEFAULT ''
      )
    `);
    await c.query(`CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid())`);

    await c.query(MIGRATIONS.ledger);
    await c.query(MIGRATIONS.balanceAndPayouts);
    await c.query(MIGRATIONS.linkedAccounts);
    await c.query(MIGRATIONS.paystackColumns);
    await c.query(MIGRATIONS.jokoWalletRail);

    await c.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role`);
    await c.query(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated`);
  } finally {
    c.release();
  }
  return { pool, adminPool, name };
}

async function dropDb(db: Db) {
  await db.pool.end();
  await db.adminPool.query(`DROP DATABASE IF EXISTS "${db.name}"`).catch(() => {});
  await db.adminPool.end();
}

const reachable = await isLocalPgReachable();

describe.skipIf(!reachable)("shop_payout_requests / linked_payout_accounts — joko_wallet rail (real Postgres)", () => {
  let db: Db;
  let owner: string;
  let project: string;

  beforeAll(async () => {
    db = await createDb();
    const a = await db.pool.query(`INSERT INTO auth.users DEFAULT VALUES RETURNING id`);
    owner = a.rows[0].id;
    const p = await db.pool.query(`INSERT INTO public.projects (owner_id, title) VALUES ($1, 'Shop') RETURNING id`, [owner]);
    project = p.rows[0].id;
    // Give the seller something to withdraw: one 'paid' Kebu-controlled-rail ledger event.
    await db.pool.query(
      `INSERT INTO public.shop_payment_ledger_events (project_id, rail, event_type, amount_xof, currency)
       VALUES ($1, 'joko', 'paid', 500000, 'XOF')`,
      [project],
    );
  }, 30_000);

  afterAll(async () => {
    await dropDb(db);
  });

  it("request_shop_payout accepts the new 'joko_wallet' method and records the destination phone", async () => {
    const r = await db.pool.query(
      `SELECT * FROM public.request_shop_payout($1, $2, 100000, 'joko_wallet', '+221771234567', 'Aminata Diallo')`,
      [project, owner],
    );
    expect(r.rows[0].method).toBe("joko_wallet");
    expect(r.rows[0].destination_phone).toBe("+221771234567");
    expect(r.rows[0].status).toBe("requested");
  });

  it("still requires a destination phone for joko_wallet (not the agent_cash_pickup exemption)", async () => {
    await expect(
      db.pool.query(`SELECT * FROM public.request_shop_payout($1, $2, 1000, 'joko_wallet', '', 'Aminata Diallo')`, [
        project,
        owner,
      ]),
    ).rejects.toThrow(/destination phone\/account is required/i);
  });

  it("the shop_payout_requests.method CHECK constraint accepts 'joko_wallet' and still rejects a bogus method", async () => {
    const ok = await db.pool.query(
      `INSERT INTO public.shop_payout_requests
         (project_id, requested_by, amount_xof, method, destination_phone, destination_account_name)
       VALUES ($1, $2, 1000, 'joko_wallet', '+221771234567', 'Direct insert')
       RETURNING method`,
      [project, owner],
    );
    expect(ok.rows[0].method).toBe("joko_wallet");

    await expect(
      db.pool.query(
        `INSERT INTO public.shop_payout_requests
           (project_id, requested_by, amount_xof, method, destination_phone, destination_account_name)
         VALUES ($1, $2, 1000, 'bitcoin', '+221771234567', 'Direct insert')`,
        [project, owner],
      ),
    ).rejects.toThrow(/violates check constraint/i);
  });

  it("linked_payout_accounts accepts a 'joko_wallet' saved account, reusing account_number for the phone — no new column", async () => {
    const r = await db.pool.query(
      `INSERT INTO public.linked_payout_accounts
         (project_id, created_by, method, account_holder_name, account_number)
       VALUES ($1, $2, 'joko_wallet', 'Aminata Diallo', '+221771234567')
       RETURNING method, account_number, bank_code`,
      [project, owner],
    );
    expect(r.rows[0].method).toBe("joko_wallet");
    expect(r.rows[0].account_number).toBe("+221771234567");
    expect(r.rows[0].bank_code).toBeNull(); // Paystack-only column — irrelevant for this rail.
  });

  it("linked_payout_accounts.method CHECK still rejects an unsupported method", async () => {
    await expect(
      db.pool.query(
        `INSERT INTO public.linked_payout_accounts
           (project_id, created_by, method, account_holder_name, account_number)
         VALUES ($1, $2, 'bitcoin', 'Someone', '0x0')`,
        [project, owner],
      ),
    ).rejects.toThrow(/violates check constraint/i);
  });

  it("regression: the pre-existing 'wave', 'bank_transfer' and 'agent_cash_pickup' methods are untouched by this migration", async () => {
    const wave = await db.pool.query(
      `SELECT * FROM public.request_shop_payout($1, $2, 1000, 'wave', '771234567', 'Owner')`,
      [project, owner],
    );
    expect(wave.rows[0].method).toBe("wave");

    const agent = await db.pool.query(
      `SELECT * FROM public.request_shop_payout($1, $2, 1000, 'agent_cash_pickup', NULL, 'Owner')`,
      [project, owner],
    );
    expect(agent.rows[0].method).toBe("agent_cash_pickup");
    expect(agent.rows[0].redemption_code).toMatch(/^JK-[A-Z0-9]{8}$/);

    const linked = await db.pool.query(
      `INSERT INTO public.linked_payout_accounts
         (project_id, created_by, method, account_holder_name, account_number, bank_code)
       VALUES ($1, $2, 'bank_transfer', 'Owner', '0123456789', '058')
       RETURNING method, bank_code`,
      [project, owner],
    );
    expect(linked.rows[0].method).toBe("bank_transfer");
    expect(linked.rows[0].bank_code).toBe("058");
  });
});
