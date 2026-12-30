#!/usr/bin/env bash
set -euo pipefail
runtime="$(cd -- "$(dirname -- "$0")/.." && pwd)"
program="${0##*/}"
if [[ "$program" == "storage" ]]; then
  exec bwrap --die-with-parent --ro-bind "$runtime/storage" / --dev /dev --proc /proc \
    --tmpfs /tmp --bind "${FILE_STORAGE_BACKEND_PATH:?}" /objects --chdir /app \
    --setenv FILE_STORAGE_BACKEND_PATH /objects -- /usr/local/bin/node dist/start/server.js "$@"
fi
exec bwrap --die-with-parent --dev-bind / / --ro-bind "$runtime/postgres/nix" /nix -- \
  "/nix/store/2wqzikqlir1iclvr5wixs6bxldl31fcl-profile/bin/$program" "$@"
