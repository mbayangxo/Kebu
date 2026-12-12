/**
 * Real-SQL regression for retail_settlements and its new application-code
 * path. Before this change, retail_settlements had real SQL/RLS coverage but
 * nothing in the app ever inserted a row into it: the register checkout flow
 * priced a cart and dead-ended ("Payment is unavailable..."), and
 * retail_kitchen_queue could never return a ticket. This exercises the real
 * migration SQL verbatim (not reimplemented) against a disposable local
 * Postgres (PGlite), gated on KEBU_LOCAL_PGLITE_ROOT like the rest of this
 * suite's real-SQL tests.
 */
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  business,
  founder,
  employeeNoAccess,
  employeeWithAccess,
  otherBusiness,
  otherFounder,
  project,
  setupRetailDatabase,
} from "./retail-database-fixture";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;

type PgliteLike = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
  exec: (sql: string) => Promise<unknown>;
  transaction: <T>(fn: (tx: PgliteLike) => Promise<T>) => Promise<T>;
  close: () => Promise<void>;
};

const fp = (token: string) => createHash("sha256").update(token).digest("hex");
const registerToken = fp("retail-register-device-1");
const kitchenToken = fp("retail-kitchen-device-1");
const otherRegisterToken = fp("retail-register-device-other-business");

const location = "00000000-0000-4000-9200-000000000001";
const otherLocation = "00000000-0000-4000-9200-000000000101";
const product = "00000000-0000-4000-9200-000000000002";
const otherProduct = "00000000-0000-4000-9200-000000000102";
const checkoutId = "00000000-0000-4000-9200-000000000003";
const otherCheckoutId = "00000000-0000-4000-9200-000000000103";

describe.skipIf(!root)("retail cash settlement — real local Postgres", () => {
  let db: PgliteLike;
  let menuItemId: string;
  let otherMenuItemId: string;

  async function run(uid: string | "SERVICE", sql: string, params: unknown[] = []) {
    return db.transaction(async (tx) => {
      await tx.exec("set local role " + (uid === "SERVICE" ? "service_role" : "authenticated"));
      if (uid !== "SERVICE") await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
      return tx.query(sql, params);
    });
  }

  beforeAll(async () => {
    const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
    db = new PGlite();
    await setupRetailDatabase(db);

    // Business 1: a real location, an enrolled register device, a kitchen
    // device, and an employee with explicit register-only staff access
    // (employeeNoAccess, also a real business member, gets none).
    await run(founder, "insert into public.retail_locations(id,business_id,code,name,address,timezone) values ($1,$2,'L1','Fixture Store','1 Main St','America/New_York')", [location, business]);
    await run(founder, "insert into public.retail_devices(business_id,location_id,label,kind,credential_hash) values ($1,$2,'Register','register',$3),($1,$2,'Kitchen display','kitchen',$4)", [business, location, registerToken, kitchenToken]);
    await run(founder, "insert into public.retail_staff_assignments(business_id,location_id,user_id,capability) values ($1,$2,$3,'register')", [business, location, employeeWithAccess]);

    await db.query("insert into public.project_products(id,project_id,is_active,track_stock,name) values ($1,$2,true,false,'Fixture Dish')", [product, project]);
    await run(founder, "select public.retail_publish_recipe($1,$2,'Mix well and serve hot')", [business, product]);
    const recipe = await run(founder, "select id from public.retail_menu_recipes($1) limit 1", [business]);
    await run(founder, "select public.retail_set_menu_item($1,$2,500,875)", [location, recipe.rows[0]!.id]);
    const menu = await run(employeeWithAccess, "select * from public.retail_order_menu($1,$2,'register')", [business, registerToken]);
    menuItemId = menu.rows[0]!.id as string;

    // Business 2: a second, unrelated tenant with its own store, register
    // device and checkout — used only to prove tenant isolation below.
    await run(otherFounder, "insert into public.retail_locations(id,business_id,code,name,address,timezone) values ($1,$2,'L1','Other Store','2 Side St','America/New_York')", [otherLocation, otherBusiness]);
    await run(otherFounder, "insert into public.retail_devices(business_id,location_id,label,kind,credential_hash) values ($1,$2,'Register','register',$3)", [otherBusiness, otherLocation, otherRegisterToken]);
    await db.query("insert into public.projects(id,business_id) values ($1,$2)", ["00000000-0000-4000-9200-000000000199", otherBusiness]);
    await db.query("insert into public.project_products(id,project_id,is_active,track_stock,name) values ($1,$2,true,false,'Other Dish')", [otherProduct, "00000000-0000-4000-9200-000000000199"]);
    await run(otherFounder, "select public.retail_publish_recipe($1,$2,'Other recipe')", [otherBusiness, otherProduct]);
    const otherRecipe = await run(otherFounder, "select id from public.retail_menu_recipes($1) limit 1", [otherBusiness]);
    await run(otherFounder, "select public.retail_set_menu_item($1,$2,500,875)", [otherLocation, otherRecipe.rows[0]!.id]);
    const otherMenu = await run(otherFounder, "select * from public.retail_order_menu($1,$2,'register')", [otherBusiness, otherRegisterToken]);
    otherMenuItemId = otherMenu.rows[0]!.id as string;
  });

  afterAll(async () => {
    await db.close();
  });

  it("prices a real register cart for $10.88 (2 x $5.00 + 8.75% tax)", async () => {
    const quoted = await run(employeeWithAccess, "select public.retail_create_checkout($1,$2,'register',$3,$4) as result", [
      business, registerToken, checkoutId, JSON.stringify({ [menuItemId]: 2 }),
    ]);
    expect(quoted.rows[0]!.result).toMatchObject({ id: checkoutId, subtotal_cents: 1000, tax_cents: 88, total_cents: 1088 });
  });

  it("refuses an employee with no register capability, even though they are a real business member", async () => {
    await expect(
      run(employeeNoAccess, "select public.retail_settle_checkout_cash($1,$2,$3,$4) as result", [business, registerToken, checkoutId, 1200]),
    ).rejects.toThrow(/Register access denied/);
  });

  it("refuses cash tendered below the priced total, and inserts no settlement", async () => {
    await expect(
      run(employeeWithAccess, "select public.retail_settle_checkout_cash($1,$2,$3,$4) as result", [business, registerToken, checkoutId, 1000]),
    ).rejects.toThrow(/Cash tendered must cover the total due/);
    const rows = await run("SERVICE", "select count(*)::int as n from public.retail_settlements where checkout_id=$1", [checkoutId]);
    expect(rows.rows[0]!.n).toBe(0);
  });

  it("refuses a different business's register, even reusing this business's real device credential as the fingerprint", async () => {
    await expect(
      run(otherFounder, "select public.retail_settle_checkout_cash($1,$2,$3,$4) as result", [otherBusiness, registerToken, checkoutId, 1200]),
    ).rejects.toThrow(/Device access denied/);
  });

  it("refuses this business's own founder settling a checkout that belongs to a different business", async () => {
    const quoted = await run(otherFounder, "select public.retail_create_checkout($1,$2,'register',$3,$4) as result", [
      otherBusiness, otherRegisterToken, otherCheckoutId, JSON.stringify({ [otherMenuItemId]: 2 }),
    ]);
    expect((quoted.rows[0]!.result as { id: string }).id).toBe(otherCheckoutId);
    await expect(
      run(founder, "select public.retail_settle_checkout_cash($1,$2,$3,$4) as result", [business, registerToken, otherCheckoutId, 5000]),
    ).rejects.toThrow(/Checkout unavailable for this register/);
  });

  it("records a real cash payment, computes correct change, and the unpaid order is not yet in the kitchen queue", async () => {
    const before = await run(founder, "select * from public.retail_kitchen_queue($1,$2)", [business, kitchenToken]);
    expect(before.rows).toHaveLength(0);

    const settled = await run(employeeWithAccess, "select public.retail_settle_checkout_cash($1,$2,$3,$4) as result", [
      business, registerToken, checkoutId, 1200,
    ]);
    expect(settled.rows[0]!.result).toEqual({ checkout_id: checkoutId, paid_cents: 1088, change_cents: 112 });
  });

  it("is idempotent: a retry with a different tendered amount keeps the original paid amount and never double-charges or duplicates the row", async () => {
    const retried = await run(employeeWithAccess, "select public.retail_settle_checkout_cash($1,$2,$3,$4) as result", [
      business, registerToken, checkoutId, 2000,
    ]);
    expect(retried.rows[0]!.result).toEqual({ checkout_id: checkoutId, paid_cents: 1088, change_cents: 912 });
    const rows = await run("SERVICE", "select count(*)::int as n, sum(paid_cents)::int as total from public.retail_settlements where checkout_id=$1", [checkoutId]);
    expect(rows.rows[0]).toMatchObject({ n: 1, total: 1088 });
  });

  it("now reaches the real kitchen queue, and the existing kitchen-state pipeline still works end to end", async () => {
    const queue = await run(founder, "select * from public.retail_kitchen_queue($1,$2)", [business, kitchenToken]);
    expect(queue.rows).toHaveLength(1);
    expect(queue.rows[0]).toMatchObject({ id: checkoutId, state: "new" });

    const started = await run(founder, "select public.retail_advance_kitchen($1,$2,$3,'new') as ok", [business, kitchenToken, checkoutId]);
    expect(started.rows[0]!.ok).toBe(true);
    const ready = await run(founder, "select public.retail_advance_kitchen($1,$2,$3,'preparing') as ok", [business, kitchenToken, checkoutId]);
    expect(ready.rows[0]!.ok).toBe(true);
    const after = await run(founder, "select * from public.retail_kitchen_queue($1,$2)", [business, kitchenToken]);
    expect(after.rows).toHaveLength(0); // a ready ticket leaves the active queue
  });

  it("proves retail_settlements has no direct access for authenticated at all — not RLS-filtered rows, a real permission denial", async () => {
    await expect(run(founder, "select * from public.retail_settlements where checkout_id=$1", [checkoutId])).rejects.toThrow(
      /permission denied for table retail_settlements/,
    );
    // Control: the same query succeeds for service_role, proving the denial
    // above is the table's grants, not a missing table or broken fixture.
    const asService = await run("SERVICE", "select * from public.retail_settlements where checkout_id=$1", [checkoutId]);
    expect(asService.rows).toHaveLength(1);
  });
});
