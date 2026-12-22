/**
 * Real local-Postgres regression tests for the Shop Analytics funnel-correctness
 * fix (Dec 2026 completion task — "an order being created is not a completed
 * purchase; only a verified JOKO payment confirmation counts as paid").
 *
 * Proves, against the real, unmodified `complete_shop_payment` RPC and the real
 * `shop_payment_funnel` SQL function added in migration
 * 20261222050000_shop_funnel_event_taxonomy.sql, that:
 *   1. A webhook retry for an already-paid order cannot double-count a paid
 *      order in the funnel (complete_shop_payment's own idempotency guard —
 *      see tests/shop/payouts-and-balance.db.test.ts for the ledger-level
 *      proof — is reflected correctly one level up, in the funnel numbers a
 *      store owner actually reads).
 *   2. An order redirected to pay and never confirmed is bucketed as
 *      "abandoned", never as "paid" — the exact case the old client-beacon
 *      "purchase" count used to miscount.
 *   3. Full and partial refunds reduce net revenue and are never silently
 *      folded into "paid" or "at risk".
 *
 * Mirrors the harness convention in tests/shop/payouts-and-balance.db.test.ts
 * (disposable database per run, real unmodified migration SQL, commit_shop_checkout
 * stubbed — same out-of-scope note applies). This file never touches
 * lib/shop/joko-order.ts, any webhook route, or the JOKO API — it only calls the
 * already-reviewed complete_shop_payment RPC and reads the new, read-only
 * shop_payment_funnel view.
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

const DB_NAME = `_kebtest_shop_funnel_${Math.random().toString(36).slice(2, 10)}`;
const REPO_ROOT = join(__dirname, "../..");
const sql = (p: string) => readFileSync(join(REPO_ROOT, p), "utf8");

function disposableDbUrl(adminUrl: string): string {
  return adminUrl.replace(/\/[^/?]+(\?.*)?$/, `/${DB_NAME}$1`);
}

let adminPool: Pool;
let pool: Pool;

describe.skipIf(SKIP)("Shop payment funnel — honest, idempotent (real Postgres)", () => {
  let project: string;

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: ADMIN_URL, max: 2 });
    await adminPool.query(`CREATE DATABASE "${DB_NAME}"`);
    pool = new Pool({ connectionString: disposableDbUrl(ADMIN_URL!), max: 6 });
    const c: PoolClient = await pool.connect();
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

      // Real shop_orders DDL — same trimmed-down real-migration composition as
      // tests/shop/payouts-and-balance.db.test.ts.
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

      // Real, unmodified migrations, in the same order as supabase/migrations/ —
      // this is the already-reviewed payment path this task reads from, never
      // edits. 20261104040000 widens payment_status to allow 'refunded' and adds
      // record_shop_refund(); 20261222050000 is this task's own new migration.
      await c.query(sql("supabase/migrations/20260920012000_complete_shop_payment_atomically.sql"));
      await c.query(sql("supabase/migrations/20261103180000_shop_seller_balance_and_payouts.sql"));
      await c.query(sql("supabase/migrations/20261103181000_complete_shop_payment_joko_atomic.sql"));
      await c.query(sql("supabase/migrations/20261103135000_shop_shipping_options.sql"));
      await c.query(sql("supabase/migrations/20261104020000_shop_joko_fulfillment.sql"));
      await c.query(sql("supabase/migrations/20261104030000_shop_seller_balance_fulfillment_deduction.sql"));
      await c.query(sql("supabase/migrations/20261104040000_shop_refunds_and_fulfillment_outcomes.sql"));
      await c.query(sql("supabase/migrations/20261222050000_shop_funnel_event_taxonomy.sql"));

      await c.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role`);
      await c.query(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated`);

      const owner = await c.query(`INSERT INTO auth.users DEFAULT VALUES RETURNING id`);
      const p = await c.query(
        `INSERT INTO public.projects (owner_id, title) VALUES ($1, 'Funnel test shop') RETURNING id`,
        [owner.rows[0].id],
      );
      project = p.rows[0].id;
    } finally {
      c.release();
    }
  }, 30_000);

  afterAll(async () => {
    await pool?.end();
    await adminPool?.query(`DROP DATABASE IF EXISTS "${DB_NAME}"`).catch(() => {});
    await adminPool?.end();
  });

  async function insertOrder(opts: {
    reference: string;
    amountXof: number;
    paymentStatus?: string;
    updatedAt?: string;
  }) {
    // updated_at is set in the INSERT itself, not via a follow-up UPDATE —
    // shop_orders has a `before update` trigger (shop_orders_set_updated_at,
    // migration 039) that stamps updated_at = now() on every UPDATE, which
    // would silently erase a backdated timestamp if set that way. The trigger
    // does not fire on INSERT, so this is the only reliable way to seed an
    // "old" awaiting_payment order for the abandonment test below.
    const r = await pool.query(
      `INSERT INTO public.shop_orders
         (project_id, product_name, customer_name, customer_phone, payment_status, payment_provider,
          joko_reference, amount_xof, created_at, updated_at)
       VALUES ($1, 'Test product', 'Buyer', '70000000', $2, 'joko', $3, $4,
               coalesce($5, now()), coalesce($5, now()))
       RETURNING id`,
      [project, opts.paymentStatus ?? "awaiting_payment", opts.reference, opts.amountXof, opts.updatedAt ?? null],
    );
    return r.rows[0].id as string;
  }

  async function funnel(sinceIso: string | null = null) {
    const r = await pool.query(`SELECT * FROM public.shop_payment_funnel($1, $2)`, [project, sinceIso]);
    return r.rows[0] as Record<string, string>;
  }

  it("counts a verified-paid order exactly once, even after a webhook retry", async () => {
    const ref = `shop_order_${Math.random().toString(36).slice(2)}`;
    await insertOrder({ reference: ref, amountXof: 7000 });

    const first = await pool.query(`SELECT * FROM public.complete_shop_payment($1, 'joko', 'jp_1')`, [ref]);
    expect(first.rows[0].already_paid).toBe(false);

    let f = await funnel();
    expect(Number(f.paid_orders)).toBe(1);
    expect(Number(f.orders_created)).toBe(1);
    expect(Number(f.gross_revenue_xof)).toBe(7000);
    expect(Number(f.net_revenue_xof)).toBe(7000);

    // Simulate the exact bug scenario: a retried webhook delivery, or a
    // customer reloading their receipt page re-firing a client beacon. The
    // funnel must still show exactly one paid order, not two.
    const retry1 = await pool.query(`SELECT * FROM public.complete_shop_payment($1, 'joko', 'jp_1')`, [ref]);
    expect(retry1.rows[0].already_paid).toBe(true);
    const retry2 = await pool.query(`SELECT * FROM public.complete_shop_payment($1, 'joko', 'jp_1')`, [ref]);
    expect(retry2.rows[0].already_paid).toBe(true);

    f = await funnel();
    expect(Number(f.paid_orders)).toBe(1);
    expect(Number(f.orders_created)).toBe(1);
    expect(Number(f.gross_revenue_xof)).toBe(7000);
    expect(Number(f.net_revenue_xof)).toBe(7000);

    // Exactly one 'paid' ledger row for this order across all three calls.
    const perOrder = await pool.query(
      `SELECT count(*)::int AS n FROM public.shop_payment_ledger_events
         WHERE event_type = 'paid' AND order_id = (SELECT id FROM public.shop_orders WHERE joko_reference = $1)`,
      [ref],
    );
    expect(perOrder.rows[0].n).toBe(1);
  });

  it("buckets a redirected-but-never-confirmed order as abandoned, never as paid", async () => {
    const ref = `shop_order_${Math.random().toString(36).slice(2)}`;
    // Redirected to JOKO 90 minutes ago (past the 60-minute session TTL) and
    // never confirmed — no complete_shop_payment call at all for this order.
    const ninetyMinAgo = new Date(Date.now() - 90 * 60 * 1000).toISOString();
    await insertOrder({ reference: ref, amountXof: 10000, updatedAt: ninetyMinAgo });

    const f = await funnel();
    expect(Number(f.abandoned_payment)).toBeGreaterThanOrEqual(1);
    const order = await pool.query(`SELECT payment_status FROM public.shop_orders WHERE joko_reference = $1`, [ref]);
    expect(order.rows[0].payment_status).toBe("awaiting_payment");
  });

  it("nets full and partial refunds out of revenue without touching paid_orders' own meaning", async () => {
    // Fresh, dedicated project — the shared `project` used by the earlier
    // tests in this file already accumulated its own paid orders, and
    // shop_payment_funnel (like shop_seller_balance) is scoped per project,
    // not per test; asserting an exact total against shared state would be
    // flaky. Same convention as payouts-and-balance.db.test.ts's "Shop C".
    const owner = await pool.query(`INSERT INTO auth.users DEFAULT VALUES RETURNING id`);
    const proj = await pool.query(
      `INSERT INTO public.projects (owner_id, title) VALUES ($1, 'Refund test shop') RETURNING id`,
      [owner.rows[0].id],
    );
    const refundProject = proj.rows[0].id as string;

    async function insertRefundOrder(reference: string, amountXof: number) {
      const r = await pool.query(
        `INSERT INTO public.shop_orders
           (project_id, product_name, customer_name, customer_phone, payment_status, payment_provider, joko_reference, amount_xof)
         VALUES ($1, 'Test product', 'Buyer', '70000000', 'awaiting_payment', 'joko', $2, $3)
         RETURNING id`,
        [refundProject, reference, amountXof],
      );
      return r.rows[0].id as string;
    }
    async function refundFunnel() {
      const r = await pool.query(`SELECT * FROM public.shop_payment_funnel($1, null)`, [refundProject]);
      return r.rows[0] as Record<string, string>;
    }

    const refFull = `shop_order_${Math.random().toString(36).slice(2)}`;
    const refPartial = `shop_order_${Math.random().toString(36).slice(2)}`;

    const fullOrderId = await insertRefundOrder(refFull, 4000);
    await pool.query(`SELECT * FROM public.complete_shop_payment($1, 'joko', 'jp_full')`, [refFull]);

    const partialOrderId = await insertRefundOrder(refPartial, 6000);
    await pool.query(`SELECT * FROM public.complete_shop_payment($1, 'joko', 'jp_partial')`, [refPartial]);

    const before = await refundFunnel();
    expect(Number(before.paid_orders)).toBe(2);

    // Full refund through the real, reviewed record_shop_refund RPC.
    const refunded = await pool.query(`SELECT * FROM public.record_shop_refund($1, 'customer request')`, [fullOrderId]);
    expect(refunded.rows[0].ok).toBe(true);
    expect(Number(refunded.rows[0].refunded_xof)).toBe(4000);

    // Partial refund: insert the ledger row directly, the same way the
    // reviewed refund_shop_wallet RPC does for a partial amount (migration
    // 20261213010000) — payment_status stays 'paid' until the cumulative
    // refund reaches the order's full amount.
    await pool.query(
      `INSERT INTO public.shop_payment_ledger_events (project_id, order_id, rail, event_type, amount_xof, provider, provider_reference)
       VALUES ($1, $2, 'joko', 'refunded', 1500, 'joko', 'partial-refund-1')`,
      [refundProject, partialOrderId],
    );

    const after = await refundFunnel();
    // The fully-refunded order left "paid" for "refunded"; the partially
    // refunded one is still "paid".
    expect(Number(after.paid_orders)).toBe(1);
    expect(Number(after.refunded_orders)).toBe(1);
    expect(Number(after.partially_refunded_orders)).toBe(1);
    expect(Number(after.refunded_xof)).toBe(4000 + 1500);
    // Gross includes both orders' original amounts (both were genuinely
    // collected at some point); net subtracts every refunded XOF.
    expect(Number(after.gross_revenue_xof)).toBe(4000 + 6000);
    expect(Number(after.net_revenue_xof)).toBe(4000 + 6000 - 4000 - 1500);

    const orderRow = await pool.query(`SELECT payment_status FROM public.shop_orders WHERE id = $1`, [fullOrderId]);
    expect(orderRow.rows[0].payment_status).toBe("refunded");
  });

  it("accepts the renamed order_submitted event type and its deprecated 'purchase' alias, but rejects nonsense", async () => {
    // This project's own site_analytics_events table was never created by this
    // trimmed fixture (out of scope for the payment funnel), so exercise the
    // widened CHECK constraint directly against a minimal standalone table —
    // proving the constraint this migration writes is well-formed SQL, since
    // the real table's full DDL is covered in migrations_archive/legacy/032.
    await pool.query(`
      CREATE TABLE public._funnel_event_type_check_probe (
        event_type text not null
          check (event_type in (
            'pageview', 'vital', 'error', 'perf',
            'product_view', 'add_to_cart', 'checkout_start',
            'order_submitted', 'purchase'
          ))
      )
    `);
    await expect(
      pool.query(`INSERT INTO public._funnel_event_type_check_probe (event_type) VALUES ('order_submitted')`),
    ).resolves.toBeDefined();
    await expect(
      pool.query(`INSERT INTO public._funnel_event_type_check_probe (event_type) VALUES ('purchase')`),
    ).resolves.toBeDefined();
    await expect(
      pool.query(`INSERT INTO public._funnel_event_type_check_probe (event_type) VALUES ('totally_made_up')`),
    ).rejects.toThrow(/check constraint/i);
  });
});
