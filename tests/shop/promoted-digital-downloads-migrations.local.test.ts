/**
 * Regression test for a real gap found during the Dec 1, 2026 security sweep: digital
 * product delivery (app/components/create/product-digital-file-upload.tsx, the
 * .../digital-file upload route, and the public .../api/dl/[token] download route) is fully
 * built, but the schema it depends on — is_digital/digital_file_path columns on
 * project_products, the shop_digital_downloads table (migration 098), and the
 * consume_digital_download/decrement_product_stock_atomic/restore_product_stock_atomic/
 * increment_discount_use_atomic/claim_due_email_flow_enrollments functions plus the
 * shop_checkout_reservations table (migration 101, "security_remediation_atomic_commerce")
 * — existed only in migrations_archive/legacy/098_digital_product_downloads.sql and
 * .../101_security_remediation_atomic_commerce.sql, never in the canonical
 * supabase/migrations/ set. A fresh database built from canonical migrations alone had
 * every call site for these (the digital-file upload route, lib/shop/stock.ts,
 * lib/shop/discounts.ts, lib/email/automation-flows.ts) but no function/table to back them.
 *
 * Promoted both, verbatim, as:
 *   - supabase/migrations/20261105235800_promote_shop_digital_downloads.sql (098)
 *   - supabase/migrations/20261105235900_promote_security_remediation_atomic_commerce.sql (101)
 * timestamped BEFORE the already-canonical migrations that depend on or further evolve
 * pieces of 101 (20261106025421_kebu_qa_restore_checkout_reservation_columns.sql alters
 * shop_checkout_reservations and needs it to already exist; 20261106060000 re-creates
 * decrement/restore_product_stock_atomic — confirmed byte-for-byte identical, a harmless
 * no-op; 20261130120000_cart_checkout_skips_reservation_commit.sql replaces
 * commit_shop_checkout with a later, already-fixed version). Placing the promotion early
 * lets every one of those real, already-existing migrations keep applying — and keep
 * winning — in their original order; nothing promoted here regresses a later fix.
 *
 * consume_digital_download's atomicity was read line by line (not assumed): it is a single
 * `UPDATE ... WHERE download_count < max_downloads RETURNING ...` statement. Postgres
 * resolves the WHERE clause and the row's write lock together — a second concurrent caller
 * blocks on the row lock and, once unblocked, re-evaluates the WHERE clause against the
 * just-committed row, so it can never also match once the limit is reached. This is the
 * standard, correct atomic compare-and-increment pattern; no flaw was found, so it is
 * promoted verbatim. tests/shop/digital-downloads-concurrency.native.local.test.ts proves
 * this under two genuinely concurrent real Postgres sessions, not sequential calls.
 *
 * This test applies both promoted migrations verbatim against a minimal schema and proves:
 * 1. They apply cleanly (the bug this guards against: a missing/renamed dependency breaking
 *    a from-scratch replay).
 * 2. consume_digital_download serves a paid, unexpired, under-limit download and refuses an
 *    unpaid or expired one or one that already hit max_downloads (sequential calls — see the
 *    native test above for genuine concurrency).
 * 3. decrement_product_stock_atomic / restore_product_stock_atomic / increment_discount_use_atomic
 *    / reserve_shop_checkout / commit_shop_checkout / release_shop_checkout all work as intended.
 * 4. RLS on shop_digital_downloads actually restricts reads to the project's own owner.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const DIGITAL_DOWNLOADS_MIGRATION = "supabase/migrations/20261105235800_promote_shop_digital_downloads.sql";
const ATOMIC_COMMERCE_MIGRATION = "supabase/migrations/20261105235900_promote_security_remediation_atomic_commerce.sql";

type Db = {
  exec(sql: string): Promise<unknown>;
  query<T = Record<string, unknown>>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>;
  close(): Promise<void>;
};

async function fixture(): Promise<Db> {
  const root = process.env.KEBU_LOCAL_PGLITE_ROOT!;
  const { PGlite } = await import(pathToFileURL(resolve(root, "dist/index.js")).href);
  const { pgcrypto } = await import(pathToFileURL(resolve(root, "dist/contrib/pgcrypto.js")).href);
  const db = new (PGlite as new (opts: unknown) => Db)({ extensions: { pgcrypto } });

  await db.exec(`
    create extension pgcrypto;
    create schema auth;
    do $$ begin
      if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
      if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
      if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
    end $$;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create table auth.users (id uuid primary key, email text);

    create table public.projects (id uuid primary key default gen_random_uuid(), owner_id uuid not null);
    create table public.shop_orders (id uuid primary key default gen_random_uuid(), project_id uuid, payment_status text not null default 'unpaid');
    create table public.project_products (
      id uuid primary key default gen_random_uuid(),
      project_id uuid not null references public.projects(id),
      track_stock boolean not null default false,
      stock_qty integer,
      updated_at timestamptz not null default now()
    );
    create table public.shop_discount_codes (
      id uuid primary key default gen_random_uuid(),
      project_id uuid not null,
      is_active boolean not null default true,
      starts_at timestamptz,
      ends_at timestamptz,
      max_uses integer,
      uses_count integer not null default 0,
      updated_at timestamptz not null default now()
    );
    create table public.email_flow_enrollments (
      id uuid primary key default gen_random_uuid(),
      status text not null default 'active',
      next_step_at timestamptz not null default now()
    );

    grant usage on schema public, auth to authenticated, anon, service_role;
    grant select, insert, update, delete on public.projects, public.shop_orders, public.project_products, public.shop_discount_codes, public.email_flow_enrollments to authenticated, service_role;
    grant select, insert on auth.users to authenticated, service_role;
  `);
  return db;
}

async function asUser(db: Db, id: string) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub','${id}',false); set role authenticated;`);
}

describe.skipIf(!process.env.KEBU_LOCAL_PGLITE_ROOT)(
  "promoted digital-downloads + security-remediation-atomic-commerce canonical migrations",
  () => {
    it("both apply cleanly, verbatim, against a minimal schema", async () => {
      const db = await fixture();
      try {
        await expect(db.exec(readFileSync(DIGITAL_DOWNLOADS_MIGRATION, "utf8"))).resolves.not.toThrow();
        // 101's first statement (a unique index on shop_digital_downloads) requires 098 to
        // have run first — this ordering is the fix, so prove it holds.
        await expect(db.exec(readFileSync(ATOMIC_COMMERCE_MIGRATION, "utf8"))).resolves.not.toThrow();
      } finally {
        await db.close();
      }
    }, 30000);

    it("consume_digital_download serves a paid/unexpired/under-limit download and refuses otherwise", async () => {
      const db = await fixture();
      try {
        await db.exec(readFileSync(DIGITAL_DOWNLOADS_MIGRATION, "utf8"));
        await db.exec(readFileSync(ATOMIC_COMMERCE_MIGRATION, "utf8"));
        await db.exec("grant all on public.shop_digital_downloads, public.shop_checkout_reservations to service_role;");
        await db.exec("grant execute on all functions in schema public to service_role;");
        await db.exec("set role service_role;");

        const owner = "10000000-0000-4000-8000-000000000001";
        await db.query("insert into auth.users(id) values ($1)", [owner]);
        const proj = await db.query<{ id: string }>("insert into public.projects(owner_id) values ($1) returning id", [owner]);
        const projectId = proj.rows[0].id;

        const paidOrder = await db.query<{ id: string }>("insert into public.shop_orders(project_id, payment_status) values ($1,'paid') returning id", [projectId]);
        await db.query(
          "insert into public.shop_digital_downloads(order_id,project_id,product_id,token,file_path,expires_at,max_downloads) values ($1,$2,gen_random_uuid(),$3,'files/a.pdf',now()+interval '1 day',2)",
          [paidOrder.rows[0].id, projectId, "a".repeat(64)],
        );
        const first = await db.query("select * from consume_digital_download($1)", ["a".repeat(64)]);
        expect(first.rows).toHaveLength(1);
        const second = await db.query("select * from consume_digital_download($1)", ["a".repeat(64)]);
        expect(second.rows).toHaveLength(1);
        // Limit was 2 — a third sequential call must be refused.
        const third = await db.query("select * from consume_digital_download($1)", ["a".repeat(64)]);
        expect(third.rows).toHaveLength(0);

        const unpaidOrder = await db.query<{ id: string }>("insert into public.shop_orders(project_id, payment_status) values ($1,'unpaid') returning id", [projectId]);
        await db.query(
          "insert into public.shop_digital_downloads(order_id,project_id,product_id,token,file_path,expires_at,max_downloads) values ($1,$2,gen_random_uuid(),$3,'files/a.pdf',now()+interval '1 day',5)",
          [unpaidOrder.rows[0].id, projectId, "b".repeat(64)],
        );
        expect((await db.query("select * from consume_digital_download($1)", ["b".repeat(64)])).rows).toHaveLength(0);

        await db.query(
          "insert into public.shop_digital_downloads(order_id,project_id,product_id,token,file_path,expires_at,max_downloads) values ($1,$2,gen_random_uuid(),$3,'files/a.pdf',now()-interval '1 hour',5)",
          [paidOrder.rows[0].id, projectId, "c".repeat(64)],
        );
        expect((await db.query("select * from consume_digital_download($1)", ["c".repeat(64)])).rows).toHaveLength(0);
      } finally {
        await db.close();
      }
    }, 30000);

    it("decrement/restore stock, discount-use increment, and the reservation lifecycle all work as intended", async () => {
      const db = await fixture();
      try {
        await db.exec(readFileSync(DIGITAL_DOWNLOADS_MIGRATION, "utf8"));
        await db.exec(readFileSync(ATOMIC_COMMERCE_MIGRATION, "utf8"));
        await db.exec("grant all on public.shop_checkout_reservations to service_role;");
        await db.exec("grant execute on all functions in schema public to service_role;");
        await db.exec("set role service_role;");

        const owner = "10000000-0000-4000-8000-000000000002";
        await db.query("insert into auth.users(id) values ($1)", [owner]);
        const proj = await db.query<{ id: string }>("insert into public.projects(owner_id) values ($1) returning id", [owner]);
        const projectId = proj.rows[0].id;
        const product = await db.query<{ id: string }>(
          "insert into public.project_products(project_id, track_stock, stock_qty) values ($1,true,5) returning id",
          [projectId],
        );
        const productId = product.rows[0].id;

        const dec = await db.query<{ ok: boolean; remaining: number }>("select * from decrement_product_stock_atomic($1,2)", [productId]);
        expect(dec.rows[0]).toMatchObject({ ok: true, remaining: 3 });
        const decTooMany = await db.query<{ ok: boolean }>("select * from decrement_product_stock_atomic($1,999)", [productId]);
        expect(decTooMany.rows[0].ok).toBe(false);
        await db.query("select restore_product_stock_atomic($1,2)", [productId]);
        const stock = await db.query<{ stock_qty: number }>("select stock_qty from public.project_products where id=$1", [productId]);
        expect(stock.rows[0].stock_qty).toBe(5);

        const discount = await db.query<{ id: string }>(
          "insert into public.shop_discount_codes(project_id, max_uses) values ($1,1) returning id",
          [projectId],
        );
        const incOk = await db.query<{ increment_discount_use_atomic: boolean }>("select increment_discount_use_atomic($1)", [discount.rows[0].id]);
        expect(incOk.rows[0].increment_discount_use_atomic).toBe(true);
        const incExhausted = await db.query<{ increment_discount_use_atomic: boolean }>("select increment_discount_use_atomic($1)", [discount.rows[0].id]);
        expect(incExhausted.rows[0].increment_discount_use_atomic).toBe(false);

        const order = await db.query<{ id: string }>("insert into public.shop_orders(project_id) values ($1) returning id", [projectId]);
        const reserved = await db.query<{ reserve_shop_checkout: boolean }>(
          "select reserve_shop_checkout($1,$2,$3,2,null,20)",
          [order.rows[0].id, projectId, productId],
        );
        expect(reserved.rows[0].reserve_shop_checkout).toBe(true);
        const committed = await db.query<{ commit_shop_checkout: boolean }>("select commit_shop_checkout($1)", [order.rows[0].id]);
        expect(committed.rows[0].commit_shop_checkout).toBe(true);
        const afterCommit = await db.query<{ stock_qty: number }>("select stock_qty from public.project_products where id=$1", [productId]);
        expect(afterCommit.rows[0].stock_qty).toBe(3); // 5 - 2, committed exactly once.

        const order2 = await db.query<{ id: string }>("insert into public.shop_orders(project_id) values ($1) returning id", [projectId]);
        await db.query("select reserve_shop_checkout($1,$2,$3,1,null,20)", [order2.rows[0].id, projectId, productId]);
        const released = await db.query<{ release_shop_checkout: boolean }>("select release_shop_checkout($1)", [order2.rows[0].id]);
        expect(released.rows[0].release_shop_checkout).toBe(true);
      } finally {
        await db.close();
      }
    }, 30000);

    it("RLS restricts shop_digital_downloads reads to the project's own owner", async () => {
      const db = await fixture();
      try {
        await db.exec(readFileSync(DIGITAL_DOWNLOADS_MIGRATION, "utf8"));
        await db.exec(readFileSync(ATOMIC_COMMERCE_MIGRATION, "utf8"));
        await db.exec("grant select, insert on public.shop_digital_downloads to authenticated, service_role;");
        await db.exec("grant select, insert on public.shop_orders to authenticated, service_role;");

        const owner = "10000000-0000-4000-8000-000000000003";
        const stranger = "10000000-0000-4000-8000-000000000004";
        await db.query("insert into auth.users(id) values ($1), ($2)", [owner, stranger]);
        const proj = await db.query<{ id: string }>("insert into public.projects(owner_id) values ($1) returning id", [owner]);
        const projectId = proj.rows[0].id;

        await db.exec("reset role; set role service_role;");
        const order = await db.query<{ id: string }>("insert into public.shop_orders(project_id,payment_status) values ($1,'paid') returning id", [projectId]);
        await db.query(
          "insert into public.shop_digital_downloads(order_id,project_id,product_id,token,file_path,expires_at) values ($1,$2,gen_random_uuid(),$3,'files/a.pdf',now()+interval '1 day')",
          [order.rows[0].id, projectId, "d".repeat(64)],
        );

        await asUser(db, owner);
        expect((await db.query("select * from public.shop_digital_downloads where project_id=$1", [projectId])).rows).toHaveLength(1);

        await asUser(db, stranger);
        expect((await db.query("select * from public.shop_digital_downloads where project_id=$1", [projectId])).rows).toHaveLength(0);
      } finally {
        await db.close();
      }
    }, 30000);
  },
);
