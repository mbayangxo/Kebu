#!/usr/bin/env node
/**
 * One-command local development infrastructure bring-up (ledger D33/D41, queue #15).
 *
 * Stands up the real local Supabase stack (Postgres + GoTrue Auth + PostgREST + Storage,
 * via the Supabase CLI's own Docker Compose definitions driven by supabase/config.jsonc),
 * applies every committed migration, then writes/updates `.env.local` so `next dev` and the
 * real `*.local.spec.ts` / `*.local.test.ts` acceptance suites can run against it — without
 * hand-editing files or guessing keys.
 *
 * This does NOT invent a new stack: it drives the same `supabase` CLI already pinned for this
 * repo (supabase/config.jsonc, project_id "kebu"). What was genuinely missing before this
 * script (confirmed by actually tearing the stack down and bringing it back up from a clean
 * `supabase/` checkout while building this script) was:
 *   1. No committed, one-command path from a fresh checkout to a running stack.
 *   2. No script wrote `.env.local` from `supabase status` — every prior session had to copy
 *      keys out of CLI JSON output by hand.
 *   3. No detection of the real, reproduced failure mode where a stray Supabase stack from an
 *      unrelated sandbox/project is already bound to this project's ports (54321/54322),
 *      which fails `supabase start` with a raw Docker port-conflict error that does not name
 *      this repo's own fix.
 *   4. No durable note of the shell-export trap (ledger D41) or the `localhost` vs `127.0.0.1`
 *      Next.js HMR trap (see tests/platform/d33-acceptance-explore.local.spec.ts's own header)
 *      outside one ledger row and one test file's doc comment.
 *
 * See docs/KEBU_LOCAL_DEV_SETUP.md for the full narrative, every gotcha, and how to verify.
 *
 * Usage:
 *   node scripts/setup-local-dev.mjs            # start the stack + write .env.local
 *   node scripts/setup-local-dev.mjs --env-only  # only (re)write .env.local from a stack
 *                                                 # that is already running
 *   npm run setup:local-dev                      # same as the first form
 */
import { execFileSync, spawnSync } from "node:child_process";
import { lstatSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envOnly = process.argv.includes("--env-only");

// The only two host ports this repo's supabase/config.jsonc actually publishes (studio,
// local_smtp, analytics and the pooler are all `"enabled": false` here) — confirmed by reading
// the config rather than assumed from the Supabase CLI's own defaults.
const MANAGED_PORTS = [
  { port: 54321, label: "Supabase API gateway (Kong → GoTrue/PostgREST/Storage)" },
  { port: 54322, label: "Postgres" },
];
const PROJECT_ID = "kebu";

function log(line) { console.log(`[setup-local-dev] ${line}`); }
function fail(line) { console.error(`[setup-local-dev] ERROR: ${line}`); process.exitCode = 1; }

function sh(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], cwd: root, ...opts });
}

function checkCommand(cmd, versionArgs, hint) {
  try {
    const out = sh(cmd, versionArgs).trim().split("\n")[0];
    log(`${cmd} found: ${out}`);
    return true;
  } catch {
    fail(`${cmd} is not available on PATH. ${hint}`);
    return false;
  }
}

// --- 1. Prerequisites -------------------------------------------------------------------
log("Checking prerequisites…");
const haveDocker = checkCommand("docker", ["--version"], "Install Docker (the Supabase CLI drives local Postgres/GoTrue/PostgREST/Storage through it).");
const haveSupabase = checkCommand("supabase", ["--version"], "Install the Supabase CLI: https://supabase.com/docs/guides/local-development/cli/getting-started");
if (!haveDocker || !haveSupabase) process.exit(1);

try {
  sh("docker", ["info"]);
} catch {
  fail("Docker is installed but the daemon is not reachable (`docker info` failed). Start Docker and re-run.");
  process.exit(1);
}

// --- 2. The D41 shell-export trap (ledger D41) -------------------------------------------
// dotenv (used by `next dev`) never overrides a variable the parent shell already exported, so
// a leftover `export NEXT_PUBLIC_SUPABASE_URL=...` pointed at a hosted project silently wins
// over whatever this script writes to .env.local, with no error anywhere. Detected here, before
// this script's own writes make it invisible (the var would look identical either way).
for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) {
  if (process.env[name]) {
    fail(`${name} is already exported. Unset it before starting the local-only stack.`);
  }
}

if (process.exitCode) process.exit(1);

// --- 3. Port-conflict detection (the real failure this script was built to diagnose) ------
if (!envOnly) {
  let dockerPsRaw = "";
  try { dockerPsRaw = sh("docker", ["ps", "--format", "{{.Names}}\t{{.Ports}}"]); } catch { /* best-effort */ }
  const dockerPsLines = dockerPsRaw.split("\n").filter(Boolean);
  for (const { port, label } of MANAGED_PORTS) {
    const holder = dockerPsLines.find((line) => line.includes(`:${port}->`) && !line.split("\t")[0].endsWith(`_${PROJECT_ID}`));
    if (holder) {
      const [name] = holder.split("\t");
      fail(
        `Port ${port} (${label}) is already bound by container "${name}", which does NOT belong to this ` +
        `repo's own "${PROJECT_ID}" project stack. This is a real, reproduced failure mode in a sandbox that ` +
        `has run more than one Supabase project before: a stray/leftover stack from a different project or an ` +
        `earlier, uncleaned agent session holds the port and "supabase start" fails with a raw Docker error that ` +
        `does not name this. Resolve it first: either stop that project's stack from its own directory ` +
        `("supabase stop", run from wherever its supabase/config.jsonc lives), or remove the stray container ` +
        `directly: "docker rm -f ${name}" (check first with "docker ps -a" that nothing you need is in it). ` +
        `Then re-run this script.`
      );
    }
  }
  if (process.exitCode) process.exit(1);

  // --- 4. Bring the stack up (idempotent: a running "kebu" stack is left alone and its real
  //        state/keys are reported as-is) ---------------------------------------------------
  log(`Running "supabase start" (project "${PROJECT_ID}") — this applies every committed migration under supabase/migrations/…`);
  const start = spawnSync("supabase", ["start", "-o", "json"], { cwd: root, encoding: "utf8" });
  if (start.status !== 0) {
    const combined = `${start.stdout ?? ""}\n${start.stderr ?? ""}`;
    if (/port is already allocated/i.test(combined)) {
      fail(
        "supabase start failed: a port it needs is already allocated by a container this script's own port " +
        "check above did not catch (its binding may be under a different compose project label). Run " +
        '"docker ps" yourself, find the container publishing 54321 or 54322, and stop/remove it, then re-run.'
      );
    } else {
      fail(`supabase start failed (exit status ${start.status ?? "unavailable"}).`);
    }
    process.exit(1);
  }
  log("Local Supabase stack is up and all committed migrations are applied.");
}

// --- 5. Read real connection info from the running stack (never hand-typed) ---------------
log("Reading connection details from the running stack (supabase status)…");
let status;
try {
  const raw = sh("supabase", ["status", "-o", "json"]);
  status = JSON.parse(raw);
} catch {
  fail('Could not read "supabase status -o json". Check that the local stack is running.');
  process.exit(1);
}
const apiUrl = typeof status?.API_URL === "string" ? status.API_URL.replace(/\/$/, "") : "";
const anonKey = status?.ANON_KEY;
const serviceRoleKey = status?.SERVICE_ROLE_KEY;
const keyFormat = /^[A-Za-z0-9._-]+$/;
if (apiUrl !== apiUrl.trim() || !/^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):54321$/.test(apiUrl) ||
    ![anonKey, serviceRoleKey].every(key => typeof key === "string" && keyFormat.test(key))) {
  fail("Supabase status must provide the expected loopback API origin and local keys.");
  process.exit(1);
}

// --- 6. Merge into .env.local — update only the keys this stack owns, keep everything else --
const managedKeys = {
  NEXT_PUBLIC_SUPABASE_URL: apiUrl,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
  SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey,
  // lib/security/content-security-policy.ts's dev-only CSP exception (ledger D33 closure,
  // commit a4604613): without this, the browser's own fetch() calls to the local stack are
  // CSP-blocked even though the server-side Supabase calls work fine.
  KEBU_LOCAL_SUPABASE_ORIGIN: apiUrl,
};

const envPath = resolve(root, ".env.local");
const existingEnv = lstatSync(envPath, { throwIfNoEntry: false });
if (existingEnv && !existingEnv.isFile()) {
  fail(".env.local must be a regular file.");
  process.exit(1);
}
const existingLines = existingEnv ? readFileSync(envPath, "utf8").split("\n") : [];
const seen = new Set();
const mergedLines = existingLines.map((line) => {
  const match = /^([A-Z0-9_]+)=/.exec(line);
  if (match && Object.prototype.hasOwnProperty.call(managedKeys, match[1])) {
    seen.add(match[1]);
    return `${match[1]}=${managedKeys[match[1]]}`;
  }
  return line;
});
while (mergedLines.length && mergedLines[mergedLines.length - 1] === "") mergedLines.pop();
const missing = Object.keys(managedKeys).filter((key) => !seen.has(key));
if (missing.length) {
  mergedLines.push("", "# --- local Supabase stack (written by scripts/setup-local-dev.mjs) ---");
  for (const key of missing) mergedLines.push(`${key}=${managedKeys[key]}`);
}
const staging = mkdtempSync(resolve(root, ".kebu-local-env-"));
try {
  const stagedPath = resolve(staging, ".env.local");
  writeFileSync(stagedPath, mergedLines.join("\n") + "\n", { mode: 0o600 });
  renameSync(stagedPath, envPath);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
log(`Wrote ${missing.length ? "and merged " : ""}local Supabase connection details into .env.local.`);

// --- 7. Real health checks, not just "containers are up" ----------------------------------
log("Verifying each service actually responds (not just that its container is running)…");
const checks = [
  { name: "GoTrue (Auth) health", url: `${apiUrl}/auth/v1/health`, needsKey: true },
  { name: "PostgREST root", url: `${apiUrl}/rest/v1/`, needsKey: true },
  { name: "Storage health", url: `${apiUrl}/storage/v1/status` },
];
for (const check of checks) {
  const args = ["-q", "--noproxy", "*", "-sS", "-o", "/dev/null", "-w", "%{http_code}", "--max-time", "5"];
  if (check.needsKey) args.push("--header", "@-");
  const result = spawnSync("curl", [...args, check.url], {
    encoding: "utf8", input: check.needsKey ? `apikey: ${anonKey}\n` : undefined,
  });
  const code = result.stdout?.trim();
  if (result.status === 0 && /^[23]\d\d$/.test(code ?? "")) log(`  OK  ${check.name} (${code})`);
  else fail(`  ${check.name} did not respond healthy (curl exit ${result.status}, http ${code ?? "?"}) at ${check.url}`);
}
try {
  sh("docker", ["exec", `supabase_db_${PROJECT_ID}`, "pg_isready", "-U", "postgres"]);
  log("  OK  Postgres (pg_isready)");
} catch {
  fail("  Postgres did not report ready via pg_isready.");
}

if (process.exitCode) process.exit(1);

log("");
log("Done. Next steps:");
log(`  1. Run the app: npm run dev`);
log(`  2. Open it at  http://localhost:3000  — NOT http://127.0.0.1:3000. Next's dev server`);
log(`     treats those as different origins for HMR and the page silently never hydrates`);
log(`     against the literal IP (confirmed: no "allowedDevOrigins" entry in next.config.ts`);
log(`     reconciles this).`);
log(`  3. Full details, every gotcha, and how to verify this worked: docs/KEBU_LOCAL_DEV_SETUP.md`);
