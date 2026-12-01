/** Real 1:1 chat UI -> Next API -> supabase-js -> isolated SQL/RLS. Loopback Auth/REST fixture only. */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, createWriteStream, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const chromium = process.env.KEBU_CHROMIUM_EXECUTABLE_PATH, modulePath = process.env.KEBU_PGLITE_MODULE_PATH;
if (!chromium || !modulePath) throw Error('Set local Chromium and PGlite module paths. No hosted fallback.');
const { PGlite } = await import(pathToFileURL(modulePath).href);
const { pgcrypto } = await import(pathToFileURL(join(dirname(modulePath), 'contrib/pgcrypto.js')).href);
const db = new PGlite({ extensions: { pgcrypto } });

const alice = '11111111-1111-4111-8111-111111111111';
const bob = '22222222-2222-4222-8222-222222222222';
const carol = '33333333-3333-4333-8333-333333333333';
const serviceRoleKey = 'fixture-service-role-key';

const output = process.env.KEBU_CHAT_UI_OUTPUT_DIR ?? mkdtempSync(join(tmpdir(), 'kebu-chat-ui-'));
mkdirSync(output, { recursive: true });
const read = (path) => readFileSync(join(root, path), 'utf8');

await db.exec(`
  create extension if not exists pgcrypto;
  create schema auth;
  create table auth.users(id uuid primary key, email text, created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create role authenticated; create role anon; create role service_role bypassrls;
  alter default privileges in schema public grant all on tables to authenticated,anon,service_role;
  grant usage on schema public, auth to authenticated, anon, service_role;
  grant execute on all functions in schema auth to authenticated, anon, service_role;
  create or replace function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at = now(); return new; end$$;
  create table public.businesses(id uuid primary key default gen_random_uuid(), created_by uuid not null references auth.users(id), legal_name text not null default 'Fixture Business', trading_name text);
  create table public.business_members(
    id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    role text not null check (role in ('founder','cofounder','beneficial_owner','director','administrator','finance_manager','store_manager','developer','designer','employee','accountant','legal_representative','viewer')),
    status text not null default 'active' check (status in ('pending','active','removed')), unique(business_id,user_id)
  );
  alter table public.business_members enable row level security;
  create policy "members select own" on public.business_members for select using (user_id = auth.uid());
  -- Real app/people + app/chat read a user's own name/avatar/public id and
  -- let the service role look up another user's (same bypass real
  -- app/api/people/connections/route.ts already relies on).
  create table public.user_profiles(
    id uuid primary key references auth.users(id), name text, avatar_url text,
    public_kebu_id text unique, active_business_id uuid
  );
  alter table public.user_profiles enable row level security;
  create policy "own profile" on public.user_profiles for select using (id = auth.uid());
  insert into auth.users(id) values ('${alice}'),('${bob}'),('${carol}');
  insert into public.user_profiles(id, name, public_kebu_id) values
    ('${alice}', 'Alice Fixture', 'KBU-P-AAAAAAAAAA'),
    ('${bob}', 'Bob Fixture', 'KBU-P-BBBBBBBBBB'),
    ('${carol}', 'Carol Fixture', 'KBU-P-CCCCCCCCCC');
`);
await db.exec(read('supabase/migrations/20261130010000_personal_connections.sql'));
await db.exec(read('supabase/migrations/20260920082000_space_chat.sql'));
// Real chronology already has room_id on space_channels by the time
// 20261130020000 runs (20260920085000_kebu_rooms.sql, Sept, predates it) —
// this fixture doesn't need Rooms itself, just that column's presence.
await db.exec(`alter table public.space_channels add column if not exists room_id uuid;`);
await db.exec(read('supabase/migrations/20261130020000_space_direct_channels.sql'));

const TABLES = {
  personal_connections: { columns: ['id','requester_id','addressee_id','status','requested_at','responded_at','updated_at'], json: new Set() },
  user_profiles: { columns: ['id','name','avatar_url','public_kebu_id','active_business_id'], json: new Set() },
  space_channels: { columns: ['id','created_by','business_id','kind','name','created_at','updated_at'], json: new Set() },
  space_messages: { columns: ['id','channel_id','author_id','body','created_at'], json: new Set() },
  space_channel_participants: { columns: ['channel_id','user_id','created_at'], json: new Set() },
  business_members: { columns: ['id','business_id','user_id','role','status'], json: new Set() },
  businesses: { columns: ['id','created_by','legal_name','trading_name'], json: new Set() },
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
    return [alice, bob, carol].includes(id) ? id : null;
  } catch { return null; }
}
async function payload(req) { let body = ''; for await (const bytes of req) body += bytes; return body ? JSON.parse(body) : {}; }

// Minimal PostgREST `or=(a,b,and(c,d))` grammar — real app code (e.g.
// app/api/people/connections/route.ts, app/api/people/find/route.ts) uses
// exactly this shape to express "either side of this pair," so the
// fixture has to parse it for real rather than silently dropping it
// (dropping it would return every row, masking a real RLS/ownership bug
// instead of exercising it).
function splitTop(s) {
  const parts = []; let depth = 0; let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) parts.push(cur);
  return parts;
}
function parseCond(expr, config, values) {
  if (expr.startsWith('and(') || expr.startsWith('or(')) {
    const isAnd = expr.startsWith('and(');
    const inner = expr.slice(expr.indexOf('(') + 1, -1);
    const clauses = splitTop(inner).map((part) => parseCond(part, config, values));
    return '(' + clauses.join(isAnd ? ' and ' : ' or ') + ')';
  }
  const [key, op, ...rest] = expr.split('.');
  const val = rest.join('.');
  if (!config.columns.includes(key)) throw Error('Unknown column in filter: ' + key);
  if (op === 'eq') { values.push(val); return `"${key}"=$${values.length}`; }
  if (op === 'neq') { values.push(val); return `"${key}"<>$${values.length}`; }
  throw Error('Unsupported condition op: ' + op);
}

let queries = 0;
const backend = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', 'http://127.0.0.1:38460');
  res.setHeader('Access-Control-Allow-Headers', 'authorization,apikey,x-client-info,content-type');
  res.setHeader('Content-Type', 'application/json');
  const send = (status, data) => { res.statusCode = status; res.end(JSON.stringify(data)); };
  if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return; }
  const url = new URL(req.url, 'http://127.0.0.1:38461');
  try {
    if (url.pathname === '/__qa/reset' && req.method === 'POST') {
      await db.exec('truncate personal_connections, space_channels, space_messages, space_channel_participants cascade');
      queries = 0; send(200, { ok: true }); return;
    }
    const uid = identity(req);
    if (url.pathname.startsWith('/auth/')) {
      if (!uid || uid === 'SERVICE') { send(401, { message: 'Fixture session missing' }); return; }
      send(200, { id: uid, email: uid + '@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-10-16T12:00:00Z' });
      return;
    }
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const fn = url.pathname.slice('/rest/v1/rpc/'.length);
      const args = await payload(req);
      const keys = Object.keys(args);
      const placeholders = keys.map((key, index) => `${key} := $${index + 1}`);
      const values = keys.map((key) => args[key]);
      const result = await run(uid, `select ${fn}(${placeholders.join(',')}) as result`, values);
      queries++;
      send(200, result.rows[0]?.result ?? null);
      return;
    }
    if (!url.pathname.startsWith('/rest/v1/')) { send(404, { error: 'Fixture endpoint missing' }); return; }
    const table = url.pathname.slice('/rest/v1/'.length);
    const config = TABLES[table];
    if (!config) { send(200, []); return; }
    if (!uid) { send(401, { code: '42501', message: 'No fixture identity' }); return; }

    const values = []; const clauses = [];
    let order = null; let limit = null;
    for (const [key, value] of url.searchParams) {
      if (key === 'order') { const [col, dir] = value.split('.'); order = `"${col}" ${dir === 'desc' ? 'desc' : 'asc'}`; continue; }
      if (key === 'limit') { limit = Number(value); continue; }
      if (key === 'select') continue;
      if (key === 'or' && value.startsWith('(') && value.endsWith(')')) {
        clauses.push(parseCond('or' + value, config, values));
        continue;
      }
      if (!config.columns.includes(key)) continue;
      if (value.startsWith('eq.')) { values.push(value.slice(3)); clauses.push(`"${key}"=$${values.length}`); }
      else if (value.startsWith('neq.')) { values.push(value.slice(4)); clauses.push(`"${key}"<>$${values.length}`); }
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
      sql = `select row_to_json(w) as row from ${table} w${where}${order ? ' order by ' + order : ''}${limit ? ' limit ' + limit : ''}`;
    } else if (req.method === 'POST') {
      const keys = Object.keys(row);
      if (!keys.length || keys.some((key) => !config.columns.includes(key))) throw Error('Invalid fixture columns for ' + table);
      const vals = keys.map((key) => { values.push(row[key]); return '$' + values.length; });
      sql = `insert into ${table}(${keys.map((key) => '"' + key + '"').join(',')}) values(${vals.join(',')}) returning row_to_json(${table}) as row`;
    } else if (req.method === 'PATCH') {
      const keys = Object.keys(row);
      if (!keys.length || keys.some((key) => !config.columns.includes(key))) throw Error('Invalid fixture columns for ' + table);
      const patch = keys.map((key) => { values.push(row[key]); return `"${key}"=$${values.length}`; });
      sql = `update ${table} set ${patch.join(',')}${where} returning row_to_json(${table}) as row`;
    } else { send(405, { error: 'Unsupported fixture method' }); return; }

    const result = await run(uid, sql, values); queries++;
    const rows = result.rows.map((x) => x.row);
    if ((req.headers.accept ?? '').includes('object+json')) {
      if (rows.length !== 1) { send(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${rows.length} rows` }); return; }
      send(200, rows[0]); return;
    }
    send(req.method === 'POST' ? 201 : 200, rows);
  } catch (cause) {
    send(cause.code === '23505' ? 409 : cause.message?.includes('row-level security') ? 403 : 400, { code: cause.code ?? 'fixture_error', message: cause.message });
  }
});
await new Promise((done) => backend.listen(38461, '127.0.0.1', done));

const temp = mkdtempSync(join(tmpdir(), 'kebu-chat-config-'));
const config = join(temp, 'playwright.config.mjs');
writeFileSync(config, `import{defineConfig}from${JSON.stringify(join(root, 'node_modules/playwright/test.mjs'))};export default defineConfig({testDir:${JSON.stringify(join(root, 'tests/platform'))},testMatch:'chat-direct.local.spec.ts',workers:1,retries:0,maxFailures:1,timeout:90000,expect:{timeout:15000},reporter:[['list'],['json',{outputFile:${JSON.stringify(join(output, 'results.json'))}}]],outputDir:${JSON.stringify(join(output, 'traces'))},use:{actionTimeout:20000,baseURL:'http://127.0.0.1:38460',viewport:{width:1440,height:1000},launchOptions:{executablePath:${JSON.stringify(chromium)},args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-zygote']}}});`);
const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:38461', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'isolated-local-fixture', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '', SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey, SUPABASE_SECRET_KEY: '', SUPABASE_URL: '', DATABASE_URL: '', VERCEL_ENV: '' };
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
  server = spawn(process.execPath, [join(root, 'node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', '38460'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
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
  console.log('CHAT_DIRECT_UI_RESULT', JSON.stringify(receipt));
  if (code !== 0 || report.stats.unexpected || report.stats.skipped) throw Error('Chat direct-message browser gate failed');
} finally {
  await stopChild(tests); await stopChild(server);
  await new Promise((done) => backend.close(done));
  await db.close();
  rmSync(temp, { recursive: true, force: true });
}
