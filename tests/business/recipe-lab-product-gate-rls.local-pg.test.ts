/**
 * Real-SQL verification of Slice 2 (Recipe Lab + thin Product Gate) —
 * supabase/migrations/20261204010500_fix_retail_locations_rename_regression.sql
 * and supabase/migrations/20261204020000_recipe_lab_and_product_gate.sql,
 * applied verbatim against PGlite on top of the real migrations they depend
 * on (retail locations/recipes/checkout, business_locations reconciliation,
 * business_capabilities) — not a reimplementation. Same convention as
 * tests/inventory/inventory-lots-rls.local-pg.test.ts and
 * tests/cloud/cloud-storage-rls.local-pg.test.ts (storage.* stub).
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
  create table public.pos_devices (
    id uuid primary key default gen_random_uuid(),
    business_id uuid references public.businesses(id),
    project_id uuid references public.projects(id),
    revoked_at timestamptz
  );
  alter table public.pos_devices enable row level security;
  create policy pos_devices_admin_enroll on public.pos_devices for insert to authenticated with check (true);

  -- storage.* stub, same shape as tests/cloud/cloud-storage-rls.local-pg.test.ts.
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
  "supabase/migrations/20261125000100_yanmay_retail_locations.sql",
  "supabase/migrations/20261126000100_yanmay_retail_staff.sql",
  "supabase/migrations/20261126000200_yanmay_retail_devices.sql",
  "supabase/migrations/20261126000300_yanmay_recipe_versions.sql",
  "supabase/migrations/20261126000400_yanmay_recipe_catalog_reads.sql",
  "supabase/migrations/20261126000500_yanmay_retail_checkout.sql",
  "supabase/migrations/20261126000600_yanmay_kitchen_queue.sql",
  "supabase/migrations/20261204000000_business_locations_reconciliation.sql",
  "supabase/migrations/20261204000100_business_capabilities.sql",
  "supabase/migrations/20261204010500_fix_retail_locations_rename_regression.sql",
  "supabase/migrations/20261204020000_recipe_lab_and_product_gate.sql",
];

async function openDb(): Promise<Db> {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const { pgcrypto } = await import(pathToFileURL(resolve(root!, "dist/contrib/pgcrypto.js")).href);
  const db: Db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SCHEMA_FIXTURE);
  await db.exec(`insert into auth.users(id) values ('${founder}'), ('${stranger}');`);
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

/** A business with the founder as an active member, a Shop project the founder owns, and a sellable product. */
async function makeBusiness(db: Db, userId = founder, category = "food") {
  const [{ id: businessId }] = (await asService<{ id: string }>(db, "insert into public.businesses(category) values ($1) returning id", [category])).rows;
  await asService(db, "insert into public.business_members(business_id,user_id,role) values ($1,$2,'founder')", [businessId, userId]);
  const [{ id: projectId }] = (await asService<{ id: string }>(db, "insert into public.projects(owner_id,business_id,title) values ($1,$2,'Shop') returning id", [userId, businessId])).rows;
  const [{ id: productId }] = (
    await asService<{ id: string }>(db, "insert into public.project_products(project_id,business_id,name) values ($1,$2,'Blueberry Jam') returning id", [projectId, businessId])
  ).rows;
  const [{ id: ingredientProductId }] = (
    await asService<{ id: string }>(db, "insert into public.project_products(project_id,business_id,name) values ($1,$2,'Peanuts') returning id", [projectId, businessId])
  ).rows;
  const [{ id: locationId }] = (
    await asService<{ id: string }>(db, "insert into public.business_locations(business_id,code,name,address,timezone) values ($1,'M','Main','addr','UTC') returning id", [businessId])
  ).rows;
  return { businessId, projectId, productId, ingredientProductId, locationId };
}

async function grant(db: Db, businessId: string, capability: string) {
  await asService(db, "select * from public.grant_business_capability($1,$2,'active')", [businessId, capability]);
}

const peanutIngredient = (overrides: Record<string, unknown> = {}) => [
  { ingredient_name: "Peanuts", quantity: 2, unit_of_measure: "kg", unit_cost_cents: 500, allergens: ["peanuts"], ...overrides },
];

describe.skipIf(!root)("Recipe Lab + Product Gate (local fixture)", () => {
  it("regression: retail_set_menu_item no longer references the renamed retail_locations table", async () => {
    const db = await openDb();
    const { businessId, productId, locationId } = await makeBusiness(db);
    const version = await asUser<{ retail_publish_recipe: number }>(db, founder, "select public.retail_publish_recipe($1,$2,'Mix and jar')", [businessId, productId]);
    const recipeRow = await asService<{ id: string }>(db, "select id from public.retail_recipe_versions where business_id=$1 and product_id=$2 and version=$3", [
      businessId,
      productId,
      version.rows[0]!.retail_publish_recipe,
    ]);
    await expect(asUser(db, founder, "select public.retail_set_menu_item($1,$2,500,875)", [locationId, recipeRow.rows[0]!.id])).resolves.toBeDefined();
    await db.close();
  }, 30_000);

  it("retail_publish_recipe refuses structured ingredients without the recipe_lab capability, but free-text publishing still works unaffected", async () => {
    const db = await openDb();
    const { businessId, productId } = await makeBusiness(db);
    await expect(
      asUser(db, founder, "select public.retail_publish_recipe($1,$2,'Mix well',$3::jsonb)", [businessId, productId, JSON.stringify(peanutIngredient())]),
    ).rejects.toThrow(/does not have the recipe lab capability/i);

    // Backward compatibility: the pre-existing free-text flow (no 4th arg) is untouched and never gated.
    const published = await asUser<{ retail_publish_recipe: number }>(db, founder, "select public.retail_publish_recipe($1,$2,'Mix well')", [businessId, productId]);
    expect(published.rows[0]?.retail_publish_recipe).toBe(1);
    await db.close();
  }, 30_000);

  it("with recipe_lab granted, publishing with structured ingredients derives a live cost roll-up and allergen list", async () => {
    const db = await openDb();
    const { businessId, productId, ingredientProductId } = await makeBusiness(db);
    await grant(db, businessId, "recipe_lab");

    const ingredients = [
      { ingredient_name: "Peanuts", ingredient_product_id: ingredientProductId, quantity: 2, unit_of_measure: "kg", unit_cost_cents: 500, allergens: ["peanuts"] },
      { ingredient_name: "Sugar", quantity: 1, unit_of_measure: "kg", unit_cost_cents: 150, allergens: [] },
    ];
    await asUser(db, founder, "select public.retail_publish_recipe($1,$2,'Mix well',$3::jsonb)", [businessId, productId, JSON.stringify(ingredients)]);

    // retail_recipe_catalog lists every product in the business (recipe or
    // not) — this business also has the "Peanuts" ingredient product with no
    // recipe of its own, so find the row for the actual recipe product.
    const catalog = await asUser<{ product_id: string; total_cost_cents: string; allergens: string[]; version: number | null }>(
      db,
      founder,
      "select * from public.retail_recipe_catalog($1)",
      [businessId],
    );
    const row = catalog.rows.find((r) => r.product_id === productId);
    expect(row).toBeDefined();
    // 2kg * 500c + 1kg * 150c = 1000 + 150 = 1150, derived live, never stored.
    expect(Number(row!.total_cost_cents)).toBe(1150);
    expect(row!.allergens).toEqual(["peanuts"]);

    const detail = await asUser<{ ingredient_name: string; product_name: string | null }>(db, founder, "select * from public.retail_recipe_ingredient_list($1,$2)", [
      businessId,
      // retail_recipe_catalog's recipe_id column.
      (await asService<{ id: string }>(db, "select id from public.retail_recipe_versions where business_id=$1 and product_id=$2", [businessId, productId])).rows[0]!.id,
    ]);
    expect(detail.rows.map((r) => r.ingredient_name).sort()).toEqual(["Peanuts", "Sugar"]);
    expect(detail.rows.find((r) => r.ingredient_name === "Peanuts")?.product_name).toBe("Peanuts");
    await db.close();
  }, 30_000);

  it("rejects an unknown allergen with a clear error, and rejects an ingredient product belonging to another business", async () => {
    const db = await openDb();
    const a = await makeBusiness(db, founder);
    await grant(db, a.businessId, "recipe_lab");
    await expect(
      asUser(db, founder, "select public.retail_publish_recipe($1,$2,'Mix',$3::jsonb)", [a.businessId, a.productId, JSON.stringify(peanutIngredient({ allergens: ["glitter"] }))]),
    ).rejects.toThrow(/unknown allergen/i);

    const b = await makeBusiness(db, stranger);
    await grant(db, b.businessId, "recipe_lab");
    await expect(
      asUser(db, founder, "select public.retail_publish_recipe($1,$2,'Mix',$3::jsonb)", [
        a.businessId,
        a.productId,
        JSON.stringify([{ ingredient_name: "Foreign", ingredient_product_id: b.productId, quantity: 1, unit_of_measure: "kg", unit_cost_cents: 100, allergens: [] }]),
      ]),
    ).rejects.toThrow(/outside this business/i);
    await db.close();
  }, 30_000);

  it("Product Gate: an ingredient with no submitted certificate is unrestricted even with product_gate active", async () => {
    const db = await openDb();
    const { businessId, productId } = await makeBusiness(db);
    await grant(db, businessId, "recipe_lab");
    await grant(db, businessId, "product_gate");
    await expect(
      asUser(db, founder, "select public.retail_publish_recipe($1,$2,'Mix',$3::jsonb)", [businessId, productId, JSON.stringify(peanutIngredient())]),
    ).resolves.toBeDefined();
    await db.close();
  }, 30_000);

  it("Product Gate: a pending certificate blocks the ingredient from a recipe; approval unblocks it; a founder cannot self-approve", async () => {
    const db = await openDb();
    const { businessId, productId, ingredientProductId } = await makeBusiness(db);
    await grant(db, businessId, "recipe_lab");
    await grant(db, businessId, "product_gate");

    const submitted = await asUser<{ id: string }>(
      db,
      founder,
      `insert into public.product_gate_certificates(business_id,product_id,certificate_type,storage_path,file_name,mime_type,size_bytes,submitted_by)
       values ($1,$2,'organic','biz/cert.pdf','cert.pdf','application/pdf',1000,(select auth.uid())) returning id`,
      [businessId, ingredientProductId],
    );
    const certId = submitted.rows[0]!.id;

    const ing = [{ ingredient_name: "Peanuts", ingredient_product_id: ingredientProductId, quantity: 1, unit_of_measure: "kg", unit_cost_cents: 500, allergens: ["peanuts"] }];
    await expect(asUser(db, founder, "select public.retail_publish_recipe($1,$2,'Mix',$3::jsonb)", [businessId, productId, JSON.stringify(ing)])).rejects.toThrow(
      /requires product gate approval/i,
    );

    // A founder cannot self-approve: neither the RPC nor a direct UPDATE is permitted.
    await expect(asUser(db, founder, "select public.product_gate_review_certificate($1,'approved','looks fine')", [certId])).rejects.toThrow(/permission denied/i);
    await expect(asUser(db, founder, "update public.product_gate_certificates set status='approved' where id=$1 returning id", [certId])).rejects.toThrow(/permission denied/i);

    // service_role (the admin review route) approves.
    await asService(db, "select * from public.product_gate_review_certificate($1,'approved','reviewed the uploaded document')", [certId]);
    await expect(asUser(db, founder, "select public.retail_publish_recipe($1,$2,'Mix',$3::jsonb)", [businessId, productId, JSON.stringify(ing)])).resolves.toBeDefined();
    await db.close();
  }, 30_000);

  it("Product Gate: a rejected certificate keeps the product blocked from sale at retail_set_menu_item", async () => {
    const db = await openDb();
    const { businessId, productId, locationId } = await makeBusiness(db);
    await grant(db, businessId, "product_gate");

    const version = await asUser<{ retail_publish_recipe: number }>(db, founder, "select public.retail_publish_recipe($1,$2,'Mix')", [businessId, productId]);
    const recipe = await asService<{ id: string }>(db, "select id from public.retail_recipe_versions where business_id=$1 and product_id=$2 and version=$3", [
      businessId,
      productId,
      version.rows[0]!.retail_publish_recipe,
    ]);

    const submitted = await asUser<{ id: string }>(
      db,
      founder,
      `insert into public.product_gate_certificates(business_id,product_id,certificate_type,storage_path,file_name,mime_type,size_bytes,submitted_by)
       values ($1,$2,'organic','biz/cert2.pdf','cert2.pdf','application/pdf',1000,(select auth.uid())) returning id`,
      [businessId, productId],
    );
    await asService(db, "select * from public.product_gate_review_certificate($1,'rejected','certificate illegible')", [submitted.rows[0]!.id]);

    await expect(asUser(db, founder, "select public.retail_set_menu_item($1,$2,500,875)", [locationId, recipe.rows[0]!.id])).rejects.toThrow(
      /requires product gate approval before it can be listed for sale/i,
    );
    await db.close();
  }, 30_000);

  it("cross-business isolation: a stranger cannot read another business's recipe ingredients or certificates", async () => {
    const db = await openDb();
    const a = await makeBusiness(db, founder);
    await grant(db, a.businessId, "recipe_lab");
    await grant(db, a.businessId, "product_gate");
    await asUser(db, founder, "select public.retail_publish_recipe($1,$2,'Mix',$3::jsonb)", [a.businessId, a.productId, JSON.stringify(peanutIngredient())]);
    const recipe = await asService<{ id: string }>(db, "select id from public.retail_recipe_versions where business_id=$1 and product_id=$2", [a.businessId, a.productId]);
    await asUser(
      db,
      founder,
      `insert into public.product_gate_certificates(business_id,product_id,certificate_type,storage_path,file_name,mime_type,size_bytes,submitted_by)
       values ($1,$2,'organic','biz/cert3.pdf','cert3.pdf','application/pdf',1000,(select auth.uid()))`,
      [a.businessId, a.ingredientProductId],
    );

    const b = await makeBusiness(db, stranger);
    await grant(db, b.businessId, "recipe_lab");
    await grant(db, b.businessId, "product_gate");

    // recipe_ingredients has NO grant to `authenticated` at all (matching
    // retail_recipe_versions' own lock-down) — even business A's own founder
    // cannot query it directly, only through retail_recipe_ingredient_list.
    // A stranger gets the exact same "permission denied", not a quieter
    // "0 rows" that would only be true because of RLS.
    await expect(asUser(db, stranger, "select id from public.recipe_ingredients where recipe_version_id=$1", [recipe.rows[0]!.id])).rejects.toThrow(/permission denied/i);

    // product_gate_certificates DOES grant select to authenticated, gated by
    // RLS — a stranger's direct read of business A's rows returns 0 rows.
    const strangerCerts = await asUser<{ id: string }>(db, stranger, "select id from public.product_gate_certificates where business_id=$1", [a.businessId]);
    expect(strangerCerts.rows).toHaveLength(0);

    // And the definer RPC, called by the stranger for business A, returns nothing either (role check inside the function).
    const rpcDetail = await asUser<{ id: string }>(db, stranger, "select * from public.retail_recipe_ingredient_list($1,$2)", [a.businessId, recipe.rows[0]!.id]);
    expect(rpcDetail.rows).toHaveLength(0);
    await db.close();
  }, 30_000);

  it("no grant/insert privilege on recipe_ingredients for `authenticated` at all — only the security-definer RPC can ever write it", async () => {
    const db = await openDb();
    const a = await makeBusiness(db, founder);
    await grant(db, a.businessId, "recipe_lab");
    await asUser(db, founder, "select public.retail_publish_recipe($1,$2,'Mix',$3::jsonb)", [a.businessId, a.productId, JSON.stringify(peanutIngredient())]);
    const recipe = await asService<{ id: string }>(db, "select id from public.retail_recipe_versions where business_id=$1 and product_id=$2", [a.businessId, a.productId]);
    await expect(
      asUser(db, founder, "insert into public.recipe_ingredients(recipe_version_id,ingredient_name,quantity,unit_of_measure,unit_cost_cents) values ($1,'Hack',1,'kg',0) returning id", [
        recipe.rows[0]!.id,
      ]),
    ).rejects.toThrow(/permission denied/i);
    await db.close();
  }, 30_000);

  it("product_gate_certificates: insert requires submitted_by to be the caller and a founder/administrator role, and requires product_gate active", async () => {
    const db = await openDb();
    const a = await makeBusiness(db, founder);
    // Not granted yet.
    await expect(
      asUser(
        db,
        founder,
        `insert into public.product_gate_certificates(business_id,product_id,certificate_type,storage_path,file_name,mime_type,size_bytes,submitted_by)
         values ($1,$2,'organic','biz/x.pdf','x.pdf','application/pdf',10,(select auth.uid())) returning id`,
        [a.businessId, a.productId],
      ),
    ).rejects.toThrow(/permission denied|row-level security/i);

    await grant(db, a.businessId, "product_gate");
    await expect(
      asUser(
        db,
        founder,
        `insert into public.product_gate_certificates(business_id,product_id,certificate_type,storage_path,file_name,mime_type,size_bytes,submitted_by)
         values ($1,$2,'organic','biz/y.pdf','y.pdf','application/pdf',10,$3) returning id`,
        [a.businessId, a.productId, stranger],
      ),
    ).rejects.toThrow(/permission denied|row-level security/i);
    await db.close();
  }, 30_000);
});
