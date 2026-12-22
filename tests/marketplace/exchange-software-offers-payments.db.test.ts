/**
 * Regression coverage for the Exchange software-offers payment gap: the UI
 * used to say outright "Acceptance records interest only. No payment is
 * taken and software access stays off." This drives the real migrations
 * (20261129060000 + 20261201130000) against real Postgres and proves, at
 * the database layer that every webhook and server action ultimately calls
 * into:
 *
 *  - a PAID offer's acceptance never grants access by itself (requirement:
 *    access only after a verified payment confirms it, never optimistically);
 *  - a FREE offer's acceptance grants access immediately and durably, with
 *    the price forced to 0 regardless of whatever was typed;
 *  - a confirmed payment (exchange_mark_software_offer_paid, the function
 *    every PSP webhook calls through lib/payments/mark-purchase-paid.ts)
 *    grants access exactly once and writes exactly one ledger row, even
 *    when the webhook delivery is replayed;
 *  - a failed/declined payment (exchange_mark_software_offer_failed) never
 *    grants access, and the buyer can retry with a fresh reference.
 *
 * Required env var: DATABASE_URL (admin postgres:// URL, a role with
 * CREATEDB). Self-skips otherwise — see tests/shop/cart-webhook-payment-
 * completion.db.test.ts for the same pattern.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { randomUUID } from "crypto";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
// @ts-expect-error — @types/pg not in devDependencies; pg itself is present
import { Pool, type PoolClient } from "pg";

const ADMIN_URL = process.env.DATABASE_URL;
const SKIP = !ADMIN_URL;

const DB_NAME = `_kebtest_exchange_sw_pay_${Math.random().toString(36).slice(2, 10)}`;
const REPO_ROOT = join(__dirname, "../..");
const sql = (p: string) => readFileSync(join(REPO_ROOT, p), "utf8");

function disposableDbUrl(adminUrl: string): string {
  return adminUrl.replace(/\/[^/?]+(\?.*)?$/, `/${DB_NAME}$1`);
}

let adminPool: Pool;
let pool: Pool;
let c: PoolClient;

const SELLER = "00000000-0000-4000-8000-000000000001";
const BUYER = "00000000-0000-4000-8000-000000000002";
const SELLER_FOUNDER = "00000000-0000-4000-8000-0000000000a1";
const BUYER_FOUNDER = "00000000-0000-4000-8000-0000000000a2";

async function asUser(userId: string) {
  await c.query(`select set_config('test.uid', $1, false)`, [userId]);
}

async function offerSoftware(opts: { company: string; recipient: string; title: string; monthly: number; free: boolean }) {
  const res = await c.query(
    `select exchange_offer_software($1,$2,$3,$4,'Support included, cancel anytime.',$5) as id`,
    [opts.company, opts.recipient, opts.title, opts.monthly, opts.free],
  );
  return res.rows[0].id as string;
}

async function offerRow(offerId: string) {
  const res = await c.query(
    `select state, is_free, payment_status, payment_provider, provider_reference, provider_payment_id, access_granted_at, monthly_xof
       from public.exchange_software_offers where id=$1`,
    [offerId],
  );
  return res.rows[0];
}

async function ledgerRows(offerId: string) {
  const res = await c.query(
    `select rail, event_type, amount_xof, provider, provider_reference from public.exchange_software_payment_ledger where offer_id=$1 order by created_at`,
    [offerId],
  );
  return res.rows;
}

describe.skipIf(SKIP)("Exchange software offers — real payment + access grant (real Postgres)", () => {
  beforeAll(async () => {
    adminPool = new Pool({ connectionString: ADMIN_URL, max: 2 });
    await adminPool.query(`CREATE DATABASE "${DB_NAME}"`);
    pool = new Pool({ connectionString: disposableDbUrl(ADMIN_URL!), max: 4 });
    c = await pool.connect();

    await c.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);
    await c.query(`CREATE SCHEMA IF NOT EXISTS auth`);
    await c.query(`
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$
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

    // Minimal real-enough businesses/business_members — exactly the schema
    // scripts/test-private-software-offers.mjs already validates the base
    // migration against.
    await c.query(`CREATE TABLE public.businesses (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), public_kebu_id text UNIQUE, legal_name text)`);
    await c.query(`CREATE TABLE public.business_members (business_id uuid, user_id uuid, status text, role text)`);
    await c.query(`GRANT SELECT ON public.business_members TO authenticated, service_role`);
    await c.query(`GRANT SELECT, INSERT ON public.businesses TO authenticated, service_role`);

    await c.query(sql("supabase/migrations/20261129060000_exchange_private_software_offers.sql"));
    await c.query(sql("supabase/migrations/20261201130000_exchange_software_offers_payments.sql"));

    await c.query(`INSERT INTO public.businesses (id, public_kebu_id, legal_name) VALUES ($1,'KEBU-SELLER','Seller Biz'), ($2,'KEBU-BUYER','Buyer Biz')`, [SELLER, BUYER]);
    await c.query(
      `INSERT INTO public.business_members (business_id, user_id, status, role) VALUES ($1,$2,'active','founder'), ($3,$4,'active','founder')`,
      [SELLER, SELLER_FOUNDER, BUYER, BUYER_FOUNDER],
    );
  }, 30_000);

  afterAll(async () => {
    await c?.release();
    await pool?.end();
    await adminPool?.query(`DROP DATABASE IF EXISTS "${DB_NAME}"`).catch(() => {});
    await adminPool?.end();
  });

  it("a free offer grants access the moment it's accepted, with the price forced to 0 regardless of what was typed", async () => {
    await asUser(SELLER_FOUNDER);
    // Someone typed a nonzero price but also checked "free" — free must win, never a silent charge.
    const offerId = await offerSoftware({ company: SELLER, recipient: "KEBU-BUYER", title: "Free Tier App " + randomUUID(), monthly: 9999, free: true });

    let row = await offerRow(offerId);
    expect(row).toMatchObject({ state: "offered", is_free: true, monthly_xof: 0, payment_status: "unpaid", access_granted_at: null });

    await asUser(BUYER_FOUNDER);
    await c.query(`select exchange_decide_software($1,$2,'accepted')`, [BUYER, offerId]);

    row = await offerRow(offerId);
    expect(row.state).toBe("accepted");
    expect(row.payment_status).toBe("paid");
    expect(row.payment_provider).toBe("free");
    expect(row.access_granted_at).not.toBeNull();
    expect(await ledgerRows(offerId)).toEqual([]); // free access is not a "payment" — no ledger event, no PSP ever contacted
  });

  it("a paid offer's acceptance never grants access by itself — only exchange_mark_software_offer_paid (the webhook path) does, exactly once", async () => {
    await asUser(SELLER_FOUNDER);
    const offerId = await offerSoftware({ company: SELLER, recipient: "KEBU-BUYER", title: "Paid App " + randomUUID(), monthly: 5000, free: false });

    await asUser(BUYER_FOUNDER);
    const reference = `exsw-test-${randomUUID()}`;
    const claimed = await c.query(`select * from exchange_accept_paid_software_offer($1,$2,$3)`, [BUYER, offerId, reference]);
    expect(claimed.rows[0]).toMatchObject({ seller: SELLER, buyer: BUYER, monthly_xof: 5000 });

    // Accepted, awaiting payment — access must NOT be granted yet.
    let row = await offerRow(offerId);
    expect(row).toMatchObject({ state: "accepted", payment_status: "awaiting_payment", access_granted_at: null });
    expect(await ledgerRows(offerId)).toEqual([]);

    // The webhook confirms payment (service-role only, same function every
    // Paystack/Stripe webhook calls through lib/payments/mark-purchase-paid.ts).
    const paid = await c.query(`select * from exchange_mark_software_offer_paid($1,$2,$3)`, [reference, "pay_abc123", "card"]);
    expect(paid.rows[0]).toMatchObject({ offer_id: offerId, seller: SELLER, buyer: BUYER, already_paid: false });

    row = await offerRow(offerId);
    expect(row.payment_status).toBe("paid");
    expect(row.payment_provider).toBe("card");
    expect(row.provider_payment_id).toBe("pay_abc123");
    expect(row.access_granted_at).not.toBeNull();

    const ledger = await ledgerRows(offerId);
    expect(ledger).toEqual([{ rail: "card", event_type: "paid", amount_xof: 5000, provider: "card", provider_reference: reference }]);

    // Idempotent replay — the exact same webhook delivered twice must not
    // double-grant, double-write the ledger, or throw.
    const replay = await c.query(`select * from exchange_mark_software_offer_paid($1,$2,$3)`, [reference, "pay_abc123", "card"]);
    expect(replay.rows[0]).toMatchObject({ offer_id: offerId, already_paid: true });
    expect(await ledgerRows(offerId)).toHaveLength(1);
  });

  it("a declined/failed payment never grants access, and the buyer can retry with a fresh reference", async () => {
    await asUser(SELLER_FOUNDER);
    const offerId = await offerSoftware({ company: SELLER, recipient: "KEBU-BUYER", title: "Retry App " + randomUUID(), monthly: 7000, free: false });

    await asUser(BUYER_FOUNDER);
    const firstReference = `exsw-test-${randomUUID()}`;
    await c.query(`select exchange_accept_paid_software_offer($1,$2,$3)`, [BUYER, offerId, firstReference]);

    await c.query(`select exchange_mark_software_offer_failed($1,$2)`, [firstReference, "card_declined"]);

    let row = await offerRow(offerId);
    expect(row.payment_status).toBe("failed");
    expect(row.access_granted_at).toBeNull();
    expect(await ledgerRows(offerId)).toEqual([
      { rail: "manual", event_type: "failed", amount_xof: 7000, provider: "", provider_reference: firstReference },
    ]);

    // Retry: a fresh reference claims the same offer again.
    const secondReference = `exsw-test-${randomUUID()}`;
    const retried = await c.query(`select * from exchange_accept_paid_software_offer($1,$2,$3)`, [BUYER, offerId, secondReference]);
    expect(retried.rows[0]).toMatchObject({ buyer: BUYER, monthly_xof: 7000 });
    row = await offerRow(offerId);
    expect(row.payment_status).toBe("awaiting_payment");
    expect(row.provider_reference).toBe(secondReference);
    expect(row.access_granted_at).toBeNull();

    // This time it succeeds.
    await c.query(`select exchange_mark_software_offer_paid($1,$2,$3)`, [secondReference, "pay_retry_1", "card"]);
    row = await offerRow(offerId);
    expect(row.payment_status).toBe("paid");
    expect(row.access_granted_at).not.toBeNull();
  });

  it("a paid offer cannot be granted access through the free/decide path (DB-level guard against optimistic access)", async () => {
    await asUser(SELLER_FOUNDER);
    const offerId = await offerSoftware({ company: SELLER, recipient: "KEBU-BUYER", title: "Guard App " + randomUUID(), monthly: 3000, free: false });

    await asUser(BUYER_FOUNDER);
    await expect(c.query(`select exchange_decide_software($1,$2,'accepted')`, [BUYER, offerId])).rejects.toThrow(
      /Paid offers must be accepted through the payment flow/,
    );
    const row = await offerRow(offerId);
    expect(row).toMatchObject({ state: "offered", payment_status: "unpaid", access_granted_at: null });
  });

  it("the price check constraint still rejects a non-free offer with a zero or negative price", async () => {
    await asUser(SELLER_FOUNDER);
    await expect(offerSoftware({ company: SELLER, recipient: "KEBU-BUYER", title: "Invalid App " + randomUUID(), monthly: 0, free: false })).rejects.toThrow();
  });

  it("exchange_mark_software_offer_paid is a no-op (no row, no error) for a reference nothing claimed", async () => {
    const res = await c.query(`select * from exchange_mark_software_offer_paid($1,null,null)`, [`exsw-never-${randomUUID()}`]);
    expect(res.rows).toEqual([]);
  });
});
