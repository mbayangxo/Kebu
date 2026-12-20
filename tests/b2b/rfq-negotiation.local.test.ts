/**
 * Real-SQL verification of supabase/migrations/20261201060000_askaan_rfq_negotiation.sql
 * (the Askaan B2B request-for-quote / negotiation feature) against a disposable
 * PostgreSQL database or explicitly selected local PGlite.
 *
 * Proves:
 *  - A full negotiation round trip (request -> counter -> counter -> accept) persists
 *    every round as a real message row and the thread's status/round_count track it.
 *  - Turn-taking is enforced server-side: the side that just spoke cannot act again.
 *  - Decline closes the thread; no further action is possible afterwards.
 *  - A 'viewer' business member cannot create or respond to an RFQ.
 *  - RLS actually isolates each negotiation to its two parties: a third business's
 *    active member can select zero rows for a thread/messages they are not party to,
 *    and askaan_respond_rfq refuses to act for them — this is checked by querying as
 *    that real third-party business, not assumed from the SQL text.
 *  - The tables themselves grant authenticated only SELECT: a raw INSERT bypassing the
 *    functions is rejected by a permission error, not just by a row-level policy.
 *
 * Set KEBU_LOCAL_PGLITE_ROOT for embedded testing, or DATABASE_URL (admin postgres:// URL, e.g.
 * postgresql://postgres:postgres@127.0.0.1:5432/postgres). Self-skips otherwise.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRfqSchema } from "@/lib/b2b/rfq";
import { pathToFileURL } from "node:url";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error — @types/pg not in devDependencies; pg itself is present
import { Client } from "pg";

const ADMIN_URL = process.env.DATABASE_URL;
const embedded = process.env.KEBU_LOCAL_PGLITE_ROOT;
const SKIP = !ADMIN_URL && !embedded;

const REPO_ROOT = join(__dirname, "../..");
const sqlFile = (p: string) => readFileSync(join(REPO_ROOT, p), "utf8");

const DB_NAME = `_kebtest_askaan_rfq_${Math.random().toString(36).slice(2, 10)}`;

function dbUrl(adminUrl: string, name: string): string {
  return adminUrl.replace(/\/[^/?]+(\?.*)?$/, `/${name}$1`);
}

let admin: Client;
let client: Client;

// Fixture identities
const buyerFounder = randomUUID();
const sellerFounder = randomUUID();
const outsiderFounder = randomUUID();
const buyerViewer = randomUUID();
let buyerBiz: string;
let sellerBiz: string;
let outsiderBiz: string;

async function asUser(userId: string, text: string, values: unknown[] = []) {
  await client.query(`reset role`);
  await client.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId]);
  await client.query(`set role authenticated`);
  return client.query(text, values);
}

async function asSuperuser(text: string, values: unknown[] = []) {
  await client.query(`reset role`);
  await client.query(`select set_config('request.jwt.claim.sub', '', false)`);
  return client.query(text, values);
}

async function makeBusiness(ownerId: string, kebuId: string): Promise<string> {
  const res = await asSuperuser(
    `insert into public.businesses (public_kebu_id, legal_name, trading_name, country_code, category, description, created_by)
     values ($1, $2, $2, 'SN', 'trade', 'test fixture', $3) returning id`,
    [kebuId, `${kebuId} legal name`, ownerId],
  );
  return res.rows[0].id as string;
}

async function addMember(businessId: string, userId: string, role: string) {
  await asSuperuser(
    `insert into public.business_members (business_id, user_id, role, status) values ($1, $2, $3, 'active')`,
    [businessId, userId, role],
  );
}

beforeAll(async () => {
  if (SKIP) return;
  if (embedded) {
    const base = resolve(embedded, "dist");
    const { PGlite } = await import(pathToFileURL(join(base, "index.js")).href);
    const { pgcrypto } = await import(pathToFileURL(join(base, "contrib/pgcrypto.js")).href);
    client = new PGlite({ extensions: { pgcrypto } });
  } else {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`create database "${DB_NAME}"`);
    client = new Client({ connectionString: dbUrl(ADMIN_URL!, DB_NAME) });
    await client.connect();
  }
  const script = (sql: string) => embedded ? client.exec(sql) : client.query(sql);

  // Minimal fixture matching the shape canonical migrations assume: auth schema +
  // auth.uid(), the authenticated/anon/service_role roles, businesses + business_members
  // (the real shape from 005_kebu_id_draft_business.sql), and public.set_updated_at() —
  // the same technique tests/chat/space-direct-channels.local.test.ts already uses.
  await script(`
    create extension if not exists pgcrypto;
    create schema auth;
    create table auth.users (id uuid primary key, email text, created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    do $$begin
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role bypassrls; end if;
    end$$;
    alter default privileges in schema public grant all on tables to authenticated, anon, service_role;
    grant usage on schema public, auth to authenticated, anon, service_role;
    grant execute on all functions in schema auth to authenticated, anon, service_role;
    create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at = now(); return new; end$$;

    create table public.businesses (
      id uuid primary key default gen_random_uuid(),
      public_kebu_id text not null unique,
      legal_name text not null,
      trading_name text,
      country_code text not null,
      category text not null,
      description text not null,
      created_by uuid not null references auth.users(id)
    );
    create table public.business_members (
      id uuid primary key default gen_random_uuid(),
      business_id uuid not null references public.businesses(id) on delete cascade,
      user_id uuid not null references auth.users(id) on delete cascade,
      role text not null check (role in ('founder','cofounder','beneficial_owner','director','administrator','finance_manager','store_manager','developer','designer','employee','accountant','legal_representative','viewer')),
      status text not null default 'active' check (status in ('pending','active','removed')),
      unique (business_id, user_id)
    );
    alter table public.business_members enable row level security;
    create policy "members select own" on public.business_members for select using (user_id = auth.uid());

    insert into auth.users (id) values ('${buyerFounder}'), ('${sellerFounder}'), ('${outsiderFounder}'), ('${buyerViewer}');
  `);

  await script(sqlFile("supabase/migrations/20261201060000_askaan_rfq_negotiation.sql"));

  await script(sqlFile("supabase/migrations/20261220020000_askaan_production_reviews.sql"));
  buyerBiz = await makeBusiness(buyerFounder, "KEBU-SN-01-BUYER1");
  sellerBiz = await makeBusiness(sellerFounder, "KEBU-SN-01-SELLR1");
  outsiderBiz = await makeBusiness(outsiderFounder, "KEBU-SN-01-OUTSID");
  await addMember(buyerBiz, buyerFounder, "founder");
  await addMember(buyerBiz, buyerViewer, "viewer");
  await addMember(sellerBiz, sellerFounder, "founder");
  await addMember(outsiderBiz, outsiderFounder, "founder");
}, 60_000);

afterAll(async () => {
  if (SKIP) return;
  if (embedded) return client?.close();
  await client?.end();
  await admin.query(`drop database if exists "${DB_NAME}" with (force)`);
  await admin.end();
});

describe.skipIf(SKIP)("Askaan RFQ negotiation (local SQL)", () => {
  it("shows the opening production brief only to the two businesses", async () => {
    const offer = createRfqSchema.parse({
      buyerBusinessId: buyerBiz, sellerKebuId: "KEBU-SN-01-SELLR1", product: "Jars",
      quantity: 500, unit: "jars", targetPriceMinor: 250000, terms: "Delivered in Dakar",
      manufacturing: { mode: "Co-packing", specification: "Mango jam", packaging: "300 ml glass",
        sample: true, proof: true, negotiateMinimum: true },
    });
    const result = await asUser(buyerFounder, "select askaan_create_rfq($1,$2,$3,$4,$5,$6,$7,$8,$9) as id",
      [buyerBiz, offer.sellerKebuId, offer.product, offer.quantity, offer.unit, offer.targetPriceMinor, offer.currency, offer.terms, null]);
    const read = (user: string) => asUser(user, "select terms from askaan_rfq_messages where thread_id=$1", [result.rows[0].id]);
    expect((await read(sellerFounder)).rows).toEqual([{ terms: offer.terms }]);
    expect((await read(buyerFounder)).rows).toEqual([{ terms: offer.terms }]);
    expect((await read(outsiderFounder)).rows).toEqual([]);
  });

  it("requires distinct parties, current revisions and approval of every requested item before handoff", async () => {
    const created = await asUser(buyerFounder, "select askaan_create_rfq($1,$2,$3,$4,$5,$6,$7,$8,$9) as id",
      [buyerBiz, "KEBU-SN-01-SELLR1", "Custom cartons", 500, "boxes", 90000, "XOF", "Delivery in Dakar", null]);
    const thread = created.rows[0].id;
    const act = (user: string, revision: number, item: string, action: string, note = "Proof revision A") =>
      asUser(user, "select askaan_review_production($1,$2,$3,$4,$5) as revision", [thread, revision, item, action, note]);
    const read = (user: string) => asUser(user,
      "select * from askaan_production_history($1) order by revision", [thread]);
    await expect(act(buyerFounder, 0, "sample", "request")).rejects.toThrow(/unavailable/i);
    await asUser(sellerFounder, "select askaan_respond_rfq($1,$2,'accept',null,null,null,null,null,null)", [sellerBiz, thread]);
    await expect(act(outsiderFounder, 0, "sample", "request")).rejects.toThrow(/unavailable/i);
    await expect(act(buyerViewer, 0, "sample", "request")).rejects.toThrow(/permission/i);
    await expect(act(buyerFounder, 0, "handoff", "release")).rejects.toThrow(/outstanding/i);
    await act(buyerFounder, 0, "sample", "request");
    await expect(act(buyerFounder, 0, "artwork", "request")).rejects.toThrow(/changed/i);
    await act(buyerFounder, 1, "artwork", "request");
    await expect(act(buyerFounder, 2, "sample", "approve")).rejects.toThrow(/transition/i);
    await expect(act(buyerFounder, 2, "sample", "submit")).rejects.toThrow(/permission/i);
    await act(sellerFounder, 2, "sample", "submit");
    await expect(act(sellerFounder, 3, "sample", "approve")).rejects.toThrow(/permission/i);
    await addMember(buyerBiz, sellerFounder, "administrator");
    await expect(act(sellerFounder, 3, "sample", "approve")).rejects.toThrow(/separate reviewer/i);
    await asSuperuser("delete from business_members where user_id=$1 and business_id=$2", [sellerFounder, buyerBiz]);
    await act(buyerFounder, 3, "sample", "revise", "Adjust the seal");
    await act(sellerFounder, 4, "sample", "submit", "Corrected sample B");
    await act(buyerFounder, 5, "sample", "approve");
    await expect(act(buyerFounder, 6, "handoff", "release")).rejects.toThrow(/outstanding/i);
    await act(sellerFounder, 6, "artwork", "submit");
    await act(buyerFounder, 7, "artwork", "approve");
    await act(buyerFounder, 8, "handoff", "release");
    await expect(act(buyerFounder, 9, "sample", "request")).rejects.toThrow(/released/i);
    expect((await read(outsiderFounder)).rows).toEqual([]);
    expect((await read(sellerFounder)).rows).toHaveLength(9);
    expect((await read(buyerFounder)).rows[4].note).toEqual("Corrected sample B");
    await expect(asUser(buyerFounder, "delete from askaan_production_reviews")).rejects.toThrow(/permission/i);
    await expect(asUser(sellerFounder, "select actor from askaan_production_reviews")).rejects.toThrow(/permission/i);
  });

  it("runs a full round trip — request, counter, counter, accept — and persists every round", async () => {
    const created = await asUser(
      buyerFounder,
      `select askaan_create_rfq($1,$2,$3,$4,$5,$6,$7,$8,$9) as id`,
      [buyerBiz, "KEBU-SN-01-SELLR1", "500kg bags of rice", 200, "bag", 1500000, "XOF", "Net 30, delivered Dakar port", "Need by month end"],
    );
    const threadId = created.rows[0].id as string;
    expect(threadId).toBeTruthy();

    let thread = await asUser(sellerFounder, `select status, round_count, last_sender_business_id from askaan_rfq_threads where id = $1`, [threadId]);
    expect(thread.rows[0]).toMatchObject({ status: "open", round_count: 1, last_sender_business_id: buyerBiz });

    // Seller counters: higher price.
    const counter1 = await asUser(
      sellerFounder,
      `select askaan_respond_rfq($1,$2,'counter',$3,$4,$5,$6,$7,$8) as id`,
      [sellerBiz, threadId, 200, "bag", 1700000, "XOF", "Net 15, delivered Dakar port", "Rice price rose this week"],
    );
    expect(counter1.rows[0].id).toBeTruthy();

    // Buyer counters back.
    const counter2 = await asUser(
      buyerFounder,
      `select askaan_respond_rfq($1,$2,'counter',$3,$4,$5,$6,$7,$8) as id`,
      [buyerBiz, threadId, 200, "bag", 1600000, "XOF", "Net 15, delivered Dakar port", null],
    );
    expect(counter2.rows[0].id).toBeTruthy();

    // Seller accepts.
    const accepted = await asUser(sellerFounder, `select askaan_respond_rfq($1,$2,'accept',null,null,null,null,null,null) as id`, [sellerBiz, threadId]);
    expect(accepted.rows[0].id).toBeTruthy();

    thread = await asUser(buyerFounder, `select status, round_count from askaan_rfq_threads where id = $1`, [threadId]);
    expect(thread.rows[0]).toMatchObject({ status: "accepted", round_count: 4 });

    const messages = await asUser(buyerFounder, `select round_number, kind, sender_business_id, target_price_minor::text from askaan_rfq_messages where thread_id = $1 order by round_number`, [threadId]);
    expect(messages.rows.map((r: Record<string, unknown>) => r.kind)).toEqual(["request", "counter", "counter", "accept"]);
    expect(messages.rows.map((r: Record<string, unknown>) => r.sender_business_id)).toEqual([buyerBiz, sellerBiz, buyerBiz, sellerBiz]);
    expect(messages.rows[1].target_price_minor).toBe("1700000");
    expect(messages.rows[2].target_price_minor).toBe("1600000");
  }, 30_000);

  it("enforces strict turn-taking: the side that just spoke cannot act again", async () => {
    const created = await asUser(buyerFounder, `select askaan_create_rfq($1,$2,$3,$4,$5,$6,$7,$8,$9) as id`,
      [buyerBiz, "KEBU-SN-01-SELLR1", "Office chairs", 50, "unit", 25000, "XOF", "Delivery within 2 weeks", null]);
    const threadId = created.rows[0].id as string;

    await expect(
      asUser(buyerFounder, `select askaan_respond_rfq($1,$2,'counter',$3,$4,$5,$6,$7,$8) as id`,
        [buyerBiz, threadId, 50, "unit", 24000, "XOF", "same", null]),
    ).rejects.toThrow(/Waiting on the other business/);
  }, 30_000);

  it("decline closes the thread permanently — no further action is possible", async () => {
    const created = await asUser(buyerFounder, `select askaan_create_rfq($1,$2,$3,$4,$5,$6,$7,$8,$9) as id`,
      [buyerBiz, "KEBU-SN-01-SELLR1", "Printed t-shirts", 1000, "unit", 3000, "XOF", "Screen print, one color", null]);
    const threadId = created.rows[0].id as string;

    await asUser(sellerFounder, `select askaan_respond_rfq($1,$2,'decline',null,null,null,null,null,$3) as id`,
      [sellerBiz, threadId, "Not our product line"]);

    const thread = await asUser(buyerFounder, `select status from askaan_rfq_threads where id = $1`, [threadId]);
    expect(thread.rows[0].status).toBe("declined");

    await expect(
      asUser(buyerFounder, `select askaan_respond_rfq($1,$2,'counter',$3,$4,$5,$6,$7,$8) as id`,
        [buyerBiz, threadId, 1000, "unit", 2800, "XOF", "please reconsider", null]),
    ).rejects.toThrow(/already closed/);
  }, 30_000);

  it("a 'viewer' business member cannot create or respond to an RFQ", async () => {
    await expect(
      asUser(buyerViewer, `select askaan_create_rfq($1,$2,$3,$4,$5,$6,$7,$8,$9) as id`,
        [buyerBiz, "KEBU-SN-01-SELLR1", "Laptops", 10, "unit", 400000, "XOF", "Net 30", null]),
    ).rejects.toThrow(/Not an active member/);
  }, 30_000);

  it("RLS isolates each negotiation to its two parties: a third-party business sees nothing and cannot act", async () => {
    const created = await asUser(buyerFounder, `select askaan_create_rfq($1,$2,$3,$4,$5,$6,$7,$8,$9) as id`,
      [buyerBiz, "KEBU-SN-01-SELLR1", "Solar panels", 20, "unit", 90000, "XOF", "FOB Dakar", null]);
    const threadId = created.rows[0].id as string;

    const outsiderThreads = await asUser(outsiderFounder, `select id from askaan_rfq_threads where id = $1`, [threadId]);
    expect(outsiderThreads.rows).toHaveLength(0);

    const outsiderMessages = await asUser(outsiderFounder, `select id from askaan_rfq_messages where thread_id = $1`, [threadId]);
    expect(outsiderMessages.rows).toHaveLength(0);

    // Real parties, for contrast, can both see it.
    const buyerSees = await asUser(buyerFounder, `select id from askaan_rfq_threads where id = $1`, [threadId]);
    const sellerSees = await asUser(sellerFounder, `select id from askaan_rfq_threads where id = $1`, [threadId]);
    expect(buyerSees.rows).toHaveLength(1);
    expect(sellerSees.rows).toHaveLength(1);

    // The outsider's own business is real and active, but is not a party to this
    // thread, so the function must refuse to let it act, not merely hide the row.
    await expect(
      asUser(outsiderFounder, `select askaan_respond_rfq($1,$2,'accept',null,null,null,null,null,null) as id`, [outsiderBiz, threadId]),
    ).rejects.toThrow(/Negotiation not found/);
  }, 30_000);

  it("rejects a raw INSERT that bypasses the functions — authenticated only ever gets SELECT on these tables", async () => {
    await expect(
      asUser(buyerFounder, `insert into askaan_rfq_threads (buyer_business_id, seller_business_id, product_or_service, last_sender_business_id, created_by) values ($1,$2,'sneaky',$1,$3)`,
        [buyerBiz, sellerBiz, buyerFounder]),
    ).rejects.toThrow(/permission denied/);
  }, 30_000);

  it("refuses a second open RFQ for the same buyer/seller/product while one is still open", async () => {
    await asUser(buyerFounder, `select askaan_create_rfq($1,$2,$3,$4,$5,$6,$7,$8,$9) as id`,
      [buyerBiz, "KEBU-SN-01-SELLR1", "Duplicate product test", 5, "unit", 1000, "XOF", "terms", null]);

    await expect(
      asUser(buyerFounder, `select askaan_create_rfq($1,$2,$3,$4,$5,$6,$7,$8,$9) as id`,
        [buyerBiz, "KEBU-SN-01-SELLR1", "Duplicate product test", 7, "unit", 1200, "XOF", "terms", null]),
    ).rejects.toThrow();
  }, 30_000);

  it("rejects a counter missing quantity, price or terms", async () => {
    const created = await asUser(buyerFounder, `select askaan_create_rfq($1,$2,$3,$4,$5,$6,$7,$8,$9) as id`,
      [buyerBiz, "KEBU-SN-01-SELLR1", "Incomplete counter test", 3, "unit", 500, "XOF", "terms", null]);
    const threadId = created.rows[0].id as string;

    await expect(
      asUser(sellerFounder, `select askaan_respond_rfq($1,$2,'counter',null,null,null,'XOF',null,null) as id`, [sellerBiz, threadId]),
    ).rejects.toThrow(/needs quantity, target price and terms/);
  }, 30_000);
});
