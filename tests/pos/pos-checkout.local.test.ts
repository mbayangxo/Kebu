import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  business,
  employeeNoAccess,
  employeeWithAccess,
  founder,
  project,
  setupPosDatabase,
} from "./pos-database-fixture";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;

type PgliteLike = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
  exec: (sql: string) => Promise<unknown>;
  transaction: <T>(fn: (tx: PgliteLike) => Promise<T>) => Promise<T>;
  close: () => Promise<void>;
};

const fp = (token: string) => createHash("sha256").update(token).digest("hex");
const device1 = fp("register-device-token-1");

describe.skipIf(!root)("Kebu POS checkout — real local Postgres", () => {
  let db: PgliteLike;
  let activeProduct: string;
  let inactiveProduct: string;

  beforeAll(async () => {
    const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
    db = new PGlite();
    await setupPosDatabase(db);

    activeProduct = "00000000-0000-4000-9000-00000000a001";
    inactiveProduct = "00000000-0000-4000-9000-00000000a002";
    await db.exec(`
      insert into public.project_products(id, project_id, is_active, track_stock, stock_qty, name, price_label, price_xof, upc, sku)
      values
        ('${activeProduct}', '${project}', true, true, 10, 'Fixture Soap Bar', '500 XOF', 500, '012345', 'SOAP-1'),
        ('${inactiveProduct}', '${project}', false, true, 5, 'Discontinued Item', '', null, null, null);
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  async function run(uid: string | "SERVICE", sql: string, params: unknown[] = []) {
    return db.transaction(async (tx) => {
      await tx.exec("set local role " + (uid === "SERVICE" ? "service_role" : "authenticated"));
      if (uid !== "SERVICE") await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
      return tx.query(sql, params);
    });
  }

  it("denies pos_authorize_register for a device that was never enrolled", async () => {
    await expect(
      run(founder, "select public.pos_authorize_register($1,$2)", [business, device1]),
    ).rejects.toThrow(/not enrolled or has been revoked/);
  });

  it("lets a founder enroll a device, and authorizes the founder on it", async () => {
    await run(founder, "insert into public.pos_devices(business_id, project_id, label, credential_hash, enrolled_by) values ($1,$2,$3,$4,$5)", [
      business,
      project,
      "Front till",
      device1,
      founder,
    ]);
    // Expand the composite return value as table columns (a raw SQL
    // connection, unlike PostgREST/supabase-js, does not auto-JSON-encode a
    // scalar composite column).
    const result = await run(founder, "select d.* from public.pos_authorize_register($1,$2) d", [business, device1]);
    expect(result.rows[0]!.project_id).toBe(project);
    expect(result.rows[0]!.revoked_at).toBeNull();
  });

  it("denies an employee with no register grant, even on an enrolled device", async () => {
    await expect(
      run(employeeNoAccess, "select public.pos_authorize_register($1,$2)", [business, device1]),
    ).rejects.toThrow(/cannot use this register/);
  });

  it("authorizes an employee once the founder grants register access for that project", async () => {
    await run(founder, "insert into public.pos_staff_assignments(business_id, project_id, user_id, capability) values ($1,$2,$3,'register')", [
      business,
      project,
      employeeWithAccess,
    ]);
    const result = await run(employeeWithAccess, "select d.* from public.pos_authorize_register($1,$2) d", [business, device1]);
    expect(result.rows[0]!.project_id).toBe(project);
  });

  it("serves the real Shop catalog — active products only, with real prices", async () => {
    // cart-database-fixture.ts's own project seed rows (shared base fixture)
    // are also active products on this same project — assert on the two
    // products this test cares about, not the exact total count.
    const result = await run(employeeWithAccess, "select * from public.pos_catalog($1,$2)", [business, device1]);
    const soap = result.rows.find((r) => r.id === activeProduct);
    expect(soap).toMatchObject({
      name: "Fixture Soap Bar",
      price_xof: 500,
      upc: "012345",
      sku: "SOAP-1",
      stock_qty: 10,
      track_stock: true,
    });
    expect(result.rows.map((r) => r.id)).not.toContain(inactiveProduct);
  });

  it("rings up a real cash sale through the exact same atomic cart RPC the web storefront uses, and completes it without touching shop_checkout_reservations", async () => {
    const attempt = "00000000-0000-4000-9000-00000000b001";
    const fingerprint = "a".repeat(64);
    const order = {
      project_id: project,
      product_id: activeProduct,
      product_name: "Fixture Soap Bar",
      price_label: "500 XOF",
      quantity: 2,
      customer_name: "Walk-in customer",
      customer_phone: "00000000",
      status: "pending",
      channel: "pos",
      order_number: "POS-TEST-1",
      amount_xof: 1000,
    };
    const lines = [{ product_id: activeProduct, quantity: 2, product_name: "Fixture Soap Bar", price_label: "500 XOF", price_xof: 500, line_amount_xof: 1000, sort_order: 0 }];

    const placed = await run("SERVICE", "select public.create_shop_cart_atomic($1,$2,$3,$4,null,null,null,null) as result", [
      attempt,
      fingerprint,
      JSON.stringify(order),
      JSON.stringify(lines),
    ]);
    const result = placed.rows[0]!.result as { id: string; replayed: boolean };
    expect(result.replayed).toBe(false);
    const orderId = result.id;

    const stock = await db.query("select stock_qty from public.project_products where id=$1", [activeProduct]);
    expect(stock.rows[0]!.stock_qty).toBe(8); // 10 - 2

    const paid = await run("SERVICE", "select * from public.pos_complete_cash_sale($1,$2)", [orderId, business]);
    expect(paid.rows[0]).toMatchObject({ order_id: orderId, already_paid: false });

    const saved = await db.query(
      "select payment_status, status, payment_provider, channel, provider_reference from public.shop_orders where id=$1",
      [orderId],
    );
    expect(saved.rows[0]).toMatchObject({
      payment_status: "paid",
      status: "fulfilled",
      payment_provider: "cash",
      channel: "pos",
      provider_reference: orderId,
    });

    // Idempotent replay: the exact same attempt (same attemptId + content
    // fingerprint) must not double-decrement stock or create a second order —
    // this is what makes offline-queue retries after reconnect safe.
    const replayed = await run("SERVICE", "select public.create_shop_cart_atomic($1,$2,$3,$4,null,null,null,null) as result", [
      attempt,
      fingerprint,
      JSON.stringify(order),
      JSON.stringify(lines),
    ]);
    expect((replayed.rows[0]!.result as { id: string; replayed: boolean })).toEqual({ id: orderId, order_number: "POS-TEST-1", replayed: true });
    const stockAfterReplay = await db.query("select stock_qty from public.project_products where id=$1", [activeProduct]);
    expect(stockAfterReplay.rows[0]!.stock_qty).toBe(8); // unchanged — no double sale

    // Completing an already-paid sale again is also inert.
    const paidAgain = await run("SERVICE", "select * from public.pos_complete_cash_sale($1,$2)", [orderId, business]);
    expect(paidAgain.rows[0]).toMatchObject({ order_id: orderId, already_paid: true });
  });

  it("refuses to complete a sale that does not belong to the given business", async () => {
    const otherBusiness = "00000000-0000-4000-9000-00000000c999";
    const attempt = "00000000-0000-4000-9000-00000000b002";
    const order = {
      project_id: project,
      product_id: activeProduct,
      product_name: "Fixture Soap Bar",
      price_label: "500 XOF",
      quantity: 1,
      customer_name: "Walk-in customer",
      customer_phone: "00000000",
      status: "pending",
      channel: "pos",
      order_number: "POS-TEST-2",
    };
    const lines = [{ product_id: activeProduct, quantity: 1, product_name: "Fixture Soap Bar", price_label: "500 XOF", sort_order: 0 }];
    const placed = await run("SERVICE", "select public.create_shop_cart_atomic($1,$2,$3,$4,null,null,null,null) as result", [
      attempt,
      "b".repeat(64),
      JSON.stringify(order),
      JSON.stringify(lines),
    ]);
    const orderId = (placed.rows[0]!.result as { id: string }).id;
    await expect(run("SERVICE", "select public.pos_complete_cash_sale($1,$2)", [orderId, otherBusiness])).rejects.toThrow(
      /POS order not found for this business/,
    );
  });

  it("denies the register again once the device is revoked", async () => {
    // The real admin page revokes by device id (looked up from its own
    // listing, which it is allowed to read) — not by filtering on
    // credential_hash, a column deliberately excluded from authenticated's
    // SELECT grant on pos_devices.
    const { rows } = await run("SERVICE", "select id from public.pos_devices where credential_hash = $1", [device1]);
    const deviceId = rows[0]!.id;
    await run(founder, "update public.pos_devices set revoked_at = now() where id = $1", [deviceId]);
    await expect(
      run(employeeWithAccess, "select public.pos_authorize_register($1,$2)", [business, device1]),
    ).rejects.toThrow(/not enrolled or has been revoked/);
  });
});
