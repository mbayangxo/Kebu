/**
 * Real-Postgres verification that the Stripe rail is wired through the exact
 * same, now-fixed complete_shop_payment() path every other rail uses — not a
 * parallel completion path — and that adding 'stripe' did not regress:
 *   - the cart-origin webhook/reservation fix (20261130120000_
 *     cart_checkout_skips_reservation_commit.sql): a cart-origin order paid
 *     via Stripe must complete without the "checkout reservation expired or
 *     could not be committed" exception, exactly like Paystack/Wave/JOKO.
 *   - seller balance accounting (20261103180000_shop_seller_balance_and_
 *     payouts.sql): Stripe money lands in Kebu's own Stripe account, so it
 *     must count as a Kebu-controlled rail in shop_seller_balance, the same
 *     way Paystack/Wave/Orange Money/PayPal/JOKO already do.
 *   - idempotent replay: a duplicate webhook delivery must not double-pay,
 *     double-insert the ledger, or double-count the balance.
 *   - the single-item ("buy now") reservation path still hard-fails on a
 *     genuinely expired reservation, for Stripe exactly as for every other
 *     rail (this migration never touches that failure mode).
 *
 * Mirrors tests/shop/cart-webhook-payment-completion.db.test.ts's real
 * (non-stubbed) reservation machinery on purpose — that is the only way to
 * actually exercise the interaction this slice depends on.
 *
 * Required env var: DATABASE_URL (admin postgres:// URL). Self-skips otherwise.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { randomUUID } from "crypto";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
// @ts-expect-error — @types/pg not in devDependencies; pg itself is present
import { Pool, type PoolClient } from "pg";

const ADMIN_URL = process.env.DATABASE_URL;
const SKIP = !ADMIN_URL;

const DB_NAME = `_kebtest_stripe_webhook_${Math.random().toString(36).slice(2, 10)}`;
const REPO_ROOT = join(__dirname, "../..");
const sql = (p: string) => readFileSync(join(REPO_ROOT, p), "utf8");

function disposableDbUrl(adminUrl: string): string {
  return adminUrl.replace(/\/[^/?]+(\?.*)?$/, `/${DB_NAME}$1`);
}

let adminPool: Pool;
let pool: Pool;
let c: PoolClient;
let projectId: string;

async function createCartOrder(productId: string, orderNumber: string, paymentPreference: string, quantity = 2) {
  const attemptId = randomUUID();
  const fingerprint = "a".repeat(64);
  const order = {
    project_id: projectId, product_id: productId, product_name: "Repro Product", price_label: "1000 XOF",
    quantity, customer_name: "Buyer", customer_phone: "70000000", status: "pending", channel: "whatsapp",
    order_number: orderNumber, payment_preference: paymentPreference, amount_xof: quantity * 1000,
  };
  const items = [{
    product_id: productId, quantity, product_name: "Repro Product", price_label: "1000 XOF",
    price_xof: 1000, line_amount_xof: quantity * 1000, sort_order: 0,
  }];
  const res = await c.query(
    `select public.create_shop_cart_atomic($1,$2,$3,$4,null,null,null,null) as result`,
    [attemptId, fingerprint, JSON.stringify(order), JSON.stringify(items)],
  );
  return res.rows[0].result as { id: string; order_number: string; replayed: boolean };
}

async function newProduct(stock = 10) {
  const row = await c.query(
    `INSERT INTO public.project_products (project_id, is_active, track_stock, stock_qty) VALUES ($1, true, true, $2) RETURNING id`,
    [projectId, stock],
  );
  return row.rows[0].id as string;
}

async function orderPaymentState(orderId: string) {
  const o = await c.query(`select payment_status, status from public.shop_orders where id=$1`, [orderId]);
  const ledger = await c.query(
    `select rail, currency, count(*)::int as n, sum(amount_xof)::int as total from public.shop_payment_ledger_events where order_id=$1 and event_type='paid' group by rail, currency`,
    [orderId],
  );
  return { order: o.rows[0], ledgerRows: ledger.rows };
}

describe.skipIf(SKIP)("Stripe rail completes payment through the shared complete_shop_payment path (real Postgres)", () => {
  beforeAll(async () => {
    adminPool = new Pool({ connectionString: ADMIN_URL, max: 2 });
    await adminPool.query(`CREATE DATABASE "${DB_NAME}"`);
    pool = new Pool({ connectionString: disposableDbUrl(ADMIN_URL!), max: 6 });
    c = await pool.connect();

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
      )`);
    await c.query(`ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY`);
    await c.query(`CREATE POLICY "Owners read own projects" ON public.projects FOR SELECT USING (owner_id = auth.uid())`);
    await c.query(`GRANT SELECT ON public.projects TO authenticated`);
    await c.query(`
      CREATE OR REPLACE FUNCTION public.set_updated_at() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END; $$`);

    await c.query(`
      CREATE TABLE public.project_products (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
        is_active boolean NOT NULL DEFAULT true,
        track_stock boolean NOT NULL DEFAULT true,
        stock_qty integer,
        updated_at timestamptz NOT NULL DEFAULT now(),
        has_variants boolean NOT NULL DEFAULT false
      )`);
    await c.query(`
      CREATE TABLE public.project_product_variants (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        project_id uuid, product_id uuid, is_active boolean, stock_qty integer
      )`);
    await c.query(`
      CREATE TABLE public.shop_discount_codes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid, code text, percent_off integer,
        is_active boolean, starts_at timestamptz, ends_at timestamptz, max_uses integer, uses_count integer DEFAULT 0, updated_at timestamptz
      )`);
    await c.query(`
      CREATE TABLE public.shop_gift_cards (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid, code text, balance_xof integer,
        status text, expires_at timestamptz, updated_at timestamptz
      )`);

    // Real shop_orders DDL (039 + 051), same approach as the other real-Postgres Shop tests.
    await c.query(sql("supabase/migrations_archive/legacy/039_shop_orders.sql"));
    await c.query(`ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS amount_xof integer`);
    await c.query(`ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS joko_reference text`);
    await c.query(`ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS joko_payment_id text`);
    await c.query(sql("supabase/migrations_archive/legacy/051_shop_payment_providers.sql"));
    await c.query(`ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS payment_preference text`);
    await c.query(`ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS payment_status text DEFAULT 'unpaid'`);
    await c.query(`ALTER TABLE public.shop_orders ADD CONSTRAINT shop_orders_payment_status_check CHECK (payment_status IS NULL OR payment_status IN ('unpaid', 'awaiting_payment', 'paid', 'failed'))`);

    await c.query(sql("supabase/migrations_archive/legacy/046_shop_cart_order_items.sql"));
    await c.query(`ALTER TABLE public.shop_order_items ADD COLUMN IF NOT EXISTS variant_id uuid, ADD COLUMN IF NOT EXISTS variant_name text`);
    await c.query(`ALTER TABLE public.shop_orders
      ADD COLUMN IF NOT EXISTS order_number text,
      ADD COLUMN IF NOT EXISTS gift_public_id text,
      ADD COLUMN IF NOT EXISTS discount_code text,
      ADD COLUMN IF NOT EXISTS discount_percent integer,
      ADD COLUMN IF NOT EXISTS gift_card_code text,
      ADD COLUMN IF NOT EXISTS gift_card_amount_xof integer`);

    await c.query(`
      CREATE TABLE public.shop_digital_downloads (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id uuid NOT NULL REFERENCES public.shop_orders(id) ON DELETE CASCADE,
        project_id uuid, product_id uuid, file_path text, file_name text, token text,
        expires_at timestamptz, download_count integer NOT NULL DEFAULT 0, max_downloads integer NOT NULL DEFAULT 1
      )`);
    await c.query(`
      CREATE TABLE public.email_flow_enrollments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        status text NOT NULL DEFAULT 'active',
        next_step_at timestamptz NOT NULL DEFAULT now()
      )`);

    await c.query(sql("docs/migrations-to-apply/068_shop_payment_ledger.sql"));

    // Real reservation machinery (not stubbed) — needed to prove the fixed
    // NULL-vs-false contract actually holds for the new rail too.
    await c.query(sql("supabase/migrations_archive/legacy/101_security_remediation_atomic_commerce.sql"));

    // Real date-based migrations, in chronological order — ending with this
    // slice's own migration, on top of the already-fixed reservation gap.
    await c.query(sql("supabase/migrations/20260920012000_complete_shop_payment_atomically.sql"));
    await c.query(sql("supabase/migrations/20261021214459_verified_wave_settlement.sql"));
    await c.query(sql("supabase/migrations/20261103180000_shop_seller_balance_and_payouts.sql"));
    await c.query(sql("supabase/migrations/20261103181000_complete_shop_payment_joko_atomic.sql"));
    await c.query(sql("supabase/migrations/20261106025421_kebu_qa_restore_checkout_reservation_columns.sql"));
    await c.query(sql("supabase/migrations/20261106060000_restore_product_stock_atomic_functions.sql"));
    await c.query(sql("supabase/migrations/20261120060705_shop_cart_atomic_order.sql"));
    await c.query(sql("supabase/migrations/20261120202038_shop_cart_recovery.sql"));
    await c.query(sql("supabase/migrations/20261130120000_cart_checkout_skips_reservation_commit.sql"));
    await c.query(sql("supabase/migrations/20261201000000_shop_stripe_payment_rail.sql"));

    await c.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role`);
    await c.query(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated`);

    const owner = await c.query(`INSERT INTO auth.users DEFAULT VALUES RETURNING id`);
    const proj = await c.query(`INSERT INTO public.projects (owner_id, title) VALUES ($1, 'Stripe Webhook Shop') RETURNING id`, [owner.rows[0].id]);
    projectId = proj.rows[0].id;

    await c.query(`SET ROLE service_role`);
  }, 30_000);

  afterAll(async () => {
    await c?.release();
    await pool?.end();
    await adminPool?.query(`DROP DATABASE IF EXISTS "${DB_NAME}"`).catch(() => {});
    await adminPool?.end();
  });

  it("payment_provider check constraint now accepts 'stripe'", async () => {
    const productId = await newProduct();
    const insert = await c.query(
      `INSERT INTO public.shop_orders (project_id, product_id, product_name, quantity, customer_name, customer_phone, status, payment_status, payment_provider, provider_reference, amount_xof)
       VALUES ($1,$2,'Stripe constraint check',1,'Buyer','70000002','pending','awaiting_payment','stripe',$3,1000) RETURNING id`,
      [projectId, productId, `stripe_constraint_${randomUUID()}`],
    );
    expect(insert.rows[0].id).toBeTruthy();
  });

  it("shop_kebu_controlled_rails() includes 'stripe'", async () => {
    const res = await c.query(`select public.shop_kebu_controlled_rails() as rails`);
    expect(res.rows[0].rails).toContain("stripe");
  });

  it("Stripe webhook completes a cart-origin order through complete_shop_payment: no exception, paid once, XOF ledger + balance credited, idempotent replay", async () => {
    const productId = await newProduct();
    const cart = await createCartOrder(productId, "CART-STRIPE-REG", "stripe");
    expect(cart.replayed).toBe(false);
    const reference = `shop_stripe_${cart.id}`;
    await c.query(
      `UPDATE public.shop_orders SET payment_status='awaiting_payment', payment_provider='stripe', provider_reference=$2 WHERE id=$1`,
      [cart.id, reference],
    );

    const first = await c.query(`select * from public.complete_shop_payment($1,$2,$3,$4,$5,$6)`, [
      reference, "stripe", "pi_test_1", cart.id, projectId, 2000,
    ]);
    expect(first.rows[0]).toMatchObject({ order_id: cart.id, project_id: projectId, already_paid: false });

    const afterFirst = await orderPaymentState(cart.id);
    expect(afterFirst.order).toEqual({ payment_status: "paid", status: "contacted" });
    expect(afterFirst.ledgerRows).toEqual([{ rail: "stripe", currency: "XOF", n: 1, total: 2000 }]);

    // The internal ledger/balance currency stays XOF (the catalog currency Kebu
    // owes the seller in) even though the real customer-facing charge was USD —
    // same convention every other rail already uses.
    const balance = await c.query(`select * from public.shop_seller_balance($1)`, [projectId]);
    expect(Number(balance.rows[0].available_xof)).toBeGreaterThanOrEqual(2000);

    // Idempotent replay (duplicate webhook delivery) — must not throw, must
    // report already_paid, must not double-insert the ledger or double-credit.
    const replay = await c.query(`select * from public.complete_shop_payment($1,$2,$3,$4,$5,$6)`, [
      reference, "stripe", "pi_test_1", cart.id, projectId, 2000,
    ]);
    expect(replay.rows[0]).toMatchObject({ order_id: cart.id, project_id: projectId, already_paid: true });
    expect((await orderPaymentState(cart.id)).ledgerRows).toEqual([{ rail: "stripe", currency: "XOF", n: 1, total: 2000 }]);
  });

  it("Stripe webhook completes a single-item (buy-now) reservation order, same as every other rail", async () => {
    const productId = await newProduct();
    const order = await c.query(
      `INSERT INTO public.shop_orders (project_id, product_id, product_name, quantity, customer_name, customer_phone, status, payment_status, payment_provider, provider_reference, amount_xof)
       VALUES ($1,$2,'Single item',1,'Buyer','70000003','pending','awaiting_payment','stripe',$3,1000) RETURNING id`,
      [projectId, productId, `single_stripe_ref_${randomUUID()}`],
    );
    const orderId = order.rows[0].id;
    const reference = (await c.query(`select provider_reference from public.shop_orders where id=$1`, [orderId])).rows[0].provider_reference;

    const reserved = await c.query(`select public.reserve_shop_checkout($1,$2,$3,1,null,20) as ok`, [orderId, projectId, productId]);
    expect(reserved.rows[0].ok).toBe(true);

    const first = await c.query(`select * from public.complete_shop_payment($1,$2,$3,$4,$5,$6)`, [
      reference, "stripe", "pi_test_2", orderId, projectId, 1000,
    ]);
    expect(first.rows[0]).toMatchObject({ order_id: orderId, project_id: projectId, already_paid: false });

    const state = await orderPaymentState(orderId);
    expect(state.order).toEqual({ payment_status: "paid", status: "contacted" });
    expect(state.ledgerRows).toEqual([{ rail: "stripe", currency: "XOF", n: 1, total: 1000 }]);
  });

  it("regression guard: a genuinely expired single-item reservation still hard-fails for Stripe too", async () => {
    const productId = await newProduct();
    const order = await c.query(
      `INSERT INTO public.shop_orders (project_id, product_id, product_name, quantity, customer_name, customer_phone, status, payment_status, payment_provider, provider_reference, amount_xof)
       VALUES ($1,$2,'Single item expired',1,'Buyer','70000004','pending','awaiting_payment','stripe',$3,1000) RETURNING id`,
      [projectId, productId, `single_stripe_expired_${randomUUID()}`],
    );
    const orderId = order.rows[0].id;
    const reference = (await c.query(`select provider_reference from public.shop_orders where id=$1`, [orderId])).rows[0].provider_reference;

    const reserved = await c.query(`select public.reserve_shop_checkout($1,$2,$3,1,null,20) as ok`, [orderId, projectId, productId]);
    expect(reserved.rows[0].ok).toBe(true);
    await c.query(`UPDATE public.shop_checkout_reservations SET expires_at = now() - interval '1 minute' WHERE order_id = $1`, [orderId]);

    await expect(
      c.query(`select * from public.complete_shop_payment($1,$2,$3,$4,$5,$6)`, [reference, "stripe", "pi_test_x", orderId, projectId, 1000]),
    ).rejects.toThrow(/checkout reservation expired or could not be committed/);

    const state = await orderPaymentState(orderId);
    expect(state.order).toEqual({ payment_status: "awaiting_payment", status: "pending" });
    expect(state.ledgerRows).toEqual([]);
  });
});
