#!/usr/bin/env bash
# From repository root, supply a native PostgreSQL installation, the extracted
# Supabase Auth distribution (including migrations), and a PostgREST executable.
# Tested with PostgreSQL 19, Auth 2.200.0, PostgREST 16.5. No hosted URLs.
# To include real browser editing and registration checks, set KEBU_ROOM_BROWSER=1
# and KEBU_CHROMIUM_EXECUTABLE_PATH to a local Chromium binary.
# For the Studio archive check, also supply KEBU_LOCAL_STORAGE_EXECUTABLE.
# Launch from the Storage distribution directory (with migrations). Use the
# executable or a launcher that forwards the provided environment to Storage.
set -euo pipefail
umask 077
pgbin="${KEBU_POSTGRES_NATIVE_ROOT:?}/bin"
authdir="${KEBU_LOCAL_AUTH_ROOT:?}"
rest="${KEBU_LOCAL_POSTGREST_BIN:?}"
storageExecutable="${KEBU_LOCAL_STORAGE_EXECUTABLE:-}"
if [[ -n "$storageExecutable" ]]; then
  test -x "$storageExecutable"
  test "${KEBU_LOCAL_FULL_REPLAY:-}" == 1
  test "${KEBU_STUDIO_BROWSER:-}" == 1
fi
test -x "$authdir/auth" && test -d "$authdir/migrations" && test -x "$rest" || exit 1
tmp=$(mktemp -d)
cleanup() {
  for pid in "${nextpid:-}" "${restpid:-}" "${authpid:-}" "${storagepid:-}"; do
    if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; fi
  done
  if [[ -f "$tmp/db/postmaster.pid" ]]; then "$pgbin/pg_ctl" -D "$tmp/db" -m fast -w stop >/dev/null 2>&1 || true; fi
  wait || true
  rm -rf -- "$tmp"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
ready() {
  for _ in {1..80}; do
    kill -0 "$1" || return 1
    if curl --noproxy '*' -fsS --max-time 1 "$2" >/dev/null 2>&1; then
      kill -0 "$1" && return 0
    fi
    sleep 0.25
  done
  return 1
}
password=$(openssl rand -hex 32)
secret=$(openssl rand -hex 32)
echo "$password" > "$tmp/pw"
"$pgbin/initdb" -D "$tmp/db" -U postgres -A scram-sha-256 --pwfile="$tmp/pw" >/dev/null
if [[ "${KEBU_LOCAL_FULL_REPLAY:-}" == 1 ]]; then
  cat >> "$tmp/db/postgresql.conf" <<'PG'
shared_preload_libraries = 'pg_cron,pg_net'
cron.database_name = 'postgres'
cron.launch_active_jobs = off
jit = off
PG
fi
"$pgbin/pg_ctl" -D "$tmp/db" -o "-h 127.0.0.1 -p 55492 -c unix_socket_directories=''" -l "$tmp/pg.log" -w start
url="postgresql://postgres:$password@127.0.0.1:55492/postgres"
ROOM_DB="$url" node --input-type=module <<'JS'
import pg from "pg";
const db = new pg.Client({connectionString:process.env.ROOM_DB});
await db.connect();
await db.query(`create schema auth; create role anon; create role authenticated;
  create role service_role bypassrls; create role authenticator noinherit login;
  grant anon,authenticated,service_role to authenticator; create extension pgcrypto;`);
const password = new URL(process.env.ROOM_DB).password;
if (!/^[a-f0-9]{64}$/.test(password)) throw new Error("Invalid disposable password");
await db.query(`alter role authenticator password '${password}'`);
await db.end();
JS
(
  cd "$authdir"
  exec env -i PATH="$PATH" GOTRUE_API_HOST=127.0.0.1 GOTRUE_API_PORT=39001 \
    API_EXTERNAL_URL=http://127.0.0.1:39001 GOTRUE_SITE_URL=http://127.0.0.1:39001 \
    GOTRUE_DB_DRIVER=postgres GOTRUE_DB_DATABASE_URL="$url?search_path=auth" GOTRUE_DB_NAMESPACE=auth \
    GOTRUE_JWT_SECRET="$secret" GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated GOTRUE_JWT_AUD=authenticated \
    GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_MAILER_AUTOCONFIRM=true ./auth
) >"$tmp/auth.log" 2>&1 &
authpid=$!
ready "$authpid" http://127.0.0.1:39001/health
if [[ -n "$storageExecutable" ]]; then
  mkdir "$tmp/objects"
  env -i PATH="$PATH" NODE_ENV=production SERVER_HOST=127.0.0.1 SERVER_PORT=39005 \
    DATABASE_URL="$url" AUTH_JWT_SECRET="$secret" DB_INSTALL_ROLES=true \
    STORAGE_BACKEND=file FILE_STORAGE_BACKEND_PATH="$tmp/objects" \
    GLOBAL_S3_BUCKET=kebu-disposable "$storageExecutable" >"$tmp/storage.log" 2>&1 &
  storagepid=$!
  if ! ready "$storagepid" http://127.0.0.1:39005/status; then
    echo "The disposable Storage service did not start." >&2
    exit 1
  fi
fi
ROOM_DB="$url" node --input-type=module <<'JS'
import pg from "pg";
import {readFileSync} from "node:fs";
const db = new pg.Client({connectionString:process.env.ROOM_DB});
await db.connect();
await db.query(`alter default privileges in schema public grant select,insert,update,delete on tables to authenticated;
  alter default privileges in schema public grant all on tables to service_role;
  grant usage on schema auth to authenticated; grant execute on all functions in schema auth to authenticated`);
if (process.env.KEBU_LOCAL_FULL_REPLAY === "1") {
  const { readdirSync } = await import("node:fs");
  const storage = process.env.KEBU_STORAGE_TENANT_MIGRATIONS;
  const realtime = process.env.KEBU_REALTIME_SCHEMA;
  if ((!storage && !process.env.KEBU_LOCAL_STORAGE_EXECUTABLE) || !realtime)
    throw Error("Supply Storage tenant migrations or the local Storage executable, and the Realtime schema");
  await db.query("create schema extensions; create schema if not exists storage; create publication supabase_realtime; set search_path=storage,public,extensions");
  await db.query("create role supabase_admin; create role supabase_realtime_admin");
  for (const file of ["schema.sql","tables/messages.sql","functions/topic.sql"])
    await db.query(readFileSync(realtime+"/"+file,"utf8"));
  const migrationDirectories = process.env.KEBU_LOCAL_STORAGE_EXECUTABLE
    ? ["supabase/migrations"] : [storage, "supabase/migrations"];
  for (const dir of migrationDirectories) {
    const files = readdirSync(dir).filter(f=>f.endsWith(".sql")).sort((a,b)=>parseInt(a)-parseInt(b));
    if (!files.length) throw Error("Missing migrations in "+dir);
    if (dir !== storage) await db.query("set search_path=public,extensions");
    for(const file of files) {
      try { await db.query(readFileSync(dir+"/"+file,"utf8")); }
      catch (error) {throw Error(file+" "+error.code+" "+error.message);}
    }
    console.log("Applied",files.length,dir);
  }
} else for (const file of [
  "20260919101806_kebu_id_draft_business.sql",
  "20260919101807_create_projects.sql",
  "20260919101808_site_products_and_create_designs.sql",
  "20260919101809_website_builder.sql",
  "20260919101810_promote_business_email_subscribers_and_campaigns.sql",
  "20260919232950_shop_orders_and_items.sql",
  "20260920070000_project_page_hierarchy.sql",
  "20260924040000_page_device_layouts.sql",
  "20260924010000_builder_atomic_rpcs.sql",
  "20260925012420_revoke_anon_builder_rpcs.sql",
  "20260930005900_builder_schema_meta.sql",
  "20260930010000_kcd_document_storage.sql",
  "20261005065700_projects_seo_and_site_chrome.sql",
  "20261125069900_site_password.sql",
  "20261125070000_builder_site_visibility.sql",
  "20261223050000_yande_customer_agent.sql",
  "20261226050000_remaining_commerce_and_blog_slices.sql",
  "20261226130000_complimentary_registrations.sql",
  "20261226140000_registration_identity_dedup.sql",
  "20261229010002_registration_public_verification.sql",
]) await db.query(readFileSync("supabase/migrations/" + file, "utf8"));
await db.end();
JS
env -i PATH="$PATH" PGRST_DB_URI="postgresql://authenticator:$password@127.0.0.1:55492/postgres" \
  PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$secret" \
  PGRST_SERVER_PORT=39002 PGRST_SERVER_HOST=127.0.0.1 "$rest" >"$tmp/rest.log" 2>&1 &
restpid=$!
ready "$restpid" http://127.0.0.1:39002/
if [[ "${KEBU_ROOM_BROWSER:-}" == 1 || "${KEBU_STUDIO_BROWSER:-}" == 1 ]]; then
  test -x "${KEBU_CHROMIUM_EXECUTABLE_PATH:?}"
  # The server alone receives a short-lived key for this disposable database.
  key=$(LOCAL_SECRET="$secret" node --input-type=module <<'JS'
import { SignJWT } from "jose";
console.log(await new SignJWT({role:"service_role"}).setProtectedHeader({alg:"HS256"})
  .setIssuedAt().setExpirationTime("1h").sign(Buffer.from(process.env.LOCAL_SECRET)));
JS
)
  # Do not let Next silently select another port or reuse an existing server.
  node --input-type=module <<'JS'
import { createServer } from "node:net";
for (const port of [39003,39004]) {
  const server = createServer();
  await new Promise((resolve,reject)=>server.once("error",reject).listen(port,"127.0.0.1",resolve));
  server.close();
}
JS
  anon=$(LOCAL_SECRET="$secret" node --input-type=module <<'JS'
import { SignJWT } from "jose";
console.log(await new SignJWT({role:"anon"}).setProtectedHeader({alg:"HS256"})
  .setIssuedAt().setExpirationTime("1h").sign(Buffer.from(process.env.LOCAL_SECRET)));
JS
)
  mode=(dev --webpack)
  network_guard=()
  if [[ "${KEBU_STUDIO_BROWSER:-}" == 1 ]]; then
    NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_APP_URL=http://127.0.0.1:39003 \
      NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:39003 NEXT_PUBLIC_SUPABASE_ANON_KEY="$anon" \
      KEBU_LOCAL_SEPARATE_TYPECHECK=1 node node_modules/next/dist/bin/next build
    mode=(start)
    network_guard=(--import "$PWD/scripts/require-loopback.mjs")
    : > "$tmp/outbound-denials"
  fi
  env -i PATH="$PATH" HOME="$tmp" NEXT_PUBLIC_APP_URL=http://127.0.0.1:39003 KEBU_KCD_OPERATIONS=all KEBU_KCD_RENDER=all NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:39003 NEXT_PUBLIC_SUPABASE_ANON_KEY="$anon" \
    "KEBU_LOCAL_OUTBOUND_DENIAL_FILE=$tmp/outbound-denials" SUPABASE_SERVICE_ROLE_KEY="$key" \
    node "${network_guard[@]}" node_modules/next/dist/bin/next "${mode[@]}" -H 127.0.0.1 -p 39004 >"$tmp/next.log" 2>&1 &
  nextpid=$!
  for _ in {1..90}; do
    if ! kill -0 "$nextpid" 2>/dev/null; then
      startupStatus=0
      wait "$nextpid" || startupStatus=$?
      nextpid=
      echo "The disposable Next server exited during startup (status $startupStatus)." >&2
      if grep -q 'EADDRINUSE' "$tmp/next.log"; then
        echo "The local Next port is already in use." >&2
      fi
      exit 1
    fi
    if grep -q 'Ready in' "$tmp/next.log"; then break; fi
    sleep 0.5
  done
  if ! grep -q 'Ready in' "$tmp/next.log"; then
    echo "The disposable Next server did not become ready." >&2
    exit 1
  fi
fi
KEBU_ROOM_DISPOSABLE=1 node scripts/verify-room-auth-local.mjs

if [[ "${KEBU_LOCAL_BUILDER_AUTH:-}" == 1 ]]; then
  LOCAL_SECRET="$secret" LOCAL_DB="$url" node scripts/verify-builder-auth-local.mjs
fi
if [[ "${KEBU_STUDIO_BROWSER:-}" == 1 ]]; then
  KEBU_ROOM_DISPOSABLE=1 KEBU_STUDIO_ARCHIVE_CHECK="${storageExecutable:+1}" node scripts/verify-studio-browser-local.mjs
  KEBU_TEST_BASE_URL=http://127.0.0.1:39003 KEBU_TEST_SUPABASE_URL=http://127.0.0.1:39003 \
    KEBU_TEST_SUPABASE_SERVICE_ROLE_KEY="$key" KEBU_TEST_SUPABASE_ANON_KEY="$anon" node --input-type=module <<'JS'
import { spawn } from "node:child_process";
import { once } from "node:events";
import { localSupabaseGateway } from "./scripts/room-browser-local.mjs";
const proxy = await localSupabaseGateway(true);
try {
  const tests = spawn(process.execPath, ["node_modules/vitest/vitest.mjs", "run",
    "tests/create/registration-persistence.local.test.ts", "--maxWorkers=1"], { stdio: "inherit" });
  const [code] = await once(tests, "exit");
  process.exitCode = code ?? 1;
} finally {
  proxy.closeAllConnections();
  proxy.close();
}
JS
  if [[ -s "$tmp/outbound-denials" ]]; then
    echo "Manual Studio acceptance attempted a non-loopback app connection." >&2
    exit 1
  fi
  echo "PASS manual Studio lifecycle with AI credentials absent and non-loopback app connections blocked"
fi
