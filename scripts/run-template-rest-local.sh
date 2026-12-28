#!/usr/bin/env bash
# Existing CI template fixture, isolated loopback-only PostgreSQL and PostgREST.
set -euo pipefail
umask 077
bin="${KEBU_POSTGRES_NATIVE_ROOT:?}/bin"
rest="${KEBU_LOCAL_POSTGREST_BIN:?}"
dir=$(mktemp -d)
cleanup(){
  if [[ -n "${pid:-}" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" || true; fi
  if [[ -f "$dir/db/postmaster.pid" ]]; then "$bin/pg_ctl" -D "$dir/db" -m fast -w stop; fi
  rm -rf -- "$dir"
}
trap cleanup EXIT
echo kebu_disposable_ci_only >"$dir/pass"
"$bin/initdb" -U postgres -D "$dir/db" -A scram-sha-256 --pwfile="$dir/pass" >/dev/null
"$bin/pg_ctl" -D "$dir/db" -o "-h 127.0.0.1 -p 55493 -c unix_socket_directories=''" -l "$dir/server.log" -w start
export KEBU_TEMPLATE_SOURCE_POSTGRES_URL=postgresql://postgres:kebu_disposable_ci_only@127.0.0.1:55493/kebu_template_source_ci
export KEBU_TEMPLATE_SOURCE_REST_ISOLATED=1
node --input-type=module <<'JS'
import pg from "pg";
const url=new URL(process.env.KEBU_TEMPLATE_SOURCE_POSTGRES_URL);
url.pathname="/postgres";
const db=new pg.Client({connectionString:url.href});
await db.connect();
await db.query("create database kebu_template_source_ci");
await db.end();
JS
node --experimental-strip-types scripts/prepare-template-source-rest-fixture.mjs
env -i PATH="$PATH" PGRST_DB_URI=postgresql://kebu_rest_authenticator:kebu_disposable_rest_only@127.0.0.1:55493/kebu_template_source_ci \
  PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET=kebu_disposable_rest_jwt_fixture_only_2026 \
  PGRST_SERVER_HOST=127.0.0.1 PGRST_SERVER_PORT=33331 "$rest" >"$dir/rest.log" 2>&1 &
pid=$!
export KEBU_TEMPLATE_SOURCE_REST_URL=http://127.0.0.1:33331
for _ in {1..60}; do
  kill -0 "$pid"
  if curl --noproxy '*' -fs "$KEBU_TEMPLATE_SOURCE_REST_URL/" >/dev/null; then break; fi
  sleep .25
done
kill -0 "$pid"
node_modules/.bin/vitest run tests/create/marketplace-template-source.rest.local.test.ts --maxWorkers=1
