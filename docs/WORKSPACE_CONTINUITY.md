# Durable Kebu development checkpoints

## December 29 — local dev infra made reproducible; a second, different `workspace:check` branch-authority bug found and fixed

The real local Supabase/GoTrue/PostgREST/Postgres/auth/RLS/browser-testing infrastructure this
and prior sessions built by hand is now a **one-command, repository-committed** path from a
clean checkout: `npm run setup:local-dev` (`scripts/setup-local-dev.mjs`). Full narrative, every
gotcha (including a live, reproduced instance of ledger D41's shell-export trap — this sandbox's
own shell has `NEXT_PUBLIC_SUPABASE_URL` exported, pointed at the hosted Kebu-qa project — the
`localhost`-vs-`127.0.0.1` Next.js HMR trap, the CSP block on browser calls to local Supabase,
`testIgnore` blocking any CLI run of a `*.local.spec.ts` file even with an exact path, and a
stray-Supabase-stack port conflict from an unrelated sandbox project), and how it was verified by
actually tearing the stack down and rebuilding it: `docs/KEBU_LOCAL_DEV_SETUP.md`. Verified
end-to-end against a freshly rebuilt stack: all three real
`tests/platform/d33-acceptance-{explore,persistence,isolation}.local.spec.ts` suites (ledger D33)
passed, and `scripts/run-local-postgres-tests.mjs` against real disposable native PostgreSQL 16
passed (4/4).

**A second, different branch-authority bug in `scripts/check-workspace-checkpoint.mjs` was found
and fixed here — the December 26 entry below fixed the script's *constant* (which branch name is
authoritative); this one fixes a bug in the script's *logic* that survives that fix.** The
script's "the local branch can be newer than origin, not yet pushed" escape hatch trusts ANY
local branch literally named `work/kebu-creative-integration-candidate` as automatically ahead
of origin, with no check that it actually is. A stale local branch of that exact name — left over
from an earlier sandbox session, never advanced while origin kept moving, and still checked out
in another live worktree (`.claude/worktrees/agent-a037448de6d98584c`) at the time this was
found, so it was correctly left untouched rather than force-moved — produced a false "missing
1140 commits" failure for a checkout that was, in fact, fully reconciled with the real GitHub
tip. The fix: the local ref is only trusted when it itself still contains the fetched origin tip
(`git merge-base --is-ancestor origin/<branch> <local-branch>`); otherwise the script now warns
and continues instead of blocking. This resolves the "workspace verification script's
branch-authority inconsistency" named in the resumption directive below without changing which
branch the script treats as authoritative, and specifically **without** promoting
`work/codex-reconciliation-dec26` (confirmed ~1478 commits ahead of
`work/kebu-creative-integration-candidate`, still under separate independent verification — not
read as authoritative by this change or by this session).

This session branched from `origin/work/kebu-creative-integration-candidate`, verified cleanly
rooted via `git merge-base` before any edit, per the resumption directive's own instruction.

## December 26 — authoritative branch moved; `workspace:check` was silently stale

**Supersedes every earlier mention of `work/kebu-completion-audit-oct13` below as the authoritative branch.** A fresh agent, correctly following `workspace:check`, was handed that stale branch — genuinely disjoint git history from the real current integration line (`git merge-base` between them returns no common ancestor at all). `scripts/check-workspace-checkpoint.mjs` hardcoded `expected = "work/kebu-completion-audit-oct13"` and reported it as authoritative unconditionally; this doc's own October/November entries independently repeated the same stale name. The check wasn't broken or bypassed — it was correctly answering against a reference point nobody had updated once the real integration work moved to `work/kebu-creative-integration-candidate`.

**The authoritative development branch is now `origin/work/kebu-creative-integration-candidate` in `mbayangxo/Kebu`.** The script's constant is fixed in this same commit. Every entry below that names `work/kebu-completion-audit-oct13` is historical record of what was true at that date, not a standing instruction — do not fork from it. If this pointer ever needs to move again, update it here AND in `scripts/check-workspace-checkpoint.mjs` in the same commit, so this doesn't repeat.

## November 17 — hosted QA foundation repair applied

Supersedes the earlier expired-confirmation blocker: Supabase successfully applied `qa_company_foundations` to **Kebu-qa only** (`skqnxyaeimvbyrmdfzvk`), ledger version `20261117183845`. All 47 manifest tables exist with RLS enabled; anonymous SELECT and authenticated TRUNCATE are denied. Three Cloud integrity constraints are validated, the active-call uniqueness index and four realtime policies exist, and baseline data digests plus the shared timestamp helper are unchanged. Anonymous execution is denied on the checked company/invite RPCs; employer review remains unavailable to ordinary authenticated users.

Evidence: [application receipt](audits/KEBU_QA_APPLIED_2026-11-17.md), [machine-readable checks](audits/evidence/qa-company-applied-2026-11-17.json). Real authenticated/browser/provider acceptance remains open. Production hosting, live money, and May content/animation acceptance are unchanged. Do not resubmit this batch or manufacture individual legacy ledger entries. Follow-up migration-history reconciliation is separate from this successful repair.

The authoritative development branch is `origin/work/kebu-completion-audit-oct13` in `mbayangxo/Kebu`. A temporary workspace, a chat summary or an unpushed local commit is not a durable checkpoint. Deployment serves the application; it does not repair an old source checkout.

## November 16 — QA repair authorization and provider gate

The user approved proceeding with the reviewed release-closure plan, including the targeted Kebu-qa foundation repair. This supersedes the earlier hosted-write hold for that QA repair only, after local rehearsal and review. Production/DNS/deployment, new spending and real-money transfers remain held. The exact batch and evidence are in `audits/KEBU_QA_FOUNDATIONS_2026-11-16.md`. Two Supabase apply_migration confirmations expired before execution; no hosted success is claimed. Reissue only when the provider confirmation can be acknowledged; do not bypass it through execute_sql or an alternate channel. Preserve the reviewed digest and recheck schema/ledger before any retry.

## Current authorization — October 28

The local `work/kebu-completion-audit-oct13` branch is the single development integration line. When it exists and contains newer commits than GitHub, every feature checkout must contain it before further edits. `workspace:check` now enforces this local ancestry as well as the fetched remote checkpoint. Do not resume an older worktree just because it matches GitHub. Preserve local changes, reconcile the consolidated branch, then rerun the check. The check does not write files or push. The user now explicitly authorizes updating all reviewed source on GitHub so Claude can see it. The deployment and hosted-write hold remains: do not deploy, activate workers or apply hosted migrations. The shared branch is disabled in vercel.json git.deploymentEnabled. Preserve original local commit authors in the recovery bundle when connector-only source sharing is necessary.

## Start each fresh session

Run `npm run workspace:check` before editing. It fetches the named authoritative branch and reports the current SHA, ahead/behind counts, dirty state and whether all work is durable on that branch. Isolated feature branches are allowed only when they contain the latest authoritative checkpoint. Detached HEAD, failed fetch, missing remote checkpoint, behind or diverged history stop the check. The script never changes working files or rewrites history. A feature-branch push alone does not make its changes durable on the authoritative branch; integrate and verify the authoritative remote SHA before reporting that checkpoint.

If behind with a clean tree and no local commits, fast-forward to the fetched branch. If dirty or diverged, preserve a patch/untracked files and reconcile deliberately. Never reset/clean/force-push someone else's work. Claude and Codex should use separate feature branches/worktrees and exchange exact pushed commits; do not share an unstaged checkout.

## Before pausing or reporting a checkpoint

1. Review and commit development changes with accurate provenance and test status. Exclude secrets, authentication state and unrelated personal files.
2. Push without force; if rejected, fetch and reconcile. Never overwrite newer remote work.
3. Verify `git ls-remote origin refs/heads/work/kebu-completion-audit-oct13` matches local HEAD. Include the full SHA in the handoff.
4. Record tests that actually ran, local versus hosted evidence, failed checks and release blockers. A recovery/WIP push is not release certification.

The check detects stale workspaces; it cannot force ChatGPT's environment to restore a particular filesystem. GitHub supplies the recoverable source of truth. Uncommitted changes after the last verified push can still be lost.

## October 20 recovery

This session reopened at `96e24b7`, with existing uncommitted contact/video work. The previously reported local checkpoint `87fcd45f39f69e750cbad70cf2675c3aa344bb2d` is absent from this Git object database; GitHub returned “No commit found” for it. The named handoff zip was not recovered in the performed file searches. Do not claim that checkpoint, its later masks/headline work or its test records survived.

The recovery checkpoint preserves the available source, including inherited partial contact/video changes and unverified Network QA drafts. The pre-existing Mail change is a Contact-to-compose bridge; no new Mail implementation was added in this recovery. Coordinate that file with Claude. Original commit authors are preserved; no history was re-authored. Unrelated reference-photo edits/temp files stay outside the checkpoint.

Current source includes an independent repair preventing template reseeding during GET/publish and deriving chrome without updating saved drafts. The Studio creative-OS acceptance contract captures the user's 25 groups; it is a requirement, not a completion claim.

Production deployment remains gated on real CI, hosted QA and required database migrations. The user's deployment/push authorization does not imply approval to apply production migrations or change DNS.

## October 22 — live May data and old-editor preservation

The published maylecor project is c11f9749-2d33-46d1-9649-8d762db4ce25 and contains13 saved pages, last observed updated2026-10-17T04:15:23Z. The ordinary authenticated browser's generic May draft is a different project and owner; do not treat it, or a five-page test fixture, as the actual portfolio. Preserve all existing page/section identifiers, order values, authored text and media before any changes.

Production still runs71815f99. Its GET app/api/projects/[id]/route.ts invokes ensureProjectPagesBeforePublish and may reseed saved portfolio drafts on editor load. Do not open the actual May editor on that old deployment to perform a supposedly read-only inspection. Current recovery removes reseeding, but production schema/hosted rollout remain gated. Use read-only database/visitor inspection and capture a private recovery snapshot before further owner-data work. Different ownership is established; effective team/support authorization still needs verification, not a transfer or new access grant. No production project data, ownership, migration, DNS or promotion changed during this readback. See audits/KEBU_HOSTED_READBACK_2026-10-22.md.
