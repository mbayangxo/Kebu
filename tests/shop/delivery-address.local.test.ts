/**
 * Delivery addresses against real local Postgres (PGlite), on top of the same
 * cart fixture every atomic-checkout test uses: the order snapshot goes
 * through create_shop_cart_atomic, bad snapshots are refused by the database,
 * and the customer address book is private to its owner and capped.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { setupCartDatabase, project, first } from "./cart-database-fixture";
import { deliveryAddressForStorage, deliveryAddressSchema } from "@/lib/shop/delivery-address";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
const sql = (path: string) => readFileSync(resolve(path), "utf8");
const alice = "00000000-0000-4000-8000-0000000000a1";
const bob = "00000000-0000-4000-8000-0000000000b2";

async function setup() {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const db = new PGlite();
  await setupCartDatabase(db);
  await db.exec(sql("supabase/migrations/20261203090000_shop_menu_categories_and_availability.sql"));
  await db.exec(sql("supabase/migrations/20261203090100_shop_orders_digital_ordering_prep.sql"));
  await db.exec(sql("supabase/migrations/20261203090200_cart_atomic_order_type_fields.sql"));
  await db.exec(`
    CREATE TABLE auth.users(id uuid primary key);
    INSERT INTO auth.users VALUES ('${alice}'),('${bob}');
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
      AS $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO authenticated;
  `);
  await db.exec(sql("supabase/migrations/20261218010000_shop_delivery_addresses.sql"));
  return db;
}

const address = deliveryAddressForStorage(deliveryAddressSchema.parse({
  phone: "+221 77 000 00 00", countryCode: "SN", city: "Dakar", area: "Sacré-Cœur 3",
  landmark: "Behind the Total station, blue gate", instructions: "Call when you reach the pharmacy",
}));
const checkout = "select public.create_shop_cart_atomic($1,$2,$3,$4,null,null,null,null) as result";
const lines = [{ product_id: first, quantity: 1, product_name: "Shea butter", price_label: "3000 XOF", sort_order: 0 }];
const order = (extra: Record<string, unknown>) => ({
  project_id: project, product_id: first, product_name: "Shea butter", quantity: 1,
  customer_name: "Awa", customer_phone: "770000000", status: "pending", order_number: `ADDR-${Math.random()}`, ...extra,
});

describe.skipIf(!root)("delivery addresses (real PGlite)", () => {
  it("stores the address snapshot through the atomic checkout and refuses malformed ones", async () => {
    const db = await setup();
    try {
      await db.exec("SET ROLE service_role");
      const placed = (await db.query(checkout, [
        "00000000-0000-4000-8000-000000000031", "a".repeat(64), JSON.stringify(order({ delivery_address: address })), JSON.stringify(lines),
      ])).rows[0] as { result: { id: string } };
      const row = (await db.query("select delivery_address from shop_orders where id=$1", [placed.result.id])).rows[0] as {
        delivery_address: Record<string, unknown>;
      };
      expect(row.delivery_address).toMatchObject({ v: 1, area: "Sacré-Cœur 3", landmark: expect.stringContaining("Total") });

      const noArea = { ...address, area: "" };
      await expect(db.query(checkout, [
        "00000000-0000-4000-8000-000000000032", "b".repeat(64), JSON.stringify(order({ delivery_address: noArea })), JSON.stringify(lines),
      ])).rejects.toThrow(/delivery_address_shape/);

      // Allowlist still closed to anything else.
      await expect(db.query(checkout, [
        "00000000-0000-4000-8000-000000000033", "c".repeat(64), JSON.stringify(order({ courier_secret: "x" })), JSON.stringify(lines),
      ])).rejects.toThrow(/Unsupported order field/);
    } finally {
      await db.close();
    }
  });

  it("keeps each customer's address book private and capped at 20", async () => {
    const db = await setup();
    try {
      await db.exec("SET ROLE authenticated");
      await db.exec(`SET request.jwt.claim.sub = '${alice}'`);
      for (let i = 0; i < 20; i++) {
        await db.query("insert into shop_customer_addresses(user_id,label,address) values($1,$2,$3)", [alice, `A${i}`, JSON.stringify(address)]);
      }
      await expect(db.query("insert into shop_customer_addresses(user_id,address) values($1,$2)", [alice, JSON.stringify(address)]))
        .rejects.toThrow(/Address book is full/);
      // Alice cannot write into Bob's book.
      await expect(db.query("insert into shop_customer_addresses(user_id,address) values($1,$2)", [bob, JSON.stringify(address)]))
        .rejects.toThrow(/row-level security/);

      await db.exec(`SET request.jwt.claim.sub = '${bob}'`);
      expect((await db.query("select count(*)::int as n from shop_customer_addresses")).rows).toEqual([{ n: 0 }]);
      await db.query("insert into shop_customer_addresses(user_id,address,is_default) values($1,$2,true)", [bob, JSON.stringify(address)]);
      await expect(db.query("insert into shop_customer_addresses(user_id,address,is_default) values($1,$2,true)", [bob, JSON.stringify(address)]))
        .rejects.toThrow(/one_default/);
      // Bob cannot edit or delete Alice's rows (they are invisible to him).
      expect((await db.query("delete from shop_customer_addresses where user_id=$1", [alice])).affectedRows).toBe(0);

      await db.exec("RESET ROLE");
      await db.exec("SET ROLE anon");
      await expect(db.query("select * from shop_customer_addresses")).rejects.toThrow(/permission denied/);
    } finally {
      await db.close();
    }
  });
});
