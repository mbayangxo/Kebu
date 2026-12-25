# ALKEBULAN master register

**Purpose of this file:** a front door, not a rewrite. ALKEBULAN already has an extensive, meticulous documentation history (see the index below) going back to September 2026. This file does not re-derive or duplicate that work — it exists so a future session (human or agent) finds the right register in one step instead of re-auditing everything from scratch, which this directive itself asks us to stop doing.

**Do not mark anything complete here.** This file states *where things are tracked* and *what the current priority order is*, not a scorecard of its own. The individual registers below remain the source of truth for status.

## 1. Corporate structure

ALKEBULAN is the parent ecosystem of three independent companies:

- **KEBU** — software, productivity, creative tools, business software, independent applications. This repository (`mbayangxo/Kebu`).
- **JOKO** — payments, wallets, financial services, merchant infrastructure. Separate repo (`mbayangxo/JOKO`), integrated via the Partner API (`docs/decisions/2026-09-08-joko-partner-api-align.md`, `docs/decisions/2026-12-16-joko-live-activation-plan.md`). Live payments remain explicitly gated — do not activate without the founder's direct approval.
- **TAKK** — hosting, compute, deployment, domains, repos, AI infrastructure, cloud computing. **Separate from Kebu Cloud** (Kebu Cloud is a KEBU product, a storage/static-hosting slice; TAKK is ALKEBULAN's own infrastructure company, one layer down). Kebu's own local video-origin/usage-metering fallback (formerly misnamed `infra/takk/`, now `infra/media-origin/`, see `docs/TAKK-RECONCILIATION-NOTE.md` — reconciled commit `e2a73703`) is explicitly labeled a temporary local fallback, not a TAKK integration; its adapter contract (`infra/media-origin/provider.mjs`) documents the real TAKK endpoints a future adapter would call. Long-term goal: reduce dependence on Vercel. Not yet reconciled into one standalone TAKK register — flagged as real follow-up work, not done here.

## 2. Existing registers and roadmaps (read these, don't duplicate them)

| Document | Scope | Notes |
|---|---|---|
| `docs/ROADMAP.md` | Phase-based KEBU roadmap (Account core → Builder → AI generation → Commerce → Analytics → Search → Opportunity OS → Cloud → Mail/Reach → Property) | High-level phase status |
| `docs/IMPLEMENTATION_STATUS.md` | Per-slice IMPLEMENTED/TESTED log, updated continuously | The most actively-maintained day-to-day register on the audit branch |
| `docs/KEBU_CLOSEOUT_REGISTER.md` | Dated historical closeout log since early November; tracks the 99 recovered requirement groups and 25 Creative OS acceptance groups | Explicitly "open; not a launch certificate"; superseded for completion-percentage tracking by the row below |
| `docs/KEBU_IMPLEMENTATION_QUEUE.md` | **The authoritative, submission-ordered queue of every requirement batch the owner has submitted** (Stage 1, the 5 flagship websites in order, parallax, AI-native completion, Film/TAAR/Advertising/Publishing/Creative-Evolution/AI-resilience) with status, dependencies and blockers per batch | Created 2026-12-24 per explicit owner instruction — check here first for "what's next" and "what's still blocked" |
| `docs/KEBU_COMPLETION_REGISTRY.md` | Structured successor to the closeout register: real, calculated (numerator/denominator) completion percentages per requirement bucket, built from actually re-checking current code/tests against each one, with an explicit re-verified-today vs carried-forward-not-re-checked distinction | Created 2026-12-22; first found the "90 tests" figure had moved to 60/90 on this branch (the 64/90 figure in §4 below was measured on `work/kebu-creative-integration-candidate`, a different branch); same day, merged the fix forward and re-verified **64/90 on this branch too** — see the registry's §1.5 |
| `docs/KEBU-RECOVERED-REQUEST-AUDIT.md` | The 99 recovered requirement groups themselves | Binding detailed requirements |
| `docs/product/KEBU-STUDIO-CREATIVE-OS-ACCEPTANCE.md` | The 25 Creative OS acceptance groups | Binding detailed requirements |
| `docs/product/KEBU-CREATIVE-CORE-ROADMAP.md` | Creative Document Core phases 3C→3N (document model, motion engine, Brand Brain, Generative Experience Engine, real-world torture gate, Creative Review/Taste Lab/Archives/AI resilience) | 3J (adversarial quality gate) is the active implemented phase; 3K–3N recorded 2026-12-24, not yet scoped-confirmed by the owner |
| `docs/product/KEBU-STUDIO-PROFESSIONAL-DEPARTMENTS-ROADMAP.md` | Studio's 9 professional departments + Film Creative Direction, TAAR/Creative Director integration, Advertising & Campaign Studio, Social Media Studio, Product & Fashion Studio, Professional Photography/Video/Colorist/VFX/AI Production/Marketing Planning | Recorded 2026-12-24, consolidating 7 owner directives; a requirements document, not a completion claim — cross-reference `docs/KEBU_COMPLETION_REGISTRY.md` for what's actually built |
| `docs/product/KEBU-CREATION-STACK-ROADMAP.md` | The fuller creation-stack roadmap | |
| `docs/product/KEBU-UNIVERSAL-BUILDER-AND-SCREENSHOT-TO-WEBSITE.md` | OUEST confirmed an acceptance project (no bespoke code exists for it yet); screenshot/photo/sketch/wireframe/video/URL/design-file/TAAR-board-to-website generation as a mandatory Builder + Build It For Me launch gate (v0 as minimum benchmark); Visual Reference Intelligence's recreation modes, Yandé analyze→reconstruct→render→inspect→correct loop, targeted conversational revision, and extension across Studio + Brand Brain/Creative Review/Taste Lab/Archives/Aesthetics/Assets/TAAR | Recorded 2026-12-25, extended same day with Visual Reference Intelligence; see `docs/KEBU_IMPLEMENTATION_QUEUE.md` item #10 for status — an addition to the existing #5 Build It For Me/Reference Intelligence work (§23 of the completion registry), not a replacement; prioritized ahead of #7's remaining Creative-Evolution/AI-Resilience material, without interrupting batches already in progress |
| `docs/KEBU-COMPLETION-QUEUE.md` | Oldest/densest historical log (since Oct 11); superseded day-to-day by IMPLEMENTATION_STATUS.md but retains evidence/run-ID history | Points to `KEBU_CURRENT_STATE.md` as its own "current" pointer |
| `docs/STUDIO-IMMERSIVE-CHECKLIST.md` | Studio/Builder immersive-motion/3D/flagship-sites checklist, actively maintained on `work/studio-immersive-native` (PR #33) | GREEN/YELLOW/RED + (as of Dec 21) Functional/Integrated/Professional |
| `docs/IMPLEMENTATION_STATUS.md` on `work/kebu-creative-integration-candidate` | Parallel, untracked-by-PR branch covering fal-queue generation infra, 3D product modeling/GLB export, Product Studio drafts, touch-screen Studio presentations | No PR exists for this branch — see §4 |
| `docs/ALKEBULAN-COMPLETION.md` | Referenced by the "Work"/Codex tool's own commits on the branch above | Exists on that branch; not yet cross-linked here |
| `audits/*.md` | Dated point-in-time audit receipts (e.g. `KEBU_FULL_COMPLETION_AUDIT_2026-11-05.md`, `KEBU_OFFLINE_LAUNCH_AUDIT_2026-11-14.md`) | Historical evidence, not current state |
| `docs/JOKO-SECURITY-REMEDIATION-HANDOFF.md` | Live wallet-drain vulnerability + 15 further P0/P1 findings in JOKO's own production, found while reading JOKO's repo for an unrelated boundary check | **OPEN — do not activate live JOKO payments until independently re-verified.** This is JOKO's own workstream; nothing here is Kebu's to fix |
| `docs/TAKK-RECONCILIATION-NOTE.md` | `work/kebu-creative-integration-candidate`'s unmerged `infra/takk/*` was a self-built video-hosting layer under TAKK's name, not a real TAKK integration | **DONE** — renamed to `infra/media-origin/*` + explicit adapter contract, commit `e2a73703` |

**Rule for future sessions:** check this file first for orientation, then go to the specific register for the product/area you're touching, then (if genuinely needed) the audits directory for historical evidence. Do not re-run a full-repo audit "from scratch" without first checking whether `docs/IMPLEMENTATION_STATUS.md` or the relevant product register already answers the question.

## 3. Current reconciled priority order (as of 2026-12-22)

Per the founder's master directive, in order:

1. **Builder Core** → 2. **Advanced 3D environments and physics** → 3. **Advanced animation engine** → 4. **Professional Studio** → 5. **Builder–Studio integration** → 6. **Mobile and tablet editing** → 7. **Yande AI Creative Engine** → 8. **Final security, performance, saving, publishing and regression verification.**

Then: the original 90 outstanding tests (see §4 and `docs/KEBU_COMPLETION_REGISTRY.md` — independently reconstructed at 64/90 on `work/kebu-creative-integration-candidate` Dec 21; found to have moved to 60/90 on this branch, `work/kebu-completion-audit-oct13`, on first re-check Dec 22, then merged forward and re-verified at **64/90 on this branch too**, same day, with real root-cause fixes to the 3 Builder-database test failures and the anon-access placeholder — see the completion registry's §1.5. The same 26 remain genuinely blocked, not miscategorized). Then: essential JAAY, Analytics, JOKO, Mail and publishing integrations. Then: the five flagship websites (May Lècor, K-Direction, NDAOAN House, DKLNS, For The Mayjor Good) — **built using actual Kebu Builder/Studio capabilities (reusable Builder blocks, Build-It-For-Me options), not one-off custom implementations that bypass them.** The 3D-space work already shipped (K-Direction's aircraft, NDAOAN's screening room, DKLNS's campaign board) satisfies this constraint — each shipped as a real, reusable Builder gallery layout / BIFM key, not hidden page-specific code; confirm this holds for whatever ships next.

Only after the above: return to the remaining ALKEBULAN roadmap (Kebu account experiences, Kebu Business/JAAY, the full software portfolio, independent applications, MBOLO consolidation, Kebu Exchange, Developer Center, TAKK AI Hub, low-data engineering, infrastructure controls). **Do not build the entire ecosystem simultaneously** — this is the founder's own explicit instruction.

## 4. Current branch state (verify freshly before acting — this drifts fast)

- **`work/studio-immersive-native`** (PR #33, draft, base `work/prod-merge-dec15`): the active flagship/Studio-creative-mandate effort, coordinated between two Claude background agents and Codex via PR comments (claim-files-before-touching protocol). Checklist: `docs/STUDIO-IMMERSIVE-CHECKLIST.md`.
- **`work/kebu-creative-integration-candidate`**: a separate, untracked-by-PR line of work (the "Work"/Codex tool, run directly by the founder) covering fal-queue generation wiring, 3D product modeling/GLB export, Product Studio drafts. Independently re-verified Dec 21: 64/90 tests genuinely pass, 26 genuinely blocked (22+2 need the paused Kebu-QA project specifically; 2 need a real `ANTHROPIC_API_KEY`). 3D/animation/Builder parity is Functional and mostly Integrated, but explicitly **not Professional** — no real-device performance verification, no hosted save/reopen/publish acceptance anywhere in this branch's history.
- **`release/kebu-builder-studio-2026-12-20`**: based on `work/prod-merge-dec15` + one "Release the verified Builder and Studio checkpoint to Kebu" commit. **Its relationship to production is unclear from source alone and has not been clarified by the founder yet.** Do not merge, deploy, or build on top of it until that's resolved.
- **`work/kebu-completion-audit-oct13`**: this session's own long-running daily-sweep/bug-fix audit branch (separate from the Studio effort). Current tip tracked in `docs/IMPLEMENTATION_STATUS.md`.
- **`main`**: frozen; receives only hand-picked, reviewed fixes (e.g. the JOKO webhook amount-validation security fix, Dec 17).

## 5. Open items needing the founder directly (not decidable by an agent)

**Resolved since this list was first written** (kept here crossed off rather than silently deleted, so the resolution is visible): ~~What `release/kebu-builder-studio-2026-12-20` is for~~ — resolved Dec 22: it is `work/prod-merge-dec15` plus two founder-authored cherry-picks from `work/kebu-creative-integration-candidate`, both now ported into `work/studio-immersive-native`. ~~Brand Kit write-access roles~~ — resolved Dec 22: owner/administrators/brand managers/explicitly-granted editors can write, enforced at app+DB/RLS level (commit `77c8746b`). ~~The exact driver of "exhausting 1M requests"~~ — the strongest mechanical link is now confirmed: `.github/workflows/e2e-preview.yml` fires on every deployment with no branch filter, running ~114 real Playwright cases (plausibly 1,000–5,000+ real requests) against the hosted preview URL on every green deployment — see §4's deployment-control entry.

Still open:

- Where creator-uploaded Asset Marketplace files should be stored (gates real "publish to marketplace").
- Whether to build a public, no-login creative-approval review-link system (real anonymous-access/token-design security implications).
- **Scope `e2e-preview.yml`'s trigger** (e.g. to production only, or to the allowed branches) vs. accept the request tax by design — not changed unilaterally since it's a deliberate existing design decision.
- The Vercel account block ("Account is blocked" on every new deployment since ~Dec 18) itself remains unresolved — likely a billing or abuse-flag issue requiring the founder's own Vercel dashboard access; not something fixable from here regardless of the request-volume finding above.
- **JOKO security findings** — see `docs/JOKO-SECURITY-REMEDIATION-HANDOFF.md`. Do not activate live JOKO payments until independently re-verified.
- ~~**TAKK naming mismatch**~~ — **resolved**, see `docs/TAKK-RECONCILIATION-NOTE.md` (commit `e2a73703`).
- TAKK's own standalone completion register does not yet exist — §1 only points to scattered existing TAKK source; a real TAKK register is still open follow-up work.
