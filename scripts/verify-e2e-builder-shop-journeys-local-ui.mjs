/**
 * Real, COMBINED Builder + Shop journeys (3 and 4): a brand-new real user
 * signs up, builds a real website from a free template, edits it, adds a
 * real product, publishes it, and a logged-out guest visits the live site,
 * adds the product to cart, checks out — then the owner signs back in and
 * sees + fulfills the real order.
 *
 * Same conventions as scripts/verify-e2e-liguey-journeys-local-ui.mjs: real
 * /signup and /login forms over real supabase-js calls against a loopback
 * Auth/REST fixture (not cookie injection), a same-origin edge proxy in
 * front of a real `next dev` (required because a real client-side
 * supabase.auth.signUp()/signInWithPassword() call is subject to the app's
 * own CSP connect-src 'self'), and real local Postgres (PGlite) running the
 * actual atomic shop checkout SQL verbatim from supabase/migrations (not
 * reimplemented) — same convention scripts/verify-shop-purchase-local-ui.mjs
 * already established for that part.
 *
 * No real/sandbox payment provider is reachable from this harness (no
 * network egress) — the checkout path exercised here is this product's own
 * real, unauthenticated-guest WhatsApp/mobile-money cart checkout (the only
 * checkout a guest can actually complete without a configured payment
 * provider), which creates a real, unpaid shop_orders row the owner then
 * marks fulfilled — not a stand-in for a card/Stripe sandbox charge. See the
 * final report for exactly what this does and does not prove about a real
 * payment provider.
 */
import { spawn } from "node:child_process";
import { createServer, request as httpRequest } from "node:http";
import { connect as netConnect } from "node:net";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, createWriteStream, writeFileSync, readFileSync, rmSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const chromium = process.env.KEBU_CHROMIUM_EXECUTABLE_PATH;
const modulePath = process.env.KEBU_PGLITE_MODULE_PATH;
if (!chromium || !modulePath) throw Error("Set local Chromium and PGlite module paths. No hosted fallback.");
const { PGlite } = await import(pathToFileURL(modulePath).href);
const { pgcrypto } = await import(pathToFileURL(join(dirname(modulePath), "contrib/pgcrypto.js")).href);
const db = new PGlite({ extensions: { pgcrypto } });

const EDGE_PORT = 38490;
const NEXT_PORT = 38491;
const edgeOrigin = `http://127.0.0.1:${EDGE_PORT}`;
const serviceRoleKey = "fixture-e2e-shop-service-role";

const read = (path) => readFileSync(join(root, path), "utf8");
const output = process.env.KEBU_E2E_UI_OUTPUT_DIR ?? mkdtempSync(join(tmpdir(), "kebu-e2e-builder-shop-"));
mkdirSync(output, { recursive: true });

await db.exec(`
  create extension if not exists pgcrypto;
  create schema auth;
  create table auth.users(id uuid primary key, email text, created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create role authenticated; create role anon; create role service_role bypassrls;
  alter default privileges in schema public grant all on tables to authenticated,anon,service_role;
  grant usage on schema public, auth to authenticated, anon, service_role;
  grant execute on all functions in schema auth to authenticated, anon, service_role;

  create table public.user_profiles(id uuid primary key references auth.users(id), name text, email text, avatar_url text, residence_country text, business_stage text, onboarding_complete boolean not null default false);
  create table public.afrique_ids(user_id uuid primary key references auth.users(id), public_afrique_id text unique not null, country_code text not null default 'SN', eligibility_status text not null default 'unverified', identity_type text not null default 'visitor', verified_at timestamptz, created_at timestamptz not null default clock_timestamp());

  create table public.projects(
    id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id),
    title text not null default 'Fixture Site', country_code text default 'SN', business_id uuid,
    project_type text not null default 'website', subdomain text unique,
    status text not null default 'draft', published_at timestamptz,
    site_visibility text, site_launch_at timestamptz, site_visibility_message text,
    site_password_enabled boolean default false, site_password_hash text,
    locale text default 'en', category text, description text, visual_direction text,
    theme jsonb default '{}'::jsonb, seo jsonb default '{}'::jsonb, site_chrome jsonb,
    source text, template_id uuid, document_schema_version text,
    created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp()
  );
  create table public.project_pages(
    id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id) on delete cascade,
    slug text not null, title text not null default '', sort_order integer not null default 0, device_layouts jsonb,
    created_at timestamptz not null default clock_timestamp()
  );
  create table public.project_sections(
    id uuid primary key default gen_random_uuid(), page_id uuid not null references public.project_pages(id) on delete cascade,
    parent_id uuid, section_type text not null, sort_order integer not null default 0, props jsonb default '{}'::jsonb,
    created_at timestamptz not null default clock_timestamp()
  );
  create table public.website_versions(
    id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id) on delete cascade,
    version_number integer not null, label text, snapshot jsonb, created_by uuid references auth.users(id),
    created_at timestamptz not null default clock_timestamp()
  );
  create table public.site_templates(id uuid primary key default gen_random_uuid(), slug text unique not null, name text, category text, description text, is_active boolean default true, price_usd_cents integer default 0, requires_purchase boolean default false, updated_at timestamptz default clock_timestamp());
  create table public.template_purchases(id uuid primary key default gen_random_uuid(), owner_id uuid references auth.users(id), template_slug text, status text);

  create table public.deployments(
    id uuid primary key default gen_random_uuid(), project_id uuid references public.projects(id),
    subdomain text unique not null, status text not null, snapshot jsonb, published_by uuid, public_path text, published_at timestamptz default now()
  );
  create table public.site_subscriptions(
    id uuid primary key default gen_random_uuid(), project_id uuid references public.projects(id),
    owner_id uuid, status text not null, amount_usd_cents integer not null default 0,
    period_start timestamptz, period_end timestamptz, joko_reference text, joko_payment_id text,
    plan text, billing_interval text, tier text, autopay_enabled boolean,
    next_billing_at timestamptz, pending_checkout_url text, last_renewal_attempt_at timestamptz,
    created_at timestamptz not null default clock_timestamp()
  );
  create table public.site_analytics_events(
    id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id),
    subdomain text not null, event_type text not null, path text, device text,
    metric_name text, metric_value numeric, message text, meta jsonb
  );
  revoke all on public.site_analytics_events from public, anon, authenticated;
  create table public.project_products(
    id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id),
    business_id uuid, name text not null, description text, price_label text, price_xof integer, upc text, sku text,
    track_stock boolean not null default false, stock_qty integer,
    is_subscription boolean not null default false, subscription_interval text,
    is_digital boolean not null default false, digital_file_path text, digital_file_name text,
    image_url text, whatsapp_order_message text,
    is_active boolean not null default true, has_variants boolean not null default false, sort_order integer not null default 0,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now()
  );
  alter table public.project_products enable row level security;
  revoke all on public.project_products from public, anon, authenticated;
  grant select, insert, update on public.project_products to service_role, authenticated;
  create policy "owner manages own project products" on public.project_products for all to authenticated
    using (exists (select 1 from public.projects p where p.id = project_products.project_id and p.owner_id = auth.uid()))
    with check (exists (select 1 from public.projects p where p.id = project_products.project_id and p.owner_id = auth.uid()));

  create table public.project_product_variants(
    id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id),
    product_id uuid not null references public.project_products(id),
    name text, option1 text default '', option2 text default '', option3 text default '',
    price_label text, price_xof integer, sku text, image_url text not null default '',
    sort_order integer not null default 0,
    is_active boolean not null default true, stock_qty integer
  );

  create table public.shop_orders(
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects(id),
    product_id uuid, product_name text, price_label text, quantity integer not null default 1,
    customer_name text, customer_phone text, customer_note text,
    payment_preference text, status text not null default 'pending', channel text,
    order_number text unique,
    is_gift boolean not null default false, recipient_name text, recipient_phone text,
    gift_message text, recipient_email text, gift_public_id text,
    customer_email text, customer_user_id uuid, product_upc text, product_sku text,
    discount_code text, discount_percent integer, affiliate_code text,
    gift_card_code text, gift_card_amount_xof integer,
    amount_xof_before_discount integer, amount_xof integer, buyer_country_code text,
    shipping_option_id uuid, shipping_option_label text,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now()
  );
  alter table public.shop_orders enable row level security;
  revoke all on public.shop_orders from public, anon, authenticated;
  grant select, insert, update on public.shop_orders to service_role, authenticated;
  -- Real policies (supabase/migrations_archive/legacy/039_shop_orders.sql): without
  -- them RLS default-denies every row, so the real owner Orders GET (run as the
  -- authenticated owner's own client, not service role, since assertShopProjectAccess
  -- returns the user's client for an "owner" via) silently returned zero rows with no
  -- error at all, even though the order existed with the correct project_id — found
  -- via a real guest checkout -> owner Orders tab browser journey.
  create policy "Owners read shop_orders" on public.shop_orders for select
    using (exists (select 1 from public.projects p where p.id = shop_orders.project_id and p.owner_id = auth.uid()));
  create policy "Owners update shop_orders" on public.shop_orders for update
    using (exists (select 1 from public.projects p where p.id = shop_orders.project_id and p.owner_id = auth.uid()))
    with check (exists (select 1 from public.projects p where p.id = shop_orders.project_id and p.owner_id = auth.uid()));
`);
// Real columns the merchant Orders list (app/api/projects/[id]/orders/route.ts) and
// ShopOrdersPanel select/depend on, added by later migrations than the base table:
// payment_status (archive 043), fulfillment/tracking (archive 054), local delivery
// tracking (20261125133901), sales segment (20261125080003). Missing these caused
// the real Orders list query to fail silently against this fixture and show "No
// orders in this view" even though the order existed — found via a real guest
// checkout -> owner Orders tab browser journey.
await db.exec(read("supabase/migrations/20261203090000_shop_menu_categories_and_availability.sql"));
await db.exec(read("supabase/migrations_archive/legacy/043_shop_joko_payment.sql"));
// 054 creates shop_customers with an updated_at trigger using this real,
// long-standing helper (supabase/migrations_archive/legacy/004_create_projects.sql)
// that no earlier migration in this fixture had defined yet.
await db.exec(`
  create or replace function public.set_updated_at()
  returns trigger language plpgsql as $$
  begin
    new.updated_at = now();
    return new;
  end;
  $$;
`);
await db.exec(read("supabase/migrations_archive/legacy/054_shop_fulfillment_customers.sql"));
await db.exec(read("supabase/migrations/20261125133901_shop_local_delivery_tracking.sql"));
await db.exec(read("supabase/migrations/20261125080003_shop_sales_segments.sql"));
await db.exec(read("supabase/migrations/20261129070000_shop_orders_shipping_quote_columns.sql"));
await db.exec(`
  grant select on public.projects, public.deployments, public.site_subscriptions, public.user_profiles, public.project_product_variants, public.site_templates to service_role, authenticated, anon;
  create table public.shop_order_items(
    id uuid primary key default gen_random_uuid(), order_id uuid not null references public.shop_orders(id),
    project_id uuid not null references public.projects(id), product_id uuid, variant_id uuid,
    variant_name text, product_name text, product_upc text, product_sku text,
    price_label text, price_xof integer, quantity integer not null, line_amount_xof integer,
    sort_order integer not null default 0, created_at timestamptz not null default now()
  );
  alter table public.shop_order_items enable row level security;
  revoke all on public.shop_order_items from public, anon, authenticated;
  grant select, insert on public.shop_order_items to service_role;
  grant select on public.shop_order_items to authenticated;
  -- Real policy (supabase/migrations_archive/legacy/046_shop_cart_order_items.sql) —
  -- without it the real owner Orders panel's line-item lookup hits a genuine
  -- permission error for every order (gracefully degraded by the app, but noted
  -- here so this fixture matches the real schema, not just the parts that happen
  -- not to break the outcome).
  create policy "Owners read shop_order_items" on public.shop_order_items for select
    using (exists (select 1 from public.projects p where p.id = shop_order_items.project_id and p.owner_id = auth.uid()));
`);
await db.exec(read("supabase/migrations/20261106060000_restore_product_stock_atomic_functions.sql"));
await db.exec(read("supabase/migrations/20261120060705_shop_cart_atomic_order.sql"));

const TABLES = {
  user_profiles: { columns: ["id", "name", "email", "avatar_url", "residence_country", "business_stage", "onboarding_complete"], json: new Set() },
  afrique_ids: { columns: ["user_id", "public_afrique_id", "country_code", "eligibility_status", "identity_type", "verified_at"], json: new Set() },
  projects: { columns: ["id", "owner_id", "title", "country_code", "business_id", "project_type", "subdomain", "status", "published_at", "site_visibility", "site_launch_at", "site_visibility_message", "site_password_enabled", "site_password_hash", "locale", "category", "description", "visual_direction", "theme", "seo", "site_chrome", "source", "template_id", "document_schema_version", "updated_at"], json: new Set(["theme", "seo", "site_chrome"]) },
  project_pages: { columns: ["id", "project_id", "slug", "title", "sort_order", "device_layouts"], json: new Set(["device_layouts"]) },
  project_sections: { columns: ["id", "page_id", "parent_id", "section_type", "sort_order", "props"], json: new Set(["props"]) },
  website_versions: { columns: ["id", "project_id", "version_number", "label", "snapshot", "created_by"], json: new Set(["snapshot"]) },
  site_templates: { columns: ["id", "slug", "name", "category", "description", "is_active", "price_usd_cents", "requires_purchase", "updated_at"], json: new Set() },
  template_purchases: { columns: ["id", "owner_id", "template_slug", "status"], json: new Set() },
  deployments: { columns: ["id", "project_id", "subdomain", "status", "snapshot", "published_by", "public_path", "published_at"], json: new Set(["snapshot"]) },
  site_subscriptions: { columns: ["id", "project_id", "owner_id", "status", "amount_usd_cents", "period_start", "period_end", "joko_reference", "joko_payment_id", "plan", "billing_interval", "tier", "autopay_enabled", "next_billing_at", "pending_checkout_url", "last_renewal_attempt_at"], json: new Set() },
  site_analytics_events: { columns: ["id", "project_id", "subdomain", "event_type", "path", "device", "metric_name", "metric_value", "message", "meta"], json: new Set(["meta"]) },
  project_products: { columns: ["category", "is_available", "id", "project_id", "business_id", "name", "description", "price_label", "price_xof", "upc", "sku", "track_stock", "stock_qty", "is_subscription", "subscription_interval", "is_digital", "digital_file_path", "digital_file_name", "image_url", "whatsapp_order_message", "is_active", "has_variants", "sort_order"], json: new Set() },
  project_product_variants: { columns: ["id", "project_id", "product_id", "name", "option1", "option2", "option3", "price_label", "price_xof", "sku", "image_url", "sort_order", "is_active", "stock_qty"], json: new Set() },
  shop_orders: { columns: ["id", "project_id", "product_id", "product_name", "price_label", "quantity", "customer_name", "customer_phone", "customer_note", "payment_preference", "status", "channel", "order_number", "is_gift", "recipient_name", "recipient_phone", "gift_message", "recipient_email", "gift_public_id", "customer_email", "customer_user_id", "product_upc", "product_sku", "discount_code", "discount_percent", "affiliate_code", "gift_card_code", "gift_card_amount_xof", "amount_xof_before_discount", "amount_xof", "buyer_country_code", "shipping_option_id", "shipping_option_label", "payment_status", "joko_reference", "joko_payment_id", "tracking_number", "carrier", "tracking_url", "fulfilled_at", "archived_at", "customer_notified_at", "customer_notify_via", "delivery_status", "delivery_updated_at", "sales_segment"], json: new Set() },
  shop_order_items: { columns: ["id", "order_id", "project_id", "product_id", "variant_id", "variant_name", "product_name", "product_upc", "product_sku", "price_label", "price_xof", "quantity", "line_amount_xof", "sort_order"], json: new Set() },
};

async function run(uid, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role " + (uid === "SERVICE" ? "service_role" : "authenticated"));
    if (uid !== "SERVICE") await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
    return tx.query(sql, params);
  });
}

const usersByEmail = new Map();
const refreshTokens = new Map();
function makeToken(id, email, exp) {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: id, email, exp, role: "authenticated" })).toString("base64url");
  return `${header}.${payload}.fixture`;
}
function sessionBody(id, email) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const refresh = "fixture-refresh-" + randomUUID();
  refreshTokens.set(refresh, id);
  return {
    access_token: makeToken(id, email, exp), refresh_token: refresh, expires_in: 3600, expires_at: exp, token_type: "bearer",
    user: { id, email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  };
}
function identityFromBearer(authorizationHeader) {
  const raw = (authorizationHeader ?? "").split(" ")[1] ?? "";
  if (raw === serviceRoleKey) return "SERVICE";
  try { return JSON.parse(Buffer.from(raw.split(".")[1], "base64url").toString()).sub || null; } catch { return null; }
}
async function payload(req) { let body = ""; for await (const bytes of req) body += bytes; return body ? JSON.parse(body) : {}; }

function handleFixture(req, res) {
  res.setHeader("Access-Control-Allow-Origin", edgeOrigin);
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, HEAD, OPTIONS");
  res.setHeader("Content-Type", "application/json");
  const send = (status, data) => { res.statusCode = status; res.end(data === undefined ? "" : JSON.stringify(data)); };
  if (req.method === "OPTIONS") { res.statusCode = 204; res.end(); return; }
  const url = new URL(req.url, edgeOrigin);

  (async () => {
    if (url.pathname === "/__qa/state") {
      const [projects, products, orders, items, pages, sections] = await Promise.all([
        db.query("select row_to_json(w) as row from projects w"),
        db.query("select row_to_json(w) as row from project_products w"),
        db.query("select row_to_json(w) as row from shop_orders w order by created_at"),
        db.query("select row_to_json(w) as row from shop_order_items w"),
        db.query("select row_to_json(w) as row from project_pages w"),
        db.query("select row_to_json(w) as row from project_sections w"),
      ]);
      send(200, { projects: projects.rows.map((x) => x.row), products: products.rows.map((x) => x.row), orders: orders.rows.map((x) => x.row), items: items.rows.map((x) => x.row), pages: pages.rows.map((x) => x.row), sections: sections.rows.map((x) => x.row) });
      return;
    }
    if (url.pathname.startsWith("/storage/v1/object/")) {
      if (req.method === "POST" || req.method === "PUT") { send(200, { Key: url.pathname.replace("/storage/v1/object/", "") }); return; }
      if (req.method === "GET") {
        const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
        res.setHeader("Content-Type", "image/png"); res.statusCode = 200; res.end(png); return;
      }
      send(405, { error: "Unsupported fixture storage method" }); return;
    }
    if (url.pathname === "/auth/v1/signup" && req.method === "POST") {
      const body = await payload(req);
      const email = (body.email ?? "").trim().toLowerCase();
      if (!email || !body.password) { send(400, { error: "invalid_request", message: "Email and password required." }); return; }
      if (usersByEmail.has(email)) {
        const existing = usersByEmail.get(email);
        send(200, { user: { id: existing.id, email, identities: [] }, session: null });
        return;
      }
      const id = randomUUID();
      usersByEmail.set(email, { id, password: body.password });
      await db.exec(`insert into auth.users(id, email) values ('${id}', '${email.replace(/'/g, "''")}')`);
      send(200, { id, email, aud: "authenticated", role: "authenticated", identities: [{ id: randomUUID(), user_id: id }], app_metadata: {}, user_metadata: body.data ?? {}, created_at: new Date().toISOString() });
      return;
    }
    if (url.pathname === "/auth/v1/token" && req.method === "POST") {
      const grantType = url.searchParams.get("grant_type");
      const body = await payload(req);
      if (grantType === "password") {
        const email = (body.email ?? "").trim().toLowerCase();
        const record = usersByEmail.get(email);
        if (!record || record.password !== body.password) { send(400, { error: "invalid_grant", error_description: "Invalid login credentials" }); return; }
        send(200, sessionBody(record.id, email));
        return;
      }
      if (grantType === "refresh_token") {
        const id = refreshTokens.get(body.refresh_token);
        if (!id) { send(400, { error: "invalid_grant", error_description: "Invalid refresh token" }); return; }
        const email = [...usersByEmail.entries()].find(([, v]) => v.id === id)?.[0] ?? (id + "@example.test");
        send(200, sessionBody(id, email));
        return;
      }
      send(400, { error: "unsupported_grant_type" });
      return;
    }
    if (url.pathname === "/auth/v1/logout") { res.statusCode = 204; res.end(); return; }
    if (url.pathname === "/auth/v1/user") {
      const uid = identityFromBearer(req.headers.authorization);
      if (!uid || uid === "SERVICE") { send(401, { message: "Fixture session missing" }); return; }
      const email = [...usersByEmail.entries()].find(([, v]) => v.id === uid)?.[0] ?? (uid + "@example.test");
      send(200, { id: uid, email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-10-16T12:00:00Z" });
      return;
    }

    const uid = identityFromBearer(req.headers.authorization);

    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const fn = url.pathname.slice("/rest/v1/rpc/".length);
      const args = await payload(req);
      const keys = Object.keys(args);
      const placeholders = keys.map((key, index) => `${key} := $${index + 1}`);
      const values = keys.map((key) => args[key]);
      try {
        const result = await run(uid, `select ${fn}(${placeholders.join(",")}) as result`, values);
        send(200, result.rows[0] ? result.rows[0].result : null);
      } catch (cause) {
        console.error("FIXTURE_RPC_ERROR", fn, cause.code, cause.message);
        send(409, { code: cause.code ?? "fixture_error", message: cause.message });
      }
      return;
    }

    if (!url.pathname.startsWith("/rest/v1/")) { send(404, { error: "Fixture endpoint missing" }); return; }
    const table = url.pathname.slice("/rest/v1/".length);
    const config = TABLES[table];

    if (req.method === "HEAD") {
      // supabase-js count:"exact",head:true — PostgREST answers with an
      // empty body and a Content-Range header; only the count matters here.
      if (!config) { res.setHeader("content-range", "0-0/0"); res.statusCode = 200; res.end(); return; }
      const values = []; const clauses = [];
      for (const [key, value] of url.searchParams) {
        if (key === "select" || key === "limit" || key === "order") continue;
        if (!config.columns.includes(key)) continue;
        if (value.startsWith("eq.")) { values.push(value.slice(3)); clauses.push(`"${key}"=$${values.length}`); }
      }
      const where = clauses.length ? " where " + clauses.join(" and ") : "";
      const result = await run(uid ?? "SERVICE", `select count(*)::int as c from ${table}${where}`, values).catch(() => ({ rows: [{ c: 0 }] }));
      const count = result.rows[0]?.c ?? 0;
      res.setHeader("content-range", `0-0/${count}`);
      res.statusCode = 200; res.end();
      return;
    }

    if (!config) {
      if (req.method === "GET") { send(200, []); return; }
      send(503, { error: "Fixture gap: table '" + table + "' is not modeled in this harness." });
      return;
    }
    if (!uid) { send(401, { code: "42501", message: "No fixture identity" }); return; }

    const values = []; const clauses = [];
    let order = null; let limit = null;
    for (const [key, value] of url.searchParams) {
      if (key === "order") { const [col, dir] = value.split("."); order = `"${col}" ${dir === "desc" ? "desc" : "asc"}`; continue; }
      if (key === "limit") { limit = Number(value); continue; }
      if (key === "select") continue;
      if (!config.columns.includes(key)) continue;
      if (value.startsWith("eq.")) { values.push(value.slice(3)); clauses.push(`"${key}"=$${values.length}`); }
      else if (value.startsWith("ilike.")) { values.push(value.slice(6).replace(/\*/g, "%")); clauses.push(`"${key}" ilike $${values.length}`); }
      else if (value === "not.is.null") { clauses.push(`"${key}" is not null`); }
      else if (value === "is.null") { clauses.push(`"${key}" is null`); }
      else if (value.startsWith("in.(") && value.endsWith(")")) {
        const items = value.slice(4, -1).split(",").filter(Boolean);
        if (!items.length) { clauses.push("false"); continue; }
        const placeholders = items.map((item) => { values.push(item); return "$" + values.length; });
        clauses.push(`"${key}" in (${placeholders.join(",")})`);
      } else throw Error("Unsupported fixture filter: " + value);
    }
    const where = clauses.length ? " where " + clauses.join(" and ") : "";
    try {
      const raw = ["POST", "PATCH"].includes(req.method) ? await payload(req) : {};
      // A real supabase-js .insert(arrayOfRows) sends the WHOLE array in one
      // POST body — every row must actually be inserted, not just the
      // first (confirmed as a real bug in this exact fixture: Builder's
      // persistWebsiteDefinition bulk-inserts a page's sections in one
      // call, and only the first of each page's sections was ever landing).
      const rowsIn = Array.isArray(raw) ? raw : [raw];
      const row = rowsIn[0] ?? {};
      const bindValue = (key, value) => (config.json.has(key) ? JSON.stringify(value) : value);
      let sql;
      if (req.method === "GET") {
        sql = `select row_to_json(w) as row from ${table} w${where}${order ? " order by " + order : ""}${limit ? " limit " + limit : ""}`;
      } else if (req.method === "POST") {
        const keys = Object.keys(row);
        if (!keys.length || rowsIn.some((r) => Object.keys(r).some((key) => !config.columns.includes(key)))) throw Error("Invalid fixture columns for " + table + ": " + JSON.stringify(rowsIn.map(Object.keys)));
        const rowsSql = rowsIn.map((r) => {
          const vals = keys.map((key) => { values.push(bindValue(key, r[key])); return "$" + values.length + (config.json.has(key) ? "::jsonb" : ""); });
          return `(${vals.join(",")})`;
        });
        sql = `insert into ${table}(${keys.map((key) => '"' + key + '"').join(",")}) values${rowsSql.join(",")} returning row_to_json(${table}) as row`;
      } else if (req.method === "PATCH") {
        const keys = Object.keys(row);
        if (!keys.length || keys.some((key) => !config.columns.includes(key))) throw Error("Invalid fixture columns for " + table + ": " + JSON.stringify(Object.keys(row)));
        const patch = keys.map((key) => { values.push(bindValue(key, row[key])); return `"${key}"=$${values.length}${config.json.has(key) ? "::jsonb" : ""}`; });
        sql = `update ${table} set ${patch.join(",")}${where} returning row_to_json(${table}) as row`;
      } else if (req.method === "DELETE") {
        sql = `delete from ${table}${where} returning row_to_json(${table}) as row`;
      } else { send(405, { error: "Unsupported fixture method" }); return; }

      const result = await run(uid, sql, values);
      const rows = result.rows.map((x) => x.row);
      if ((req.headers.accept ?? "").includes("object+json")) {
        if (rows.length !== 1) { send(406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows` }); return; }
        send(200, rows[0]); return;
      }
      send(req.method === "POST" ? 201 : 200, rows);
    } catch (cause) {
      console.error("FIXTURE_REST_ERROR", table, req.method, cause.code, cause.message);
      send(cause.code === "23505" ? 409 : cause.message?.includes("row-level security") ? 403 : 400, { code: cause.code ?? "fixture_error", message: cause.message });
    }
  })().catch((cause) => send(500, { error: String(cause?.message ?? cause) }));
}

const edgeServer = createServer((req, res) => {
  if (/^\/(auth|rest|storage)\/v1\//.test(req.url) || /^\/__qa\//.test(req.url)) { handleFixture(req, res); return; }
  const proxied = httpRequest({ host: "127.0.0.1", port: NEXT_PORT, path: req.url, method: req.method, headers: req.headers }, (proxyRes) => { res.writeHead(proxyRes.statusCode, proxyRes.headers); proxyRes.pipe(res); });
  proxied.on("error", (err) => { res.writeHead(502); res.end("Upstream unavailable: " + err.message); });
  req.pipe(proxied);
});
edgeServer.on("upgrade", (req, clientSocket, head) => {
  const upstream = netConnect(NEXT_PORT, "127.0.0.1", () => {
    upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n` + Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join("\r\n") + "\r\n\r\n");
    upstream.write(head); upstream.pipe(clientSocket); clientSocket.pipe(upstream);
  });
  upstream.on("error", () => clientSocket.destroy());
  clientSocket.on("error", () => upstream.destroy());
});
await new Promise((done) => edgeServer.listen(EDGE_PORT, "127.0.0.1", done));

const temp = mkdtempSync(join(tmpdir(), "kebu-e2e-builder-shop-config-"));
const config = join(temp, "playwright.config.mjs");
const grep = process.env.KEBU_E2E_UI_GREP;
writeFileSync(config, `import{defineConfig}from${JSON.stringify(join(root, "node_modules/playwright/test.mjs"))};export default defineConfig({testDir:${JSON.stringify(join(root, "tests/platform"))},testMatch:"e2e-builder-shop-journeys.local.spec.ts",workers:1,retries:0,maxFailures:1,timeout:180000,expect:{timeout:20000},reporter:[["list"],["json",{outputFile:${JSON.stringify(join(output, "results.json"))}}]],outputDir:${JSON.stringify(join(output, "traces"))},use:{actionTimeout:45000,navigationTimeout:45000,baseURL:${JSON.stringify(edgeOrigin)},viewport:{width:1440,height:1000},screenshot:"on",launchOptions:{executablePath:${JSON.stringify(chromium)},args:["--no-sandbox","--disable-gpu","--disable-dev-shm-usage","--no-zygote"]}}});`);

const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: edgeOrigin,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "isolated-local-fixture",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
  SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey,
  SUPABASE_SECRET_KEY: "", SUPABASE_URL: "", DATABASE_URL: "",
  ANTHROPIC_API_KEY: "", VERCEL_ENV: "",
  NEXT_PUBLIC_APP_URL: edgeOrigin,
  JOKO_BILLING_DEV_BYPASS: "true",
  KEBU_E2E_SHOT_DIR: process.env.KEBU_E2E_SHOT_DIR ?? "",
};
rmSync(join(root, ".next/dev"), { recursive: true, force: true });

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((done) => { const timer = setTimeout(() => child.kill("SIGKILL"), 5000); child.once("close", () => { clearTimeout(timer); done(); }); child.kill(); });
}

let server, tests;
try {
  const log = createWriteStream(join(output, "server.log"));
  server = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", String(NEXT_PORT)], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.pipe(log); server.stderr.pipe(log);
  await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(Error("Startup timeout")), 40000);
    server.stdout.on("data", (bytes) => { if (bytes.toString().includes("Ready")) { clearTimeout(timer); done(); } });
    server.on("exit", (code) => fail(Error("Server exit " + code)));
  });
  for (const path of ["/", "/signup", "/login", "/dashboard", "/create/new", "/collective"]) {
    await new Promise((done) => { const req = httpRequest({ host: "127.0.0.1", port: NEXT_PORT, path, method: "GET" }, (res) => { res.resume(); res.on("end", done); }); req.on("error", done); req.end(); });
  }
  tests = spawn(process.execPath, [join(root, "node_modules/playwright/cli.js"), "test", "--config", config, ...(grep ? ["--grep", grep] : [])], { cwd: root, env, stdio: "inherit" });
  const code = await new Promise((done) => tests.on("exit", done));
  const report = JSON.parse(readFileSync(join(output, "results.json"), "utf8"));
  writeFileSync(join(output, "verification.json"), JSON.stringify(report.stats, null, 2));
  console.log("E2E_BUILDER_SHOP_RESULT", JSON.stringify(report.stats));
  console.log("E2E_BUILDER_SHOP_OUTPUT_DIR", output);
  if (code !== 0 || report.stats.unexpected || report.stats.skipped || !report.stats.expected) throw Error("Combined Builder+Shop browser gate failed");
  const events = await db.query("select count(*)::int as n from site_analytics_events e join projects p on p.id=e.project_id and p.subdomain=e.subdomain where p.published_at is not null and e.event_type='pageview'");
  if (!events.rows[0].n) throw Error("Published site recorded no visitor events");
  console.log("Published site events:", events.rows[0].n);
} finally {
  await stopChild(tests); await stopChild(server);
  await new Promise((done) => edgeServer.close(done));
  await db.close();
  rmSync(temp, { recursive: true, force: true });
}
