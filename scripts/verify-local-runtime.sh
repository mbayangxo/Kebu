#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
runtime="${KEBU_LOCAL_RUNTIME_DIR:-$(dirname "$PWD")/.kebu-local-runtime}"
if ! runtime="$(realpath -e -- "$runtime")" || [[ ! -x "$runtime/bin/postgres" || ! -x node_modules/.bin/vitest ]]; then
  echo "Run npm run local:setup first." >&2
  exit 1
fi

phase="${1:-all}"
case "$phase" in all|foundation|segmentation|segmentation-worker|studio) ;; *)
  echo "Usage: npm run local:verify -- [all|foundation|segmentation|segmentation-worker|studio]" >&2
  exit 2
esac

npm run workspace:check
if [[ "$phase" == all || "$phase" == foundation ]]; then
  for file in .env .env.local .env.production .env.production.local; do
    if [[ -e "$file" || -L "$file" ]]; then
      echo "Run the disposable browser gate in a checkout without $file. Next would load it during build." >&2
      exit 1
    fi
  done
fi

# Give the verification processes only the local runtime and the network trust
# needed by Next's font downloads. Keep inherited hosted configuration out.
local_env=(
  env -i "PATH=$PATH" "HOME=$HOME"
  "KEBU_POSTGRES_NATIVE_ROOT=$runtime"
  "KEBU_LOCAL_AUTH_ROOT=$runtime/auth"
  "KEBU_LOCAL_POSTGREST_BIN=$runtime/postgrest/postgrest"
  "KEBU_REALTIME_SCHEMA=$runtime/realtime/priv/repo/tenant_schema/realtime"
  "KEBU_CHROMIUM_EXECUTABLE_PATH=$runtime/chromium/chrome-headless-shell-linux64/chrome-headless-shell"
  "KEBU_LOCAL_PGLITE_ROOT=$PWD/node_modules/@electric-sql/pglite"
  "KEBU_SEGMENTATION_MODEL_CACHE_DIR=$runtime/models"
  "KEBU_SEGMENTATION_OFFLINE=1"
)
for name in HTTP_PROXY HTTPS_PROXY NO_PROXY ALL_PROXY http_proxy https_proxy no_proxy all_proxy SSL_CERT_FILE NODE_EXTRA_CA_CERTS NODE_USE_ENV_PROXY KEBU_JEMALLOC_PATH; do
  if [[ -v "$name" ]]; then local_env+=("$name=${!name}"); fi
done

status=0
if [[ "$phase" == all || "$phase" == foundation ]]; then
  npm run migration:check || status=1
  "${local_env[@]}" KEBU_LOCAL_FULL_REPLAY=1 KEBU_LOCAL_BUILDER_AUTH=1 KEBU_STUDIO_BROWSER=1 \
    "KEBU_LOCAL_STORAGE_EXECUTABLE=$runtime/bin/storage" bash scripts/run-room-auth-local.sh || status=1
  "${local_env[@]}" bash scripts/run-template-rest-local.sh || status=1
  "${local_env[@]}" node scripts/verify-cutout-reopen-local.mjs || status=1
  # Check the complete project and generated route types after the local services stop.
  "${local_env[@]}" NEXT_TELEMETRY_DISABLED=1 node node_modules/next/dist/bin/next typegen || status=1
  "${local_env[@]}" NODE_OPTIONS=--max-old-space-size=4600 node node_modules/typescript/bin/tsc --noEmit --incremental false || status=1
fi
if [[ "$phase" == all || "$phase" == segmentation ]]; then
  "${local_env[@]}" bash scripts/run-segmentation-local.sh || status=1
fi
if [[ "$phase" == all || "$phase" == segmentation-worker ]]; then
  "${local_env[@]}" bash scripts/run-segmentation-local.sh production || status=1
fi
if [[ "$phase" == all || "$phase" == studio ]]; then
  "${local_env[@]}" node scripts/run-local-postgres-tests.mjs tests/studio --maxWorkers=1 || status=1
fi
exit "$status"
