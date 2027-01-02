# Durable Kebu development checkpoints

## January 2 — disposable runtime restart

A Cloud VM is ephemeral. Do not depend on one machine's runtime directory, process ids, or previously minted JWT files. On a new Linux x86-64 machine, install the pinned runtime with `npm run local:setup` and a fresh writable `KEBU_LOCAL_RUNTIME_DIR`. Bubblewrap and `/nix` must be available. Create a new private workdir, generate a new database password and JWT secret, and start Postgres, GoTrue, Storage, and PostgREST from that runtime. Apply `supabase/migrations`. Mint anon and service tokens locally and keep them out of git. Start Next and `localSupabaseGateway(true, true)`. Storage must keep a live parent process. Loopback ports: Postgres 55492, Auth 39001, REST 39002, Storage 39005, gateway 39003, Next 39004. Production Supabase `tnygqgcqlnlsmjpygrca` must not be used. The full restart sequence is in `docs/KEBU_LOCAL_DEV_SETUP.md`.

If the same VM is still running, the existing runtime directory and disposable workdir can be reused, but that is a convenience, not the recovery path.

Model collision, multi-obstacle walk, outdoor and building shells, authenticated persistence, annex physics, and flagship Walk/Fly/Orbit integration are recorded in `docs/IMPLEMENTATION_STATUS.md`. January 2 reconciliation re-verified those shells at `8fef0383`, re-ran persistence, and repaired a restaurant-table contact walk freeze. PR 35 merged that unpaid D34 work into `work/kebu-final-cursor-jan1` as `fe00f3ac`. Queue #20 then started with production Builder page transitions. Queue #21 then closed desktop collage photo placement persistence on a scrolled canvas. Phone and tablet placement stay on queue #22. Remotion live render stays deferred until a paid license is authorized. Paid JOKO stays deferred. Production deployment stays frozen.

## January 1 — workspace health

Run `npm run workspace:health` before large installs, builds, or full suites. Use `npm run workspace:health:clean-caches` only for reproducible `.next` and leftover test temps. Do not retire a worktree that has unique commits, uncommitted source, or no matching pushed branch. `npm run workspace:deps` reuses an existing `node_modules` instead of duplicating `npm ci`. Disk at the January 1 checkpoint: 34.07GB available, 93% used; seven worktrees preserved. Disk exhaustion is not permanently resolved. January 2: D34 characters/dialogue, adjoining rooms, published visitor walk/fly/orbit, and connected saved worlds are on the shared immersive-space engine. That work is checkpointed locally as `997a0005` and has not been pushed. January 2 permanent product requirements are recorded in the existing registers. Local Supabase remains blocked because Docker is not installed on this Mac. The owner then directed engineering onto remote Linux infrastructure and forbade installing Docker Desktop on this Mac. Checkpoint `997a0005` and uncommitted docs are preserved in `~/.kebu-preserve/997a0005/`. No persistent remote development host is currently reachable. Production deployment remains frozen.

## Reproduce the disposable development gates

Start integration work on `work/studio-integration-dec29` in `mbayangxo/Kebu` and run `npm run workspace:check` before editing. Codex owns this shared integration branch. If standard Git HTTPS works, use a regular clone. If the executor uses a trusted proxy CA, set `KEBU_GIT_CA_FILE` to its readable certificate bundle. In Codex that bundle may be exported as `CODEX_PROXY_CERT`.

```sh
git -c "http.sslCAInfo=$KEBU_GIT_CA_FILE" clone --no-tags \
  --branch work/studio-integration-dec29 https://github.com/mbayangxo/Kebu.git Kebu
cd Kebu
git config --local http.sslCAInfo "$KEBU_GIT_CA_FILE"
npm run workspace:check
```

The certificate setting keeps TLS verification enabled. Release authority stays with the canonical integration candidate. Recovery is required while GitHub advertises it. A failed fetch blocks verification.

Run `npm run local:setup` on non-root Linux x86-64 with Node 24, Python 3.11+, Bubblewrap user namespaces, GNU tar, unzip, curl, OpenSSL, and Chromium system libraries. The command installs lockfile dependencies and the pinned PostgreSQL, GoTrue, Storage, PostgREST, Realtime schema, Chromium, and ONNX models. It caches the runtime outside the checkout. Export `KEBU_LOCAL_RUNTIME_DIR` to use another writable cache with several GiB available. Use the same setting for setup and verification.

Run `npm run local:verify` for the full sequence or pass `-- foundation`, `-- segmentation`, or `-- studio` for a focused rerun. Foundation uses a fresh loopback-only database, real signing and RLS, real file-backed Storage, and the authenticated Studio-to-Builder journey in Chromium. Run it serially in a checkout without application dotenv files. Segmentation loads the pinned weights from the local cache and uses the installed system jemalloc when available. Set `KEBU_JEMALLOC_PATH` if the allocator is outside the dynamic linker cache. Run BiRefNet separately from compiler and test workers to leave memory for the original model and quality thresholds. Studio runs the native PostgreSQL and PGlite regression suite. Canonical promotion requires the outstanding integration gates to pass.

## December 30 — Reconciled local verification

`work/studio-local-verification-dec30` carries the latest Studio follow-on from `work/studio-integration-dec29`. It incorporates the canonical account and project AI settings and the newer workspace-gate revision. It requires the active recovery history while GitHub still advertises it and recognizes a clean checkout backed up on its own remote branch.

Fresh local setup and verified Git HTTPS succeeded. Application checkpoint `857fded9` replayed 287 migrations and passed 129 focused security, workspace, and AI-control assertions. The local GoTrue/PostgREST suite passed 32 Builder authorization assertions after the fixture adopted native connection draining. The separate Marketplace REST fixture passed 10 assertions. Chromium reopened and restored cutouts at widths of 390, 820, and 1440 pixels.

The six offline segmentation checks passed on the pinned models with the installed Linux allocator selected automatically. The two direct BiRefNet fixture tests completed in 54.6 and 49.8 seconds under their existing 60-second fixture budgets. The 45-second production worker acceptance is a separate timing gate.

Studio Campaign concepts use native creation by default. Assisted copy requires an explicit customer choice and a confirmed enabled account setting. The focused regression covered both editable creation modes and the fallback when the provider is unavailable. This slice leaves the broader workspace-policy and universal tool-access work open.

The serialized Chromium run passed Studio-to-Builder editing and version restore, Creative Director handoff, private original and frame storage, Campaign review, and scoped UGC submission, private readback, approval and reuse. The browser submitted the native Campaign creation option with Yandé off. All nine registration tests ran against the same disposable HTTP application. This run used no AI credentials and recorded zero denied outbound app connections.

The native regression on `857fded9` reported 10,263 passed, two failed, 32 locally gated skips and 26 external prerequisites. The two failures were the 8 ms serialization assertion at 9.60 ms and the 60-second video render fixture timing out. Both passed in a serial rerun that passed all 39 assertions across the same two files without changing their budgets. A clean consolidated rerun remains required. Separate local runs covered 25 of the 32 local skips. Only the seven generation browser checks still need a fresh run on this integration.

The subsequent merge at `3f454b7b` preserves the latest canonical Builder collision changes. Full TypeScript verification passed on that source, and all 29 focused collision checks passed. The initial direct production BiRefNet recheck returned a timeout at 45.27 seconds with 8.03 GiB available after exit. The production deadline remains unchanged. Canonical promotion remains gated on current-source verification and the existing 24 designated hosted QA checks and two approved live provider checks.

## December 28 — recovery execution and permanent collaboration protocol

The canonical integration candidate remains `work/kebu-creative-integration-candidate`; the active recovery execution line is `work/codex-reconciliation-dec26`. Verified remote implementation checkpoint before this continuity amendment: `5f4c419c9549369610351b51f22e32fffec23281`, superseding `613db69`. Fetch both refs and verify ancestry before editing; preserve newer work. Do not promote recovery until acceptance gates pass. The workspace check now fetches and requires ancestry from both the canonical candidate and active recovery branch, including newer local checkpoints. Canonical authority is unchanged. Recovery is the development floor until verified consolidation. GitHub comparison before the gate change showed recovery 105 commits ahead and zero behind canonical cc535d7. The gate change is committed as f4c8407; local execution verification remains pending.

Authoritative requirements remain in `docs/KEBU_IMPLEMENTATION_QUEUE.md`, `docs/KEBU_COMPLETION_REGISTRY.md`, `docs/KEBU_DEFERRED_ITEMS_LEDGER.md`, linked specifications and `docs/IMPLEMENTATION_STATUS.md`. No new roadmap. Owner assignment: Claude owns Builder, 3D, animation, interactive experiences, Builder mobile/tablet, Screenshot to Website, Build It For Me and flagship website acceptance. Codex owns Professional Studio in its entirety and its integrations, including permanent Creative Director storage. Coordinate shared interfaces and migrations before edits; use related worktrees/branches with common integration ancestry and no history rewrites.

Next executable task: recover the actual local checkout and dependencies; run `npm run workspace:check`, inspect the existing disposable local Supabase/PostgREST/PostgreSQL/authentication/migration and segmentation harnesses, then run `scripts/verify-studio-browser-local.mjs` using its existing local gateway, disposable environment and Chromium setup. The script exists at the verified checkpoint and checks authenticated creation, editable Studio import, reload, fresh sign-in, publish, republish and restoration. Its presence is not evidence of a successful run. Recover exact setup commands from the existing harnesses before execution; do not invent environment credentials or point local tests at hosted services.

Then verify original-file storage byte preservation, editable masks, reference persistence, tenant isolation and Creative Director cross-department integration; complete full migration replay and segmentation gates, reconcile the recovery branch into the canonical candidate after gates pass, and finish Professional Studio departments in dependency order. Preserve all prior approved requirements. Record actual command, commit, environment, pass/fail/skip counts, evidence paths, partial functionality, blockers and next executable task in the existing status/registry/ledger before every handoff. Never equate provider mocks or engine-only tests with complete customer workflows.

This connector-only session verified the remote checkpoint and inspected source, but had no local checkout and Git transport failed DNS resolution. No new application tests or implementation are certified by this amendment. Existing deployment freeze remains in force; no hosted mutations, spending, production deployment or live JOKO activation. Historical instructions below naming the October branch are not current authority.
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
