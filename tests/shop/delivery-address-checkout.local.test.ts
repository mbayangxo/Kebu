/**
 * End-to-end delivery address through the real atomic checkout RPC
 * (create_shop_cart_atomic) against real local Postgres (PGlite) — the same
 * fixture + migration-layering approach as tests/shop/digital-ordering.local.test.ts
 * and tests/shop/cart-atomic.local.test.ts: builds on the existing cart
 * fixture, applies the real digital-ordering migrations, then this slice's
 * real migration verbatim on top, and drives the exact RPC every Shop
 * checkout route (cart, single-item, quick-buy, wallet quick-buy) calls.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { setupCartDatabase, project, first } from "./cart-database-fixture";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
const sql = (path: string) => readFileSync(resolve(path), "utf8");

const physicalOrder = "00000000-0000-4000-8000-000000000030";
const rejectedOrder = "00000000-0000-4000-8000-000000000031";

async function setup() {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const db = new PGlite();
  await setupCartDatabase(db);
  await db.exec(sql("supabase/migrations/20261203090000_shop_menu_categories_and_availability.sql"));
  await db.exec(sql("supabase/migrations/20261203090100_shop_orders_digital_ordering_prep.sql"));
  await db.exec(sql("supabase/migrations/20261203090200_cart_atomic_order_type_fields.sql"));
  // create_shop_order_with_fulfillment (redefined by this slice's migration
  // too) declares `%rowtype` variables against these two real tables, so
  // they must exist before that CREATE OR REPLACE FUNCTION runs.
  // shop_shipping_options' own RLS policy (below) calls auth.uid() — this
  // minimal cart fixture has no auth schema since nothing else it builds
  // needs one.
  await db.exec(`
    create schema if not exists auth;
    create table if not exists auth.users(id uuid primary key);
    create or replace function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
  `);
  await db.exec(sql("supabase/migrations/20261103135000_shop_shipping_options.sql"));
  await db.exec(sql("supabase/migrations/20261104020000_shop_joko_fulfillment.sql"));
  await db.exec(sql("supabase/migrations/20261217120000_shop_delivery_address.sql"));
  await db.exec(sql("supabase/migrations/20261217130000_shop_order_receipt_email_tracking.sql"));
  return db;
}

const checkoutQuery = "select public.create_shop_cart_atomic($1,$2,$3,$4,null,null,null,null) as result";
const fingerprint = "a".repeat(64);
const lines = [{ product_id: first, quantity: 1, product_name: "Robe wax", price_label: "16000 XOF", sort_order: 0 }];

describe.skipIf(!root)("delivery address through the real create_shop_cart_atomic RPC (real PGlite)", () => {
  it("persists a full delivery address on a real physical-order checkout", async () => {
    const db = await setup();
    try {
      const order = {
        project_id: project, product_id: first, product_name: "Robe wax", quantity: 1,
        customer_name: "Awa", customer_phone: "221770000000", status: "pending", order_number: "DEL-1",
        delivery_recipient_name: "Awa", delivery_phone: "221770000000", delivery_country_code: "SN",
        delivery_city: "Dakar", delivery_address_line: "Sacré-Coeur 3, Villa 12",
        delivery_landmark: "Near the mosque", delivery_instructions: "Call on arrival",
      };
      await db.exec("SET ROLE service_role");
      const placed = (await db.query(checkoutQuery, [physicalOrder, fingerprint, JSON.stringify(order), JSON.stringify(lines)])).rows[0].result;
      expect(placed).toMatchObject({ order_number: "DEL-1", replayed: false });

      const row = (await db.query(
        `select delivery_recipient_name, delivery_phone, delivery_country_code, delivery_city,
                delivery_address_line, delivery_landmark, delivery_instructions
         from shop_orders where id = $1`,
        [placed.id],
      )).rows[0];
      expect(row).toEqual({
        delivery_recipient_name: "Awa",
        delivery_phone: "221770000000",
        delivery_country_code: "SN",
        delivery_city: "Dakar",
        delivery_address_line: "Sacré-Coeur 3, Villa 12",
        delivery_landmark: "Near the mosque",
        delivery_instructions: "Call on arrival",
      });
    } finally {
      await db.close();
    }
  });

  it("an order with no delivery address at all (digital-only order, today's default) is completely unaffected, and receipt_emailed_at starts null", async () => {
    const db = await setup();
    try {
      const order = {
        project_id: project, product_id: first, product_name: "Robe wax", quantity: 1,
        customer_name: "Awa", customer_phone: "221770000000", status: "pending", order_number: "NODEL-1",
      };
      await db.exec("SET ROLE service_role");
      const placed = (await db.query(checkoutQuery, [rejectedOrder, fingerprint, JSON.stringify(order), JSON.stringify(lines)])).rows[0].result;
      const row = (await db.query(
        "select delivery_city, delivery_address_line, receipt_emailed_at from shop_orders where id = $1",
        [placed.id],
      )).rows[0];
      expect(row).toEqual({ delivery_city: null, delivery_address_line: null, receipt_emailed_at: null });
    } finally {
      await db.close();
    }
  });

  it("still rejects a genuinely unknown field — the allow-list extension did not open the gate wide", async () => {
    const db = await setup();
    try {
      const order = {
        project_id: project, product_id: first, product_name: "Robe wax", quantity: 1,
        customer_name: "Awa", customer_phone: "221770000000", status: "pending", order_number: "BAD-1",
        totally_made_up_column: "nope",
      };
      await db.exec("SET ROLE service_role");
      await expect(
        db.query(checkoutQuery, ["00000000-0000-4000-8000-000000000032", fingerprint, JSON.stringify(order), JSON.stringify(lines)]),
      ).rejects.toThrow(/Unsupported order field/);
    } finally {
      await db.close();
    }
  });

  it("rejects a delivery_country_code that is not a bare 2-letter ISO code", async () => {
    const db = await setup();
    try {
      await db.exec("SET ROLE service_role");
      await expect(
        db.query(
          `insert into shop_orders (id, project_id, product_id, product_name, quantity, customer_name, customer_phone, delivery_country_code)
           values ($1, $2, $3, 'x', 1, 'x', '0', 'SEN')`,
          ["00000000-0000-4000-8000-000000000033", project, first],
        ),
      ).rejects.toThrow(/check constraint/);
    } finally {
      await db.close();
    }
  });
});
