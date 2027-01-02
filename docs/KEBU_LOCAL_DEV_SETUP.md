# Kebu — local development infrastructure setup

**Status:** real, committed, verified by actually tearing the stack down and rebuilding it from
a clean checkout while writing this doc (see "How this was verified" at the end). Ledger rows
D33 and D41 (`docs/KEBU_DEFERRED_ITEMS_LEDGER.md`) are the origin of most of the gotchas named
here; this doc is their durable home, not a duplicate of them.

This is the single place that should ever need updating when the local stack changes. If you
(human or agent) hit a new gotcha standing this up, add it here — don't let it live only in a
commit message or a `/tmp` scratchpad again.

## What you get

A real local **Supabase** stack — genuine Postgres, GoTrue Auth, PostgREST, and Storage, run as
Docker containers by the Supabase CLI from this repo's own `supabase/config.jsonc` — with every
committed migration under `supabase/migrations/` applied. Not a synthetic in-memory fixture:
this is what `tests/platform/d33-acceptance-*.local.spec.ts` and every other genuine
`*.local.spec.ts`/`*.local.test.ts` real-backend acceptance suite requires.

## Prerequisites (verify once per machine/sandbox)

| Tool | Check | Notes |
|---|---|---|
| Docker (daemon running) | `docker info` | The Supabase CLI drives Postgres/GoTrue/PostgREST/Storage through it. On this Mac, installing Docker Desktop requires the owner's administrator approval. |
| Supabase CLI | `supabase --version` | This repo was verified against `3.8.0`. Install: https://supabase.com/docs/guides/local-development/cli/getting-started. A user-local copy may live at `~/.local/bin/supabase` when Homebrew is absent. |
| Node.js | `node --version` | Matches whatever this repo's own tooling expects; no separate pin found. |
| Playwright's Chromium | `npx playwright install chromium` | Needed for any `*.local.spec.ts`/`*.spec.ts` browser suite. Already present in this sandbox at `/opt/pw-browsers/`; a fresh machine needs the install command. |
| Native PostgreSQL 16 binaries (only for `.db.test.ts` files) | `ls $KEBU_POSTGRES_NATIVE_ROOT/bin/postgres` | Separate from the Supabase stack above — see "Native disposable Postgres" below. This sandbox has them at `/usr/lib/postgresql/16`. |

## One command

```bash
npm run setup:local-dev
```

This runs `scripts/setup-local-dev.mjs`, which:

1. Checks Docker and the Supabase CLI are actually reachable (not just installed).
2. Detects the one real, reproducible failure mode this script exists to catch: **a stray
   Supabase stack from an unrelated project/sandbox already bound to this repo's ports**
   (`54321` API gateway, `54322` Postgres — the only two this repo's `supabase/config.jsonc`
   actually publishes; Studio/analytics/local SMTP/the pooler are all `"enabled": false` here).
   If found, it names the exact container holding the port and how to free it, instead of
   surfacing Docker's own raw "port is already allocated" error with no repo-specific fix.
3. Runs `supabase start`, which builds/starts the containers and applies every migration under
   `supabase/migrations/` in order. Idempotent: running it again against an already-running
   stack just reports its real current state.
4. Reads the real connection details from `supabase status -o json` (never hand-typed, never
   copied out of a chat transcript) and writes/merges them into `.env.local`:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and
   `KEBU_LOCAL_SUPABASE_ORIGIN` (see the CSP gotcha below). Only those four keys are touched —
   anything else already in `.env.local` is left alone.
5. Stops if `NEXT_PUBLIC_SUPABASE_URL`/`NEXT_PUBLIC_SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY`
   are already exported in your current shell (ledger D41 — see below).
6. Actually calls each service's own health endpoint (GoTrue `/auth/v1/health`, PostgREST
   `/rest/v1/`, Storage `/storage/v1/status`, `pg_isready`) rather than trusting that a
   container shows "Up" — a container can report healthy to Docker while the service inside it
   is still initializing or has crashed and restarted.

Run `npm run setup:local-dev -- --env-only` to only (re)write `.env.local` from a stack that is
already running, without touching the containers.

## Then run the app

```bash
npm run dev
```

Open it at **`http://localhost:3000`** — not `http://127.0.0.1:3000`. This is a real,
reproduced trap, not a style preference: Next's dev server treats `localhost` and `127.0.0.1` as
different origins for its HMR WebSocket, and the page silently never hydrates against the
literal IP (confirmed: `next.config.ts` has no `allowedDevOrigins` entry that reconciles this).
A browser pointed at `127.0.0.1:3000` loads a page that never becomes interactive, with no error
in the console pointing at the real cause.

## Known gotchas (read before debugging from scratch)

### D41 — a shell-exported Supabase env var silently wins over `.env.local`

`next dev` loads `.env.local` via dotenv, which **never overrides a variable your shell already
exported**. If a parent shell has `NEXT_PUBLIC_SUPABASE_URL` (or the anon/service-role keys)
exported — e.g. left over from working against a hosted project — `next dev` silently uses that
value instead of what `setup-local-dev.mjs` just wrote, with no error anywhere. The app looks
configured; it is talking to the wrong database.

`scripts/setup-local-dev.mjs` detects and warns about this (step 5 above). The fix is always the
same: `unset NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY` in
every shell that will run `next dev`, `vitest`, or `playwright test`. **This sandbox's own
default shell environment has exactly this set**, pointed at the hosted Kebu-qa project —
confirmed while building this doc. Run `echo -n "$NEXT_PUBLIC_SUPABASE_URL" | head -c 20` first
if you ever see the app or a test reach a real network host instead of `127.0.0.1`.

### CSP blocks the browser's own calls to local Supabase unless `KEBU_LOCAL_SUPABASE_ORIGIN` is set

`lib/security/content-security-policy.ts`'s `connect-src` only allows `https:` origins by
default — correct for hosted Supabase, but it CSP-blocks the browser's `fetch()`/WebSocket calls
to a plain-`http://127.0.0.1:54321` local stack even though the Node server side can reach it
fine. The fix (ledger D33 closure, commit `a4604613`, cherry-picked onto this line by this
branch) is a narrow, dev-only, explicitly-opted-in exception: set `KEBU_LOCAL_SUPABASE_ORIGIN` to
the exact same URL as `NEXT_PUBLIC_SUPABASE_URL`. `scripts/setup-local-dev.mjs` sets this for
you. It is a no-op in production regardless of what the env holds (see the function's own tests,
`tests/security/preview-csp.test.ts`).

An earlier version of this acceptance work reached around this by setting
`NODE_TLS_REJECT_UNAUTHORIZED=0` — **do not do this.** It disables TLS verification for the
whole process, a real MITM exposure. It was removed for exactly this reason; the CSP exception
above is the sanctioned replacement and needs no TLS bypass because the local stack is plain
HTTP, not a self-signed-HTTPS endpoint.

### Running a `*.local.spec.ts` acceptance suite needs a dedicated Playwright config

The root `playwright.config.ts` deliberately sets `testIgnore: "**/*.local.spec.ts"` so a hosted
preview run never discovers these real-backend-only suites. **`testIgnore` cannot be overridden
from the CLI** — even `npx playwright test tests/platform/some.local.spec.ts` with an exact path
fails with "No tests found," regardless of how the path is written. This was true before this
branch and is not fixed by anything in `.env.local`.

Use `playwright.local.config.ts` (added by this branch) instead:

```bash
KEBU_E2E_BASE_URL=http://localhost:3000 \
npx playwright test --config=playwright.local.config.ts tests/platform/<some>.local.spec.ts
```

**Run one spec file per invocation when a suite is a multi-step chain (e.g. the D33 specs
below), or pass `--workers=1`.** `fullyParallel: false` only serializes tests *within* one file
— Playwright still runs multiple files concurrently across workers by default, which breaks any
suite that hands off state between files via a JSON handoff path (confirmed by reproducing it:
passing all three D33 spec files in one command raced two of them against a handoff file the
first test hadn't written yet).

### A merge that combines two migration timelines can leave a long-running stack behind

Confirmed while reconciling the 2026-12-30 Studio merge (ledger D61): `supabase start`'s "all
committed migrations are applied" message is checked against whatever migration history the
**already-running** stack has, not necessarily against every file this checkout now has. In a
long-lived, multi-session sandbox, a stack started earlier (before a large merge landed 23 new
migration files with timestamps *between* already-applied ones) stays exactly as migrated as it
was — `supabase start` against an already-running container does not re-diff the full migration
set. Symptom: a table/column from a just-merged migration is missing (`PGRST205 Could not find
the table '...' in the schema cache`), even though `supabase/migrations/` clearly has the file.

Diagnose with `supabase migration list` (compares local files to what is actually applied) or
`supabase migration up`, which — correctly — refuses rather than silently skipping:

```
MigrationMissingRemoteError: Found local migration files to be inserted before the last
migration on remote database. Rerun the command with --include-all flag to apply these
migrations: <exact file paths>
```

Fix: `supabase migration up --include-all`, then reload PostgREST's schema cache (it does not
auto-refresh when a migration lands outside its own startup sequence):

```bash
PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -c "NOTIFY pgrst, 'reload schema';"
```

This is a long-running-stack artifact, not a defect in the merged migration set — a fresh
`supabase start` (no prior container) applies every file in one pass with no manual step needed.

### A stray Supabase stack from an unrelated project can hold this repo's ports

Confirmed in this sandbox while building this doc: a leftover `supabase_kong_<other-project>`
container from an unrelated checkout was bound to `0.0.0.0:54321`, and `supabase start` failed
with Docker's own `"Bind for 0.0.0.0:54321 failed: port is already allocated"` — a real,
reproducible failure in any long-lived sandbox that has ever run more than one Supabase project.
`scripts/setup-local-dev.mjs` checks for this by name before calling `supabase start` and names
the exact container holding the port.

## Native disposable PostgreSQL (for `*.db.test.ts` files)

A separate real-infrastructure path from the Supabase stack above: 27 files named
`*.db.test.ts` (e.g. `tests/creative-core/db/kcd-pages.db.test.ts`) need a genuine native
PostgreSQL server — PGlite (used by most other `*.test.ts` files) cannot run them, since they
exercise real roles, `SET LOCAL ROLE`, and `CREATE DATABASE`. They self-skip
(`SKIP_DB`/`describe.skipIf`) unless `KEBU_KCD_LOCAL_CLUSTER` or `DATABASE_URL` is set to a real
loopback Postgres connection string.

`scripts/run-local-postgres-tests.mjs` provisions a fresh, disposable native Postgres cluster
(via `initdb`/`postgres` directly, not Docker — faster bring-up, auto-torn-down on exit) and runs
a test file against it:

```bash
KEBU_POSTGRES_NATIVE_ROOT=/usr/lib/postgresql/16 \
node scripts/run-local-postgres-tests.mjs tests/creative-core/db/kcd-pages.db.test.ts
```

Verified for real while building this doc: `4 passed (4)` against a disposable
`PostgreSQL 16.15` instance. `KEBU_POSTGRES_NATIVE_ROOT` must point at a directory with
`bin/postgres` and `bin/initdb` — this sandbox already has PostgreSQL 16 at
`/usr/lib/postgresql/16`; a machine without it needs `apt-get install postgresql-16` (or
equivalent) separately from the Docker-based Supabase stack above.

Some `*.db.test.ts` files (e.g. `tests/create/builder-sections-rls.db.test.ts`) ALSO contain
tests gated on a real **hosted** QA Supabase project (`isQaEnvironment`-style checks against
`skqnxyaeimvbyrmdfzvk`) — those stay skipped locally by design and must not be made to pass by
pointing them at a hosted project from a sandbox session; that is a separately authorized,
owner-gated action, not part of this local setup.

## Segmentation/matting model test infrastructure (MODNet / BiRefNet / SlimSAM, ledger D36)

**Honest status: this is documented from the real `feature/segmentation-matting-engine-d36`
branch, which is not yet merged into `work/kebu-creative-integration-candidate` (confirmed: its
`lib/create/segmentation-engine.ts`, `@huggingface/transformers` dependency, and
`tests/create/segmentation-engine*.test.ts` files do not exist on this integration line).
Nothing below was re-run against hosted/production infra from this sandbox; it was read
directly from that branch's own files, not reconstructed from memory.**

Once that branch lands, the real pattern (per its own code comments) is:

- Models load via `@huggingface/transformers` (onnxruntime-node under the hood), downloaded from
  the Hugging Face Hub **on first use** and cached at `KEBU_SEGMENTATION_MODEL_CACHE_DIR`
  (defaults to `os.tmpdir()/kebu-segmentation-models`). This needs real network egress to
  `huggingface.co` (and its CDN, `cdn-lfs.huggingface.co` or similar) the first time each model
  is used — not yet confirmed reachable from this sandbox's own network policy, since the branch
  isn't checked out here. Whoever lands this branch should verify that host is actually reachable
  before assuming the gated tests can run, and add it to the environment's allowed hosts if not.
- Combined model-weight footprint across all three models is real-world-measured at ~350MB+.
- The actual model/inference tests are gated behind `KEBU_RUN_SEGMENTATION_MODEL_TESTS=1` (they
  do not run by default even when the branch is checked out), e.g.:
  ```bash
  KEBU_RUN_SEGMENTATION_MODEL_TESTS=1 npx vitest run tests/create/segmentation-engine*.test.ts --no-file-parallelism
  ```
  `--no-file-parallelism` is required, not optional — BiRefNet reproducibly OOMs with two
  real-model inferences in the same process; each heavy BiRefNet test is isolated to its own
  file/process for this reason (see that branch's own `segmentation-engine-birefnet-gown.test.ts`
  doc comment).
- Model-weight licensing was verified separately from inference-library licensing (Apache-2.0 for
  MODNet/SlimSAM, MIT for BiRefNet); `briaai/RMBG-1.4` (non-commercial) and
  `@imgly/background-removal` (AGPL-3.0) were investigated and deliberately excluded.

**Still genuinely open** (ledger D36/D43, unchanged by this session): where these weights get
served from in a real deployed environment, and dedicated UI entry points in Fashion
Studio/Creative Director/Visual Reference Intelligence/Builder's inspector panel. Neither is a
local-dev-infrastructure gap — they are product/deployment decisions out of this doc's scope.

## How this was verified (not just described)

While building this doc, the real local stack running in this sandbox was fully torn down —
`supabase stop --no-backup` (deletes data volumes) plus `rm .env.local` — then rebuilt from
nothing but this repository's own committed files:

1. `npm run setup:local-dev` — clean bring-up in **~16 seconds**, every migration applied, all
   four health checks green.
2. `npm run dev` (bound to `localhost:3000`, shell-exported Supabase vars unset per the D41
   gotcha above).
3. All three steps of the real D33 acceptance chain run against that fresh stack, each its own
   `playwright test --config=playwright.local.config.ts` invocation:
   - `tests/platform/d33-acceptance-explore.local.spec.ts` — real signup, real project creation,
     real 2D/3D/animation state saved. **Passed.**
   - `tests/platform/d33-acceptance-persistence.local.spec.ts` — fresh browser context, fresh
     login, confirms everything the first session saved persisted, continues editing, checks
     real version history. **Passed.**
   - `tests/platform/d33-acceptance-isolation.local.spec.ts` — a fully independent second
     account cannot see or open the first account's project (`GET /api/projects/{id}` → real
     `404`). **Passed.**
4. Separately, `KEBU_POSTGRES_NATIVE_ROOT=/usr/lib/postgresql/16 node
   scripts/run-local-postgres-tests.mjs tests/creative-core/db/kcd-pages.db.test.ts` — real
   disposable native PostgreSQL 16, **4/4 passed**.

This is the acceptance bar this doc is held to: a later session (Claude or Codex) that only has
this repository checked out, with Docker and the Supabase CLI installed, can reach the same
result by running the commands above — not by rediscovering any of the gotchas above by hand.

## Approved disposable runtime without Docker

This path does not use Docker and does not depend on any one VM staying alive. On a Linux x86-64 machine with Node, Python, Bubblewrap user namespaces, and `/nix`:

1. Check out the branch and set `KEBU_LOCAL_RUNTIME_DIR` to a writable cache with several GiB free. A new machine starts with an empty cache.
2. Run `npm run local:setup`. That installs the pinned PostgreSQL, GoTrue, PostgREST, Storage, Chromium, and offline models into `KEBU_LOCAL_RUNTIME_DIR`.
3. Create a private workdir outside the checkout. Generate a new database password and a new JWT secret there. Do not reuse secrets from a previous VM, and do not commit them.
4. Initialise Postgres with `$KEBU_LOCAL_RUNTIME_DIR/bin/initdb` and start it on `127.0.0.1:55492` with `$KEBU_LOCAL_RUNTIME_DIR/bin/pg_ctl`.
5. Start GoTrue from `$KEBU_LOCAL_RUNTIME_DIR/auth` on port 39001, with the database URL and the new JWT secret.
6. Start Storage with `$KEBU_LOCAL_RUNTIME_DIR/bin/storage` on port 39005, file backend, same JWT secret. Keep that parent process alive. If the parent exits, Storage stops even when Postgres and Auth are still up.
7. Apply every `supabase/migrations/*.sql` file in timestamp order, plus the Realtime schema files under `$KEBU_LOCAL_RUNTIME_DIR/realtime`.
8. Start `$KEBU_LOCAL_RUNTIME_DIR/postgrest/postgrest` on port 39002 as the `authenticator` role.
9. Mint local anon and service-role JWTs from the disposable secret. Point Next at `http://127.0.0.1:39003` and listen on port 39004. Start the gateway with `localSupabaseGateway(true, true)` from `scripts/room-browser-local.mjs`.
10. Confirm Auth `/health`, Storage `/status`, the gateway `/login`, and Next `/login` on those loopback ports.

Production Supabase `tnygqgcqlnlsmjpygrca` must not be used. This path does not replace the Docker `setup-local-dev` instructions above.

Outdoor and building browser proof uses the same Next server: `KEBU_E2E_BASE_URL=http://localhost:39004 npx playwright test --config=playwright.local.config.ts tests/create/space-grounds-browser.local.spec.ts`. Use `localhost`, not `127.0.0.1`. Flagship cabin and screening-room gates use the same base URL. If those fixtures are checked while the Next server is busy, the 5-second served check can skip the suite; re-run them alone.

## What is still genuinely manual / not covered by `setup-local-dev.mjs`

- Installing Docker, the Supabase CLI, Playwright's browsers, and (for `.db.test.ts` files) a
  native PostgreSQL 16 toolchain — this script assumes those are present and checks for them, it
  does not install them. A fully from-scratch sandbox provisioning script (e.g. an
  `apt-get`/package-manager bootstrap) was out of scope for this pass; name it here if that
  becomes a real recurring gap.
- `KEBU_POSTGRES_NATIVE_ROOT` and `KEBU_CHROMIUM_EXECUTABLE_PATH` (used by the older
  `scripts/verify-*-local-ui.mjs` synthetic-fixture harnesses, a different convention from the
  real-backend `*.local.spec.ts` suites this doc focuses on) are not auto-detected or set by
  `setup-local-dev.mjs` — set them by hand per the tables above.
- The segmentation/matting model infrastructure (previous section) is documented from a branch
  not yet merged here; its network-reachability and weight-caching behavior have not been
  re-verified against this integration line's own checkout.
- Stray Supabase stacks from unrelated projects are detected and named, but not automatically
  stopped — that is deliberate: this script never stops or removes a container it didn't
  determine belongs to an unrelated project without telling you first, since a shared sandbox may
  have another live agent session relying on it (confirmed real in this very sandbox while
  building this doc — see `docs/WORKSPACE_CONTINUITY.md`'s branch-authority note).
