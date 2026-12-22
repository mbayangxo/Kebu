import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupStoreOnboardingDatabase } from "./store-onboarding-fixture";
import { supabaseOverPg } from "./pg-supabase-shim";
import { onboardExistingStore } from "@/lib/business/store-onboarding";
import { effectiveSiteVisibility, type SiteVisibilityMode } from "@/lib/create/site-visibility";
import { mergeSiteCommerce } from "@/lib/create/site-commerce";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;

type PgliteLike = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
  exec: (sql: string) => Promise<unknown>;
  transaction: <T>(fn: (tx: PgliteLike) => Promise<T>) => Promise<T>;
  close: () => Promise<void>;
};

const fp = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Full "bring your existing store onto Kebu" flow, exercised end to end
 * against a real Postgres engine (PGlite — see tests/business/pg-supabase-shim.ts
 * for why that counts as "real local Postgres" in this repo's own convention,
 * same as tests/pos/pos-checkout.local.test.ts) by calling the real,
 * unmodified orchestration function — which itself calls the real business
 * registration, website-creation, product-insert, publish and shop-open
 * functions /business/register, /create/new, "Add product", Publish and
 * "Open shop" already use. Nothing here is reimplemented or mocked business
 * logic; only the Postgres transport is adapted.
 */
describe.skipIf(!root)("Store onboarding: create business → add products → reach a working POS session", () => {
  let db: PgliteLike;
  let founder: string;

  beforeAll(async () => {
    const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
    db = new PGlite();
    await setupStoreOnboardingDatabase(db);
    const { rows } = await db.query("insert into auth.users(email) values ('founder@example.test') returning id");
    founder = rows[0]!.id as string;
  });

  afterAll(async () => {
    await db.close();
  });

  it("creates a real business, a real published Shop project, real products, and a usable register", async () => {
    const supabase = supabaseOverPg(db);

    const result = await onboardExistingStore({
      supabase,
      user: { id: founder, email: "founder@example.test" },
      idempotencyKey: "test-onboarding-key-001",
      input: {
        storeName: "Chez Awa Boutique",
        category: "fashion",
        countryCode: "SN",
        region: "Dakar",
        businessEmail: "awa@example.test",
        businessPhone: "+221770000001",
        founderName: "Awa Diop",
        products: [
          { name: "Boubou — bleu", priceXof: 15000, stockQty: 4 },
          { name: "Sac à main", priceXof: 8000, stockQty: 10 },
        ],
      },
    });

    if (!result.ok) throw new Error(`onboarding failed at step ${result.step}: ${result.error}`);

    // 1. Real business + founder membership (same tables /api/businesses writes).
    expect(result.business.publicKebuId).toMatch(/^KEBU-SN-/);
    const bizRow = await db.query("select legal_name, lifecycle_status, created_by from public.businesses where id=$1", [result.business.id]);
    // Regression: a freshly registered business used to start
    // lifecycle_status='draft' with no code path anywhere that ever
    // promoted it to 'active' — permanently invisible to search, its own
    // public profile, name-uniqueness checks and Liguey job publishing.
    // Root-caused via a real signup -> register -> post-a-job browser
    // journey (never exercised by a fixture that always preseeds
    // lifecycle_status='active' directly).
    expect(bizRow.rows[0]).toMatchObject({ legal_name: "Chez Awa Boutique", created_by: founder, lifecycle_status: "active" });
    const memberRow = await db.query(
      "select role, status from public.business_members where business_id=$1 and user_id=$2",
      [result.business.id, founder],
    );
    expect(memberRow.rows[0]).toMatchObject({ role: "founder", status: "active" });

    // 2. Real Shop project, linked to the business, published and Shop-opened.
    expect(result.published).toBe(true);
    expect(result.shopOpened).toBe(true);
    const projectRow = await db.query(
      "select business_id, status, category, subdomain, site_visibility, site_password_enabled, seo from public.projects where id=$1",
      [result.project.id],
    );
    const project = projectRow.rows[0]!;
    expect(project).toMatchObject({ business_id: result.business.id, status: "published", category: "fashion" });
    expect(project.subdomain).toBe(result.project.subdomain);

    // 3. Real products, written through the exact same insert path "Add
    // product" uses — present under this project and this business.
    expect(result.productsAdded).toBe(2);
    expect(result.productsFailed).toEqual([]);
    const products = await db.query(
      "select name, price_xof, business_id from public.project_products where project_id=$1 order by name",
      [result.project.id],
    );
    expect(products.rows).toEqual([
      { name: "Boubou — bleu", price_xof: 15000, business_id: result.business.id },
      { name: "Sac à main", price_xof: 8000, business_id: result.business.id },
    ]);

    // 4. Discoverable in /shop/browse: the real predicate functions that
    // route applies (app/api/public/shop/browse/route.ts) say this project
    // is public, and the real category it carries matches the real browse
    // category filter a merchant's customer would click.
    const visible = effectiveSiteVisibility({
      site_visibility: project.site_visibility as SiteVisibilityMode | null,
      site_password_enabled: project.site_password_enabled as boolean,
      site_launch_at: null,
    });
    expect(visible).toBe("public");
    const commerce = mergeSiteCommerce((project.seo as { commerce?: unknown } | null)?.commerce);
    expect(commerce.shopOpened).toBe(true);
    expect(project.category).toBe("fashion"); // matches the ?category=fashion filter /shop/browse would apply

    // 5. Reaches a working POS session: enroll a register device for this
    // project (the same insert /business/{id}/pos's "enroll" action makes),
    // then call the real pos_catalog RPC as the founder and see the real
    // products the onboarding just created, at the real prices.
    const device = fp("till-1-token");
    await db.query(
      "insert into public.pos_devices(business_id, project_id, label, credential_hash, enrolled_by) values ($1,$2,$3,$4,$5)",
      [result.business.id, result.project.id, "Front till", device, founder],
    );

    // Same role/JWT-claim pattern tests/pos/pos-checkout.local.test.ts uses:
    // "set local role" + a local request.jwt.claim.sub only hold for the
    // current transaction, so both must run inside the same `transaction()`
    // call as the catalog read itself.
    const catalog = await db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [founder]);
      return tx.query("select name, price_xof, stock_qty from public.pos_catalog($1,$2) order by name", [result.business.id, device]);
    });
    expect(catalog.rows).toEqual([
      { name: "Boubou — bleu", price_xof: 15000, stock_qty: 4 },
      { name: "Sac à main", price_xof: 8000, stock_qty: 10 },
    ]);
  }, 30_000);

  it("replaying the same Idempotency-Key returns the same business, not a duplicate", async () => {
    const supabase = supabaseOverPg(db);
    const once = await onboardExistingStore({
      supabase,
      user: { id: founder, email: "founder@example.test" },
      idempotencyKey: "test-onboarding-key-idempotent",
      input: {
        storeName: "Idempotency Check Store",
        category: "retail",
        countryCode: "SN",
        region: "Dakar",
        businessEmail: "idem@example.test",
        businessPhone: "+221770000002",
        founderName: "Idem Founder",
        products: [{ name: "Only item" }],
      },
    });
    if (!once.ok) throw new Error(`unexpected failure: ${once.error}`);

    const replay = await onboardExistingStore({
      supabase,
      user: { id: founder, email: "founder@example.test" },
      idempotencyKey: "test-onboarding-key-idempotent",
      input: {
        storeName: "Idempotency Check Store",
        category: "retail",
        countryCode: "SN",
        region: "Dakar",
        businessEmail: "idem@example.test",
        businessPhone: "+221770000002",
        founderName: "Idem Founder",
        products: [{ name: "Only item" }],
      },
    });
    if (!replay.ok) throw new Error(`unexpected failure: ${replay.error}`);

    // createRegisteredBusiness's own idempotency table keyed on (user, key)
    // — a retried submit (slow network, double tap) must resolve to the
    // same real Kebu ID, never mint a second one for the same store.
    expect(replay.business.id).toBe(once.business.id);
    const businessCount = await db.query("select count(*)::int as n from public.businesses where legal_name=$1", ["Idempotency Check Store"]);
    expect(businessCount.rows[0]!.n).toBe(1);

    // And the orchestration's own replay guard (added on top of step 1's
    // idempotency) must stop it there — a second Shop project/product set
    // for the SAME real business is exactly the duplicate a retried submit
    // must never create.
    expect(replay.project.id).toBe(once.project.id);
    const projectCount = await db.query("select count(*)::int as n from public.projects where business_id=$1", [once.business.id]);
    expect(projectCount.rows[0]!.n).toBe(1);
    const productCount = await db.query("select count(*)::int as n from public.project_products where project_id=$1", [once.project.id]);
    expect(productCount.rows[0]!.n).toBe(1);
  });

  it("rejects a country with no registration module before writing anything", async () => {
    const { getCountryModule } = await import("@/lib/kebu-id/countries");
    expect(getCountryModule("ZZ")).toBeNull();
    const supabase = supabaseOverPg(db);
    const result = await onboardExistingStore({
      supabase,
      user: { id: founder, email: "founder@example.test" },
      idempotencyKey: "test-onboarding-key-unsupported-country",
      input: {
        storeName: "Unsupported Country Store",
        category: "retail",
        // The schema's own refine only allows AFRICAN_COUNTRY_CODES, so this
        // exercises the orchestration function's defensive country-module
        // check directly (as if that list ever listed a country with no
        // module yet), not the schema's own validation.
        countryCode: "ZZ",
        region: "Dakar",
        businessEmail: "zz@example.test",
        businessPhone: "+221770000004",
        founderName: "Z",
        products: [{ name: "Item" }],
      },
    });
    expect(result).toMatchObject({ ok: false, step: "country" });
    const count = await db.query("select count(*)::int as n from public.businesses where legal_name=$1", ["Unsupported Country Store"]);
    expect(count.rows[0]!.n).toBe(0);
  });
});
