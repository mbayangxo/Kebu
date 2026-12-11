/**
 * End-to-end digital ordering against real local Postgres (PGlite): a menu
 * item is selected, a real order is created through the exact same atomic
 * RPC (create_shop_cart_atomic) every Shop checkout uses, the order lands in
 * the business's fulfillment/kitchen queue (prep_status = 'received'), the
 * business advances it step by step, and the customer-visible status moves
 * with it. Builds on the existing cart fixture (tests/shop/cart-database-fixture.ts)
 * and applies the three new digital-ordering migrations verbatim on top,
 * exactly like tests/shop/cart-atomic.local.test.ts applies the base ones.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { setupCartDatabase, project } from "./cart-database-fixture";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
const sql = (path: string) => readFileSync(resolve(path), "utf8");

const menuItem = "00000000-0000-4000-8000-000000000020";
const takeoutOrder = "00000000-0000-4000-8000-000000000021";
const dineInOrder = "00000000-0000-4000-8000-000000000022";
const plainOrder = "00000000-0000-4000-8000-000000000023";

async function setup() {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const db = new PGlite();
  await setupCartDatabase(db);
  await db.exec(sql("supabase/migrations/20261203090000_shop_menu_categories_and_availability.sql"));
  await db.exec(sql("supabase/migrations/20261203090100_shop_orders_digital_ordering_prep.sql"));
  await db.exec(sql("supabase/migrations/20261203090200_cart_atomic_order_type_fields.sql"));
  // A made-to-order restaurant menu item: no stock tracking, categorized,
  // available — exactly what a real restaurant would add through Shop ->
  // Products (lib/create/project-products.ts's category/isAvailable fields).
  await db.exec(`
    INSERT INTO project_products (id, project_id, is_active, track_stock, stock_qty, has_variants, category, is_available)
    VALUES ('${menuItem}', '${project}', true, false, NULL, false, 'Mains', true);
  `);
  return db;
}

const checkoutQuery = "select public.create_shop_cart_atomic($1,$2,$3,$4,null,null,null,null) as result";
const fingerprint = "a".repeat(64);
const lines = [{ product_id: menuItem, quantity: 2, product_name: "Jollof rice", price_label: "2500 XOF", sort_order: 0 }];

describe.skipIf(!root)("digital ordering: menu item -> order -> kitchen queue -> status (real PGlite)", () => {
  it("a dine-in order is created with a table number and enters the prep queue as 'received'", async () => {
    const db = await setup();
    try {
      const order = {
        project_id: project, product_id: menuItem, product_name: "Jollof rice", quantity: 2,
        customer_name: "Aissatou", customer_phone: "00000000", status: "pending", order_number: "DINE-1",
        order_type: "dine_in", table_number: "12", prep_status: "received", prep_updated_at: new Date().toISOString(),
      };
      await db.exec("SET ROLE service_role");
      const placed = (await db.query(checkoutQuery, [dineInOrder, fingerprint, JSON.stringify(order), JSON.stringify(lines)])).rows[0].result;
      expect(placed).toMatchObject({ order_number: "DINE-1", replayed: false });

      const row = (await db.query(
        "select order_type, table_number, prep_status, prep_updated_at, status from shop_orders where id = $1",
        [placed.id],
      )).rows[0] as { order_type: string; table_number: string; prep_status: string; prep_updated_at: string; status: string };
      expect(row).toMatchObject({ order_type: "dine_in", table_number: "12", prep_status: "received", status: "pending" });
      expect(row.prep_updated_at).toBeTruthy();

      // The business advances the real queue: received -> preparing -> ready -> completed.
      // Each step mirrors update-prep-progress.ts's exact write shape — only
      // the row currently at the expected step, still open, still a digital
      // order, can move.
      for (const [from, to] of [["received", "preparing"], ["preparing", "ready"], ["ready", "completed"]] as const) {
        const result = await db.query(
          `update shop_orders set prep_status = $1, prep_updated_at = now()
           where id = $2 and project_id = $3 and order_type is not null
             and status in ('pending','contacted') and prep_status = $4
           returning prep_status`,
          [to, placed.id, project, from],
        );
        expect(result.rows).toEqual([{ prep_status: to }]);
      }

      // Once completed, the customer-visible status reflects the same final
      // state the business just set — no separate, divergent record.
      const final = (await db.query("select prep_status from shop_orders where id = $1", [placed.id])).rows[0];
      expect(final).toEqual({ prep_status: "completed" });
    } finally {
      await db.close();
    }
  });

  it("two concurrent attempts to advance the same ticket: only the one matching the current step wins", async () => {
    const db = await setup();
    try {
      const order = {
        project_id: project, product_id: menuItem, product_name: "Jollof rice", quantity: 2,
        customer_name: "Moussa", customer_phone: "00000000", status: "pending", order_number: "PICKUP-1",
        order_type: "pickup", prep_status: "received", prep_updated_at: new Date().toISOString(),
      };
      await db.exec("SET ROLE service_role");
      const placed = (await db.query(checkoutQuery, [takeoutOrder, fingerprint, JSON.stringify(order), JSON.stringify(lines)])).rows[0].result;

      const advance = (from: string, to: string) => db.query(
        `update shop_orders set prep_status = $1, prep_updated_at = now()
         where id = $2 and project_id = $3 and order_type is not null
           and status in ('pending','contacted') and prep_status = $4
         returning prep_status`,
        [to, placed.id, project, from],
      );
      // Both staff saw "received" and both tap "Start preparing" — only one
      // can actually be the transition FROM "received".
      const [a, b] = await Promise.all([advance("received", "preparing"), advance("received", "preparing")]);
      const wins = [a, b].filter((r) => r.rows.length === 1);
      expect(wins).toHaveLength(1);
    } finally {
      await db.close();
    }
  });

  it("a table number is rejected on anything other than dine-in", async () => {
    const db = await setup();
    try {
      await db.exec("SET ROLE service_role");
      await expect(db.query(
        `insert into shop_orders (id, project_id, product_id, product_name, quantity, customer_name, customer_phone, order_type, table_number)
         values ($1, $2, $3, 'x', 1, 'x', '0', 'pickup', '5')`,
        [plainOrder, project, menuItem],
      )).rejects.toThrow(/check constraint/);
    } finally {
      await db.close();
    }
  });

  it("prep_status cannot be set without an order_type, or without its timestamp", async () => {
    const db = await setup();
    try {
      await db.exec("SET ROLE service_role");
      await expect(db.query(
        `insert into shop_orders (id, project_id, product_id, product_name, quantity, customer_name, customer_phone, prep_status, prep_updated_at)
         values ($1, $2, $3, 'x', 1, 'x', '0', 'received', now())`,
        [plainOrder, project, menuItem],
      )).rejects.toThrow(/check constraint/);
      await expect(db.query(
        `insert into shop_orders (id, project_id, product_id, product_name, quantity, customer_name, customer_phone, order_type, prep_status)
         values ($1, $2, $3, 'x', 1, 'x', '0', 'pickup', 'received')`,
        [plainOrder, project, menuItem],
      )).rejects.toThrow(/check constraint/);
    } finally {
      await db.close();
    }
  });

  it("an order placed with no orderType (today's default WhatsApp flow) is completely unaffected", async () => {
    const db = await setup();
    try {
      const order = {
        project_id: project, product_id: menuItem, product_name: "Jollof rice", quantity: 2,
        customer_name: "Fatou", customer_phone: "00000000", status: "pending", order_number: "WA-1",
      };
      await db.exec("SET ROLE service_role");
      const placed = (await db.query(checkoutQuery, [plainOrder, fingerprint, JSON.stringify(order), JSON.stringify(lines)])).rows[0].result;
      const row = (await db.query(
        "select order_type, table_number, prep_status, prep_updated_at from shop_orders where id = $1",
        [placed.id],
      )).rows[0];
      expect(row).toEqual({ order_type: null, table_number: null, prep_status: null, prep_updated_at: null });
    } finally {
      await db.close();
    }
  });

  it("a menu item's category and sold-out toggle are independent of is_active", async () => {
    const db = await setup();
    try {
      await db.exec("SET ROLE service_role");
      const row = (await db.query("select category, is_available, is_active from project_products where id = $1", [menuItem])).rows[0];
      expect(row).toEqual({ category: "Mains", is_available: true, is_active: true });

      await db.query("update project_products set is_available = false where id = $1", [menuItem]);
      const soldOut = (await db.query("select is_available, is_active from project_products where id = $1", [menuItem])).rows[0];
      expect(soldOut).toEqual({ is_available: false, is_active: true });

      await expect(db.query("update project_products set category = $1 where id = $2", ["x".repeat(61), menuItem]))
        .rejects.toThrow(/check constraint/);
    } finally {
      await db.close();
    }
  });
});
