/**
 * Real-RLS tenant-isolation verification for the delivery_* columns added
 * in supabase/migrations/20261217120000_shop_delivery_address.sql.
 *
 * Postgres RLS is row-level, not column-level — "Owners read shop_orders"
 * (migrations_archive/legacy/039_shop_orders.sql) and "Customers read own
 * shop_orders" (migrations_archive/legacy/048_shop_customer_accounts.sql)
 * are applied here VERBATIM (not reimplemented) and already govern every
 * column on the row, delivery address included. This test proves that in
 * practice with two unrelated businesses and two unrelated customers, using
 * real Postgres role-switching (SET ROLE authenticated + auth.uid() reading
 * request.jwt.claim.sub), exactly like the existing business_members RLS
 * local tests in this repo.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
type Db = {
  exec: (sql: string) => Promise<unknown>;
  query: <T = Record<string, unknown>>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }>;
  close: () => Promise<void>;
};
const sql = (path: string) => readFileSync(resolve(path), "utf8");

const ownerA = "11111111-1111-4111-8111-111111111111";
const ownerB = "22222222-2222-4222-8222-222222222222";
const customerA = "33333333-3333-4333-8333-333333333333";
const customerB = "44444444-4444-4444-8444-444444444444";
const projectA = "55555555-5555-4555-8555-555555555555";
const projectB = "66666666-6666-4666-8666-666666666666";
const orderA = "77777777-7777-4777-8777-777777777777";
const orderB = "88888888-8888-4888-8888-888888888888";

async function setup(): Promise<Db> {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const db: Db = new PGlite();
  await db.exec(`
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    do $$begin
      if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
      if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
      if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
    end$$;
    alter default privileges in schema public grant all on tables to authenticated,anon,service_role;
    grant usage on schema public, auth to authenticated, anon, service_role;
    grant execute on all functions in schema auth to authenticated, anon, service_role;

    create function public.set_updated_at() returns trigger language plpgsql as
      $$begin new.updated_at:=now(); return new; end$$;
    create table public.projects(id uuid primary key, owner_id uuid);
    create table public.project_products(id uuid primary key, project_id uuid);
    insert into auth.users values ('${ownerA}'),('${ownerB}'),('${customerA}'),('${customerB}');
    insert into public.projects values ('${projectA}','${ownerA}'),('${projectB}','${ownerB}');
  `);
  // Real, unmodified RLS source — not reimplemented.
  await db.exec(sql("supabase/migrations_archive/legacy/039_shop_orders.sql"));
  // 048 also policies shop_order_items by order ownership — minimal shape only.
  await db.exec("create table public.shop_order_items(id uuid primary key default gen_random_uuid(), order_id uuid);");
  await db.exec("create table public.shop_cart_drafts(id uuid primary key default gen_random_uuid(), project_id uuid);");
  await db.exec(sql("supabase/migrations_archive/legacy/048_shop_customer_accounts.sql"));
  // Only the column-adding half of this migration applies cleanly here (the
  // create_shop_cart_atomic/create_shop_order_with_fulfillment redefinition
  // references shop_cart_order_attempts and other cart tables this minimal
  // RLS fixture does not build — see tests/shop/digital-ordering.local.test.ts
  // and cart-atomic.local.test.ts for the full atomic-RPC fixture). RLS
  // itself is what this test verifies, so only the table shape matters here.
  const migration = sql("supabase/migrations/20261217120000_shop_delivery_address.sql");
  const alterStatement = migration.slice(
    migration.indexOf("alter table public.shop_orders"),
    migration.indexOf("-- No new RLS policy needed"),
  );
  await db.exec(alterStatement);

  await db.exec("set role service_role");
  await db.exec(`
    insert into public.shop_orders
      (id, project_id, product_name, customer_name, customer_phone, customer_user_id,
       delivery_recipient_name, delivery_phone, delivery_country_code, delivery_city,
       delivery_address_line, delivery_landmark, delivery_instructions)
    values
      ('${orderA}','${projectA}','Robe wax','Awa','221770000001','${customerA}',
       'Awa','221770000001','SN','Dakar','Sacré-Coeur 3, Villa 12','Near the mosque','Call on arrival'),
      ('${orderB}','${projectB}','Casquette','Moussa','221770000002','${customerB}',
       'Moussa','221770000002','SN','Thiès','Route de Dakar, Villa 7','Blue gate','');
  `);
  return db;
}

async function asUser(db: Db, userId: string) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${userId}'; set role authenticated;`);
}

describe.skipIf(!root)("shop_orders delivery address — real RLS tenant isolation (PGlite)", () => {
  it("business owner A reads their own order's delivery address but not business B's", async () => {
    const db = await setup();
    try {
      await asUser(db, ownerA);
      const mine = await db.query<{ id: string; delivery_address_line: string; delivery_city: string }>(
        "select id, delivery_address_line, delivery_city from shop_orders where id = $1",
        [orderA],
      );
      expect(mine.rows).toEqual([
        { id: orderA, delivery_address_line: "Sacré-Coeur 3, Villa 12", delivery_city: "Dakar" },
      ]);

      const theirs = await db.query("select id from shop_orders where id = $1", [orderB]);
      expect(theirs.rows).toEqual([]);

      // Scanning the whole table as owner A never surfaces business B's row either.
      const all = await db.query<{ id: string }>("select id from shop_orders");
      expect(all.rows.map((r) => r.id)).toEqual([orderA]);
    } finally {
      await db.close();
    }
  });

  it("business owner B is symmetrically blocked from owner A's delivery address", async () => {
    const db = await setup();
    try {
      await asUser(db, ownerB);
      const theirs = await db.query("select id from shop_orders where id = $1", [orderA]);
      expect(theirs.rows).toEqual([]);
      const mine = await db.query<{ id: string }>("select id, delivery_city from shop_orders where id = $1", [orderB]);
      expect(mine.rows).toHaveLength(1);
    } finally {
      await db.close();
    }
  });

  it("a signed-in customer reads their own order's delivery address but not another customer's", async () => {
    const db = await setup();
    try {
      await asUser(db, customerA);
      const mine = await db.query<{ delivery_landmark: string }>(
        "select delivery_landmark from shop_orders where id = $1",
        [orderA],
      );
      expect(mine.rows).toEqual([{ delivery_landmark: "Near the mosque" }]);

      const theirs = await db.query("select id from shop_orders where id = $1", [orderB]);
      expect(theirs.rows).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it("an unauthenticated / anonymous role reads neither order's delivery address", async () => {
    const db = await setup();
    try {
      await db.exec("reset role; set role anon;");
      const rows = await db.query("select id from shop_orders");
      expect(rows.rows).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it("business owner A cannot write into business B's delivery address either", async () => {
    const db = await setup();
    try {
      await asUser(db, ownerA);
      const result = await db.query(
        "update shop_orders set delivery_city = 'Hacked' where id = $1 returning id",
        [orderB],
      );
      expect(result.rows).toEqual([]);
      await db.exec("set role service_role");
      const unchanged = await db.query<{ delivery_city: string }>(
        "select delivery_city from shop_orders where id = $1",
        [orderB],
      );
      expect(unchanged.rows).toEqual([{ delivery_city: "Thiès" }]);
    } finally {
      await db.close();
    }
  });
});
