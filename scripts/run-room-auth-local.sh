#!/usr/bin/env bash
# From repository root, supply a native PostgreSQL installation, the extracted
# Supabase Auth distribution (including migrations), and a PostgREST executable.
# Tested with PostgreSQL 19, Auth 2.200.0, PostgREST 16.5. No hosted URLs.
# To include real browser editing and registration checks, set KEBU_ROOM_BROWSER=1
# and KEBU_CHROMIUM_EXECUTABLE_PATH to a local Chromium binary.
set -euo pipefail
umask 077
pgbin="${KEBU_POSTGRES_NATIVE_ROOT:?}/bin"
authdir="${KEBU_LOCAL_AUTH_ROOT:?}"
rest="${KEBU_LOCAL_POSTGREST_BIN:?}"
test -x "$authdir/auth" && test -d "$authdir/migrations" && test -x "$rest" || exit 1
tmp=$(mktemp -d)
cleanup() {
  for pid in "${nextpid:-}" "${restpid:-}" "${authpid:-}"; do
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
ROOM_DB="$url" node --input-type=module <<'JS'
import pg from "pg";
import {readFileSync} from "node:fs";
const db = new pg.Client({connectionString:process.env.ROOM_DB});
await db.connect();
await db.query(`alter default privileges in schema public grant select,insert,update,delete on tables to authenticated;
  grant usage on schema auth to authenticated; grant execute on all functions in schema auth to authenticated`);
for (const file of [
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
  "20261226140000_registration_verification.sql",
]) await db.query(readFileSync("supabase/migrations/" + file, "utf8"));
await db.end();
JS
env -i PATH="$PATH" PGRST_DB_URI="postgresql://authenticator:$password@127.0.0.1:55492/postgres" \
  PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$secret" \
  PGRST_SERVER_PORT=39002 PGRST_SERVER_HOST=127.0.0.1 "$rest" >"$tmp/rest.log" 2>&1 &
restpid=$!
ready "$restpid" http://127.0.0.1:39002/
if [[ "${KEBU_ROOM_BROWSER:-}" == 1 ]]; then
  test -x "${KEBU_CHROMIUM_EXECUTABLE_PATH:?}"
  # The server alone receives a short-lived key for this disposable database.
  key=$(LOCAL_SECRET="$secret" node --input-type=module <<'JS'
import { SignJWT } from "jose";
console.log(await new SignJWT({role:"service_role"}).setProtectedHeader({alg:"HS256"})
  .setIssuedAt().setExpirationTime("15m").sign(Buffer.from(process.env.LOCAL_SECRET)));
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
  env -i PATH="$PATH" HOME="$tmp" NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:39003 NEXT_PUBLIC_SUPABASE_ANON_KEY=local-anon \
    SUPABASE_SERVICE_ROLE_KEY="$key" node node_modules/next/dist/bin/next dev --webpack -H 127.0.0.1 -p 39004 >"$tmp/next.log" 2>&1 &
  nextpid=$!
  for _ in {1..90}; do
    kill -0 "$nextpid"
    if grep -q 'Ready in' "$tmp/next.log"; then break; fi
    sleep 0.5
  done
  grep -q 'Ready in' "$tmp/next.log"
fi
KEBU_ROOM_DISPOSABLE=1 node scripts/verify-room-auth-local.mjs
