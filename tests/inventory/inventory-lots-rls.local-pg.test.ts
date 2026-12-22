/**
 * Real-SQL verification of inventory_lots / lot_movements /
 * inventory_lot_sources and their RPCs (20261204010000_inventory_lots.sql),
 * applied verbatim against PGlite on top of the two real migrations it
 * depends on (business_locations, business_capabilities) — not a
 * reimplementation. Same convention as
 * tests/shop/joko-fulfillment-rls.local-pg.test.ts.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
type Db = {
  exec: (sql: string) => Promise<unknown>;
  query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<{ rows: T[] }>;
  close: () => Promise<void>;
};

const founder = "11111111-1111-4111-8111-111111111111";
const stranger = "22222222-2222-4222-8222-222222222222";
const storeManager = "33333333-3333-4333-8333-333333333333";

const SCHEMA_FIXTURE = `
  create extension if not exists pgcrypto;
  create schema auth;
  create table auth.users(id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  do $$begin
    if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
    if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
    if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
  end$$;
  alter default privileges in schema public grant all on tables to authenticated, anon, service_role;
  alter default privileges in schema public grant execute on functions to authenticated, anon, service_role;
  grant usage on schema public, auth to authenticated, anon, service_role;
  grant execute on all functions in schema auth to authenticated, anon, service_role;

  create table public.businesses (id uuid primary key default gen_random_uuid(), category text not null default 'food');
  create table public.business_members (
    business_id uuid not null references public.businesses(id),
    user_id uuid not null references auth.users(id),
    role text not null default 'founder',
    status text not null default 'active',
    primary key (business_id, user_id)
  );
  create table public.business_locations (
    id uuid primary key default gen_random_uuid(),
    business_id uuid not null references public.businesses(id),
    name text not null default 'Main'
  );
  create table public.projects (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references auth.users(id),
    business_id uuid references public.businesses(id),
    title text not null default ''
  );
  create table public.project_products (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects(id),
    business_id uuid references public.businesses(id),
    name text not null default 'Product'
  );
  -- Real production shape: project_products is readable only by the
  -- project's owner_id (supabase/migrations_archive/legacy/
  -- 022_site_products_and_create_designs.sql) — NOT by business members in
  -- general. inventory_lot_eligible_products() exists precisely to work
  -- around this for a non-owner store_manager/administrator.
  alter table public.project_products enable row level security;
  create policy project_products_owner_only on public.project_products for select to authenticated using (
    exists (select 1 from public.projects p where p.id = project_products.project_id and p.owner_id = (select auth.uid()))
  );
`;

async function openDb(): Promise<Db> {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const { pgcrypto } = await import(pathToFileURL(resolve(root!, "dist/contrib/pgcrypto.js")).href);
  const db: Db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SCHEMA_FIXTURE);
  await db.exec(`insert into auth.users(id) values ('${founder}'), ('${stranger}'), ('${storeManager}');`);
  await db.exec(readFileSync(resolve("supabase/migrations/20261204000100_business_capabilities.sql"), "utf8"));
  await db.exec(readFileSync(resolve("supabase/migrations/20261204010000_inventory_lots.sql"), "utf8"));
  return db;
}

async function asUser<T = Record<string, unknown>>(db: Db, userId: string, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${userId}'; set role authenticated;`);
  return db.query<T>(sql, params);
}

async function asService<T = Record<string, unknown>>(db: Db, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set role service_role;`);
  return db.query<T>(sql, params);
}

/** A business with the founder as an active member, a location, and a project_product. */
async function makeEligibleBusiness(db: Db, userId = founder) {
  const [{ id: businessId }] = (await asService<{ id: string }>(db, "insert into public.businesses(category) values ('food') returning id")).rows;
  await asService(db, "insert into public.business_members(business_id,user_id,role) values ($1,$2,'founder')", [businessId, userId]);
  const [{ id: locationId }] = (
    await asService<{ id: string }>(db, "insert into public.business_locations(business_id,name) values ($1,'Dakar Kitchen') returning id", [businessId])
  ).rows;
  const [{ id: projectId }] = (await asService<{ id: string }>(db, "insert into public.projects(owner_id,business_id,title) values ($1,$2,'Shop') returning id", [userId, businessId])).rows;
  const [{ id: productId }] = (
    await asService<{ id: string }>(db, "insert into public.project_products(project_id,business_id,name) values ($1,$2,'Blueberry Jam') returning id", [projectId, businessId])
  ).rows;
  return { businessId, locationId, productId };
}

async function grantInventoryLots(db: Db, businessId: string) {
  await asService(db, "select * from public.grant_business_capability($1,'inventory_lots','active')", [businessId]);
}

describe.skipIf(!root)("inventory_lots / lot_movements / inventory_lot_sources (local fixture)", () => {
  it("without the inventory_lots capability granted, a founder gets zero rows reading lots, and a real RLS rejection trying to receive one", async () => {
    const db = await openDb();
    const { businessId, locationId, productId } = await makeEligibleBusiness(db);
    // Deliberately NOT granted.
    const read = await asUser<{ id: string }>(db, founder, "select id from public.inventory_lots where business_id=$1", [businessId]);
    expect(read.rows).toHaveLength(0);

    await expect(
      asUser(db, founder, "select * from public.receive_inventory_lot($1,$2,$3,'LOT-1','purchased','Supplier X',null,100,'kg',500,now(),null,null,null)", [
        businessId,
        locationId,
        productId,
      ]),
    ).rejects.toThrow(/does not have the inventory lots capability/i);

    // Direct insert (bypassing the RPC) is also blocked by RLS, not just the RPC's own check.
    await expect(
      asUser(
        db,
        founder,
        "insert into public.inventory_lots(business_id,location_id,product_id,lot_code,source_type,supplier_name,quantity_received,unit_of_measure) values ($1,$2,$3,'LOT-DIRECT','purchased','Supplier X',10,'kg') returning id",
        [businessId, locationId, productId],
      ),
    ).rejects.toThrow(/permission denied|row-level security/i);
    await db.close();
  }, 30_000);

  it("receive_inventory_lot records the lot and an initial 'receipt' movement; remaining quantity equals quantity received", async () => {
    const db = await openDb();
    const { businessId, locationId, productId } = await makeEligibleBusiness(db);
    await grantInventoryLots(db, businessId);

    const lot = await asUser<{ id: string; quantity_received: string }>(
      db,
      founder,
      "select * from public.receive_inventory_lot($1,$2,$3,'LOT-100','purchased','Senegal Blueberry Farms',null,100,'kg',500,now(),null,(now()+interval '30 days')::date,null)",
      [businessId, locationId, productId],
    );
    expect(lot.rows).toHaveLength(1);
    const lotId = lot.rows[0]!.id;

    const movements = await asUser<{ movement_type: string; quantity_delta: string }>(db, founder, "select movement_type, quantity_delta from public.lot_movements where lot_id=$1", [lotId]);
    expect(movements.rows).toHaveLength(1);
    expect(movements.rows[0]?.movement_type).toBe("receipt");
    expect(Number(movements.rows[0]?.quantity_delta)).toBe(100);

    const remaining = await asUser<{ remaining: string }>(db, founder, "select public.lot_remaining_quantity($1) as remaining", [lotId]);
    expect(Number(remaining.rows[0]?.remaining)).toBe(100);
    await db.close();
  }, 30_000);

  it("record_lot_movement appends a consumption movement and never mutates the lot row itself (append-only ledger)", async () => {
    const db = await openDb();
    const { businessId, locationId, productId } = await makeEligibleBusiness(db);
    await grantInventoryLots(db, businessId);
    const lot = await asUser<{ id: string }>(
      db,
      founder,
      "select * from public.receive_inventory_lot($1,$2,$3,'LOT-200','purchased','Supplier X',null,50,'kg',null,now(),null,null,null)",
      [businessId, locationId, productId],
    );
    const lotId = lot.rows[0]!.id;

    await asUser(db, founder, "select * from public.record_lot_movement($1,$2,'consumption',20,'used in jam batch')", [businessId, lotId]);
    const remaining = await asUser<{ remaining: string }>(db, founder, "select public.lot_remaining_quantity($1) as remaining", [lotId]);
    expect(Number(remaining.rows[0]?.remaining)).toBe(30);

    // inventory_lots itself never changes — quantity_received is the original receipt, untouched.
    const lotRow = await asUser<{ quantity_received: string }>(db, founder, "select quantity_received from public.inventory_lots where id=$1", [lotId]);
    expect(Number(lotRow.rows[0]?.quantity_received)).toBe(50);

    // The ledger table grants no UPDATE/DELETE at all — truly append-only.
    await expect(
      asUser(db, founder, "update public.lot_movements set quantity_delta=999 where lot_id=$1 and movement_type='consumption' returning id", [lotId]),
    ).rejects.toThrow(/permission denied/i);
    await expect(asUser(db, founder, "delete from public.lot_movements where lot_id=$1 returning id", [lotId])).rejects.toThrow(/permission denied/i);
    await db.close();
  }, 30_000);

  it("record_lot_movement refuses to write off more than the lot's remaining quantity", async () => {
    const db = await openDb();
    const { businessId, locationId, productId } = await makeEligibleBusiness(db);
    await grantInventoryLots(db, businessId);
    const lot = await asUser<{ id: string }>(
      db,
      founder,
      "select * from public.receive_inventory_lot($1,$2,$3,'LOT-300','purchased','Supplier X',null,10,'kg',null,now(),null,null,null)",
      [businessId, locationId, productId],
    );
    const lotId = lot.rows[0]!.id;
    await expect(asUser(db, founder, "select * from public.record_lot_movement($1,$2,'write_off',15,'spoiled')", [businessId, lotId])).rejects.toThrow(/below zero/i);
    await db.close();
  }, 30_000);

  it("a business cannot see or write another business's lots or movements", async () => {
    const db = await openDb();
    const a = await makeEligibleBusiness(db, founder);
    await grantInventoryLots(db, a.businessId);
    const lot = await asUser<{ id: string }>(
      db,
      founder,
      "select * from public.receive_inventory_lot($1,$2,$3,'LOT-A1','purchased','Supplier X',null,10,'kg',null,now(),null,null,null)",
      [a.businessId, a.locationId, a.productId],
    );
    const lotId = lot.rows[0]!.id;

    const b = await makeEligibleBusiness(db, stranger);
    await grantInventoryLots(db, b.businessId);

    const read = await asUser<{ id: string }>(db, stranger, "select id from public.inventory_lots where id=$1", [lotId]);
    expect(read.rows).toHaveLength(0);
    const movementsRead = await asUser<{ id: string }>(db, stranger, "select id from public.lot_movements where lot_id=$1", [lotId]);
    expect(movementsRead.rows).toHaveLength(0);

    // Business B, even though IT has the capability, cannot record a movement against A's lot.
    await expect(asUser(db, stranger, "select * from public.record_lot_movement($1,$2,'consumption',1,'x')", [b.businessId, lotId])).rejects.toThrow(/lot not found/i);
    await db.close();
  }, 30_000);

  it("inventory_lot_stock lists current remaining quantity per lot, ordered by soonest expiry", async () => {
    const db = await openDb();
    const { businessId, locationId, productId } = await makeEligibleBusiness(db);
    await grantInventoryLots(db, businessId);
    await asUser(
      db,
      founder,
      "select * from public.receive_inventory_lot($1,$2,$3,'LOT-EXP-LATE','purchased','Supplier X',null,10,'kg',null,now(),null,(now()+interval '60 days')::date,null)",
      [businessId, locationId, productId],
    );
    await asUser(
      db,
      founder,
      "select * from public.receive_inventory_lot($1,$2,$3,'LOT-EXP-SOON','purchased','Supplier X',null,10,'kg',null,now(),null,(now()+interval '5 days')::date,null)",
      [businessId, locationId, productId],
    );
    const stock = await asUser<{ lot_code: string; remaining_quantity: string }>(db, founder, "select * from public.inventory_lot_stock($1)", [businessId]);
    expect(stock.rows.map((r) => r.lot_code)).toEqual(["LOT-EXP-SOON", "LOT-EXP-LATE"]);
    expect(stock.rows.every((r) => Number(r.remaining_quantity) === 10)).toBe(true);
    await db.close();
  }, 30_000);

  it("inventory_lot_eligible_products lists products for a store_manager who is NOT the website project's owner_id", async () => {
    const db = await openDb();
    const { businessId, productId } = await makeEligibleBusiness(db);
    await grantInventoryLots(db, businessId);
    await asService(db, "insert into public.business_members(business_id,user_id,role) values ($1,$2,'store_manager')", [businessId, storeManager]);

    // project_products' own RLS (owner_id-only, matching real production shape)
    // correctly hides it from the store_manager on a raw select...
    const direct = await asUser<{ id: string }>(db, storeManager, "select id from public.project_products where business_id=$1", [businessId]);
    expect(direct.rows).toHaveLength(0);

    // ...but the dedicated RPC, which does its own business_members check
    // instead of relying on that owner-only policy, correctly includes it.
    const viaRpc = await asUser<{ id: string; name: string }>(db, storeManager, "select * from public.inventory_lot_eligible_products($1)", [businessId]);
    expect(viaRpc.rows.map((r) => r.id)).toContain(productId);
    await db.close();
  }, 30_000);

  it("recall trace: finds a produced lot from its purchased source lot, and goes two hops (jam -> gift basket)", async () => {
    const db = await openDb();
    const { businessId, locationId, productId } = await makeEligibleBusiness(db);
    await grantInventoryLots(db, businessId);

    const blueberries = await asUser<{ id: string }>(
      db,
      founder,
      "select * from public.receive_inventory_lot($1,$2,$3,'BLUEBERRY-1','purchased','Senegal Blueberry Farms',null,100,'kg',null,now(),null,null,null)",
      [businessId, locationId, productId],
    );
    const blueberryLotId = blueberries.rows[0]!.id;

    const jam = await asUser<{ id: string }>(
      db,
      founder,
      `select * from public.receive_inventory_lot($1,$2,$3,'JAM-1','produced',null,null,40,'jars',null,now(),current_date,(now()+interval '365 days')::date,
        $4::jsonb)`,
      [businessId, locationId, productId, JSON.stringify([{ source_lot_id: blueberryLotId, quantity_consumed: 80, unit_of_measure: "kg" }])],
    );
    const jamLotId = jam.rows[0]!.id;

    const giftBasket = await asUser<{ id: string }>(
      db,
      founder,
      `select * from public.receive_inventory_lot($1,$2,$3,'GIFT-1','produced',null,null,10,'baskets',null,now(),current_date,null,
        $4::jsonb)`,
      [businessId, locationId, productId, JSON.stringify([{ source_lot_id: jamLotId, quantity_consumed: 10, unit_of_measure: "jars" }])],
    );
    expect(giftBasket.rows).toHaveLength(1);

    const trace = await asUser<{ lot_code: string; depth: number; remaining_quantity: string }>(
      db,
      founder,
      "select lot_code, depth, remaining_quantity from public.inventory_lot_recall_trace($1,$2)",
      [businessId, blueberryLotId],
    );
    expect(trace.rows.map((r) => [r.lot_code, r.depth])).toEqual([
      ["BLUEBERRY-1", 0],
      ["JAM-1", 1],
      ["GIFT-1", 2],
    ]);
    expect(Number(trace.rows.find((r) => r.lot_code === "GIFT-1")?.remaining_quantity)).toBe(10);

    // Consuming some of the jam is reflected live in the trace's remaining quantity.
    await asUser(db, founder, "select * from public.record_lot_movement($1,$2,'consumption',15,'sold at retail')", [businessId, jamLotId]);
    const traceAfter = await asUser<{ lot_code: string; remaining_quantity: string }>(
      db,
      founder,
      "select lot_code, remaining_quantity from public.inventory_lot_recall_trace($1,$2)",
      [businessId, blueberryLotId],
    );
    expect(Number(traceAfter.rows.find((r) => r.lot_code === "JAM-1")?.remaining_quantity)).toBe(25);
    await db.close();
  }, 30_000);

  it("receive_inventory_lot refuses a produced lot citing a source lot that belongs to another business", async () => {
    const db = await openDb();
    const a = await makeEligibleBusiness(db, founder);
    await grantInventoryLots(db, a.businessId);
    const aLot = await asUser<{ id: string }>(
      db,
      founder,
      "select * from public.receive_inventory_lot($1,$2,$3,'A-LOT','purchased','Supplier X',null,10,'kg',null,now(),null,null,null)",
      [a.businessId, a.locationId, a.productId],
    );
    const aLotId = aLot.rows[0]!.id;

    const b = await makeEligibleBusiness(db, stranger);
    await grantInventoryLots(db, b.businessId);
    await expect(
      asUser(
        db,
        stranger,
        `select * from public.receive_inventory_lot($1,$2,$3,'B-LOT','produced',null,null,5,'kg',null,now(),current_date,null,$4::jsonb)`,
        [b.businessId, b.locationId, b.productId, JSON.stringify([{ source_lot_id: aLotId, quantity_consumed: 5, unit_of_measure: "kg" }])],
      ),
    ).rejects.toThrow(/permission denied|row-level security/i);
    await db.close();
  }, 30_000);
});
