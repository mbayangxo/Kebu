import { execFileSync } from "node:child_process";

// Read/fetch only. Recovery is the development floor, not release authority.
const canonical = "work/kebu-creative-integration-candidate";
const recovery = "work/codex-reconciliation-dec26";
const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
try {
  const branch = git("branch", "--show-current");
  if (!branch) throw Error("Detached HEAD: create an isolated working branch before editing.");
  git("fetch", "--atomic", "--no-tags", "origin", ...[canonical, recovery].map(ref => `refs/heads/${ref}:refs/remotes/origin/${ref}`));
  const sha = git("rev-parse", "HEAD");
  const checkpoints = [canonical, recovery].map(ref => {
    const remote = `refs/remotes/origin/${ref}`;
    const [ahead, behind] = git("rev-list", "--left-right", "--count", `HEAD...${remote}`).split(/\s+/).map(Number);
    let localCheckpoint = null;
    try { localCheckpoint = git("rev-parse", "--verify", `refs/heads/${ref}`); } catch { /* Fresh clone. */ }
    const localBehind = localCheckpoint ? Number(git("rev-list", "--count", `HEAD..${localCheckpoint}`)) : 0;
    return { ref, remoteCheckpoint: git("rev-parse", remote), ahead, behind, localCheckpoint, localBehind };
  });
  const dirty = Boolean(git("status", "--porcelain"));
  const missing = checkpoints.filter(c => c.behind || c.localBehind);
  const recoveryState = checkpoints[1];
  const durable = !missing.length && !dirty && recoveryState.ahead === 0;
  console.log(JSON.stringify({ branch, authoritativeBranch: canonical, developmentBranch: recovery, commit: sha, checkpoints, dirty, durable }));
  if (missing.length) throw Error("Checkout lacks canonical or recovery commits. Reconcile both histories before editing; never reset or force-push to bypass this check.");
  if (!durable) console.warn("Local work is not fully backed up on the recovery branch. Preserve a checkpoint; keep the deployment hold in force.");
} catch (error) {
  console.error(error instanceof Error && !("status" in error) ? error.message : "Could not verify both GitHub checkpoints. Check repository access; no working files were changed.");
  process.exitCode = 1;
}
