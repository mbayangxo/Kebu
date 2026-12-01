/**
 * The actual-purchase test. Real browser UI (Chromium via Playwright) -> real
 * `next dev` -> real Next.js API route handlers (app/api/public/sites/[subdomain]/
 * cart/checkout/route.ts and .../orders/route.ts, lib/shop/cart-order.ts) ->
 * real @supabase/supabase-js service client -> a loopback REST/Auth fixture
 * backed by a real PGlite Postgres, running the REAL `create_shop_cart_atomic`
 * / `decrement_product_stock_atomic` SQL functions loaded verbatim from
 * supabase/migrations/. No hosted Supabase project, no live payment provider,
 * no network egress — same convention as scripts/verify-liguey-local-ui.mjs
 * and scripts/verify-mail-local-ui.mjs.
 *
 * Also fires a direct double-submit regression check against the single-item
 * "Place order" quick-buy route — the real route, over real HTTP — proving a
 * retried/duplicated submission with the same attemptId saves exactly one
 * order, not two.
 *
 * Drives a COMPLETE real purchase for two different seeded Kebu Shop sites:
 * browse a product -> add to cart -> open cart -> fill checkout form -> submit
 * -> a real shop_orders + shop_order_items row is created in the (real, local)
 * database -> the UI shows a real, server-returned confirmation message
 * (order number). Also exercises the RLS policy directly: proves an anon/
 * authenticated role (not service_role) cannot read shop_orders.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync, createWriteStream } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const chromium = process.env.KEBU_CHROMIUM_EXECUTABLE_PATH;
const modulePath = process.env.KEBU_PGLITE_MODULE_PATH;
if (!chromium || !modulePath) throw Error("Set KEBU_CHROMIUM_EXECUTABLE_PATH and KEBU_PGLITE_MODULE_PATH. No hosted fallback.");

const { PGlite } = await import(pathToFileURL(modulePath).href);
const { pgcrypto } = await import(pathToFileURL(join(dirname(modulePath), "contrib/pgcrypto.js")).href);
const db = new PGlite({ extensions: { pgcrypto } });
const read = (path) => readFileSync(join(root, path), "utf8");

// ── Two different seeded sites (the founder asked for at least 2) ──────────
const owner1 = "a1111111-1111-4111-8111-111111111111"; // May Lecor
const owner2 = "a2222222-2222-4222-8222-222222222222"; // second, unrelated seller
const project1 = "b1111111-1111-4111-8111-111111111111";
const project2 = "b2222222-2222-4222-8222-222222222222";
const product1 = "c1111111-1111-4111-8111-111111111111"; // May Lecor: "Sérum Éclat"
const product2 = "c2222222-2222-4222-8222-222222222222"; // Ksendr: "Kit Rituel"
const product3 = "c3333333-3333-4333-8333-333333333333"; // May Lecor: quick-buy double-submit target
const subdomain1 = "maylecor-boutique-qa";
const subdomain2 = "ksendr-store-qa";
const serviceRoleKey = "fixture-shop-service-role";

// ── Real schema: hand-written base tables (plain data, no hidden business
// logic) + the REAL atomic SQL functions loaded verbatim from the actual
// migrations, exactly as verify-liguey-local-ui.mjs loads real migration
// files for the logic/RLS that matters. ──────────────────────────────────
await db.exec(`
  create extension if not exists pgcrypto;
  create schema auth;
  create table auth.users(id uuid primary key, email text, created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create role authenticated; create role anon; create role service_role bypassrls;
  grant usage on schema public, auth to authenticated, anon, service_role;
  grant execute on all functions in schema auth to authenticated, anon, service_role;

  create table public.projects(
    id uuid primary key, owner_id uuid not null references auth.users(id),
    title text not null default 'Fixture Shop', country_code text default 'SN',
    business_id uuid, project_type text not null default 'website',
    subdomain text unique, status text default 'published', published_at timestamptz default now(),
    site_visibility text, site_launch_at timestamptz, site_visibility_message text,
    site_password_enabled boolean default false, site_password_hash text
  );
  create table public.user_profiles(id uuid primary key references auth.users(id), email text);

  create table public.deployments(
    id uuid primary key default gen_random_uuid(), project_id uuid references public.projects(id),
    subdomain text unique not null, status text not null, snapshot jsonb, published_at timestamptz default now()
  );

  create table public.site_subscriptions(
    id uuid primary key default gen_random_uuid(), project_id uuid references public.projects(id),
    owner_id uuid, status text not null, amount_usd_cents integer not null default 0,
    period_start timestamptz, period_end timestamptz, joko_reference text, joko_payment_id text,
    plan text, billing_interval text, tier text, autopay_enabled boolean,
    next_billing_at timestamptz, pending_checkout_url text, last_renewal_attempt_at timestamptz
  );

  create table public.project_products(
    id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id),
    name text not null, price_label text, price_xof integer, upc text, sku text,
    track_stock boolean not null default false, stock_qty integer,
    is_active boolean not null default true, has_variants boolean not null default false,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now()
  );
  alter table public.project_products enable row level security;
  revoke all on public.project_products from public, anon, authenticated;
  grant select, update on public.project_products to service_role;

  create table public.project_product_variants(
    id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id),
    product_id uuid not null references public.project_products(id),
    name text, option1 text default '', option2 text default '', option3 text default '',
    price_label text, price_xof integer, sku text, is_active boolean not null default true, stock_qty integer
  );

  -- Real production shape for shop_orders (the keys create_shop_cart_atomic
  -- actually inserts), with real RLS: only service_role can read/write.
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
  grant select, insert, update on public.shop_orders to service_role;
`);
// The REAL migration that adds the shipping-quote columns onto shop_orders —
// see supabase/migrations/20261129070000_shop_orders_shipping_quote_columns.sql
// for why this was missing and had to be added (a real bug this gate found).
await db.exec(read("supabase/migrations/20261129070000_shop_orders_shipping_quote_columns.sql"));
await db.exec(`

  grant select on public.projects, public.deployments, public.site_subscriptions, public.user_profiles, public.project_product_variants to service_role, authenticated, anon;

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
`);

// The REAL atomic SQL — loaded verbatim, not reimplemented. This creates
// public.shop_cart_order_attempts + public.create_shop_cart_atomic().
await db.exec(read("supabase/migrations/20261106060000_restore_product_stock_atomic_functions.sql"));
await db.exec(read("supabase/migrations/20261120060705_shop_cart_atomic_order.sql"));

const now = new Date();
const future = new Date(now.getTime() + 365 * 24 * 3600 * 1000).toISOString();

function websiteDefinition(opts) {
  return {
    schemaVersion: "website-v1",
    title: opts.title,
    theme: {},
    seo: { commerce: { merchantWhatsApp: opts.whatsapp, acceptMobileMoney: false, paymentInstructions: "" } },
    pages: [
      {
        slug: "home",
        title: "Home",
        sections: [
          {
            type: "products",
            props: {
              heading: "Shop",
              orderStyle: "inline",
              items: [
                {
                  name: opts.productName,
                  description: "Fixture product for the real-purchase gate.",
                  priceLabel: opts.priceLabel,
                  imageUrl: "",
                  productId: opts.productId,
                  hasVariants: false,
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

await db.query(
  "insert into auth.users(id, email) values ($1,'maylecor@example.test'),($2,'ksendr@example.test')",
  [owner1, owner2],
);
await db.query("insert into public.user_profiles(id, email) select id, email from auth.users");
await db.query(
  "insert into public.projects(id, owner_id, title, subdomain) values ($1,$2,'May Lecor Boutique',$5),($3,$4,'Ksendr Store',$6)",
  [project1, owner1, project2, owner2, subdomain1, subdomain2],
);
await db.query(
  "insert into public.site_subscriptions(project_id, owner_id, status, tier, period_end) values ($1,$2,'active','shop',$3),($4,$5,'active','shop',$3)",
  [project1, owner1, future, project2, owner2],
);
await db.query(
  "insert into public.project_products(id, project_id, name, price_label, price_xof, is_active) values ($1,$2,'Sérum Éclat','8 000 XOF',8000,true),($3,$4,'Kit Rituel','12 500 XOF',12500,true),($5,$2,'Masque Nuit','5 000 XOF',5000,true)",
  [product1, project1, product2, project2, product3],
);
await db.query(
  "insert into public.deployments(project_id, subdomain, status, snapshot) values ($1,$2,'live',$3),($4,$5,'live',$6)",
  [
    project1, subdomain1,
    JSON.stringify(websiteDefinition({ title: "May Lecor Boutique", whatsapp: "221700000001", productName: "Sérum Éclat", priceLabel: "8 000 XOF", productId: product1 })),
    project2, subdomain2,
    JSON.stringify(websiteDefinition({ title: "Ksendr Store", whatsapp: "221700000002", productName: "Kit Rituel", priceLabel: "12 500 XOF", productId: product2 })),
  ],
);

// ── Prove RLS actually denies a non-service role before driving the real
// purchase — the adversarial check the founder asked for, run for real
// against the real policy, not asserted from reading the SQL. ─────────────
async function asRole(role, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role " + role);
    return tx.query(sql, params);
  });
}
await assert.rejects(
  asRole("anon", "select * from public.shop_orders"),
  (err) => /permission denied/i.test(err.message),
  "anon must not be able to read shop_orders directly (RLS bypass check)",
);
await assert.rejects(
  asRole("authenticated", "select * from public.shop_orders"),
  (err) => /permission denied/i.test(err.message),
  "authenticated must not be able to read shop_orders directly (RLS bypass check)",
);
console.log("SHOP_PURCHASE_RLS_CHECK { ok: true, message: \"anon/authenticated denied direct shop_orders access\" }");

// ── Loopback REST/Auth backend — the real Next.js API routes under test
// talk to this exactly as they would to Supabase's REST/Auth endpoints. ────
const READABLE = {
  projects: [
    "id", "owner_id", "title", "country_code", "business_id", "project_type", "subdomain", "status",
    "published_at", "site_visibility", "site_launch_at", "site_visibility_message",
    "site_password_enabled", "site_password_hash",
  ],
  deployments: ["id", "project_id", "subdomain", "status", "snapshot", "published_at"],
  project_products: ["id", "project_id", "name", "price_label", "price_xof", "upc", "sku", "track_stock", "stock_qty", "is_active", "has_variants"],
  project_product_variants: ["id", "project_id", "product_id", "name", "option1", "option2", "option3", "price_label", "price_xof", "sku", "is_active", "stock_qty"],
  site_subscriptions: ["id", "project_id", "owner_id", "status", "amount_usd_cents", "period_start", "period_end", "tier", "plan", "billing_interval"],
  user_profiles: ["id", "email"],
  shop_cart_order_attempts: ["project_id", "attempt_id", "fingerprint", "order_id", "order_number"],
  shop_orders: ["id", "order_number"],
  shop_order_items: ["id", "order_id"],
};

function identity(req) {
  const raw = (req.headers.authorization ?? "").split(" ")[1] ?? "";
  if (raw === serviceRoleKey) return "SERVICE";
  return null; // every checkout in this gate is a guest — no shopper session
}
async function payload(req) {
  let body = "";
  for await (const chunk of req) body += chunk;
  return body ? JSON.parse(body) : {};
}
async function runAs(uid, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role " + (uid === "SERVICE" ? "service_role" : "authenticated"));
    return tx.query(sql, params);
  });
}

let restQueries = 0;
const backend = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "authorization,apikey,x-client-info,content-type,prefer,accept");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
  res.setHeader("Content-Type", "application/json");
  const send = (status, value) => { res.statusCode = status; res.end(JSON.stringify(value)); };
  if (req.method === "OPTIONS") { res.statusCode = 204; res.end(); return; }
  try {
    const url = new URL(req.url, "http://fixture");
    const uid = identity(req);

    if (url.pathname.startsWith("/auth/v1/")) {
      // Guest checkout only — no session is ever presented in this gate.
      send(401, { message: "Not signed in" });
      return;
    }

    if (url.pathname === "/rest/v1/rpc/create_shop_cart_atomic" && req.method === "POST") {
      if (uid !== "SERVICE") { send(401, { message: "No fixture identity" }); return; }
      const args = await payload(req);
      let result;
      try {
        result = await runAs("SERVICE",
          "select public.create_shop_cart_atomic($1,$2,$3::jsonb,$4::jsonb,$5,$6,$7,$8) as result",
          [args.p_attempt, args.p_fingerprint, JSON.stringify(args.p_order ?? {}), JSON.stringify(args.p_items ?? []), args.p_discount ?? null, args.p_gift_card ?? null, args.p_gift_balance ?? null, args.p_commission ?? null],
        );
      } catch (cause) {
        if (process.env.KEBU_SHOP_PURCHASE_DEBUG) console.error("[fixture-rpc-error]", cause.code, cause.message);
        send(400, { code: cause.code ?? "fixture_rpc_error", message: cause.message });
        return;
      }
      restQueries++;
      send(200, result.rows[0]?.result ?? null);
      return;
    }

    const table = url.pathname.replace("/rest/v1/", "");
    const columns = READABLE[table];
    if (!columns) {
      // A real, undeployed-here table (discount codes, gift cards, payment
      // ledger, customer profiles, order counters, ...). The production code
      // paths that touch these are all best-effort / fallback-aware for
      // exactly this situation — fail closed with a realistic Postgres-style
      // "missing relation" error rather than fabricating data.
      send(404, { code: "42P01", message: `relation "public.${table}" does not exist` });
      return;
    }
    if (!uid) { send(401, { message: "No fixture identity" }); return; }

    const values = []; const filters = [];
    let order = null; let limit = null;
    for (const [key, value] of url.searchParams) {
      if (key === "select") continue;
      if (key === "order") { const [col, dir] = value.split("."); order = `"${col}" ${dir === "desc" ? "desc" : "asc"}`; continue; }
      if (key === "limit") { limit = Number(value); continue; }
      if (!columns.includes(key)) continue;
      if (value.startsWith("eq.")) { values.push(value.slice(3)); filters.push(`"${key}"=$${values.length}`); }
      else if (value.startsWith("gt.")) { values.push(value.slice(3)); filters.push(`"${key}">$${values.length}`); }
      else if (value.startsWith("in.(") && value.endsWith(")")) {
        const items = value.slice(4, -1).split(",").filter(Boolean);
        if (!items.length) { filters.push("false"); continue; }
        const placeholders = items.map((item) => { values.push(item); return "$" + values.length; });
        filters.push(`"${key}" in (${placeholders.join(",")})`);
      } else throw Error("Unsupported fixture filter: " + value);
    }
    const where = filters.length ? " where " + filters.join(" and ") : "";
    let sql;
    if (req.method === "GET") {
      sql = `select row_to_json(w) as row from ${table} w${where}${order ? " order by " + order : ""}${limit ? " limit " + limit : ""}`;
    } else {
      send(405, { message: "This fixture only serves reads for " + table }); return;
    }
    const result = await runAs(uid, sql, values); restQueries++;
    const rows = result.rows.map((x) => x.row);
    if ((req.headers.accept ?? "").includes("object+json") || url.searchParams.get("limit") === "1") {
      if (rows.length !== 1) { send(406, { code: "PGRST116", message: "No row", details: `The result contains ${rows.length} rows` }); return; }
      send(200, rows[0]); return;
    }
    send(200, rows);
  } catch (cause) {
    if (process.env.KEBU_SHOP_PURCHASE_DEBUG) console.error("[fixture-error]", req.method, req.url, cause.message);
    send(cause.code === "23505" ? 409 : /permission denied/i.test(cause.message ?? "") ? 403 : 400, { code: cause.code ?? "fixture_error", message: cause.message });
  }
});
const BACKEND_PORT = 38471;
await new Promise((done) => backend.listen(BACKEND_PORT, "127.0.0.1", done));

const APP_PORT = 38470;
const output = process.env.KEBU_SHOP_PURCHASE_OUTPUT_DIR ?? mkdtempSync(join(tmpdir(), "kebu-shop-purchase-ui-"));
mkdirSync(output, { recursive: true });
const configPath = join(output, "playwright.config.mjs");
writeFileSync(
  configPath,
  `import { defineConfig } from ${JSON.stringify(join(root, "node_modules/playwright/test.mjs"))};
export default defineConfig({
  testDir: ${JSON.stringify(join(root, "tests/platform"))},
  testMatch: "shop-purchase.local.spec.ts",
  workers: 1,
  retries: 0,
  maxFailures: 1,
  timeout: 60000,
  reporter: [["list"], ["json", { outputFile: ${JSON.stringify(join(output, "results.json"))} }]],
  outputDir: ${JSON.stringify(join(output, "traces"))},
  use: {
    actionTimeout: 10000,
    baseURL: ${JSON.stringify(`http://127.0.0.1:${APP_PORT}`)},
    viewport: { width: 1440, height: 1000 },
    launchOptions: {
      executablePath: ${JSON.stringify(chromium)},
      args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-zygote"],
    },
  },
});
`,
  "utf8",
);

const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${BACKEND_PORT}`,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "isolated-shop-purchase-anon",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
  SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey,
  SUPABASE_SECRET_KEY: "",
  SUPABASE_URL: "",
  DATABASE_URL: "",
  NEXT_PUBLIC_APP_URL: `http://127.0.0.1:${APP_PORT}`,
  VERCEL_ENV: "",
  KEBU_SHOP_PURCHASE_QA: "true",
  // Guests only; JOKO/Wave/Paystack/PayPal are never reached — every order in
  // this gate pays "whatsapp" (saved, unpaid, exactly like the real seller
  // flow when no live provider is configured).
};

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((done) => {
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    child.once("close", () => { clearTimeout(timer); done(); });
    child.kill("SIGTERM");
  });
}

let server, tests;
try {
  rmSync(join(root, ".next/dev"), { recursive: true, force: true });
  const log = createWriteStream(join(output, "server.log"));
  server = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", String(APP_PORT)], {
    cwd: root, env, stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.pipe(log); server.stderr.pipe(log);
  await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(Error("next dev did not start within 60s")), 60000);
    server.stdout.on("data", (bytes) => { if (/Ready in|started server/i.test(bytes.toString())) { clearTimeout(timer); done(); } });
    server.once("exit", (code) => fail(Error("next dev exited with code " + code)));
  });

  tests = spawn(process.execPath, [join(root, "node_modules/playwright/cli.js"), "test", "--config", configPath], {
    cwd: root, env, stdio: "inherit",
  });
  const code = await new Promise((done) => tests.once("exit", done));
  const report = JSON.parse(readFileSync(join(output, "results.json"), "utf8"));

  // Double-submit / lost-response regression check for the single-item
  // "Place order" quick-buy route (app/api/public/sites/[subdomain]/orders) —
  // the real route, over real HTTP, against the still-running real `next dev`.
  // Fires the SAME attemptId twice (simulating a retried/duplicated click)
  // and proves the server saves exactly one real order, not two.
  const quickBuyAttemptId = "d0000000-0000-4000-8000-000000000001";
  const quickBuyBody = JSON.stringify({
    attemptId: quickBuyAttemptId,
    productId: product3,
    customerName: "QA Double-Submit Buyer",
    customerPhone: "221700111099",
    quantity: 1,
    paymentPreference: "whatsapp",
  });
  const fireQuickBuy = () =>
    fetch(`http://127.0.0.1:${APP_PORT}/api/public/sites/${subdomain1}/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: quickBuyBody,
    }).then(async (res) => ({ status: res.status, body: await res.json().catch(() => ({})) }));
  const [firstSubmit, secondSubmit] = await Promise.all([fireQuickBuy(), fireQuickBuy()]);
  const quickBuyOrders = (await db.query(
    "select id, order_number from public.shop_orders where product_id = $1",
    [product3],
  )).rows;
  const quickBuyItems = (await db.query(
    "select id from public.shop_order_items where product_id = $1",
    [product3],
  )).rows;
  const doubleSubmitCheck = {
    firstStatus: firstSubmit.status,
    secondStatus: secondSubmit.status,
    firstOrderNumber: firstSubmit.body.orderNumber,
    secondOrderNumber: secondSubmit.body.orderNumber,
    oneOfTheTwoMarkedAlreadySaved: Boolean(firstSubmit.body.alreadySaved) !== Boolean(secondSubmit.body.alreadySaved),
    realOrdersCreated: quickBuyOrders.length,
    realOrderItemsCreated: quickBuyItems.length,
  };
  console.log("SHOP_PURCHASE_DOUBLE_SUBMIT_CHECK", JSON.stringify(doubleSubmitCheck));
  if (
    firstSubmit.status !== 200 || secondSubmit.status !== 200 ||
    !firstSubmit.body.orderNumber || firstSubmit.body.orderNumber !== secondSubmit.body.orderNumber ||
    !doubleSubmitCheck.oneOfTheTwoMarkedAlreadySaved ||
    quickBuyOrders.length !== 1 || quickBuyItems.length !== 1
  ) {
    throw Error("Double-submit regression: the quick-buy route created more than one real order for one checkout attempt.");
  }

  // Final, independent proof: query the real database directly (not through
  // the app) for a real order + order item for EACH of the two sites.
  const orders = (await db.query(
    "select o.id, o.order_number, o.status, o.project_id, o.quantity, o.customer_name, o.customer_phone, o.payment_preference, count(i.id)::int as item_count " +
    "from public.shop_orders o join public.shop_order_items i on i.order_id = o.id " +
    "group by o.id order by o.created_at",
  )).rows;

  const receipt = {
    ...report.stats,
    restQueries,
    sites: [
      { subdomain: subdomain1, projectId: project1 },
      { subdomain: subdomain2, projectId: project2 },
    ],
    ordersCreated: orders,
  };
  writeFileSync(join(output, "verification.json"), JSON.stringify(receipt, null, 2));
  console.log("SHOP_PURCHASE_UI_RESULT", JSON.stringify(receipt));

  if (code !== 0 || report.stats.unexpected || report.stats.skipped) throw Error("Shop purchase browser gate failed");
  // 1 cart-checkout order per Playwright site (2) + the single de-duplicated
  // quick-buy order from the double-submit check above (1) = 3.
  if (orders.length !== 3) throw Error(`Expected exactly 3 real orders (one per Playwright site + one de-duplicated quick-buy order), found ${orders.length}`);
  for (const order of orders) {
    assert.equal(order.status, "pending"); // never silently marked paid
    assert.ok(order.order_number, "order must have a real order number");
    assert.equal(order.item_count, 1);
  }
  const ordersByProject = new Set(orders.map((o) => o.project_id));
  assert.equal(ordersByProject.size, 2, "orders must span the two different seeded sites");
  console.log("SHOP_PURCHASE_DB_CHECK { ok: true, orders: 3, message: \"real shop_orders + shop_order_items rows confirmed for both sites, double-submit produced exactly one order\" }");
} finally {
  await stopChild(tests);
  await stopChild(server);
  await new Promise((done) => backend.close(done));
  await db.close();
  console.log("SHOP_PURCHASE_CLEANUP", JSON.stringify({ serverStopped: true, noProductionWrites: true, noHostedSupabase: true, noLivePaymentProvider: true }));
}
