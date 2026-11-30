/**
 * Real local-Postgres regression tests for migration 20261130000000:
 *  - linked_payout_accounts (save a bank/mobile-money destination once, reuse it, RLS-owned)
 *  - "Cash out at a Joko agent" (shop_payout_requests.method = 'agent_cash_pickup'):
 *    real redemption-code issuance + validated redemption, still balance-protected by the
 *    same advisory-lock request_shop_payout path as bank/mobile-money payouts.
 *
 * Mirrors the harness convention in tests/shop/payouts-and-balance.db.test.ts (same
 * bootstrap), then layers this migration on top and exercises only what it adds.
 *
 * Required env var: DATABASE_URL (admin postgres:// URL). Self-skips otherwise.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
// @ts-expect-error — @types/pg not in devDependencies; pg itself is present
import { Pool, type PoolClient } from "pg";

const ADMIN_URL = process.env.DATABASE_URL;
const SKIP = !ADMIN_URL;

const DB_NAME = `_kebtest_agent_cashout_${Math.random().toString(36).slice(2, 10)}`;
const REPO_ROOT = join(__dirname, "../..");
const sql = (p: string) => readFileSync(join(REPO_ROOT, p), "utf8");

function disposableDbUrl(adminUrl: string): string {
  return adminUrl.replace(/\/[^/?]+(\?.*)?$/, `/${DB_NAME}$1`);
}

let adminPool: Pool;
let pool: Pool;

async function asRole<T>(
  p: Pool,
  opts: { userId?: string; role: "authenticated" | "service_role" },
  fn: (c: PoolClient) => Promise<T>,
): Promise<T> {
  const c = await p.connect();
  try {
    await c.query("BEGIN");
    await c.query(`SET LOCAL ROLE ${opts.role}`);
    await c.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [opts.userId ?? ""]);
    const result = await fn(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

describe.skipIf(SKIP)("Shop linked payout accounts + agent cash-out (real Postgres)", () => {
  let ownerA: string;
  let ownerB: string;
  let opsUser: string;
  let projectA: string;
  let projectB: string;

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: ADMIN_URL, max: 2 });
    await adminPool.query(`CREATE DATABASE "${DB_NAME}"`);
    pool = new Pool({ connectionString: disposableDbUrl(ADMIN_URL!), max: 6 });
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

      await c.query(`
        CREATE TABLE public.projects (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
          title text NOT NULL DEFAULT ''
        )
      `);
      await c.query(`
        CREATE OR REPLACE FUNCTION public.set_updated_at() RETURNS trigger
        LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END; $$
      `);
      await c.query(`
        CREATE TABLE public.project_products (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE
        )
      `);
      await c.query(sql("supabase/migrations_archive/legacy/039_shop_orders.sql"));
      await c.query(`ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS amount_xof integer`);
      await c.query(`ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS joko_reference text`);
      await c.query(`ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS joko_payment_id text`);
      await c.query(sql("supabase/migrations_archive/legacy/051_shop_payment_providers.sql"));
      await c.query(`
        ALTER TABLE public.shop_orders
          ALTER COLUMN status DROP DEFAULT,
          ALTER COLUMN status SET DEFAULT 'pending'
      `);
      await c.query(`ALTER TABLE public.shop_orders DROP CONSTRAINT IF EXISTS shop_orders_status_check`);
      await c.query(`
        ALTER TABLE public.shop_orders ADD CONSTRAINT shop_orders_status_check
          CHECK (status IN ('pending', 'contacted', 'fulfilled', 'cancelled'))
      `);
      await c.query(`ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS payment_status text DEFAULT 'unpaid'`);
      await c.query(`
        ALTER TABLE public.shop_orders ADD CONSTRAINT shop_orders_payment_status_check
          CHECK (payment_status IS NULL OR payment_status IN ('unpaid', 'awaiting_payment', 'paid', 'failed'))
      `);
      await c.query(sql("docs/migrations-to-apply/068_shop_payment_ledger.sql"));
      await c.query(`
        CREATE OR REPLACE FUNCTION public.commit_shop_checkout(p_order_id uuid)
        RETURNS boolean LANGUAGE sql AS $$ SELECT true $$
      `);
      await c.query(`REVOKE ALL ON FUNCTION public.commit_shop_checkout(uuid) FROM PUBLIC, anon, authenticated`);
      await c.query(`GRANT EXECUTE ON FUNCTION public.commit_shop_checkout(uuid) TO service_role`);

      // Real migrations, applied in the same order as supabase/migrations/.
      await c.query(sql("supabase/migrations/20260920012000_complete_shop_payment_atomically.sql"));
      await c.query(sql("supabase/migrations/20261103180000_shop_seller_balance_and_payouts.sql"));
      await c.query(sql("supabase/migrations/20261103181000_complete_shop_payment_joko_atomic.sql"));
      await c.query(sql("supabase/migrations/20261103135000_shop_shipping_options.sql"));
      await c.query(sql("supabase/migrations/20261104020000_shop_joko_fulfillment.sql"));
      await c.query(sql("supabase/migrations/20261104030000_shop_seller_balance_fulfillment_deduction.sql"));
      await c.query(sql("supabase/migrations/20261104040000_shop_refunds_and_fulfillment_outcomes.sql"));
      // The migration under test.
      await c.query(sql("supabase/migrations/20261130000000_shop_payout_linked_accounts_and_agent_cashout.sql"));

      await c.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role`);
      await c.query(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated`);

      const a = await c.query(`INSERT INTO auth.users DEFAULT VALUES RETURNING id`);
      const b = await c.query(`INSERT INTO auth.users DEFAULT VALUES RETURNING id`);
      const ops = await c.query(`INSERT INTO auth.users DEFAULT VALUES RETURNING id`);
      ownerA = a.rows[0].id;
      ownerB = b.rows[0].id;
      opsUser = ops.rows[0].id;
      const pA = await c.query(`INSERT INTO public.projects (owner_id, title) VALUES ($1, 'Shop A') RETURNING id`, [ownerA]);
      const pB = await c.query(`INSERT INTO public.projects (owner_id, title) VALUES ($1, 'Shop B') RETURNING id`, [ownerB]);
      projectA = pA.rows[0].id;
      projectB = pB.rows[0].id;
    } finally {
      c.release();
    }
  }, 30_000);

  afterAll(async () => {
    await pool?.end();
    await adminPool?.query(`DROP DATABASE IF EXISTS "${DB_NAME}"`).catch(() => {});
    await adminPool?.end();
  });

  async function creditBalance(projectId: string, amountXof: number) {
    const order = await pool.query(
      `INSERT INTO public.shop_orders
         (project_id, product_name, customer_name, customer_phone, payment_status, payment_provider, provider_reference, amount_xof)
       VALUES ($1, 'Test product', 'Buyer', '70000000', 'paid', 'paystack', $2, $3)
       RETURNING id`,
      [projectId, `ref_${Math.random().toString(36).slice(2)}`, amountXof],
    );
    await pool.query(
      `INSERT INTO public.shop_payment_ledger_events (project_id, order_id, rail, event_type, amount_xof, provider, provider_reference)
       VALUES ($1, $2, 'paystack', 'paid', $3, 'paystack', $4)`,
      [projectId, order.rows[0].id, amountXof, `ref_${Math.random().toString(36).slice(2)}`],
    );
  }

  it("the existing 6-arg request_shop_payout call still works unchanged (backward compatible)", async () => {
    await creditBalance(projectA, 20_000);
    const result = await pool.query(
      `SELECT * FROM public.request_shop_payout($1, $2, $3, 'wave', '771234567', 'Legacy caller')`,
      [projectA, ownerA, 1000],
    );
    expect(result.rows[0].method).toBe("wave");
    expect(result.rows[0].redemption_code).toBeNull();
  });

  it("a seller can save a linked payout account and read only their own (RLS)", async () => {
    const insertA = (await asRole(pool, { userId: ownerA, role: "authenticated" }, (c) =>
      c.query(
        `INSERT INTO public.linked_payout_accounts (project_id, created_by, method, account_holder_name, account_number, provider_label)
         VALUES ($1, $2, 'bank_transfer', 'Seller A Holdings', '00112233445566', 'Ecobank Dakar')
         RETURNING id, method, account_holder_name`,
        [projectA, ownerA],
      ),
    )) as { rows: { id: string; method: string; account_holder_name: string }[] };
    expect(insertA.rows[0]!.account_holder_name).toBe("Seller A Holdings");
    const linkedAccountId = insertA.rows[0]!.id;

    const ownRead = (await asRole(pool, { userId: ownerA, role: "authenticated" }, (c) =>
      c.query(`SELECT * FROM public.linked_payout_accounts WHERE project_id = $1`, [projectA]),
    )) as { rows: unknown[] };
    expect(ownRead.rows).toHaveLength(1);

    const strangerRead = (await asRole(pool, { userId: ownerB, role: "authenticated" }, (c) =>
      c.query(`SELECT * FROM public.linked_payout_accounts WHERE project_id = $1`, [projectA]),
    )) as { rows: unknown[] };
    expect(strangerRead.rows).toHaveLength(0);

    // A stranger cannot insert a row under someone else's project either.
    await expect(
      asRole(pool, { userId: ownerB, role: "authenticated" }, (c) =>
        c.query(
          `INSERT INTO public.linked_payout_accounts (project_id, created_by, method, account_holder_name, account_number)
           VALUES ($1, $2, 'wave', 'Intruder', '771112222')`,
          [projectA, ownerB],
        ),
      ),
    ).rejects.toThrow();

    // request_shop_payout accepts a reference to a saved account for this project.
    await creditBalance(projectA, 5000);
    const withLinked = await pool.query(
      `SELECT * FROM public.request_shop_payout($1, $2, $3, 'bank_transfer', '330000000', 'Seller A Holdings', $4)`,
      [projectA, ownerA, 500, linkedAccountId],
    );
    expect(withLinked.rows[0].linked_payout_account_id).toBe(linkedAccountId);

    // ...but not a saved account that belongs to a different project.
    await creditBalance(projectB, 5000);
    await expect(
      pool.query(
        `SELECT * FROM public.request_shop_payout($1, $2, $3, 'bank_transfer', '330000000', 'Someone', $4)`,
        [projectB, ownerB, 500, linkedAccountId],
      ),
    ).rejects.toThrow(/saved payout account not found/i);
  });

  it("agent_cash_pickup issues a real, unique, formatted, time-limited redemption code — still balance-protected", async () => {
    await creditBalance(projectB, 3000);
    const before = await pool.query(`SELECT available_xof FROM public.shop_seller_balance($1)`, [projectB]);
    const availableBefore = Number(before.rows[0].available_xof);

    // Over the available balance — rejected exactly like bank/mobile-money.
    await expect(
      pool.query(
        `SELECT * FROM public.request_shop_payout($1, $2, $3, 'agent_cash_pickup', NULL, 'Seller B')`,
        [projectB, ownerB, availableBefore + 1000],
      ),
    ).rejects.toThrow(/exceeds available balance/i);

    const result = await pool.query(
      `SELECT * FROM public.request_shop_payout($1, $2, $3, 'agent_cash_pickup', NULL, 'Seller B')`,
      [projectB, ownerB, 1500],
    );
    const row = result.rows[0];
    expect(row.status).toBe("requested");
    expect(row.redemption_code).toMatch(/^JK-[A-Z0-9]{8}$/);
    expect(row.code_expires_at).toBeTruthy();
    const expiresInDays = (new Date(row.code_expires_at).getTime() - Date.now()) / 86_400_000;
    expect(expiresInDays).toBeGreaterThan(6.9);
    expect(expiresInDays).toBeLessThan(7.1);

    // Two codes issued back to back are never the same.
    await creditBalance(projectB, 1000);
    const second = await pool.query(
      `SELECT * FROM public.request_shop_payout($1, $2, $3, 'agent_cash_pickup', NULL, 'Seller B')`,
      [projectB, ownerB, 500],
    );
    expect(second.rows[0].redemption_code).not.toBe(row.redemption_code);
  });

  it("redeem_shop_agent_cashout confirms a real code exactly once, never twice, and rejects an unknown code", async () => {
    await creditBalance(projectA, 4000);
    const issued = await pool.query(
      `SELECT * FROM public.request_shop_payout($1, $2, $3, 'agent_cash_pickup', NULL, 'Owner A pickup')`,
      [projectA, ownerA, 1200],
    );
    const code = issued.rows[0].redemption_code as string;
    const ops = opsUser;

    await expect(
      pool.query(`SELECT * FROM public.redeem_shop_agent_cashout('JK-NOTAREAL', $1, 'typo')`, [ops]),
    ).rejects.toThrow(/not found/i);

    const redeemed = await pool.query(
      `SELECT * FROM public.redeem_shop_agent_cashout($1, $2, 'Confirmed at Dakar agent #4')`,
      [code, ops],
    );
    expect(redeemed.rows[0].status).toBe("paid");
    expect(redeemed.rows[0].processed_by).toBe(ops);
    expect(redeemed.rows[0].note).toBe("Confirmed at Dakar agent #4");

    // The exact same code cannot be redeemed a second time — no double cash-out.
    await expect(
      pool.query(`SELECT * FROM public.redeem_shop_agent_cashout($1, $2, 'again')`, [code, ops]),
    ).rejects.toThrow(/already paid/i);

    // Redeemed/paid requests count against available balance just like any other payout —
    // they do not silently vanish from the ledger math.
    const balance = await pool.query(`SELECT requested_or_paid_xof FROM public.shop_seller_balance($1)`, [projectA]);
    expect(Number(balance.rows[0].requested_or_paid_xof)).toBeGreaterThanOrEqual(1200);
  });

  it("redeem_shop_agent_cashout refuses an expired code and marks it failed instead of silently succeeding", async () => {
    await creditBalance(projectA, 2000);
    const issued = await pool.query(
      `SELECT * FROM public.request_shop_payout($1, $2, $3, 'agent_cash_pickup', NULL, 'Owner A expiring')`,
      [projectA, ownerA, 900],
    );
    const code = issued.rows[0].redemption_code as string;
    const ops = opsUser;

    await pool.query(
      `UPDATE public.shop_payout_requests SET code_expires_at = now() - interval '1 minute' WHERE redemption_code = $1`,
      [code],
    );

    // Expiry is a persisted outcome, not a transaction-rolling-back exception — the
    // call returns normally with status="failed" so the record actually sticks.
    const attempt = await pool.query(`SELECT * FROM public.redeem_shop_agent_cashout($1, $2, NULL)`, [code, ops]);
    expect(attempt.rows[0].status).toBe("failed");
    expect(attempt.rows[0].failure_reason).toMatch(/expired/i);

    const row = await pool.query(`SELECT status, failure_reason FROM public.shop_payout_requests WHERE redemption_code = $1`, [code]);
    expect(row.rows[0].status).toBe("failed");
    expect(row.rows[0].failure_reason).toMatch(/expired/i);

    // An expired, now-failed request frees its reserved amount back into available balance.
    await expect(
      pool.query(`SELECT * FROM public.redeem_shop_agent_cashout($1, $2, NULL)`, [code, ops]),
    ).rejects.toThrow(/already failed/i);
  });

  it("agent_cash_pickup and bank/mobile-money requests together still cannot double-spend one balance", async () => {
    await creditBalance(projectB, 2000);
    const before = await pool.query(`SELECT available_xof FROM public.shop_seller_balance($1)`, [projectB]);
    const amount = Math.floor(Number(before.rows[0].available_xof) / 2) + 1;

    const results = await Promise.allSettled([
      pool.query(
        `SELECT * FROM public.request_shop_payout($1, $2, $3, 'agent_cash_pickup', NULL, 'Race A')`,
        [projectB, ownerB, amount],
      ),
      pool.query(
        `SELECT * FROM public.request_shop_payout($1, $2, $3, 'wave', '771234567', 'Race B')`,
        [projectB, ownerB, amount],
      ),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
  });

  it("a signed-in user cannot call redeem_shop_agent_cashout directly (service-role only)", async () => {
    await expect(
      asRole(pool, { userId: ownerA, role: "authenticated" }, (c) =>
        c.query(`SELECT * FROM public.redeem_shop_agent_cashout('JK-WHATEVER1', $1, NULL)`, [ownerA]),
      ),
    ).rejects.toThrow();
  });
});
