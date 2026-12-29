import { execFileSync } from "node:child_process";

// Read/fetch only: never reset, clean, stash, checkout, rebase or overwrite a user's work.
//
// `canonical` is release authority and stays load-bearing exactly as it always was: missing
// canonical commits (local or remote) is fatal, same messages and same flat JSON shape as
// before the recovery branch existed, so nothing that already depends on this script's output
// (docs, other tooling, these very tests) breaks.
//
// `recovery` is a temporary development-floor branch, never release authority, and its check is
// genuinely best-effort: unreachable (not fetchable, not pushed yet, or — the case this is
// specifically guarding against — already merged and deleted) only ever produces a warning,
// never a thrown error and never a changed exit code. A hardcoded second branch name is exactly
// the kind of thing that caused the Dec 26 stale-branch-pointer bug this script exists to catch;
// this file must not become the next one once `recovery` is gone.
const canonical = "work/kebu-creative-integration-candidate";
const recovery = "work/codex-reconciliation-dec26";
const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
try {
  const branch = git("branch", "--show-current");
  if (!branch) throw Error("Detached HEAD: create an isolated working branch before editing. No files were changed.");
  git("fetch", "--no-tags", "origin", `refs/heads/${canonical}:refs/remotes/origin/${canonical}`);
  const [ahead, behind] = git("rev-list", "--left-right", "--count", `HEAD...origin/${canonical}`).split(/\s+/).map(Number);
  const sha = git("rev-parse", "HEAD");
  if (behind) throw Error(`Checkout is ${behind} commit(s) behind GitHub and ${ahead} ahead. Stop: reconcile without discarding local work. Never reset or force-push to bypass this check.`);
  let localCheckpoint = null;
  try { localCheckpoint = git("rev-parse", "--verify", `refs/heads/${canonical}`); } catch { /* Fresh clones may only have the remote ref. */ }
  if (localCheckpoint && localCheckpoint !== sha) {
    const localBehind = Number(git("rev-list", "--count", `HEAD..refs/heads/${canonical}`));
    if (localBehind) throw Error(`Checkout is missing ${localBehind} commit(s) from the consolidated local ${canonical} branch. Stop: reconcile that branch before editing; preserve existing work. No files were changed.`);
  }

  // Best-effort only, from here down: any failure (missing ref, unreachable remote, deleted
  // branch) is caught locally and reported as a warning, never escalated into the outer catch.
  let recoveryBranch = { ref: recovery, reachable: false };
  try {
    git("fetch", "--no-tags", "origin", `refs/heads/${recovery}:refs/remotes/origin/${recovery}`);
    const [recoveryAhead, recoveryBehind] = git("rev-list", "--left-right", "--count", `HEAD...origin/${recovery}`).split(/\s+/).map(Number);
    let recoveryLocal = null;
    try { recoveryLocal = git("rev-parse", "--verify", `refs/heads/${recovery}`); } catch { /* No local copy of the recovery branch. */ }
    const recoveryLocalBehind = recoveryLocal ? Number(git("rev-list", "--count", `HEAD..${recoveryLocal}`)) : 0;
    recoveryBranch = { ref: recovery, reachable: true, ahead: recoveryAhead, behind: recoveryBehind, localCheckpoint: recoveryLocal, localBehind: recoveryLocalBehind };
  } catch { /* Recovery branch gone or unreachable — expected once it is merged and deleted. */ }

  const dirty = Boolean(git("status", "--porcelain"));
  const durable = ahead === 0 && !dirty;
  console.log(JSON.stringify({ branch, authoritativeBranch: canonical, developmentBranch: recovery, localCheckpoint, commit: sha, ahead, behind, dirty, durable, recoveryBranch }));
  if (ahead || dirty) console.warn("Local work is not fully backed up. Preserve a recovery checkpoint; push only when authorized and keep any deployment hold in force.");
  if (!recoveryBranch.reachable) console.warn(`Could not reach the recovery branch ${recovery} on origin — verified the canonical branch only. Expected once the recovery branch has been merged into ${canonical} and deleted.`);
  else if (recoveryBranch.behind || recoveryBranch.localBehind) console.warn(`Checkout is missing commit(s) from the recovery branch ${recovery}. Reconcile when convenient; this is advisory only and never blocks on its own.`);
} catch (error) {
  console.error(error instanceof Error && !('status' in error) ? error.message : "Could not verify the GitHub checkpoint. Check repository access before continuing; no local files were changed.");
  process.exitCode = 1;
}
