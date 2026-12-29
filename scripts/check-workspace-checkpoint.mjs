import { execFileSync } from "node:child_process";

// Read/fetch only: never reset, clean, stash, checkout, rebase or overwrite a user's work.
const expected = "work/kebu-creative-integration-candidate";
const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
try {
  const branch = git("branch", "--show-current");
  if (!branch) throw Error("Detached HEAD: create an isolated working branch before editing. No files were changed.");
  git("fetch", "--no-tags", "origin", `refs/heads/${expected}:refs/remotes/origin/${expected}`);
  const [ahead, behind] = git("rev-list", "--left-right", "--count", `HEAD...origin/${expected}`).split(/\s+/).map(Number);
  const sha = git("rev-parse", "HEAD");
  if (behind) throw Error(`Checkout is ${behind} commit(s) behind GitHub and ${ahead} ahead. Stop: reconcile without discarding local work. Never reset or force-push to bypass this check.`);
  // During a no-push hold, the consolidated local branch can be newer than
  // origin. A feature checkout must contain it too, or it can silently lose
  // fixes while still passing the GitHub-only continuity check above.
  //
  // Real bug found and fixed here (branch-authority inconsistency, Dec 2026):
  // a local branch named `${expected}` left over from an earlier sandbox
  // session can go stale — never advanced while origin kept moving — and this
  // check used to treat ANY local ref of that name as automatically newer
  // than origin, with no verification. A stale local ref then produced a
  // false "missing N commits" failure (N = its own old, already-superseded
  // history), blocking a checkout that was actually fully reconciled with
  // origin. A local ref only counts as a real unpushed checkpoint when it
  // itself still contains the fetched origin tip; otherwise it is stale and
  // must not block this checkout. This never promotes a different branch to
  // authoritative and never rewrites or deletes the stale ref itself — it
  // only stops trusting it until a human/agent updates or removes it.
  let localCheckpoint = null;
  try { localCheckpoint = git("rev-parse", "--verify", `refs/heads/${expected}`); } catch { /* Fresh clones may only have the remote ref. */ }
  let staleLocalCheckpoint = false;
  if (localCheckpoint && localCheckpoint !== sha) {
    let localContainsOrigin = true;
    try { git("merge-base", "--is-ancestor", `origin/${expected}`, `refs/heads/${expected}`); }
    catch { localContainsOrigin = false; }
    if (localContainsOrigin) {
      const localBehind = Number(git("rev-list", "--count", `HEAD..refs/heads/${expected}`));
      if (localBehind) throw Error(`Checkout is missing ${localBehind} commit(s) from the consolidated local ${expected} branch. Stop: reconcile that branch before editing; preserve existing work. No files were changed.`);
    } else {
      staleLocalCheckpoint = true;
    }
  }
  const dirty = Boolean(git("status", "--porcelain"));
  console.log(JSON.stringify({ branch, authoritativeBranch: expected, localCheckpoint, staleLocalCheckpoint, commit: sha, ahead, behind, dirty, durable: ahead === 0 && !dirty }));
  if (ahead || dirty) console.warn("Local work is not fully backed up. Preserve a recovery checkpoint; push only when authorized and keep any deployment hold in force.");
  if (staleLocalCheckpoint) console.warn(`The local branch '${expected}' (${localCheckpoint}) is behind the fetched origin tip and was ignored rather than treated as an authoritative unpushed checkpoint. It is stale, not missing work: update it (e.g. "git branch -f ${expected} origin/${expected}") or delete it so it cannot cause a false failure in a later session. Do not treat a large unverified recovery branch as a replacement for this check's own authoritative target.`);
} catch (error) {
  // Do not print raw Git transport errors: remote URLs may contain credentials.
  console.error(error instanceof Error && !('status' in error) ? error.message : "Could not verify the GitHub checkpoint. Check repository access before continuing; no local files were changed.");
  process.exitCode = 1;
}
