/**
 * Real-SQL verification of Slice 3 (Manufacturing) --
 * supabase/migrations/20261205010000_manufacturing_batches_and_order_fulfillment.sql
 * -- applied verbatim against PGlite on top of the real migrations it
 * depends on (recipe versions, business_capabilities, inventory_lots,
 * recipe_lab_and_product_gate), plus a minimal synthetic shop_orders/
 * shop_order_items fixture (those tables are not created by any migration
 * this test file needs, so they are declared directly here, matching only
 * the real production columns these functions actually reference). Same
 * convention as tests/inventory/inventory-lots-rls.local-pg.test.ts and
 * tests/business/recipe-lab-product-gate-rls.local-pg.test.ts.
 *
 * Proves the founder's own worked example end to end: a purchased
 * blueberry lot -> a production batch that consumes a specific quantity of
 * it -> a packaged jam output lot (produced, linked via
 * inventory_lot_sources) -> a real test order fulfilled from that jam lot
 * -> the upgraded inventory_lot_recall_trace surfaces that exact order.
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

  create table public.businesses (public_kebu_id text unique, id uuid primary key default gen_random_uuid(), category text not null default 'food');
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
    name text not null default 'Main',
    active boolean not null default true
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
    name text not null default 'Product',
    is_active boolean not null default true
  );
  -- Real production shape: project_products is readable only by the
  -- project's owner_id, not business members generally (see
  -- tests/inventory/inventory-lots-rls.local-pg.test.ts's own comment).
  alter table public.project_products enable row level security;
  create policy project_products_owner_only on public.project_products for select to authenticated using (
    exists (select 1 from public.projects p where p.id = project_products.project_id and p.owner_id = (select auth.uid()))
  );

  -- Minimal shop_orders / shop_order_items fixture: real production columns
  -- only, matching supabase/migrations_archive/legacy/039_shop_orders.sql
  -- and 046_shop_cart_order_items.sql for the columns this slice actually
  -- reads/writes. RLS matches production exactly (project.owner_id-only) --
  -- the same gap manufacturing_eligible_orders/assign_order_line_lot_consumption
  -- and the upgraded inventory_lot_recall_trace work around with their own
  -- business_members role check, same reason inventory_lot_eligible_products
  -- already works around it for project_products.
  create table public.shop_orders (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects(id),
    product_id uuid references public.project_products(id),
    product_name text not null default 'Product',
    quantity integer not null default 1,
    customer_name text not null default 'Customer',
    status text not null default 'pending',
    order_number text,
    created_at timestamptz not null default now()
  );
  alter table public.shop_orders enable row level security;
  create policy shop_orders_owner_only on public.shop_orders for select to authenticated using (
    exists (select 1 from public.projects p where p.id = shop_orders.project_id and p.owner_id = (select auth.uid()))
  );
  create table public.shop_order_items (
    id uuid primary key default gen_random_uuid(),
    order_id uuid not null references public.shop_orders(id),
    product_id uuid references public.project_products(id),
    product_name text not null default 'Product',
    quantity integer not null default 1
  );
  alter table public.shop_order_items enable row level security;
  create policy shop_order_items_owner_only on public.shop_order_items for select to authenticated using (
    exists (select 1 from public.shop_orders o join public.projects p on p.id = o.project_id where o.id = shop_order_items.order_id and p.owner_id = (select auth.uid()))
  );

  -- storage.* stub, same shape as tests/business/recipe-lab-product-gate-rls.local-pg.test.ts
  -- (recipe_lab_and_product_gate.sql inserts into storage.buckets and creates storage.objects policies).
  create schema storage;
  create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects(id uuid default gen_random_uuid() primary key, bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
  grant usage on schema storage to authenticated, anon, service_role;
  grant select, insert, update, delete on storage.objects to authenticated;
  grant select on storage.buckets to authenticated;
`;

const MIGRATIONS = [
  "supabase/migrations/20261126000300_yanmay_recipe_versions.sql",
  "supabase/migrations/20261204000100_business_capabilities.sql",
  "supabase/migrations/20261204010000_inventory_lots.sql",
  "supabase/migrations/20261204020000_recipe_lab_and_product_gate.sql",
  "supabase/migrations/20261205010000_manufacturing_batches_and_order_fulfillment.sql",
  "supabase/migrations/20261220010000_batch_quality_reviews.sql",
];

async function openDb(): Promise<Db> {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const { pgcrypto } = await import(pathToFileURL(resolve(root!, "dist/contrib/pgcrypto.js")).href);
  const db: Db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SCHEMA_FIXTURE);
  await db.exec(`insert into auth.users(id) values ('${founder}'), ('${stranger}'), ('${storeManager}');`);
  for (const file of MIGRATIONS) await db.exec(readFileSync(resolve(file), "utf8"));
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

async function grant(db: Db, businessId: string, capability: string) {
  await asService(db, "select * from public.grant_business_capability($1,$2,'active')", [businessId, capability]);
}

/** A business with the founder as an active member, a Shop project the founder owns, a sellable product (Jam), and a location. */
async function makeBusiness(db: Db, userId = founder, category = "food") {
  const [{ id: businessId }] = (await asService<{ id: string }>(db, "insert into public.businesses(category) values ($1) returning id", [category])).rows;
  await asService(db, "insert into public.business_members(business_id,user_id,role) values ($1,$2,'founder')", [businessId, userId]);
  const [{ id: projectId }] = (await asService<{ id: string }>(db, "insert into public.projects(owner_id,business_id,title) values ($1,$2,'Shop') returning id", [userId, businessId])).rows;
  const [{ id: productId }] = (
    await asService<{ id: string }>(db, "insert into public.project_products(project_id,business_id,name) values ($1,$2,'Blueberry Jam') returning id", [projectId, businessId])
  ).rows;
  const [{ id: locationId }] = (await asService<{ id: string }>(db, "insert into public.business_locations(business_id,name) values ($1,'Dakar Kitchen') returning id", [businessId])).rows;
  return { businessId, projectId, productId, locationId };
}

async function publishRecipe(db: Db, userId: string, businessId: string, productId: string) {
  const v = await asUser<{ retail_publish_recipe: number }>(db, userId, "select public.retail_publish_recipe($1,$2,'Mix and jar')", [businessId, productId]);
  const recipe = await asService<{ id: string }>(db, "select id from public.retail_recipe_versions where business_id=$1 and product_id=$2 and version=$3", [
    businessId,
    productId,
    v.rows[0]!.retail_publish_recipe,
  ]);
  return recipe.rows[0]!.id;
}

describe.skipIf(!root)("Manufacturing: production_batches / batch_ingredient_consumption / order_line_lot_consumption (local fixture)", () => {
  it("aggregates 100 enabled companies and removes suspended or unauthorized access", async () => {
    const db = await openDb();
    const ids = (await asService<{ id: string }>(db,
      "insert into public.businesses(category) select 'food' from generate_series(1,100) returning id")).rows.map(r => r.id);
    await asService(db, "insert into public.business_members(business_id,user_id,role) select id,$1,'founder' from public.businesses", [founder]);
    await asService(db, "select public.grant_business_capability(id,'manufacturing','active') from public.businesses");
    await asService(db, "insert into public.business_members(business_id,user_id,role) values ($1,$2,'viewer')", [ids[0], stranger]);
    const counts = async (user: string) => (await asUser<{ result: Record<string, unknown> }>(
      db, user, "select public.manufacturing_portfolio() as result")).rows[0]!.result;
    expect(Object.keys(await counts(founder)).sort()).toEqual([...ids].sort());
    expect(await counts(stranger)).toEqual({});
    await asService(db, "select public.grant_business_capability($1,'manufacturing','suspended')", [ids[0]]);
    await asService(db, "update public.business_members set status='inactive' where business_id=$1", [ids[1]]);
    expect(Object.keys(await counts(founder)).sort()).toEqual(ids.slice(2).sort());
  }, 30_000);

  it("a recipe with a Product Gate-blocked ingredient cannot be planned into a batch", async () => {
    const db = await openDb();
    const { businessId, productId, locationId } = await makeBusiness(db);
    await grant(db, businessId, "manufacturing");
    await grant(db, businessId, "inventory_lots");
    await grant(db, businessId, "recipe_lab");

    // Publish the recipe BEFORE Product Gate is even active for this ingredient
    // name — retail_publish_recipe's own gate check is evaluated live at
    // publish time, so this succeeds.
    const ing = [{ ingredient_name: "Pectin", quantity: 1, unit_of_measure: "kg", unit_cost_cents: 100, allergens: [] }];
    const recipeVersionId = await publishRecipeWithIngredients(db, businessId, productId, ing);

    // Product Gate is activated AFTER the recipe was published, and a pending
    // (not yet approved) certificate is submitted for "Pectin" — the gate
    // check inside create_production_batch is evaluated live, not snapshotted
    // at publish time, so this still blocks a batch from being planned.
    await grant(db, businessId, "product_gate");
    await asUser(
      db,
      founder,
      `insert into public.product_gate_certificates(business_id,ingredient_name,certificate_type,storage_path,file_name,mime_type,size_bytes,submitted_by)
       values ($1,'Pectin','organic','biz/cert.pdf','cert.pdf','application/pdf',1000,(select auth.uid())) returning id`,
      [businessId],
    );

    await expect(
      asUser(db, founder, "select * from public.create_production_batch($1,$2,$3,'B-1',10,'jars')", [businessId, locationId, recipeVersionId]),
    ).rejects.toThrow(/product gate approval before a batch can be created/i);
    await db.close();
  }, 30_000);

  async function publishRecipeWithIngredients(db: Db, businessId: string, productId: string, ingredients: unknown[]) {
    const v = await asUser<{ retail_publish_recipe: number }>(db, founder, "select public.retail_publish_recipe($1,$2,'Mix',$3::jsonb)", [
      businessId,
      productId,
      JSON.stringify(ingredients),
    ]);
    const recipe = await asService<{ id: string }>(db, "select id from public.retail_recipe_versions where business_id=$1 and product_id=$2 and version=$3", [
      businessId,
      productId,
      v.rows[0]!.retail_publish_recipe,
    ]);
    return recipe.rows[0]!.id;
  }

  it("without the manufacturing capability, create_production_batch is refused even with a clean recipe", async () => {
    const db = await openDb();
    const { businessId, productId, locationId } = await makeBusiness(db);
    const recipeVersionId = await publishRecipe(db, founder, businessId, productId);
    await expect(
      asUser(db, founder, "select * from public.create_production_batch($1,$2,$3,'B-1',10,'jars')", [businessId, locationId, recipeVersionId]),
    ).rejects.toThrow(/does not have the manufacturing capability/i);
    await db.close();
  }, 30_000);

  it("create_production_batch requires inventory_lots to also be active, with a clear error", async () => {
    const db = await openDb();
    const { businessId, productId, locationId } = await makeBusiness(db);
    await grant(db, businessId, "manufacturing");
    const recipeVersionId = await publishRecipe(db, founder, businessId, productId);
    await expect(
      asUser(db, founder, "select * from public.create_production_batch($1,$2,$3,'B-1',10,'jars')", [businessId, locationId, recipeVersionId]),
    ).rejects.toThrow(/also requires the inventory lots capability/i);
    await db.close();
  }, 30_000);

  it("the worked example end to end: blueberries -> batch -> jam lot -> a real order -> recall trace surfaces that order", async () => {
    const db = await openDb();
    for (const migration of ["20261201060000_askaan_rfq_negotiation.sql", "20261220020000_askaan_production_reviews.sql",
      "20261220030000_askaan_contract_batches.sql", "20261220040000_askaan_multi_batch.sql"]) {
      await db.exec(readFileSync(resolve("supabase/migrations", migration), "utf8"));
    }
    const { businessId, projectId, productId, locationId } = await makeBusiness(db);
    await grant(db, businessId, "manufacturing");
    await grant(db, businessId, "inventory_lots");
    const recipeVersionId = await publishRecipe(db, founder, businessId, productId);

    // 100lb of organic blueberries, purchased from the supplier.
    const blueberries = await asUser<{ id: string }>(
      db,
      founder,
      "select * from public.receive_inventory_lot($1,$2,$3,'BLUEBERRY-2026-11','purchased','Senegal Blueberry Farms',null,100,'lb',500,now(),null,null,null)",
      [businessId, locationId, productId],
    );
    const blueberryLotId = blueberries.rows[0]!.id;

    // Plan and start a batch using this recipe.
    const batch = await asUser<{ id: string; status: string }>(db, founder, "select * from public.create_production_batch($1,$2,$3,'JAM-BATCH-1',40,'jars',1500)", [
      businessId,
      locationId,
      recipeVersionId,
    ]);
    const batchId = batch.rows[0]!.id;
    // The accepted price and quantity come from the last counter, not the opening request.
    const buyer = await makeBusiness(db, stranger);
    await asService(db, "update public.businesses set public_kebu_id='JAM-PLANT' where id=$1", [businessId]);
    const thread = (await asUser<{id:string}>(db, stranger,
      "select askaan_create_rfq($1,'JAM-PLANT','Jam',50,'jars',30000,'XOF','Deliver to Dakar',null) as id",
      [buyer.businessId])).rows[0]!.id;
    await asUser(db, founder, "select askaan_respond_rfq($1,$2,'counter',40,'jars',28000,'XOF','Pickup in Dakar',null)", [businessId, thread]);
    await asUser(db, stranger, "select askaan_respond_rfq($1,$2,'accept',null,null,null,null,null,null)", [buyer.businessId, thread]);
    const progress = async (user: string) => (await asUser(db, user,
      "select askaan_factory_progress($1) as state", [thread])).rows[0]!.state;
    const link = (user: string, id = batchId) => asUser(db, user, "select askaan_assign_batch($1,$2)", [thread,id]);
    await expect(link(founder)).rejects.toThrow(/eligible/i);
    for (const [index, decision] of ["request","submit","approve","release"].entries()) {
      await asUser(db, decision === "submit" ? founder : stranger,
        "select askaan_review_production($1,$2,$3,$4,'Reviewed sample')",
        [thread,index,decision === "release" ? "handoff" : "sample",decision]);
    }
    expect(await progress(storeManager)).toBeNull();
    expect(await progress(stranger)).toMatchObject({ phase: "awaiting_assignment", options: null });
    expect(await progress(founder)).toMatchObject({ options: [{ id: batchId, code: "JAM-BATCH-1" }] });
    await expect(link(stranger)).rejects.toThrow(/supplier access/i);
    await expect(asUser(db, stranger, "select * from askaan_eligible_batches($1)", [thread])).rejects.toThrow(/permission denied/i);
    await expect(asUser(db, stranger, "select * from askaan_contract_batches")).rejects.toThrow(/permission denied/i);
    const plan = async (code: string, count: number) => (await asUser<{id:string}>(db, founder,
      "select * from create_production_batch($1,$2,$3,$4,$5,'jars')", [businessId,locationId,recipeVersionId,code,count])).rows[0]!.id;
    await expect(link(founder, await plan("WRONG-QUANTITY", 50))).rejects.toThrow(/eligible/i);
    const first = await plan("SPLIT-1", 15);
    const second = await plan("SPLIT-2", 25);
    await link(founder, first);
    await expect(link(founder)).rejects.toThrow(/eligible/i);
    await link(founder, second);
    expect(await progress(stranger)).toMatchObject({ agreed: 40, scheduled: 40, produced: 0, unit: "jars" });
    await asUser(db, founder, "select cancel_production_batch($1,$2)", [businessId, first]);
    expect(await progress(stranger)).toMatchObject({ scheduled: 25 });
    await asUser(db, founder, "select cancel_production_batch($1,$2)", [businessId, second]);
    const original = await plan("ORIGINAL", 40);
    await link(founder, original);
    await expect(link(founder)).rejects.toThrow(/eligible/i);
    await asUser(db, founder, "select cancel_production_batch($1,$2)", [businessId, original]);
    expect(await progress(stranger)).toMatchObject({ phase: "cancelled", options: null });
    await link(founder);
    expect(await progress(stranger)).toMatchObject({ phase: "planned", options: null });
    expect(batch.rows[0]!.status).toBe("planned");
    await asUser(db, founder, "select * from public.start_production_batch($1,$2)", [businessId, batchId]);

    // Consume 80lb of the blueberry lot into this batch -- a REAL lot_movements
    // consumption row, not a side-channel annotation.
    await asUser(db, founder, "select * from public.record_batch_consumption($1,$2,$3,80)", [businessId, batchId, blueberryLotId]);
    const remainingBlueberries = await asUser<{ remaining: string }>(db, founder, "select public.lot_remaining_quantity($1) as remaining", [blueberryLotId]);
    expect(Number(remainingBlueberries.rows[0]?.remaining)).toBe(20);

    // Complete the batch: 36 jars actually produced, becomes a NEW produced lot,
    // linked back to the blueberry lot via inventory_lot_sources.
    const review = "select public.review_production_batch($1,$2,$3,$4,$5) as revision";
    const hold = [businessId, batchId, 0, "hold", "Seal inspection failed"];
    await expect(asUser(db, stranger, review, hold)).rejects.toThrow(/access required/i);
    await expect(asUser(db, founder, review, [businessId, batchId, 0, "release", "Invalid release"])).rejects.toThrow(/invalid decision/i);
    await asUser(db, founder, review, hold);
    expect(await progress(stranger)).toMatchObject({ phase: "held", options: null });
    const portfolio = async (user: string) => (await asUser(db, user,
      "select public.manufacturing_portfolio() as counts")).rows[0]!.counts;
    expect(await portfolio(founder)).toEqual({ [businessId]: { planned: 1, running: 1, held: 1 } });
    expect(await portfolio(stranger)).toEqual({});
    await expect(asUser(db, founder, review, hold)).rejects.toThrow(/review changed/i);
    await expect(asUser(db, founder, "select * from public.complete_production_batch($1,$2,36,'JAM-2026-12-01')",
      [businessId, batchId])).rejects.toThrow(/production_batch_quality_hold/i);
    const list = "select r->'reviews' as reviews from public.manufacturing_reviewed_batches($1) r where r->>'batch_code'='JAM-BATCH-1'";
    expect((await asUser(db, stranger, list, [businessId])).rows).toHaveLength(0);
    await asUser(db, founder, review, [businessId, batchId, 1, "release", "New seals inspected"]);
    expect((await asUser(db, founder, list, [businessId])).rows).toMatchObject([{ reviews: [
      { decision: "hold", reviewer: founder }, { decision: "release", reason: "New seals inspected" },
    ] }]);
    expect(await portfolio(founder)).toEqual({ [businessId]: { planned: 1, running: 1, held: 0 } });
    const completed = await asUser<{ output_lot_id: string; status: string }>(
      db,
      founder,
      "select * from public.complete_production_batch($1,$2,36,'JAM-2026-12-01')",
      [businessId, batchId],
    );
    expect(completed.rows[0]!.status).toBe("completed");
    expect(await progress(stranger)).toMatchObject({ phase: "short_yield", options: null, scheduled: 40, produced: 36 });
    const jamLotId = completed.rows[0]!.output_lot_id;
    expect(jamLotId).toBeTruthy();

    const sources = await asService<{ source_lot_id: string; quantity_consumed: string }>(db, "select * from public.inventory_lot_sources where produced_lot_id=$1", [jamLotId]);
    expect(sources.rows).toHaveLength(1);
    expect(sources.rows[0]!.source_lot_id).toBe(blueberryLotId);
    expect(Number(sources.rows[0]!.quantity_consumed)).toBe(80);

    // A real test order (fixture data, not a real customer) for 2 jars of jam.
    const order = await asService<{ id: string }>(
      db,
      "insert into public.shop_orders(project_id,product_id,product_name,quantity,customer_name,status,order_number) values ($1,$2,'Blueberry Jam',2,'Aissatou Diallo','contacted','ORD-1001') returning id",
      [projectId, productId],
    );
    const orderId = order.rows[0]!.id;

    // A staff member manually assigns this order to the jam lot it was packed from.
    const assigned = await asUser<{ quantity_consumed: string }>(
      db,
      founder,
      "select * from public.assign_order_line_lot_consumption($1,$2,null,$3,2)",
      [businessId, orderId, jamLotId],
    );
    expect(Number(assigned.rows[0]!.quantity_consumed)).toBe(2);

    const remainingJam = await asUser<{ remaining: string }>(db, founder, "select public.lot_remaining_quantity($1) as remaining", [jamLotId]);
    expect(Number(remainingJam.rows[0]?.remaining)).toBe(34);

    // THE deliverable: the recall trace from the blueberry lot reaches the jam
    // lot AND surfaces the real order that consumed it.
    const trace = await asUser<{ lot_code: string; depth: number; affected_orders: { order_number: string; quantity_consumed: string; customer_name: string }[] }>(
      db,
      founder,
      "select lot_code, depth, affected_orders from public.inventory_lot_recall_trace($1,$2)",
      [businessId, blueberryLotId],
    );
    expect(trace.rows.map((r) => [r.lot_code, r.depth])).toEqual([
      ["BLUEBERRY-2026-11", 0],
      ["JAM-2026-12-01", 1],
    ]);
    const jamRow = trace.rows.find((r) => r.lot_code === "JAM-2026-12-01")!;
    expect(jamRow.affected_orders).toHaveLength(1);
    expect(jamRow.affected_orders[0]!.order_number).toBe("ORD-1001");
    expect(jamRow.affected_orders[0]!.customer_name).toBe("Aissatou Diallo");
    expect(Number(jamRow.affected_orders[0]!.quantity_consumed)).toBe(2);
    // The traced lot itself (depth 0) was never directly consumed by an order.
    const blueberryRow = trace.rows.find((r) => r.lot_code === "BLUEBERRY-2026-11")!;
    expect(blueberryRow.affected_orders).toEqual([]);
    await db.close();
  }, 30_000);

  it("a batch cannot complete with no recorded ingredient consumption, and cannot be cancelled once consumption exists", async () => {
    const db = await openDb();
    const { businessId, productId, locationId } = await makeBusiness(db);
    await grant(db, businessId, "manufacturing");
    await grant(db, businessId, "inventory_lots");
    const recipeVersionId = await publishRecipe(db, founder, businessId, productId);
    const batch = await asUser<{ id: string }>(db, founder, "select * from public.create_production_batch($1,$2,$3,'B-2',10,'jars')", [businessId, locationId, recipeVersionId]);
    const batchId = batch.rows[0]!.id;
    await asUser(db, founder, "select * from public.start_production_batch($1,$2)", [businessId, batchId]);

    await expect(asUser(db, founder, "select * from public.complete_production_batch($1,$2,10,'OUT-1')", [businessId, batchId])).rejects.toThrow(
      /record at least one ingredient consumption/i,
    );

    const blueberries = await asUser<{ id: string }>(
      db,
      founder,
      "select * from public.receive_inventory_lot($1,$2,$3,'LOT-X','purchased','Supplier X',null,10,'kg',null,now(),null,null,null)",
      [businessId, locationId, productId],
    );
    await asUser(db, founder, "select * from public.record_batch_consumption($1,$2,$3,5)", [businessId, batchId, blueberries.rows[0]!.id]);

    await expect(asUser(db, founder, "select * from public.cancel_production_batch($1,$2)", [businessId, batchId])).rejects.toThrow(
      /already has recorded ingredient consumption/i,
    );
    await db.close();
  }, 30_000);

  it("assign_order_line_lot_consumption refuses to assign more than the ordered quantity", async () => {
    const db = await openDb();
    const { businessId, projectId, productId, locationId } = await makeBusiness(db);
    await grant(db, businessId, "manufacturing");
    await grant(db, businessId, "inventory_lots");

    const lot = await asUser<{ id: string }>(
      db,
      founder,
      "select * from public.receive_inventory_lot($1,$2,$3,'JAM-SOLO','produced',null,null,10,'jars',null,now(),current_date,null,null)",
      [businessId, locationId, productId],
    );
    const lotId = lot.rows[0]!.id;
    const order = await asService<{ id: string }>(
      db,
      "insert into public.shop_orders(project_id,product_id,product_name,quantity,customer_name,status,order_number) values ($1,$2,'Jam',3,'Customer','pending','ORD-9') returning id",
      [projectId, productId],
    );
    const orderId = order.rows[0]!.id;

    await expect(asUser(db, founder, "select * from public.assign_order_line_lot_consumption($1,$2,null,$3,5)", [businessId, orderId, lotId])).rejects.toThrow(
      /more than the ordered quantity/i,
    );
    await asUser(db, founder, "select * from public.assign_order_line_lot_consumption($1,$2,null,$3,3)", [businessId, orderId, lotId]);
    await db.close();
  }, 30_000);

  it("cross-business isolation: a stranger with their own manufacturing-enabled business cannot touch business A's batches, consumption, or order assignments", async () => {
    const db = await openDb();
    const a = await makeBusiness(db, founder);
    await grant(db, a.businessId, "manufacturing");
    await grant(db, a.businessId, "inventory_lots");
    const recipeA = await publishRecipe(db, founder, a.businessId, a.productId);
    const batchA = await asUser<{ id: string }>(db, founder, "select * from public.create_production_batch($1,$2,$3,'A-B1',10,'jars')", [a.businessId, a.locationId, recipeA]);
    const lotA = await asUser<{ id: string }>(
      db,
      founder,
      "select * from public.receive_inventory_lot($1,$2,$3,'A-LOT','purchased','Supplier X',null,10,'kg',null,now(),null,null,null)",
      [a.businessId, a.locationId, a.productId],
    );

    const b = await makeBusiness(db, stranger);
    await grant(db, b.businessId, "manufacturing");
    await grant(db, b.businessId, "inventory_lots");

    await expect(
      asUser(db, stranger, "select * from public.start_production_batch($1,$2)", [b.businessId, batchA.rows[0]!.id]),
    ).rejects.toThrow(/batch not found/i);
    await expect(
      asUser(db, stranger, "select * from public.record_batch_consumption($1,$2,$3,1)", [b.businessId, batchA.rows[0]!.id, lotA.rows[0]!.id]),
    ).rejects.toThrow(/batch not found/i);

    const orderB = await asService<{ id: string }>(
      db,
      "insert into public.shop_orders(project_id,product_id,product_name,quantity,customer_name,status,order_number) values ($1,$2,'Thing',1,'Other Customer','pending','ORD-B') returning id",
      [b.projectId, b.productId],
    );
    // Business B (even though it itself has manufacturing+inventory_lots) cannot assign ITS order to business A's lot.
    await expect(
      asUser(db, stranger, "select * from public.assign_order_line_lot_consumption($1,$2,null,$3,1)", [b.businessId, orderB.rows[0]!.id, lotA.rows[0]!.id]),
    ).rejects.toThrow(/lot not found/i);
    // And business A's founder cannot assign business A's lot to business B's order either (order not under business A).
    await expect(
      asUser(db, founder, "select * from public.assign_order_line_lot_consumption($1,$2,null,$3,1)", [a.businessId, orderB.rows[0]!.id, lotA.rows[0]!.id]),
    ).rejects.toThrow(/order not found/i);

    // Direct table reads are blocked by RLS (zero grants to authenticated at all).
    await expect(asUser(db, stranger, "select id from public.production_batches where business_id=$1", [a.businessId])).rejects.toThrow(/permission denied/i);
    await expect(asUser(db, stranger, "select id from public.batch_ingredient_consumption")).rejects.toThrow(/permission denied/i);
    await expect(asUser(db, stranger, "select id from public.order_line_lot_consumption")).rejects.toThrow(/permission denied/i);
    await db.close();
  }, 30_000);

  it("a store_manager (not just founder/administrator) can run the full batch lifecycle", async () => {
    const db = await openDb();
    const { businessId, locationId, productId } = await makeBusiness(db);
    await grant(db, businessId, "manufacturing");
    await grant(db, businessId, "inventory_lots");
    await asService(db, "insert into public.business_members(business_id,user_id,role) values ($1,$2,'store_manager')", [businessId, storeManager]);
    const recipeVersionId = await publishRecipe(db, founder, businessId, productId);

    // The RAW input lot is received by the founder, who owns the underlying
    // Shop project (project_products/business_locations' own RLS is
    // owner_id-only — a pre-existing Slice 1 gap receive_inventory_lot's
    // direct-grant RLS defense-in-depth inherits, same one
    // inventory_lot_eligible_products was built to work around for READS;
    // this slice does not re-open that unrelated gap for a plain INSERT).
    // Everything Manufacturing-specific below (create/start/consume/complete)
    // is run by the store_manager, proving the role genuinely works end to end.
    const lot = await asUser<{ id: string }>(
      db,
      founder,
      "select * from public.receive_inventory_lot($1,$2,$3,'SM-LOT','purchased','Supplier X',null,10,'kg',null,now(),null,null,null)",
      [businessId, locationId, productId],
    );

    const batch = await asUser<{ id: string }>(db, storeManager, "select * from public.create_production_batch($1,$2,$3,'SM-B1',5,'jars')", [businessId, locationId, recipeVersionId]);
    await asUser(db, storeManager, "select * from public.start_production_batch($1,$2)", [businessId, batch.rows[0]!.id]);
    await asUser(db, storeManager, "select * from public.record_batch_consumption($1,$2,$3,5)", [businessId, batch.rows[0]!.id, lot.rows[0]!.id]);
    const completed = await asUser<{ status: string }>(db, storeManager, "select * from public.complete_production_batch($1,$2,4,'SM-OUT-1')", [businessId, batch.rows[0]!.id]);
    expect(completed.rows[0]!.status).toBe("completed");

    const list = await asUser<{ batch_code: string; status: string }>(db, storeManager, "select * from public.manufacturing_batch_list($1)", [businessId]);
    expect(list.rows.find((r) => r.batch_code === "SM-B1")?.status).toBe("completed");
    await db.close();
  }, 30_000);

  it("a planned batch with a gate-blocked recipe cannot be started even if it was planned before the certificate was submitted", async () => {
    const db = await openDb();
    const { businessId, productId, locationId } = await makeBusiness(db);
    await grant(db, businessId, "manufacturing");
    await grant(db, businessId, "inventory_lots");
    await grant(db, businessId, "recipe_lab");
    await grant(db, businessId, "product_gate");

    const ing = [{ ingredient_name: "Pectin", quantity: 1, unit_of_measure: "kg", unit_cost_cents: 100, allergens: [] }];
    const recipeVersionId = await publishRecipeWithIngredients(db, businessId, productId, ing);
    const batch = await asUser<{ id: string }>(db, founder, "select * from public.create_production_batch($1,$2,$3,'LATE-BLOCK',10,'jars')", [businessId, locationId, recipeVersionId]);

    // A certificate is submitted for Pectin AFTER the batch was already planned.
    await asUser(
      db,
      founder,
      `insert into public.product_gate_certificates(business_id,ingredient_name,certificate_type,storage_path,file_name,mime_type,size_bytes,submitted_by)
       values ($1,'Pectin','organic','biz/cert.pdf','cert.pdf','application/pdf',1000,(select auth.uid()))`,
      [businessId],
    );

    await expect(asUser(db, founder, "select * from public.start_production_batch($1,$2)", [businessId, batch.rows[0]!.id])).rejects.toThrow(
      /product gate approval before this batch can start/i,
    );
    await db.close();
  }, 30_000);
});
