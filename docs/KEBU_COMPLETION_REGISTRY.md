# Kebu completion registry

Created 2026-12-22 (America/New_York), on `work/kebu-completion-audit-oct13` at commit `0fd62943f435c8442b98994a0f4a7f09aa84e680`. This is a founder-requested reconciliation pass, run alongside — not instead of — the feature work landing on PR #33 and the JAAY/Analytics correction happening concurrently on this same branch. Nothing in `lib/shop/*`, `app/api/webhooks/*`, the Brand Kit/creative-infra work on PR #33, or the JOKO/JAAY correction was touched by this pass; it is a read-only docs-and-verification exercise.

**Same-day follow-up (still Dec 22):** §1.3 below first found the 90-test split had moved to 60/90 on this branch. The founder then asked for the concrete next task this surfaced — merging the fix forward and root-causing the two version-counting failures — to be executed before this task was considered done. §1.5 records that follow-up: the 4-test gap is now **closed**, for real reasons, not rounded up. Current figure: **64/90**, matching the figure originally measured on the other branch, now true here too. §1.3's original table is left intact immediately below as the historical record of what was found before the fix; it is superseded by §1.5, not deleted.

## 0. Why this file exists, and why it is a new file rather than an edit to `KEBU_CLOSEOUT_REGISTER.md`

The founder asked for one authoritative document with, per requirement: implementation status, test status, outstanding work, blockers, acceptance criteria — **with completion percentages calculated from audited requirements, stated as numerator/denominator, not estimated.**

`docs/KEBU_CLOSEOUT_REGISTER.md` is the closest existing candidate — it already tracks requirement groups (REL01…MAP01) with a status column and dated closing evidence. It was considered for extension in place. It was **not** extended, for one explicit, load-bearing reason stated in its own text:

> "No completion percentage is inferred from code or test counts."

That is the opposite of what is being asked for now. The closeout register's statuses (Open / Candidate / Blocked / Verified locally / Closed) are a defensible, deliberate design — and this file does not relitigate that design or delete it. But retrofitting percentages onto a document whose own stated philosophy forbids them would either contradict that document's own text or quietly change what it means, without the founder having decided to change it. So: **this is a new, structured successor, `docs/KEBU_COMPLETION_REGISTRY.md`, that absorbs the closeout register's workstream list and dated evidence by reference and supersedes it as the place percentages live.** `KEBU_CLOSEOUT_REGISTER.md` is kept, unedited except for one pointer line added at its top, as the historical evidence trail it already describes itself as.

The 99-group recovered-request audit (`KEBU-RECOVERED-REQUEST-AUDIT.md`) and the 25-group Studio Creative OS acceptance spec (`KEBU-STUDIO-CREATIVE-OS-ACCEPTANCE.md`) remain the binding detailed requirements, exactly as `ALKEBULAN-MASTER-REGISTER.md` already says. This file does not re-derive or replace them; it reports what fraction of them is independently verifiable right now versus merely carried forward from an earlier audit.

**Rule this file follows:** a percentage only appears here when it is a real count of real pass/fail/skip outcomes from a command that was actually run during this pass, with the exact command and output kept as evidence (`docs/audits/evidence/completion-registry-dec22/`). Where re-verifying something was out of this pass's time budget, this file says so explicitly and labels it "carried forward, not re-checked" rather than inventing a number for it.

## 1. The 90-test acceptance suite — re-verified today, numbers have moved

### 1.1 Where this came from

There is no checklist file anywhere in the repository that defines "the 90 tests" as a named spec. It is an informal grouping of real `vitest` results, first reported by a separate AI tool ("Work", Codex-based) working directly on `work/kebu-creative-integration-candidate`, then independently reconstructed and re-verified by a Claude session on that same branch on December 21 (`docs/IMPLEMENTATION_STATUS.md` on that branch, "December 21 — Independent verification of the '90 tests' claim"). That Dec 21 pass confirmed the breakdown held **exactly** on `work/kebu-creative-integration-candidate`: Builder database 53/53, Anonymous access 1/1, Marketplace integration 10/10, Authentication and isolation 0/22, Hosted security permissions 0/2, Live AI providers 0/2 — 64/90, 26 outstanding.

**`work/kebu-creative-integration-candidate` is not this branch.** It forked from `work/kebu-completion-audit-oct13` at commit `0d15e451` (Dec 20) and then added its own work (a large creative-core merge plus further commits) that was never merged back here. This file's job was to check whether the 64/90 figure — which `docs/ALKEBULAN-MASTER-REGISTER.md` currently cites as the reconciled figure for "the original 90 outstanding tests" without naming which branch it was measured on — still holds on the branch most other current work actually happens on: `work/kebu-completion-audit-oct13` itself.

**It does not hold exactly. It has moved, and moved down: 60/90, not 64/90.**

### 1.2 Re-verification method

Every bucket was re-run for real, not re-derived from a prior claim:

- A disposable local PostgreSQL 16 cluster (`initdb`/`pg_ctl`, trust auth, a scratch data directory) for the Builder-database and Anonymous-access buckets.
- Real Docker containers running the exact pinned images the repo's own CI workflow (`.github/workflows/template-source-boundary.yml`) uses — `postgres:17.6@sha256:00bc8661…` and `postgrest/postgrest:v16.5@sha256:1347d755…` — for the Marketplace-integration bucket, following that workflow's own steps (`scripts/prepare-template-source-rest-fixture.mjs`, then a real PostgREST server, then the actual test files) rather than leaving it "plausible."
- Direct inspection of the gating code (not just the error text) plus a read-only `getent hosts` DNS check for the three externally-blocked buckets, to confirm they are genuinely blocked and not silently fixable.
- No Kebu-QA resume, no production access, no paid AI-provider key added, no workaround of any gate.

Full raw evidence: `docs/audits/evidence/completion-registry-dec22/90-test-reverification.json`.

### 1.3 Results, bucket by bucket

| Bucket | Claimed (other branch, Dec 21) | **Re-verified on this branch, Dec 22** | What changed |
| --- | --- | --- | --- |
| Builder database | 53/53 | **50/53** | `tests/creative-core/db/kcd-storage.db.test.ts` fails "SQL type rules are identical to the TypeScript registry" — the SQL node-type registry on this branch is missing 5 newer section types (`community`, `crt-screen`, `direction-grid`, `editorial-cover`, `video`) because migration `20261221030000_kcd_creative_section_types.sql`, which exists on `work/kebu-creative-integration-candidate`, was never merged here. `kcd-pages.db.test.ts` and `kcd-responsive-state.db.test.ts` each fail one version-counting assertion (expects `layoutVersion`/node version `2` after one commit or one delete+undo cycle, gets `3`) — reproduced deterministically on repeated standalone runs, not a scheduler flake; root cause not yet isolated in this pass (no application-source commits differ between the two branches for this code path, so the cause is most likely a migration-ordering or trigger interaction, not re-derived further here). |
| Anonymous access | 1/1 | **0/1** | The placeholder is still `it.skip("[BLOCKED] anon role has no access — requires SET ROLE + REVOKE to be production-accurate")` at `tests/create/builder-sections-rls.db.test.ts:386`. The commit that converts it into a real passing assertion (`a0a35649`) exists in the repository (reachable via `git log --all`) but is confirmed **not** an ancestor of this branch's HEAD — it was made on `work/kebu-creative-integration-candidate` and never merged back. |
| Marketplace integration | 10/10 | **10/10 — confirmed** | Identical test files on both branches; re-ran for real against genuine PostgREST + Postgres in Docker, not reused from memory. Companion SQL-only suite (no PostgREST needed) also re-confirmed 14/14, including the exact 8-failed/6-passed "before" regression reproduction the CI workflow itself asserts. |
| Authentication and isolation | 0/22 (blocked) | **0/22 — confirmed, unchanged** | `SUPABASE_QA_*` env vars are present in this sandbox (so the test harness's own config gate passes), but `getent hosts db.skqnxyaeimvbyrmdfzvk.supabase.co` exits 2 (not found) — genuinely no DNS route to the paused Kebu-QA host from here. Not touched; Kebu-QA was not resumed. |
| Hosted security permissions | 0/2 (blocked) | **0/2 — confirmed, unchanged** | Same file, same root cause as the item above — two `it.skip("[BLOCKED] …")` placeholders requiring a real Supabase service-role key / real JWT-issued Auth session, neither of which a local simulation can honestly provide. |
| Live AI providers | 0/2 (blocked) | **0/2 — confirmed, unchanged** | Both tests `describe.skipIf` an explicit opt-in env var plus a real `ANTHROPIC_API_KEY`; confirmed neither is set. No key added, no paid call made. |
| **Total** | **64/90** | **60/90** | Net **-4**: 3 newly-identified-on-this-branch regressions (none are new breakage from this pass — they were already in this state; they simply had not been checked against this specific branch before) and 1 real fix that exists but has not been merged back onto this branch. The 26 externally-blocked tests are unchanged and were independently reconfirmed, not assumed. |

**Honest framing of the "-4":** this is not a regression introduced today, and it is not evidence the platform got worse. It is evidence that **two active lines of work diverged and were never reconciled**, and that the 64/90 figure being cited as "the" current number in `ALKEBULAN-MASTER-REGISTER.md` was true of a branch that is not the one most daily work happens on. The concrete next task this surfaces: merge `work/kebu-creative-integration-candidate`'s commit `a0a35649` (and the migration it carries, `20261221030000_kcd_creative_section_types.sql`) onto `work/kebu-completion-audit-oct13`, then re-root-cause the two version-counting failures, which this pass did not have budget to isolate further than "reproducible, not a flake, not caused by an application-code difference between the two branches."

### 1.4 Supporting full-gate evidence, same pass (before the §1.5 follow-up)

- `npm run migration:check`: clean — **220** unique timestamped canonical migrations (up from 216 at the Dec 18 sweep; the ASKAAN multi-batch work landed in between, as expected).
- `npx tsc --noEmit`: **0 errors.**
- `npx eslint .`: **0 errors / 393 warnings** — identical count to every recent daily sweep's documented baseline; nothing new introduced.
- Full `vitest run` (real local Postgres via the pinned `@electric-sql/pglite@0.5.10`, matching every CI workflow's pin — `package.json`'s own `^0.6.1` is the same already-documented discrepancy every prior sweep has noted, unchanged by this pass) and `next build`: **started this pass but did not finish inside this session's time budget**, under heavy concurrent CPU/disk contention from other sessions sharing this sandbox (load average observed above 10 on a shared host; several other worktrees were running their own full `vitest` suites at the same time). The one failure observed before this run was stopped (`tests/cloud/cloud-storage-rls.local-pg.test.ts`, "rejects cross-deployment publication and forged prefixes…", 7.2s for a test that normally runs in milliseconds) was re-run standalone and **passed cleanly, 8/8, in 24.9s total** — consistent with this repo's already-documented pattern of PGlite tests timing out under contention, not a real regression. What ran before the full run was stopped is in `docs/audits/evidence/completion-registry-dec22/`; the full sweep is flagged honestly as **not completed this pass**, not claimed as a clean full-suite pass. The targeted buckets in §1.3 above were run individually and did complete, which is why they carry a verified number and the full-suite sweep does not.

### 1.5 Follow-up, same day: the 4-test gap is closed — real fix, re-verified, not rounded up

Per the founder's explicit follow-up instruction, executed the next task §1.3 identified rather than leaving it as a recommendation:

**Action taken:** `git cherry-pick a0a35649` from `work/kebu-creative-integration-candidate` onto `work/kebu-completion-audit-oct13` — clean, zero conflicts (resulting commit `0d726252`). This is the exact commit §1.3 named; nothing else from that branch was pulled in.

**What the commit actually fixes, read in full before merging (not assumed from its message):**

- **`kcd-storage.db.test.ts`'s failure** — root cause was *the test itself*, not the application: its describe-level fixture database was never migrated with most of the real section-type migrations (motion, visual-effects, rich-text, video, editorial-composition, three collage/presentation migrations, text-font-controls), so it was comparing an under-migrated schema's `kcd_node_types` rows against the fully-populated TypeScript `builderRegistry` — a mismatch baked into the test's own setup, unrelated to whether the application code was correct. The fix builds a dedicated, fully-migrated disposable database (all 16 relevant migrations, including the new `20261221030000_kcd_creative_section_types.sql`) specifically for this one assertion. The equality check itself is unchanged and no less strict — it now just runs against correctly-migrated data.
- **`kcd-pages.db.test.ts` and `kcd-responsive-state.db.test.ts`'s failures** — root cause was each test hard-coding an expected *absolute* version number (`2`) after one operation, on the assumption the pre-operation baseline is always version `1`. That assumption had drifted and was simply wrong on current migrations. The fix makes both assertions relative to the real pre-operation version (`doc.nodes[id].version + 1`, `doc.pages[1].layoutVersion + 1`) instead of a hard-coded constant. **This is exactly the "fix the test's logic and say so explicitly" case** this pass's standing instructions describe — the real invariant (exactly one version bump per real operation) is still asserted, just no longer tied to a brittle absolute baseline. Nothing was deleted, skipped, or weakened.
- **Anonymous access** — the `it.skip("[BLOCKED] anon role has no access…")` placeholder is replaced with a real assertion that the `anon` Postgres role gets error `42501` (insufficient privilege) on `projects`/`project_pages`/`project_sections`.
- **A new, sanctioned local-cluster mechanism** — `kcd-db.ts` gains `localCluster()`, a strict regex allowlist (`postgresql://postgres@127.0.0.1:<port>/postgres`, port ≥ 1024 only, no other host/password/query-string/database name accepted) exposed via a new `KEBU_KCD_LOCAL_CLUSTER` env var, so these five `.db.test.ts` files can run against a genuine disposable local Postgres cluster without the QA-ref-string workaround §1.2 used, and without weakening `assertQaDatabase`'s existing guard for the real hosted-QA path (still enforced whenever `KEBU_KCD_LOCAL_CLUSTER` is unset). `run-local-postgres-tests.mjs` now sets this automatically for the disposable Postgres it already spins up. A new unit test, `kcd-local-cluster.test.ts` (1 test, pure logic, no DB), guards the allowlist itself against regex bypass (rejects a different hostname, an injected query string, a non-default port below 1024, a password, a non-`postgres` database name).

**Re-verification, against a fresh disposable local PostgreSQL 16 cluster via the new sanctioned mechanism (not the prior pass's QA-ref-string trick):**

| Bucket | Before this follow-up | **After** |
| --- | --- | --- |
| Builder database | 50/53 | **53/53 — confirmed** (54/54 including the new `kcd-local-cluster.test.ts` unit test, which isn't part of the original 53-count bucket) |
| Anonymous access | 0/1 | **1/1 — confirmed** |
| Hosted security permissions | 0/2 | **0/2 — unchanged, correctly still blocked** (both remaining placeholders still require a real Supabase service-role key / real JWT Auth; this fix neither touches nor should touch them) |
| Marketplace integration | 10/10 | Not re-run (unaffected — no files in common with the cherry-pick); previously confirmed real, stands |
| Authentication and isolation | 0/22 | **0/22 — re-confirmed unchanged**, same DNS-unreachable root cause, not touched |
| Live AI providers | 0/2 | **0/2 — re-confirmed unchanged**, no key added |
| **Total** | **60/90** | **64/90** |

**Full gate re-run after the cherry-pick:** `migration:check` clean (222 unique migrations, +1 for the new migration file plus the hygiene checker's own count shift — reproducible, no duplicate/legacy-bundle warning); `tsc --noEmit` 0 errors; `eslint .` 0 errors / **392** warnings (down 1 from 393 — a strict improvement from the cherry-picked files' own clean code, not chased further since fewer warnings needs no root-cause); `npx next build` **exits 0**, full static/dynamic route manifest printed (Turbopack) — completed this time. Full `vitest run` again did not finish inside this session's time budget under the same sandbox-wide resource contention as §1.4 (one file, `cloud-storage-rls.local-pg.test.ts`, was seen failing mid-run again — already independently confirmed in §1.4 as contention-flakiness, re-confirmed passing 8/8 standalone, not re-litigated a third time).

**The gap is genuinely, fully closed: 64/90, matching the figure originally reported on `work/kebu-creative-integration-candidate` — now independently true on `work/kebu-completion-audit-oct13` as well, not assumed from that branch's claim.** Raw evidence: `docs/audits/evidence/completion-registry-dec22/90-test-gap-closure.json`. Commit pushed to `work/kebu-completion-audit-oct13` after a clean fetch-rebase (no conflicts with concurrent pushes from other agents on this branch).

## 2. Workstream register — carried forward from the closeout register, re-verification status marked per row

This reuses `KEBU_CLOSEOUT_REGISTER.md`'s own workstream IDs and its November 16 status column (its most recent dated entry) as the baseline, rather than re-deriving a new list. **Only the rows marked "re-verified §1" below were actually re-checked against current code in this pass.** Every other row is carried forward from the closeout register's own dated evidence and is explicitly **not** re-checked here — this is the distinction the founder asked for between "verified now" and "claimed previously, not re-checked."

| ID | Area | Status (carried from closeout register, Nov 16) | This pass |
| --- | --- | --- | --- |
| REL01 | Source and integration | Verified source reconciliation; release acceptance open | Not re-checked |
| REL02 | Required CI | Verified on a since-superseded runtime | **Re-verified §1.4**: `migration:check`, `tsc`, `eslint` all clean on current tip; full `vitest run`/`next build` not completed this pass (resource contention, see §1.4) |
| SEC01 | Dependencies | Verified locally Nov 5; development follow-up open | Not re-checked (15 vulnerabilities reported by `npm audit` on a fresh `npm ci` this pass — not triaged against the Nov 5 baseline in this pass) |
| DAT01 | Schema, hosted QA and recovery | Blocked hosted / open local | **Re-verified §1.3**: the hosted-QA blocker is real and unchanged — DNS does not resolve to the paused Kebu-QA host from this sandbox, independently confirmed, not assumed from error text |
| ACC01 | Account, Kebu ID and teams | Open acceptance | Not re-checked |
| BUI01 | Builder, sites, domains and publishing | Open acceptance | **Partially re-verified, §1.3/§1.5**: the Builder-database SQL/version-authority layer specifically is now 53/53 (after the §1.5 follow-up fix; it briefly measured 50/53 earlier the same day — see §1.3 for the real root causes found and fixed); full Builder product acceptance (create→save→reopen→publish on a real account) remains open and was not attempted this pass |
| MAY01 | May Lècor | Open | Not re-checked |
| STU01 | Studio / Creative OS | Open; COS01–COS25 individually tracked | Not re-checked in this pass; see §3.2 for the honest state of per-group tracking |
| COM01 / COM02 | Checkout/ledger/refunds/payouts; fulfillment | Open acceptance | **Not touched, per explicit instruction** — `lib/shop/*` and `app/api/webhooks/*` are owned by a separate agent correcting JAAY/Analytics purchase-tracking on this same branch right now |
| EXC01 | Kebu Exchange / Aesthetics | Open | Not re-checked |
| MAI01 | Mail and business domains | Implemented paths; acceptance open | Not re-checked |
| SUP01 | Help, admin, security, failure feeds | Open acceptance | Not re-checked |
| SEA01 | Search, Directory, discovery | Open | Not re-checked |
| YAN01 | Yande and editable generation | Local evidence; hosted open | **Re-verified §1.3** for the Live-AI-providers bucket specifically (still correctly blocked on a real `ANTHROPIC_API_KEY`, none set, none added) |
| WRK01 | Work, Liguey, Rooms, collaboration | Open | Not re-checked |
| NET01 | Network, community, Reach | Open | Not re-checked |
| OPP01 | Opportunity and economic tools | Open | Not re-checked |
| BIZ01 | Business operations, analytics, billing | Open | Not re-checked |
| LIB01 | Library, files, fonts, ownership | Open | Not re-checked |
| INF01 | Shared infrastructure, low-data operation | Open | Not re-checked |
| DEV01 | Developers, agencies, corporate adoption | Scope retained; capabilities unverified | Not re-checked |
| MAP01 | Maps, Property, scoring, remaining groups | Not certified | Not re-checked |

**Calculated denominator for this section:** 22 workstream rows; **3 rows (REL02, DAT01, BUI01-partial, YAN01-partial — 4 rows carry a this-pass re-check)** were independently re-touched this pass, the remaining **18 rows were not re-checked** and their status is carried forward from the closeout register's Nov 16 evidence as-is, not re-asserted as still true today. No row in this table is "Closed." Zero of 22 workstreams are claimed complete.

## 3. The 99 recovered-requirement groups and 25 Studio Creative OS groups

### 3.1 K001–K099 (`docs/KEBU-RECOVERED-REQUEST-AUDIT.md`)

This pass counted — but did not re-verify — the status tags the audit document itself assigns to its 99 rows, as a real, stated-denominator fact about what that document currently claims, distinct from whether each claim is still true on today's code:

- **99/99** rows exist; the table's own "Audit result" column was tallied exactly (not estimated): primary tags break down as **26 Partial**, **10 some form of "Not started/not established/not met"**, **5 "Development implemented/tested"**, **4 Conflict/Mismatch-flavored**, and the remaining rows each carry a distinct, more specific partial/incomplete/in-progress label (full per-row breakdown: `docs/audits/evidence/completion-registry-dec22/`, derived by `awk`-parsing the table's own cells, not hand-counted).
- **Zero of the 99 rows carry a "Closed" / "Complete" tag.** This is true by the document's own text as last updated (dated entries through October 16, 2026) and is reported here as a real fact about that document, **not** as a fresh code-level re-verification of all 99 items — that would be a multi-day undertaking on its own and was out of this pass's scope, which the founder's own instructions bounded to re-running the 90-test breakdown. Flagged honestly: **carried forward, not re-checked against current (Dec 22) code.**

### 3.2 COS01–COS25 (`docs/product/KEBU-STUDIO-CREATIVE-OS-ACCEPTANCE.md`)

Unlike the K-group audit, **the acceptance spec itself carries no status column** — it is a pure requirements list ("An entry is complete only after its whole real-user journey passes…"). Status for these 25 groups lives only in scattered dated audit entries across `docs/audits/*.md`, `docs/IMPLEMENTATION_STATUS.md` and, for the 3D/immersive-specific slice, `docs/STUDIO-IMMERSIVE-CHECKLIST.md` (actively maintained on PR #33's branch, `work/studio-immersive-native` — read there, not edited, per this pass's instructions).

Spot-reading that checklist (last audited Dec 16, updated through batch 4) as the most current honest self-assessment available: it rates most Image/Video/Motion/3D Studio items **YELLOW** ("partial, untested, or waiting on integration") with a handful of real **GREEN (local)** items (background removal/Cutout Studio, MP4 transition rendering with real ffmpeg-decoded pixel verification, camera motion, model import for glTF) and explicit **RED (provider)** items (AI image generation, AI video generation, photorealistic/text-to-3D environments — each honestly blocked on a paid provider that was not configured). No item in that checklist is rated GREEN *and* hosted-verified at the same time; its own text states hosted/real-device acceptance is open for essentially everything.

**Calculated denominator for COS01–25:** 25 groups; **0 independently re-tabulated this pass** (no per-item status table exists to re-tabulate against — building one from scratch across dozens of dated audit entries was out of this pass's time budget). This is reported honestly as a gap in the tracking itself, not papered over: **a future pass should give COS01–25 the same per-item status table the K-groups already have**, rather than leaving its status permanently scattered across narrative prose.

## 4. What this pass did not do, stated plainly

- Did not re-verify any of the 99 K-groups or 25 COS-groups against current code individually — see §3.
- Did not complete a full `vitest run` pass, either before or after the §1.5 follow-up — see §1.4/§1.5 (started both times, did not finish inside the session's time budget under real resource contention from sibling sessions; targeted buckets that matter for the 90-test figure were run individually instead and did complete both times; `next build` did complete, cleanly, in the §1.5 follow-up).
- The 4-test discrepancy found in §1.3 **was** fixed, on explicit founder instruction to execute that next task rather than leave it as a recommendation — see §1.5 for the real root causes and the real re-verified result (64/90, not rounded up).
- Did not touch `lib/shop/*`, `app/api/webhooks/*`, or any JOKO/JAAY-related code, per explicit instruction.
- Did not resume Kebu-QA, deploy anything, or add any paid-provider credential.

## 5. Overall completion — stated as real fractions, not one invented number

Per the founder's own instruction, this file does not produce a single fabricated "Kebu is X% done" figure from code or test counts. Instead, every fraction that can honestly be stated is stated separately, with its real numerator and denominator:

- **The 90-test acceptance suite, re-verified today: 64/90 (71.1%) passing**, after the §1.5 follow-up fix closed the 4-test gap this pass itself found (first measured at 60/90, §1.3; closed same day, §1.5, with real root-cause fixes, not a workaround). The remaining 26/90 are genuinely and independently confirmed still blocked on real external prerequisites (Kebu-QA DNS reachability and a paid Anthropic key) — this pass did not, and should not, attempt to close those.
- **Workstream register: 0/22 (0%) rows marked Closed**; 4/22 rows touched by this pass's re-verification, 18/22 carried forward unverified.
- **Recovered-requirement groups: 0/99 (0%) rows carry a "Closed" tag** in the audit document as it currently stands (not re-checked against code this pass).
- **Studio Creative OS groups: 0/25 rated both GREEN and hosted-verified** in the most current available self-assessment (not re-tabulated this pass).

These numbers measure different things and must not be averaged into one headline figure — doing so would itself be exactly the kind of estimated, non-audited percentage this file exists to avoid.

## 6. Concrete next tasks, in order

1. ~~Merge `work/kebu-creative-integration-candidate`'s commit `a0a35649` and migration `20261221030000_kcd_creative_section_types.sql` onto `work/kebu-completion-audit-oct13`, then root-cause and fix the two reproducible version-counting failures.~~ **Done, same day — see §1.5.** 64/90, confirmed, pushed as commit `0d726252`.
2. Build a real per-item status table for COS01–25 (§3.2), the same shape the K-group audit already has, so Studio acceptance stops living only in narrative prose.
3. Resolve `release/kebu-builder-studio-2026-12-20`'s relationship to production — already flagged in `ALKEBULAN-MASTER-REGISTER.md` §5 as needing the founder directly; repeated here because it blocks confidently stating *any* hosted Builder/Studio percentage.
4. When Kebu-QA is deliberately unpaused by the founder (not by an agent) for an authorized session, re-run the Authentication/isolation and Hosted-security-permissions buckets for real against it — they are the only two buckets in §1.5 where "genuinely blocked" can be converted into a real pass/fail with no further source changes needed.
5. Triage the 15 `npm audit` vulnerabilities flagged against SEC01 (§2) — not triaged this pass.
