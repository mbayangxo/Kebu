/**
 * Real first-login UI -> real Next.js API routes -> real Postgres (PGlite)
 * -> real routing to the real Liguey app. Loopback Auth/REST fixture only,
 * same convention as scripts/verify-liguey-local-ui.mjs and
 * scripts/verify-login-session-local-ui.mjs (auth session injected as a
 * real @supabase/ssr-shaped cookie, validated server-side by the real
 * middleware; no hosted Supabase project, no client-side login step).
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, createWriteStream, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const chromium = process.env.KEBU_CHROMIUM_EXECUTABLE_PATH;
const modulePath = process.env.KEBU_LOCAL_PGLITE_ROOT ? resolve(process.env.KEBU_LOCAL_PGLITE_ROOT, 'dist/index.js') : null;
if (!chromium || !modulePath) throw Error('Set KEBU_CHROMIUM_EXECUTABLE_PATH and KEBU_LOCAL_PGLITE_ROOT. No hosted fallback.');
const { PGlite } = await import(pathToFileURL(modulePath).href);
const db = new PGlite();

const newcomer = '11111111-1111-4111-8111-111111111111';
const NEXT_PORT = 38470;
const BACKEND_PORT = 38471;

const output = process.env.KEBU_WELCOME_UI_OUTPUT_DIR ?? mkdtempSync(join(tmpdir(), 'kebu-welcome-ui-'));
mkdirSync(output, { recursive: true });
const read = (path) => readFileSync(join(root, path), 'utf8');

await db.exec(`
  create schema auth;
  create table auth.users(id uuid primary key default gen_random_uuid(), email text);
  create role anon; create role authenticated; create role service_role bypassrls;
  grant usage on schema public, auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;

  -- Minimal real shape; the real "first login" column (kebu_setup, with
  -- its real default + object-shape constraint) is added below by the
  -- real, unmodified migration file.
  create table public.user_profiles(
    id uuid primary key references auth.users(id),
    updated_at timestamptz not null default now()
  );

  -- Real columns app/api/me/opportunity-profile/route.ts reads/writes
  -- (table predates the live supabase/migrations/ directory — see
  -- supabase/migrations_archive/legacy/026_opportunity_profiles_and_stories.sql
  -- — hand-built here to that same shape, same convention as
  -- tests/home/kebu-today-fixture.ts).
  create table public.opportunity_profiles(
    user_id uuid primary key references auth.users(id),
    main_goal text,
    goals text[] not null default '{}',
    interest_paths text[] not null default '{}',
    resource_needs text[] not null default '{}',
    starting_budget_band text,
    preferred_country_codes text[] not null default '{}',
    enjoy_doing text not null default '',
    intake_complete boolean not null default false,
    intake_version text not null default 'v1',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );

  -- Minimal real shape for the real Liguey destination's own landing
  -- query (app/liguey/page.tsx) — columns it actually selects.
  create table public.worker_profiles(
    user_id uuid primary key references auth.users(id),
    headline text, bio text, skills text[] not null default '{}', is_discoverable boolean not null default true
  );
  create table public.businesses(id uuid primary key default gen_random_uuid(), legal_name text not null default 'Fixture', trading_name text);
  create table public.business_members(id uuid primary key default gen_random_uuid(), business_id uuid references public.businesses(id), user_id uuid references auth.users(id), role text, status text not null default 'active');
  create table public.job_applications(id uuid primary key default gen_random_uuid(), applicant_user_id uuid references auth.users(id));

  insert into auth.users(id, email) values ('${newcomer}', 'newcomer@example.test');
  insert into public.user_profiles(id) values ('${newcomer}');
`);
await db.exec(read('supabase/migrations/20260920080000_kebu_ecosystem_setup.sql'));

const TABLES = {
  user_profiles: { columns: ['id', 'updated_at', 'kebu_setup'], json: new Set(['kebu_setup']) },
  opportunity_profiles: { columns: ['user_id', 'main_goal', 'goals', 'interest_paths', 'resource_needs', 'starting_budget_band', 'preferred_country_codes', 'enjoy_doing', 'intake_complete', 'intake_version'], json: new Set() },
  worker_profiles: { columns: ['user_id', 'headline', 'bio', 'skills', 'is_discoverable'], json: new Set() },
  businesses: { columns: ['id', 'legal_name', 'trading_name'], json: new Set() },
  business_members: { columns: ['id', 'business_id', 'user_id', 'role', 'status'], json: new Set() },
  job_applications: { columns: ['id', 'applicant_user_id'], json: new Set() },
};

async function run(sql, params = []) {
  return db.query(sql, params);
}

function identity(req) {
  const raw = (req.headers.authorization ?? '').split(' ')[1] ?? '';
  try {
    const id = JSON.parse(Buffer.from(raw.split('.')[1], 'base64url').toString()).sub;
    return id === newcomer ? id : null;
  } catch { return null; }
}
async function payload(req) { let body = ''; for await (const bytes of req) body += bytes; return body ? JSON.parse(body) : {}; }

let queries = 0;
const backend = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', `http://127.0.0.1:${NEXT_PORT}`);
  res.setHeader('Access-Control-Allow-Headers', 'authorization,apikey,x-client-info,content-type,prefer');
  res.setHeader('Content-Type', 'application/json');
  const send = (status, data) => { res.statusCode = status; res.end(JSON.stringify(data)); };
  if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return; }
  const url = new URL(req.url, `http://127.0.0.1:${BACKEND_PORT}`);
  try {
    const uid = identity(req);
    if (url.pathname.startsWith('/auth/')) {
      if (!uid) { send(401, { message: 'Fixture session missing' }); return; }
      send(200, { id: uid, email: uid + '@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' });
      return;
    }
    if (!url.pathname.startsWith('/rest/v1/')) { send(404, { error: 'Fixture endpoint missing' }); return; }
    const table = url.pathname.slice('/rest/v1/'.length);
    const config = TABLES[table];
    if (!config) { send(200, []); return; }
    if (!uid) { send(401, { code: '42501', message: 'No fixture identity' }); return; }

    const values = []; const clauses = [];
    for (const [key, value] of url.searchParams) {
      if (key === 'select' || key === 'order' || key === 'limit' || key === 'on_conflict' || key === 'columns') continue;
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
    const bindValue = (key, value) => (config.json.has(key) ? JSON.stringify(value) : value);
    let sql;
    if (req.method === 'GET') {
      sql = `select row_to_json(w) as row from ${table} w${where}`;
    } else if (req.method === 'POST') {
      const keys = Object.keys(row);
      if (!keys.length || keys.some((key) => !config.columns.includes(key))) throw Error('Invalid fixture columns for ' + table);
      const vals = keys.map((key) => { values.push(bindValue(key, row[key])); return '$' + values.length + (config.json.has(key) ? '::jsonb' : ''); });
      sql = `insert into ${table}(${keys.map((key) => '"' + key + '"').join(',')}) values(${vals.join(',')}) returning row_to_json(${table}) as row`;
    } else if (req.method === 'PATCH') {
      const keys = Object.keys(row);
      if (!keys.length || keys.some((key) => !config.columns.includes(key))) throw Error('Invalid fixture columns for ' + table);
      const patch = keys.map((key) => { values.push(bindValue(key, row[key])); return `"${key}"=$${values.length}${config.json.has(key) ? '::jsonb' : ''}`; });
      sql = `update ${table} set ${patch.join(',')}${where} returning row_to_json(${table}) as row`;
    } else { send(405, { error: 'Unsupported fixture method' }); return; }

    const result = await run(sql, values); queries++;
    const rows = result.rows.map((x) => x.row);
    if ((req.headers.accept ?? '').includes('object+json')) {
      if (rows.length !== 1) { send(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${rows.length} rows` }); return; }
      send(200, rows[0]); return;
    }
    send(req.method === 'POST' ? 201 : 200, rows);
  } catch (cause) {
    send(cause.code === '23505' ? 409 : 400, { code: cause.code ?? 'fixture_error', message: cause.message });
  }
});
await new Promise((done) => backend.listen(BACKEND_PORT, '127.0.0.1', done));

const temp = mkdtempSync(join(tmpdir(), 'kebu-welcome-config-'));
const config = join(temp, 'playwright.config.mjs');
writeFileSync(config, `import{defineConfig}from${JSON.stringify(join(root, 'node_modules/playwright/test.mjs'))};export default defineConfig({testDir:${JSON.stringify(join(root, 'tests/platform'))},testMatch:'welcome-first-login.local.spec.ts',workers:1,retries:0,maxFailures:1,timeout:90000,expect:{timeout:15000},reporter:[['list'],['json',{outputFile:${JSON.stringify(join(output, 'results.json'))}}]],outputDir:${JSON.stringify(join(output, 'traces'))},use:{actionTimeout:20000,baseURL:'http://127.0.0.1:${NEXT_PORT}',viewport:{width:1440,height:1000},launchOptions:{executablePath:${JSON.stringify(chromium)},args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-zygote']}}});`);

const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${BACKEND_PORT}`,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'isolated-local-fixture',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '',
  SUPABASE_SERVICE_ROLE_KEY: '',
  SUPABASE_SECRET_KEY: '',
  SUPABASE_URL: '',
  DATABASE_URL: '',
  VERCEL_ENV: '',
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

let server, tests;
try {
  const log = createWriteStream(join(output, 'server.log'));
  server = spawn(process.execPath, [join(root, 'node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', String(NEXT_PORT)], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.pipe(log); server.stderr.pipe(log);
  await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(Error('Startup timeout')), 30000);
    server.stdout.on('data', (bytes) => { if (bytes.toString().includes('Ready')) { clearTimeout(timer); done(); } });
    server.on('exit', (code) => fail(Error('Server exit ' + code)));
  });
  tests = spawn(process.execPath, [join(root, 'node_modules/playwright/cli.js'), 'test', '--config', config], { cwd: root, env, stdio: 'inherit' });
  const code = await new Promise((done) => tests.on('exit', done));
  const report = JSON.parse(readFileSync(join(output, 'results.json'), 'utf8'));
  const receipt = { ...report.stats, sqlQueries: queries };
  writeFileSync(join(output, 'verification.json'), JSON.stringify(receipt, null, 2));
  console.log('WELCOME_FIRST_LOGIN_UI_RESULT', JSON.stringify(receipt));
  assert.ok(code === 0 && !report.stats.unexpected && !report.stats.skipped, 'Welcome first-login browser gate failed');
} finally {
  await stopChild(tests); await stopChild(server);
  await new Promise((done) => backend.close(done));
  await db.close();
  rmSync(temp, { recursive: true, force: true });
}
