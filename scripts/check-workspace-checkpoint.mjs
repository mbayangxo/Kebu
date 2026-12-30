import { execFileSync } from "node:child_process";

const canonical = "work/kebu-creative-integration-candidate";
const recovery = "work/codex-reconciliation-dec26";
const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

function checkpoint(ref) {
  const remote = `refs/remotes/origin/${ref}`;
  const local = `refs/heads/${ref}`;
  const [ahead, behind] = git("rev-list", "--left-right", "--count", `HEAD...${remote}`).split(/\s+/).map(Number);
  const localCheckpoint = git("for-each-ref", "--format=%(refname) %(objectname)", local)
    .split("\n").find(line => line.startsWith(local + " "))?.split(" ")[1] ?? null;
  const localOnly = localCheckpoint ? Number(git("rev-list", "--count", `${remote}..${localCheckpoint}`)) : 0;
  const localBehind = localOnly > 0 ? Number(git("rev-list", "--count", `HEAD..${localCheckpoint}`)) : 0;
  return { ref, remoteCheckpoint: git("rev-parse", remote), localCheckpoint, ahead, behind, localBehind };
}

try {
  const branch = git("branch", "--show-current");
  if (!branch) throw Error("Detached HEAD: create an isolated working branch before editing.");
  const requested = [...new Set([canonical, recovery, branch])];
  const advertised = new Set(git("ls-remote", "--refs", "origin", ...requested.map(ref => `refs/heads/${ref}`))
    .split("\n").filter(Boolean).map(line => line.split(/\s+/)[1]));
  const activeRecovery = advertised.has(`refs/heads/${recovery}`);
  const refs = [canonical];
  if (activeRecovery) refs.push(recovery);
  if (!refs.includes(branch) && advertised.has(`refs/heads/${branch}`)) refs.push(branch);
  // A successful advertisement allows a retired recovery branch to disappear.
  // Transport errors and failure to fetch a required ref still block the check.
  git("fetch", "--atomic", "--no-tags", "origin", ...refs.map(ref => `refs/heads/${ref}:refs/remotes/origin/${ref}`));
  const checkpoints = refs.map(checkpoint);
  const authority = checkpoints[0];
  const development = checkpoints.find(item => item.ref === recovery);
  for (const item of checkpoints) {
    if (item.behind) throw Error(`Checkout is ${item.behind} commit(s) behind GitHub on ${item.ref} and ${item.ahead} ahead. Reconcile without discarding local work.`);
    if (item.localBehind) throw Error(`Checkout is missing ${item.localBehind} commit(s) from the consolidated local ${item.ref} branch. Preserve and reconcile that work before editing.`);
  }
  const dirty = Boolean(git("status", "--porcelain"));
  const durable = !dirty && checkpoints.some(item => item.ahead === 0);
  const { ahead, behind, localCheckpoint } = authority;
  console.log(JSON.stringify({
    branch, authoritativeBranch: canonical, developmentBranch: development?.ref ?? null,
    commit: git("rev-parse", "HEAD"), localCheckpoint, ahead, behind, checkpoints, dirty, durable,
  }));
  if (!durable) console.warn("Local work is not fully backed up. Preserve a checkpoint, push only when authorized, and keep the deployment hold in force.");
} catch (error) {
  console.error(error instanceof Error && !("status" in error) ? error.message : "Could not verify the GitHub checkpoints. Check repository access before continuing.");
  process.exitCode = 1;
}
