import assert from 'node:assert/strict';
/** Real Kebu POS UI -> Next API -> supabase-js -> isolated SQL. Loopback Auth/REST fixture only.
 * Proves the offline queue for real: a sale rung up with the browser truly
 * offline (Playwright's real network emulation, not a mock) is not sent,
 * then automatically syncs once reconnected, landing one real row in the
 * real shop_orders table via the real create_shop_cart_atomic +
 * pos_complete_cash_sale path — and a second sync pass does not duplicate it. */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, createWriteStream, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const chromium = process.env.KEBU_CHROMIUM_EXECUTABLE_PATH, modulePath = process.env.KEBU_PGLITE_MODULE_PATH;
if (!chromium || !modulePath) throw Error('Set local Chromium and PGlite module paths. No hosted fallback.');
const { PGlite } = await import(pathToFileURL(modulePath).href);
const db = new PGlite();

const business = '88888888-8888-4888-8888-000000000001';
const project = '88888888-8888-4888-8888-000000000002';
const cashier = '88888888-8888-4888-8888-000000000003';
const soap = '88888888-8888-4888-8888-000000000004';
const serviceRoleKey = 'fixture-service-role-key';
const deviceToken = 'fixture-device-token-' + 'f'.repeat(40);
const deviceHash = createHash('sha256').update(deviceToken).digest('hex');

const output = process.env.KEBU_POS_UI_OUTPUT_DIR ?? mkdtempSync(join(tmpdir(), 'kebu-pos-ui-'));
mkdirSync(output, { recursive: true });
const read = (path) => readFileSync(join(root, path), 'utf8');

await db.exec(`
  create schema auth;
  create table auth.users(id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create role anon; create role authenticated; create role service_role bypassrls;
  alter default privileges in schema public grant all on tables to service_role;
  grant usage on schema public, auth to authenticated, anon, service_role;
  grant execute on all functions in schema auth to authenticated, anon, service_role;
  create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at = now(); return new; end$$;

  create table public.businesses(id uuid primary key, legal_name text not null default 'Fixture Business');
  create table public.business_members(
    business_id uuid not null references public.businesses(id), user_id uuid not null references auth.users(id),
    role text not null check (role in ('founder','cofounder','beneficial_owner','director','administrator','finance_manager','store_manager','developer','designer','employee','accountant','legal_representative','viewer')),
    status text not null default 'active' check (status in ('pending','active','removed')), primary key (business_id,user_id)
  );
  create table public.projects(id uuid primary key, owner_id uuid, business_id uuid references public.businesses(id));
  create table public.project_products(
    id uuid primary key, project_id uuid references public.projects(id), is_active boolean default true,
    track_stock boolean default true, stock_qty integer, updated_at timestamptz, has_variants boolean default false,
    name text, price_label text default '', price_xof integer, upc text, sku text
  );
  create table public.project_product_variants(id uuid primary key, project_id uuid, product_id uuid, is_active boolean, stock_qty integer, name text, option1 text, option2 text, option3 text, price_label text, price_xof integer, sku text);

  insert into auth.users(id, email) values ('${cashier}', 'cashier@example.test');
  insert into public.businesses(id) values ('${business}');
  insert into public.business_members(business_id, user_id, role) values ('${business}', '${cashier}', 'employee');
  insert into public.projects(id, owner_id, business_id) values ('${project}', '${cashier}', '${business}');
  insert into public.project_products(id, project_id, stock_qty, name, price_label, price_xof, upc, sku)
    values ('${soap}', '${project}', 10, 'Fixture Soap Bar', '500 XOF', 500, '012345', 'SOAP-1');
`);
await db.exec(read('supabase/migrations_archive/legacy/039_shop_orders.sql'));
await db.exec(read('supabase/migrations_archive/legacy/046_shop_cart_order_items.sql'));
await db.exec(`
  alter table public.shop_orders add order_number text, add gift_public_id text,
    add discount_code text, add discount_percent integer, add gift_card_code text, add gift_card_amount_xof integer,
    add payment_preference text not null default 'whatsapp',
    add payment_status text check (payment_status is null or payment_status in ('unpaid','awaiting_payment','paid','failed','refunded')),
    add payment_provider text, add provider_reference text, add provider_payment_id text,
    add joko_reference text, add joko_payment_id text, add amount_xof integer, add amount_xof_before_discount integer,
    add is_gift boolean not null default false, add recipient_name text, add recipient_phone text,
    add recipient_email text, add gift_message text, add product_upc text, add product_sku text,
    add buyer_country_code text, add shipping_option_id uuid, add shipping_option_label text,
    add shipping_amount_xof integer, add shipping_eta_min_days integer, add shipping_eta_max_days integer,
    add shipping_corridor text, add shipping_trust_label text, add shipping_quote_version text,
    add affiliate_code text, add customer_user_id uuid;
  alter table public.shop_order_items add variant_id uuid, add variant_name text;
`);
await db.exec(read('supabase/migrations/20261106060000_restore_product_stock_atomic_functions.sql'));
await db.exec(read('supabase/migrations/20261120060705_shop_cart_atomic_order.sql'));
await db.exec(read('supabase/migrations/20261120202038_shop_cart_recovery.sql'));
await db.exec(read('supabase/migrations/20261129130100_kebu_pos_devices_and_staff.sql'));
await db.exec(read('supabase/migrations/20261129130200_kebu_pos_catalog_and_checkout.sql'));
await db.exec(`
  insert into public.pos_devices(business_id, project_id, label, credential_hash, enrolled_by)
    values ('${business}', '${project}', 'Front till', '${deviceHash}', '${cashier}');
  insert into public.pos_staff_assignments(business_id, project_id, user_id, capability) values ('${business}', '${project}', '${cashier}', 'register');
`);

const TABLES = {
  project_products: { columns: ['id', 'project_id', 'is_active', 'track_stock', 'stock_qty', 'updated_at', 'has_variants', 'name', 'price_label', 'price_xof', 'upc', 'sku'], json: new Set() },
  shop_cart_order_attempts: { columns: ['project_id', 'attempt_id', 'fingerprint', 'order_id', 'order_number', 'created_at'], json: new Set() },
  shop_orders: { columns: ['id', 'project_id', 'payment_status', 'amount_xof', 'payment_provider', 'channel', 'status'], json: new Set() },
};

async function run(uid, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.exec('set local role ' + (uid === 'SERVICE' ? 'service_role' : 'authenticated'));
    if (uid !== 'SERVICE') await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
    return tx.query(sql, params);
  });
}
function identity(req) {
  const raw = (req.headers.authorization ?? '').split(' ')[1] ?? '';
  if (raw === serviceRoleKey) return 'SERVICE';
  try {
    const id = JSON.parse(Buffer.from(raw.split('.')[1], 'base64url').toString()).sub;
    return id === cashier ? id : null;
  } catch { return null; }
}
async function payload(req) { let body = ''; for await (const bytes of req) body += bytes; return body ? JSON.parse(body) : {}; }

let queries = 0;
const backend = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', 'http://127.0.0.1:38450');
  res.setHeader('Access-Control-Allow-Headers', 'authorization,apikey,x-client-info,content-type,accept');
  res.setHeader('Content-Type', 'application/json');
  const send = (status, data) => { res.statusCode = status; res.end(JSON.stringify(data)); };
  if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return; }
  const url = new URL(req.url, 'http://127.0.0.1:38451');
  try {
    const uid = identity(req);
    if (url.pathname.startsWith('/auth/')) {
      if (!uid || uid === 'SERVICE') { send(401, { message: 'Fixture session missing' }); return; }
      send(200, { id: uid, email: uid + '@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-11-29T00:00:00Z' });
      return;
    }
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const fn = url.pathname.slice('/rest/v1/rpc/'.length);
      const args = await payload(req);
      const keys = Object.keys(args);
      const placeholders = keys.map((key, index) => `${key} := $${index + 1}`);
      const values = keys.map((key) => args[key]);
      const callerUid = uid ?? 'SERVICE';
      // Real PostgREST serializes a set-returning (SETOF/TABLE) function as
      // a JSON array, a single-composite-returning function (e.g.
      // `returns public.pos_devices`) as one JSON object with named
      // fields, and any other (scalar: jsonb/text/boolean/...) as that bare
      // value — mirror all three, unlike
      // scripts/verify-liguey-local-ui.mjs's dispatcher, which only ever
      // calls scalar-returning functions.
      const shape = await db.query(
        "select p.proretset as is_set, t.typtype = 'c' as is_composite from pg_proc p join pg_type t on t.oid = p.prorettype where p.proname = $1 limit 1",
        [fn],
      );
      const isSet = shape.rows[0]?.is_set === true;
      const isComposite = !isSet && shape.rows[0]?.is_composite === true;
      const call = `${fn}(${placeholders.join(',')})`;
      const sql = isSet ? `select * from ${call}` : isComposite ? `select (${call}).*` : `select ${call} as result`;
      const result = await run(callerUid, sql, values);
      queries++;
      send(200, isSet ? result.rows : isComposite ? (result.rows[0] ?? null) : (result.rows[0] ?? {}).result);
      return;
    }
    if (!url.pathname.startsWith('/rest/v1/')) { send(404, { error: 'Fixture endpoint missing' }); return; }
    const table = url.pathname.slice('/rest/v1/'.length);
    const config = TABLES[table];
    if (!config) { send(200, []); return; }
    if (!uid) { send(401, { code: '42501', message: 'No fixture identity' }); return; }

    const values = []; const clauses = []; let limit = null;
    for (const [key, value] of url.searchParams) {
      if (key === 'limit') { limit = Number(value); continue; }
      if (key === 'select' || key === 'order') continue;
      if (!config.columns.includes(key)) continue;
      if (value.startsWith('eq.')) { values.push(value.slice(3)); clauses.push(`"${key}"=$${values.length}`); }
      else if (value.startsWith('in.(') && value.endsWith(')')) {
        const items = value.slice(4, -1).split(',').filter(Boolean);
        if (!items.length) { clauses.push('false'); continue; }
        const placeholders = items.map((item) => { values.push(item); return '$' + values.length; });
        clauses.push(`"${key}" in (${placeholders.join(',')})`);
      } else throw Error('Unsupported fixture filter: ' + value);
    }
    const where = clauses.length ? ' where ' + clauses.join(' and ') : '';
    const raw = ['POST', 'PATCH'].includes(req.method) ? await payload(req) : {};
    const row = Array.isArray(raw) ? raw[0] : raw;
    let sql;
    if (req.method === 'GET') {
      sql = `select row_to_json(w) as row from ${table} w${where}${limit ? ' limit ' + limit : ''}`;
    } else { send(405, { error: 'Unsupported fixture method for this table' }); return; }
    const callerUid = uid === 'SERVICE' ? 'SERVICE' : uid;
    const result = await run(callerUid, sql, values); queries++;
    const rows = result.rows.map((x) => x.row);
    if ((req.headers.accept ?? '').includes('object+json')) {
      if (rows.length !== 1) { send(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${rows.length} rows` }); return; }
      send(200, rows[0]); return;
    }
    send(200, rows);
  } catch (cause) {
    send(cause.code === '23505' ? 409 : cause.message?.includes('row-level security') ? 403 : 400, { code: cause.code ?? 'fixture_error', message: cause.message });
  }
});
await new Promise((done) => backend.listen(38451, '127.0.0.1', done));

const temp = mkdtempSync(join(tmpdir(), 'kebu-pos-config-'));
const config = join(temp, 'playwright.config.mjs');
writeFileSync(config, `import{defineConfig}from${JSON.stringify(join(root, 'node_modules/playwright/test.mjs'))};export default defineConfig({testDir:${JSON.stringify(join(root, 'tests/pos'))},testMatch:'pos-offline-sync.local.spec.ts',workers:1,retries:0,maxFailures:1,timeout:60000,reporter:[['list'],['json',{outputFile:${JSON.stringify(join(output, 'results.json'))}}]],outputDir:${JSON.stringify(join(output, 'traces'))},use:{actionTimeout:10000,baseURL:'http://127.0.0.1:38450',viewport:{width:430,height:900},launchOptions:{executablePath:${JSON.stringify(chromium)},args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-zygote']}}});`);
const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:38451', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'isolated-local-fixture',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '', SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey, SUPABASE_SECRET_KEY: '', SUPABASE_URL: '', DATABASE_URL: '',
  VERCEL_ENV: '', JOKO_API_BASE_URL: '', JOKO_API_SECRET: '',
};
rmSync(join(root, '.next/dev'), { recursive: true, force: true });

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((done) => {
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
    child.once('close', () => { clearTimeout(timer); done(); });
    child.kill();
  });
}

process.env.KEBU_POS_FIXTURE_IDS = JSON.stringify({ business, project, cashier, soap, deviceToken });

let server, tests;
try {
  const log = createWriteStream(join(output, 'server.log'));
  server = spawn(process.execPath, [join(root, 'node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', '38450'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.pipe(log); server.stderr.pipe(log);
  await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(Error('Startup timeout')), 30000);
    server.stdout.on('data', (bytes) => { if (bytes.toString().includes('Ready')) { clearTimeout(timer); done(); } });
    server.on('exit', (code) => fail(Error('Server exit ' + code)));
  });
  tests = spawn(process.execPath, [join(root, 'node_modules/playwright/cli.js'), 'test', '--config', config], {
    cwd: root, env: { ...env, KEBU_POS_FIXTURE_IDS: process.env.KEBU_POS_FIXTURE_IDS }, stdio: 'inherit',
  });
  const code = await new Promise((done) => tests.on('exit', done));
  const report = JSON.parse(readFileSync(join(output, 'results.json'), 'utf8'));
  const dbRows = await db.query("select id, channel, payment_status, payment_provider, status from public.shop_orders");
  const receipt = { ...report.stats, sqlQueries: queries, shopOrders: dbRows.rows };
  writeFileSync(join(output, 'verification.json'), JSON.stringify(receipt, null, 2));
  console.log('POS_UI_RESULT', JSON.stringify(receipt));
  assert.equal(dbRows.rows.length, 1, 'exactly one real shop_orders row must exist — no duplicate from re-sync');
  assert.equal(dbRows.rows[0].payment_status, 'paid');
  assert.equal(dbRows.rows[0].payment_provider, 'cash');
  assert.equal(dbRows.rows[0].channel, 'pos');
  if (code !== 0 || report.stats.unexpected || report.stats.skipped) throw Error('POS browser gate failed');
} finally {
  await stopChild(tests); await stopChild(server);
  await new Promise((done) => backend.close(done));
  await db.close();
  rmSync(temp, { recursive: true, force: true });
}
