#!/usr/bin/env node
/**
 * Workspace health check — disk/worktree report + safe worktree retirement (ledger D60).
 *
 * Built after this session's sandbox hit 0MB free disk twice, independently found by two
 * different agents (D34's and D57's own agents), traced both times to the same root cause:
 * many agents each `git worktree add` an isolated checkout to do their own work, each one gets
 * its own full `npm ci` (~1.2–2.5GB `node_modules`), and worktrees are routinely never retired
 * once their branch has merged. The coordinator's own fix at the time was a one-time manual
 * pass (check each worktree's `git status`, `git stash` anything found, `git worktree remove
 * --force`) — this script generalizes exactly that procedure into a repeatable, unattended-safe
 * tool instead of repeating it by hand indefinitely.
 *
 * Default mode is READ-ONLY (a report). Nothing is stashed or removed unless `--retire` is
 * passed. Safe to run from inside ANY worktree, not just the main one — `git worktree` commands
 * are repo-wide regardless of which worktree the cwd happens to be in (confirmed empirically
 * while building this script).
 *
 * Classification per worktree (never a guess dressed up as certainty):
 *   - isMain          — the repo's one primary worktree. NEVER retired by this tool, full stop,
 *                        no flag overrides this.
 *   - locked          — `git worktree lock`ed. Treated the same as "preserve": an explicit human
 *                        signal this tool must not override.
 *   - prunable        — the worktree's directory is already gone from disk; nothing to retire,
 *                        `git worktree prune` just clears the dangling administrative entry.
 *   - mergedIntoCanonical — `git merge-base --is-ancestor <HEAD> origin/<canonical>`. The same
 *                        ancestor check this session has used throughout for "is this branch's
 *                        work actually captured upstream."
 *   - uncommittedDiff — `git status --short` is non-empty. This does NOT by itself block
 *                        retirement (see --retire behavior below) — it changes HOW retirement
 *                        happens (stash first, never discard), per the owner's own instruction.
 *   - looksActive     — heuristic only, stated plainly as a heuristic: the worktree's own
 *                        `.git`-dir HEAD file was modified within the active window (default
 *                        120 minutes; --active-window-minutes to change it). There is NO signal
 *                        available to a script that reliably distinguishes "a currently-running
 *                        agent is mid-task in here" from "nobody has touched this in 3 hours but
 *                        it's still fine" — recency-of-HEAD-mutation is the closest proxy this
 *                        tool has, and it is wrong in both directions (an agent that is reading,
 *                        not writing, looks idle; a worktree whose branch was just rebased by
 *                        someone else looks active). Worktrees that look active are skipped by
 *                        default and need --force-active to be touched at all.
 *
 * A worktree is eligible for retirement only when: NOT main, NOT locked, IS mergedIntoCanonical,
 * and (NOT looksActive OR --force-active was passed). Retirement action: if uncommittedDiff,
 * `git stash push -u` first (tracked changes + untracked-but-not-ignored files — this repo's
 * `node_modules` is gitignored with a root-anchored `/node_modules`, so a stash never balloons
 * with reinstallable package contents); only then `git worktree remove`. If the stash itself
 * fails for any reason, that worktree is skipped (reported, not forced) — this tool never
 * discards uncommitted work to make a retirement succeed.
 *
 * Usage:
 *   node scripts/workspace-health-check.mjs                     # report only (default, safe to cron)
 *   node scripts/workspace-health-check.mjs --retire             # actually stash+remove eligible worktrees
 *   node scripts/workspace-health-check.mjs --retire --force-active   # also touch worktrees that look active
 *   node scripts/workspace-health-check.mjs --active-window-minutes=30
 *   node scripts/workspace-health-check.mjs --json               # machine-readable report
 *   npm run workspace:health            # same as the first form
 *   npm run workspace:health:retire     # same as --retire
 */
import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";

const CANONICAL_BRANCH = "work/kebu-creative-integration-candidate";

const args = process.argv.slice(2);
const doRetire = args.includes("--retire");
const forceActive = args.includes("--force-active");
const asJson = args.includes("--json");
const windowArg = args.find((a) => a.startsWith("--active-window-minutes="));
const ACTIVE_WINDOW_MINUTES = windowArg ? Number(windowArg.split("=")[1]) : 120;

function log(line) { if (!asJson) console.log(line); }
function warn(line) { if (!asJson) console.warn(`WARNING: ${line}`); else console.warn(`WARNING: ${line}`); }

function git(args2, opts = {}) {
  return execFileSync("git", args2, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts }).trim();
}
function tryGit(args2, opts = {}) {
  try { return git(args2, opts); } catch { return null; }
}
function sh(cmd, cmdArgs, opts = {}) {
  return execFileSync(cmd, cmdArgs, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts }).trim();
}

// --- Confirm we're in a git repo at all, from wherever this was invoked -------------------
try { git(["rev-parse", "--is-inside-work-tree"]); }
catch { console.error("Not inside a git worktree. Run this from any checkout of the Kebu repo."); process.exit(1); }

// --- 1. Fetch canonical (best-effort — never block the report on network) -----------------
let canonicalRef = `origin/${CANONICAL_BRANCH}`;
let canonicalReachable = true;
try {
  git(["fetch", "--no-tags", "origin", `refs/heads/${CANONICAL_BRANCH}:refs/remotes/origin/${CANONICAL_BRANCH}`]);
} catch {
  canonicalReachable = tryGit(["rev-parse", "--verify", canonicalRef]) !== null;
  if (!canonicalReachable) {
    warn(`Could not fetch or find a local ref for origin/${CANONICAL_BRANCH}. Merged-into-canonical classification will be skipped — every worktree will be reported as "unknown" rather than guessed, and nothing will be retired this run.`);
  } else {
    warn(`Could not fetch origin/${CANONICAL_BRANCH} (offline?) — using the last-fetched local copy. This may be stale.`);
  }
}

// --- 2. Disk report (the mount holding the repo) -------------------------------------------
const repoRoot = git(["rev-parse", "--show-toplevel"]);
let dfReport = null;
try {
  const dfOut = sh("df", ["-k", repoRoot]).split("\n");
  const cols = dfOut[1].trim().split(/\s+/);
  dfReport = {
    filesystem: cols[0],
    totalKb: Number(cols[1]),
    usedKb: Number(cols[2]),
    availKb: Number(cols[3]),
    usePercent: cols[4],
    mountedOn: cols[5],
  };
} catch { warn("Could not read `df` output for the repo's mount."); }

// --- 3. Enumerate worktrees -----------------------------------------------------------------
const porcelain = git(["worktree", "list", "--porcelain"]);
const blocks = porcelain.split("\n\n").filter(Boolean);
const worktrees = blocks.map((block, index) => {
  const lines = block.split("\n");
  const entry = { index, isMain: index === 0, locked: false, lockReason: null, prunable: false, prunableReason: null, branch: null, detached: false, bare: false };
  for (const line of lines) {
    if (line.startsWith("worktree ")) entry.path = line.slice("worktree ".length);
    else if (line.startsWith("HEAD ")) entry.head = line.slice("HEAD ".length);
    else if (line.startsWith("branch ")) entry.branch = line.slice("branch ".length).replace("refs/heads/", "");
    else if (line === "detached") entry.detached = true;
    else if (line === "bare") entry.bare = true;
    else if (line.startsWith("locked")) { entry.locked = true; entry.lockReason = line.slice("locked".length).trim() || null; }
    else if (line.startsWith("prunable")) { entry.prunable = true; entry.prunableReason = line.slice("prunable".length).trim() || null; }
  }
  return entry;
});

function duKb(path) {
  if (!existsSync(path)) return null;
  try {
    const out = sh("du", ["-sk", path]);
    return Number(out.split("\t")[0]);
  } catch { return null; }
}

function fmtGb(kb) {
  if (kb == null) return "unknown";
  return `${(kb / (1024 * 1024)).toFixed(2)}GB`;
}

const nowMs = Date.now();

for (const wt of worktrees) {
  if (wt.bare) { wt.skipReason = "bare repository entry (no working tree) — not applicable"; continue; }
  wt.exists = existsSync(wt.path);
  if (!wt.exists || wt.prunable) {
    wt.skipReason = "worktree directory is already gone from disk (prunable) — nothing to retire, only a dangling administrative entry remains";
    continue;
  }

  wt.totalKb = duKb(wt.path);
  wt.nodeModulesKb = duKb(resolve(wt.path, "node_modules"));

  wt.mergedIntoCanonical = canonicalReachable
    ? (() => { try { git(["merge-base", "--is-ancestor", wt.head, canonicalRef]); return true; } catch { return false; } })()
    : null;

  const statusOut = tryGit(["status", "--short"], { cwd: wt.path });
  wt.uncommittedDiff = statusOut !== null && statusOut.length > 0;
  wt.uncommittedFileCount = wt.uncommittedDiff ? statusOut.split("\n").length : 0;

  // Active-looking heuristic: recency of the worktree's own HEAD-file mutation. Named plainly
  // as a heuristic in every place it's surfaced — see the module doc comment above for why no
  // better signal exists from a script alone.
  let headMtimeMs = null;
  try {
    const gitDir = git(["rev-parse", "--git-dir"], { cwd: wt.path });
    const headFile = resolve(wt.path, gitDir, "HEAD");
    headMtimeMs = statSync(headFile).mtimeMs;
  } catch { /* best effort */ }
  wt.headMtimeMs = headMtimeMs;
  wt.minutesSinceHeadChange = headMtimeMs != null ? Math.round((nowMs - headMtimeMs) / 60000) : null;
  wt.looksActive = headMtimeMs != null && (nowMs - headMtimeMs) < ACTIVE_WINDOW_MINUTES * 60 * 1000;

  // Does this branch itself have unpushed commits? (Backup-verification signal — see report.)
  if (wt.branch) {
    const upstreamAhead = tryGit(["rev-list", "--count", `origin/${wt.branch}..HEAD`], { cwd: wt.path });
    const upstreamExists = tryGit(["rev-parse", "--verify", `origin/${wt.branch}`], { cwd: wt.path }) !== null;
    wt.branchPushed = upstreamExists ? Number(upstreamAhead) === 0 : null; // null = no matching remote branch found at all
    wt.branchAheadOfOrigin = upstreamExists ? Number(upstreamAhead) : null;
  }

  if (wt.isMain) wt.recommendation = "preserve — main worktree, never retired by this tool";
  else if (wt.locked) wt.recommendation = `preserve — explicitly locked (${wt.lockReason || "no reason given"})`;
  else if (wt.mergedIntoCanonical === null) wt.recommendation = "preserve — could not verify merge status against canonical (no network/ref); never guessed";
  else if (!wt.mergedIntoCanonical) wt.recommendation = "preserve — branch not yet merged into canonical; this is real unmerged work";
  else if (wt.looksActive && !forceActive) wt.recommendation = `preserve — looks active (HEAD changed ${wt.minutesSinceHeadChange}m ago, inside the ${ACTIVE_WINDOW_MINUTES}m window); pass --force-active to override after confirming by hand that no agent is using it`;
  else wt.recommendation = wt.uncommittedDiff ? "eligible for retirement — has uncommitted changes, will be stashed (never discarded) before removal" : "eligible for retirement — clean and fully merged";
}

// --- 4. npm cache investigation ---------------------------------------------------------------
let npmCachePath = null;
let npmCacheKb = null;
try {
  npmCachePath = sh("npm", ["config", "get", "cache"]);
  npmCacheKb = duKb(npmCachePath);
} catch { warn("Could not read npm's configured cache path."); }

// --- 5. Report ---------------------------------------------------------------------------
const retirable = worktrees.filter((w) => !w.bare && w.exists && !w.prunable && !w.isMain && !w.locked && w.mergedIntoCanonical);
const reclaimableIfAllMergedRetiredKb = retirable.reduce((sum, w) => sum + (w.totalKb || 0), 0);
const eligibleNow = retirable.filter((w) => !w.looksActive || forceActive);
const eligibleNowKb = eligibleNow.reduce((sum, w) => sum + (w.totalKb || 0), 0);

if (!asJson) {
  log("=== Kebu workspace health check (D60) ===\n");
  if (dfReport) {
    log(`Disk: ${dfReport.mountedOn} — ${fmtGb(dfReport.usedKb)} used / ${fmtGb(dfReport.totalKb)} total (${dfReport.usePercent} used), ${fmtGb(dfReport.availKb)} available.\n`);
  }
  log(`Canonical branch for merge checks: ${CANONICAL_BRANCH} (${canonicalReachable ? "reachable" : "NOT reachable — classification skipped"})\n`);
  log("Worktrees:");
  for (const wt of worktrees) {
    if (wt.bare) continue;
    log(`  - ${wt.path}`);
    if (!wt.exists || wt.prunable) { log(`      ${wt.skipReason}`); continue; }
    log(`      branch: ${wt.branch || (wt.detached ? `detached @ ${wt.head.slice(0, 8)}` : "unknown")}`);
    log(`      size: total ${fmtGb(wt.totalKb)}${wt.nodeModulesKb != null ? ` (node_modules: ${fmtGb(wt.nodeModulesKb)})` : ""}`);
    log(`      merged into canonical: ${wt.mergedIntoCanonical === null ? "unknown (unverifiable)" : wt.mergedIntoCanonical}`);
    log(`      uncommitted diff: ${wt.uncommittedDiff}${wt.uncommittedDiff ? ` (${wt.uncommittedFileCount} path(s))` : ""}`);
    log(`      looks active: ${wt.looksActive} ${wt.minutesSinceHeadChange != null ? `(HEAD changed ${wt.minutesSinceHeadChange}m ago)` : "(unknown)"}`);
    if (wt.branch) log(`      pushed to origin/${wt.branch}: ${wt.branchPushed === null ? "no matching remote branch found" : wt.branchPushed ? "yes, fully" : `NO — ${wt.branchAheadOfOrigin} unpushed commit(s)`}`);
    log(`      → ${wt.recommendation}`);
  }
  log("");
  log(`Reclaimable if every fully-merged worktree were retired: ${fmtGb(reclaimableIfAllMergedRetiredKb)} across ${retirable.length} worktree(s).`);
  log(`Reclaimable THIS RUN (excluding ones that look active, unless --force-active): ${fmtGb(eligibleNowKb)} across ${eligibleNow.length} worktree(s).`);
  log("");
  log(`npm cache: ${npmCachePath || "unknown"} — ${fmtGb(npmCacheKb)}.`);
  log("  Finding: the cache is a single shared path (confirmed via `npm config get cache`, which");
  log("  resolves the same way from every worktree) — downloaded package tarballs ARE reused");
  log("  across worktree installs. That does NOT reduce the disk this tool is trying to reclaim:");
  log("  every worktree still gets its own full, fully-extracted `node_modules` copy regardless");
  log("  (measured here: multiple worktrees each independently carrying ~1.2–2.5GB of extracted");
  log("  node_modules while sharing one ~1.5-1.7GB cache). The cache saves download bandwidth/time,");
  log("  not disk — disk is only actually saved by retiring the worktree or moving to a linker");
  log("  with a shared content-addressed store (e.g. pnpm's hardlinked store), which is a real");
  log("  architectural change correctly out of scope for this round.");
  log("  `npm ci --prefer-offline`: tested for real in a throwaway worktree against this sandbox's");
  log("  own warm cache (708 packages, matching the main checkout's 530 top-level packages exactly,");
  log("  no fallback-to-network warnings, ~26s) — safe under a warm, complete cache. This did NOT");
  log("  reproduce a cold/degraded-cache failure: deliberately corrupting or clearing the shared");
  log("  ~/.npm cache to test that would risk breaking other agents' concurrent installs in this");
  log("  same sandbox, so it was not attempted. Treat --prefer-offline as safe only when the cache");
  log("  is already known-complete for the exact lockfile (e.g. right after another worktree just");
  log("  installed the same deps) — never as a blind default for a cold/first install — and note");
  log("  it addresses network time, not the disk problem this tool exists for.");
  log("");
  log("Backup verification: the git remote (GitHub, `origin`) is this sandbox's real backup");
  log("boundary, and it already covers everything that matters for retirement safety:");
  log("  - Any worktree classified `mergedIntoCanonical: true` is, by definition, already fully");
  log("    captured in `origin/" + CANONICAL_BRANCH + "` — retiring it discards nothing not already on GitHub.");
  log("  - For NOT-yet-merged worktrees, real backup = that branch being pushed; this report's");
  log("    'pushed to origin/<branch>' line above is the concrete check (not assumed).");
  log("  - Local Supabase/Postgres data (D33/D49) does NOT need backing up by design: it's a");
  log("    disposable Docker-volume stack rebuilt from committed migrations under");
  log("    supabase/migrations/ (D49 already verified a real teardown-and-rebuild from nothing).");
  log("    Losing it on container teardown is the intended, already-tested behavior, not a gap.");
  log("  - node_modules in every worktree is equally disposable: reproducible from package-lock.json.");
  log("  - Found incidentally, out of this tool's scope: stray Docker volumes/containers from");
  log("    unrelated projects (e.g. `supabase_db_ads-work`, `supabase_db_agent-acc...`) are also");
  log("    consuming disk on this host. Not a worktree, not this branch's territory — named here");
  log("    as a real finding for whoever owns that project/sandbox, not touched by this tool.");
  log("");
}

// --- 6. Retire (only with --retire) --------------------------------------------------------
const retiredLog = [];
if (doRetire) {
  log("--- Retiring eligible worktrees ---\n");
  for (const wt of eligibleNow) {
    const record = { path: wt.path, branch: wt.branch, stashed: false, removed: false, error: null };
    try {
      if (wt.uncommittedDiff) {
        const msg = `workspace-health-check auto-stash before retiring ${wt.path} (${wt.branch || wt.head}) on ${new Date().toISOString()}`;
        git(["stash", "push", "-u", "-m", msg], { cwd: wt.path });
        record.stashed = true;
        record.stashRef = tryGit(["stash", "list", "-1", "--format=%gd %H"], { cwd: wt.path });
        log(`  ${wt.path}: stashed uncommitted changes (${msg})`);
      }
      git(["worktree", "remove", wt.path]);
      record.removed = true;
      log(`  ${wt.path}: removed (freed ${fmtGb(wt.totalKb)}).`);
    } catch (error) {
      record.error = error instanceof Error ? error.message : String(error);
      log(`  ${wt.path}: SKIPPED, not removed — ${record.error}`);
    }
    retiredLog.push(record);
  }
  // Clear any now-dangling prunable entries left from worktrees whose directories were already
  // gone from disk before this run (safe — git's own bookkeeping only, no data involved).
  const anyPrunable = worktrees.some((w) => w.prunable);
  if (anyPrunable) {
    tryGit(["worktree", "prune"]);
    log("  Pruned dangling administrative entries for worktrees whose directories were already gone.");
  }
  log("");
  log(`Retired ${retiredLog.filter((r) => r.removed).length} worktree(s). Preserved everything else (see recommendations above) and why.`);
} else {
  log("Report-only run (default). Pass --retire to actually stash+remove eligible worktrees.");
}

if (asJson) {
  console.log(JSON.stringify({
    disk: dfReport,
    canonicalBranch: CANONICAL_BRANCH,
    canonicalReachable,
    activeWindowMinutes: ACTIVE_WINDOW_MINUTES,
    worktrees: worktrees.map(({ ...w }) => w),
    reclaimableIfAllMergedRetiredKb,
    eligibleNowKb,
    npmCachePath,
    npmCacheKb,
    retired: doRetire ? retiredLog : null,
  }, null, 2));
}
