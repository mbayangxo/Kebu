# KEBU — AI Independence, Professional Autonomy and Platform Resilience: Phase 1 audit + first real build

**Produced in response to the owner's supplementary directive (not yet reflected in `docs/KEBU_AI_NATIVE_TRANSFORMATION_2026-12-29.md`, `docs/KEBU_IMPLEMENTATION_QUEUE.md` or the ledger before this document).** Rooted cleanly on `work/kebu-creative-integration-candidate` at `b487ac74` (verified via `git merge-base --is-ancestor`, an isolated worktree, no checkout of any off-limits branch). Does **not** touch `work/d32-creative-director-yande-access`, `feature/professional-3d-*`, `feature/social-photo-brand-kit`, `work/codex-reconciliation-dec26`, or `lib/yande/gateway.ts`/`router.ts` — see Task B's own note on why.

Every claim below is backed by a direct file read, grep, or a real test run — not restated from a doc description. Real passing tests are labeled as such; everything still a plan is labeled as a plan.

---

## TASK A — Real AI coupling audit

**Core question per feature: does creating/editing/publishing require a live AI call to function at all, or is AI strictly additive on top of a working manual path?**

### A1. Builder website creation (`app/api/projects/create-website/route.ts`)

Four real, independent creation modes, gated by `brief.mode`:
- `"blank"` → `buildStructuredSiteFromBrief()` (`lib/create/ai-generate.ts:29`) — pure deterministic template code, zero AI.
- `"photos"` → `buildStructuredSiteFromPhotos()` (same file, line 138) — deterministic, builds on the blank path, zero AI.
- `"template"` → `definitionFromTemplateSlug()` — deterministic, zero AI.
- `"ai"` → the only mode that calls Yandé, via `generateWebsiteWithAi()`.

Verified in the route itself (`create-website/route.ts:66-71`): before even attempting AI mode, it checks `websiteAiConfigured()` and fails closed with **"Yande website generation is unavailable. Your brief is kept here. Try again later, or choose an aesthetic or a blank site."** — the UI is explicitly told to fall back to a manual mode, never silently degraded. **Verdict: AI strictly additive.** One of four creation paths, not the only one; the other three are real, complete, manual paths producing the exact same `WebsiteDefinition` schema (confirmed by reading `buildStructuredSiteFromBrief`/`buildStructuredSiteFromPhotos` directly — they return the identical typed document `generateWebsiteWithAi` also returns).

### A2. Builder "AI improve" (`lib/create/ai-improve.ts`) and website AI-generate's repair loop

`ai-generate.ts`'s own `generateWebsiteWithAi()` (lines 387-410): on AI failure (any thrown error, or two failed validation attempts) it returns a typed `failed` result with `code: "AI_GENERATION_FAILED"`, status 502, and an explicit message: **"No site was created. Your brief is kept here; try again or choose an aesthetic or a blank site."** No fake/placeholder site is ever returned as if it were real. `ai-improve.ts` is a separate, optional per-section AI assist layered on a site that already exists via a manual/template/photo path — it is never the only way to edit a section (confirmed: Builder's own drag/drop editor mutates the same `WebsiteDefinition.pages[].sections[].props` directly; `ai-improve.ts` produces a proposed patch to the same structure, applied through the identical persistence path). **Verdict: additive.**

### A3. Studio design creation/editing (`app/api/create/designs/route.ts`, `lib/studio/canvas-document.ts`)

Read the real CRUD route directly: zero references to `yande`/`Yande`/`ANTHROPIC` anywhere in `app/api/create/designs/route.ts`. Creation goes through `defaultCanvasDocument()`/`parseCanvasDocument()` — a plain, typed `CanvasDocument` with no AI dependency at all. `lib/studio/ai-generate.ts` (the AI-assist module) itself imports `STUDIO_TEMPLATES`/`buildCanvasFromTemplate` — i.e. even Studio's own AI-generate module is built as a layer on top of the same deterministic templates a manual creator uses, with a `creationMode: "create_for_me" | "teach_me"` choice baked into its own brief schema reflecting the platform's "No watching" principle. **Verdict: additive.** Studio design CRUD has zero AI coupling by construction.

### A4. Builder parallax / Studio canvas conversational edit-suggestions

`app/api/create/parallax-edit-suggestion/route.ts` and `app/api/studio/canvas-edit-suggestion/route.ts` are the cleanest examples found anywhere in this codebase of the directive's own ideal pattern. Both routes' own code comments state it plainly: *"Stateless and read-only on its own — it touches no design/project, no DB row; the client applies the returned patch through the exact same commit path... every other manual edit already uses."* Verified directly: neither route writes to a database; each returns a validated patch object the client must apply through `setParallax`/`patchLayerInPage` — the identical function a manual drag/type edit calls. Both fail closed with 503 (`"Yande is not connected to an AI provider in this environment."`) when `yandeConfigured()` is false. **Verdict: perfectly additive — the manual mutation path is the only mutation path; AI only ever proposes an input to it.**

### A5. Kebu Code (`app/api/code/route.ts`, `app/api/code/documents/route.ts`)

Both routes' own existing error strings (verified, unmodified by this round except for the new AI-toggle check added alongside them) already say exactly what the directive asks for: **"Yande is not available here. You can still edit, preview, and export source."** / **"Yande is unavailable. You can still write, save and export."** Both surface `assistantAvailable: yandeConfigured()` in their list responses so the client UI can hide the assist affordance instead of nagging. Workspace/document creation (`action: "create"`), save, revision history, delete, store-connect — none of these call AI at all; only the explicit `action: "propose"` / `action: "draft"` paths do. **Verdict: additive, and already honestly worded before this round — this is a pre-existing strength of the codebase, not something built this round.**

### A6. Experience Engine (`app/api/projects/[id]/experience-engine/route.ts`)

The one AI-touching surface for the "experience direction" (immersive-space/3D narrative planning) feature. Already, before this round, failed closed with **"AI generation is not configured. Your saved direction and site are kept."** Verified: no part of a project's site becomes uneditable or unviewable without this route; it only ever proposes a `project_experience_proposals` row a human must separately apply. **Verdict: additive.**

### A7. Build It For Me / screenshot-to-website (`lib/generation/*`)

This is the one genuinely AI-native *feature* — by its own premise ("turn a screenshot/prompt into a site") it cannot run without a model call, the same way a camera's panorama mode cannot run without a camera. The directive's real concern — does the **platform** depend on it — does not apply here: Builder's blank/template/photo modes (A1) are the always-available baseline; BIFM is one more creation mode layered next to them, not instead of them. Verified fail-closed behavior throughout `lib/generation/*`: `unavailableGeneration()` → *"Generation is unavailable in this environment. Your saved work is kept."*; `browser.ts` → *"Browser inspection is not configured. Your candidate is kept."*; `provider.ts` → *"The generation provider is not configured."* — the same "your data is safe, the AI step just didn't run" discipline as every other surface audited. **Verdict: additive at the platform level; inherently AI-dependent at the feature level, which is correct and expected for an AI feature, not a gap.**

### A8. Creative Director (D32/D45)

**Does not exist on the canonical `work/kebu-creative-integration-candidate` branch at all** — confirmed by `find`/`grep` returning zero hits for `creative-director`/`creative_director` anywhere under `app/api` or `lib` on this branch. It lives only on the off-limits `work/d32-creative-director-yande-access` branch, which this task was explicitly told not to touch. Per the existing, already-landed Dec-29 matrix audit (`docs/KEBU_AI_NATIVE_DEPENDENCY_MATRIX_2026-12-29.md`, read read-only via `git show`, not re-verified independently by this round), Creative Director's own board/item creation there uses the same "propose a patch the human applies" shape as A4 above (the `concept`/`annotation` capabilities), not an AI-only creation path — but this is an **inherited finding, not independently re-confirmed this round**, since re-verifying it would require checking out the off-limits branch. **Flagged honestly as unverified-by-this-round, not claimed as audited.**

### A9. The 11-capability D32 tool registry generally

Also absent from canonical (confirmed: `lib/yande/creative-tools.ts`/`creative-tools-registry.ts` do not exist on `work/kebu-creative-integration-candidate`). Per the same inherited, not-independently-re-verified matrix finding: every one of the 11 capabilities (parallax, canvas, interaction_action, immersive_space, timeline, creative_director_concept/annotation, motion, rich_text, preset_apply, experience_dna) is a "patch an existing native value" or "select from an existing native list" shape — by the registry's own design, **AI can never be the only way to create the underlying manual capability**, because every capability's `applyPatch()` re-validates against the same native schema the manual UI writes to. This is a real, structural, additive-by-design pattern — consistent with everything found real and merged on canonical (A1-A6).

### A10. Summary — the one real finding

**No feature found on the canonical branch substitutes AI for a missing manual control.** Every AI-touching route audited either (a) is one of several real creation/edit modes with the others fully manual, or (b) proposes a patch applied through the exact same path a manual edit already uses, or (c) is itself the AI feature by definition (BIFM) and does not block any non-AI department. The one open item is A8/A9 — not a contradiction of this pattern, just **unverified** on canonical because the underlying feature isn't there yet to check. The codebase already had strong AI-fails-closed discipline (worded almost exactly as the directive asks) before this round; this round's job was to make that enforceable centrally (Task B), not to invent it from nothing.

---

## TASK B — Real AI-enabled/disabled toggle

### Schema (real, migrated)

`supabase/migrations/20261230010000_ai_independence_toggles.sql` — adds `ai_enabled boolean not null default true` to both `public.user_profiles` (account level) and `public.projects` (project level), each with a `COMMENT ON COLUMN` documenting the exact semantics. Defaults to `true` so no existing account/project changes behavior on migration.

### The chokepoint decision — why `lib/yande/gateway.ts` was not touched

Read directly per the task's own instruction: the real single chokepoint every AI-touching feature calls through is `yandeChat()`/`yandeStructured()` in `lib/yande/gateway.ts` (confirmed by grepping all 22 real call sites on canonical — `app/api/yande/*`, `app/api/code/*`, `app/api/projects/[id]/experience-engine`, `app/api/create/parallax-edit-suggestion`, `app/api/studio/canvas-edit-suggestion`, `app/api/opportunity/yande-research`, `app/api/projects/[id]/yande-finance`, `app/api/projects/[id]/yande-sales`, `app/api/reach/creative-suggestion`, `app/api/sites/[subdomain]/yande-customer`, `app/api/public/sites/[subdomain]/assistant`, plus `lib/studio/ai-generate.ts`, `lib/liguey/applicant-insight.ts`, `lib/create/experience-model-gateway.ts`, `lib/create/ai-generate.ts`, `lib/create/ai-improve.ts`).

That is exactly where this toggle belongs long-term — one `assertAiEnabled()` call inside `yandeChat`/`yandeStructured` themselves, not re-implemented by 22 different callers. **It was deliberately not placed there this round**, per the task's own explicit instruction: this file is the declared territory of the parallel OpenAI-provider-prep agent dispatched the same round (the owner's supplementary directive's own §1 — "investigate and prepare the OpenAI provider integration within the existing Yandé gateway... do not construct a duplicate gateway"), and editing it here risked exactly the same-file collision the task instructions warn against.

### What was built instead: a ready-to-call guard, wired into real call sites today

`lib/yande/ai-independence.ts` — `isAiEnabledForCaller({ supabase, userId, projectId })` / `assertAiEnabled(...)` (throws `AiDisabledError` with `.scope: "account" | "project"`). Effective rule: **account_enabled AND project_enabled** — either level can turn AI off; neither can turn it back on if the other is off (the more restrictive setting always wins). **Fails OPEN to enabled** on any lookup error, missing row, or missing column — explicitly so this toggle can never become a new way for AI to break for everyone; it fails CLOSED only on an explicit `false` actually read from the database.

**Real tests, passing today** (`tests/yande/ai-independence.test.ts`, 10/10): default-enabled, no-userId/no-projectId case, account-false disables with no project given, project-false disables with an enabled account, account-false wins over an enabled project (narrows, never widens), fails open on a lookup error, fails open on a missing row, `assertAiEnabled` resolves silently when enabled, throws with the right scope and message for account vs. project.

**Wired into 7 real, currently-running call sites** (not scattered ad-hoc logic — every one calls this exact same function):

| Route | Scope checked | Evidence |
|---|---|---|
| `app/api/yande/assist/route.ts` | account | `tests/yande/assist-route.test.ts` — new 403/`AI_DISABLED` test, `yandeChat` confirmed never called |
| `app/api/projects/create-website/route.ts` (`mode: "ai"` only) | account | `tests/create/create-website-generation.test.ts` re-run green with the new mock |
| `app/api/projects/[id]/experience-engine/route.ts` | account + project | `tests/creative-core/experience-engine-api.integration.test.ts` re-run green; new `tests/platform/ai-independence-acceptance.test.ts` proves 403 at both scopes with distinct wording, and that the AI-metering `createServiceClient` path is never reached once blocked |
| `app/api/code/route.ts` (`action: "propose"`) | account + the workspace's connected store project | `tests/kebu-code/workspace-route.test.ts` re-run green |
| `app/api/code/documents/route.ts` (`action: "draft"`) | account | `tests/kebu-code/document-workspace.test.ts` re-run green |
| `app/api/create/parallax-edit-suggestion/route.ts` | account | manual code review (no pre-existing test file for this route) |
| `app/api/studio/canvas-edit-suggestion/route.ts` | account | `tests/studio/canvas-edit-suggestion-route.test.ts` re-run green with the new mock |

**Still open, named precisely, not silently claimed done:** `app/api/opportunity/yande-research`, `app/api/projects/[id]/yande-finance`, `app/api/projects/[id]/yande-sales`, `app/api/reach/creative-suggestion`, `app/api/sites/[subdomain]/yande-customer`, `app/api/public/sites/[subdomain]/assistant`, and `lib/liguey/applicant-insight.ts` — 7 more real call sites not wired this round, for the same one-function pattern. Landing the toggle inside `gateway.ts` itself (once the OpenAI-provider reconciliation is done) collapses all 22+7 into one check and makes this whole table obsolete — that is the intended end state, documented here so whoever lands that reconciliation does it.

### Account-level and project-level settings — real, usable today

- `lib/account/user-profile.ts` / `app/api/me/profile/route.ts` — `aiEnabled` added to `meProfilePatchSchema`/`MeProfile`, `GET`/`PATCH` read and write `user_profiles.ai_enabled`. Fails open (`aiEnabled: row.ai_enabled !== false`) if the column isn't present yet.
- `app/api/projects/[id]/settings/route.ts` — `aiEnabled` added to `settingsSchema`, following the exact existing pattern of the (already-shipped) `yandeCustomerAgentEnabled` per-project toggle: live immediately, no re-publish needed, its own clear response message (`"AI is turned off for this project. Editing, rendering, export and publishing are unaffected."`).
- **Confirmed structurally (`tests/platform/ai-independence-acceptance.test.ts`):** `app/api/projects/[id]/settings/route.ts` — the route that handles ordinary subdomain/theme/SEO/visibility/the-toggle-itself mutations — contains zero reference to the AI-gating module at all (a real source scan, not an assumption); and `app/api/me/profile`/`.../settings` (the two routes that persist the toggle) make no AI call to save it — flipping the toggle itself never needs AI to be available.
- **MCP security prerequisite addressed first, per the coordinator's mid-task note:** `app/api/mcp/route.ts` previously had a single shared bearer token with full service-role access and no per-caller scoping — flagged as a real risk given this server is the kind of surface a future bidirectional-MCP/external-model integration (e.g. GPT-6.3 Astra, rated "Critical" cyber risk by OpenAI itself) could eventually be routed through. Built real per-caller authorization before doing anything else with this file: `MCP_SCOPED_TOKENS` (a JSON array of `{token, owner_id}`) binds each token server-side to exactly one owner's data — enforced independently of whatever the request body itself claims — while the legacy `MCP_BEARER_TOKEN` stays available only as an explicitly-documented single-trusted-operator path, never to be handed to an external model. `list_users` (platform-wide admin data) is now refused outright for any scoped token. 15/15 real tests (`tests/security/mcp-route.test.ts`), including cross-tenant denial, forced owner_id override, and malformed-config-never-widens-access.

---

## TASK C — AI Independence regression suite: real slice executed, scope honestly bounded

**What actually ran, today, not a plan:**

1. `tests/yande/ai-independence.test.ts` (10 tests) — the guard's own contract (account/project/both scopes, fail-open, fail-closed).
2. `tests/platform/ai-independence-acceptance.test.ts` (8 tests) — a real department-level acceptance slice for the Builder/Experience Engine surface:
   - A real route call with AI enabled proceeds past the gate (baseline, not a trivially-always-blocked test).
   - A real route call is rejected with a clear 403/`AI_DISABLED` when AI is off at the account level, and separately at the project level, with distinctly worded messages.
   - The toggle check runs before any AI-metering/credential-adjacent call — `createServiceClient` (the metering path) is confirmed never invoked once blocked.
   - A structural, repository-wide scan confirms the one purely-manual mutation route in this slice (`projects/[id]/settings`) never imports the AI-gating module at all, and that every route which *does* import it also genuinely reaches the AI gateway or a known AI-generation helper — proving the toggle is only ever attached to a real AI call path, never accidentally to an ordinary mutation.
   - The guard's fail-open behavior is re-confirmed against a simulated broken-database lookup.
3. Seven existing route-level test files (`tests/yande/assist-route.test.ts`, `tests/create/create-website-generation.test.ts`, `tests/creative-core/experience-engine-api.integration.test.ts`, `tests/kebu-code/document-workspace.test.ts`, `tests/kebu-code/workspace-route.test.ts`, `tests/studio/canvas-edit-suggestion-route.test.ts`, `tests/security/error-sanitization.test.ts`) were updated to mock the new module and re-run green — confirming this round's change introduces **zero regression** to the pre-existing AI-enabled-path behavior of every route it touched.
4. `npx tsc --noEmit` — 0 errors, full project. `npx eslint` on every touched file — 0 errors/warnings. Full relevant-directory `vitest run` sweep (`tests/yande`, `tests/security`, `tests/kebu-code`, `tests/studio`, `tests/create`, `tests/account`, `tests/creative-core`) — 225/225 passed in the narrowed re-run after the fixes above (one pre-existing, unrelated-to-this-diff timing flake was independently reproduced and ruled out — see "Environment note" below).

**What remains a documented plan, explicitly not executed this round:**
- Acceptance workflows with AI credentials **physically removed from the environment** (this round tested the toggle's own logic and wiring; it did not additionally remove `ANTHROPIC_API_KEY` from the sandbox and re-run a full manual-creation-to-publish walkthrough).
- Simulated provider outage/rate-limit scenarios (distinct from "toggle off") — not built this round.
- Coverage beyond the Builder/Experience-Engine department: Studio, Kebu Code, and professional departments each need their own acceptance slice in this same pattern.
- Verifying a **previously AI-generated** project (e.g. a BIFM site, or an AI-drafted Kebu Code document) remains fully editable with AI disabled — this is Task D below, done as a structural/architectural check, not run against a live database this round (no local Supabase stack was brought up in this pass; see Task D).
- A permanent CI job wiring these into `npm run ci` as a standing gate — not done; these are real, passing test files today, reachable by the ordinary `vitest run`, but no dedicated `npm run test:ai-independence` script exists yet.

**Environment note, disclosed rather than hidden:** mid-session, the shared sandbox disk filled to ~0 free space (confirmed via `df -h /`, caused by concurrent activity on this shared machine across the several parallel agents this round, not by this task's own file changes — this task's own new/changed files total under 50KB). This produced one genuinely transient failure (a 30s ffmpeg-decode timeout in an unrelated video-render test, confirmed by direct isolated re-run to pass 26/27 with the same single timeout reproducing only under resource pressure, and confirmed via `git diff` that this task touched nothing in that test's own file or its dependencies) and one real write failure on this agent's own Edit tool, both resolved once space was freed (own disposable scratch logs deleted; the shared disk recovered to 17GB free independently). Flagged honestly rather than silently retried past.

---

## TASK D — Durable project formats: spot-check

**Structural finding (not independently re-run against a live database this round):** every AI-touching write path audited in Task A writes into the *same* real, structured, Zod-typed document model a manual edit writes into — never a separate "AI blob":
- Builder's AI mode (`generateWebsiteWithAi`) returns a `WebsiteDefinition` validated by the exact same `validateWebsiteDefinition()` the blank/photo/template modes use, and is persisted by the exact same `persistWebsiteDefinition()` call in `create-website/route.ts` — there is no second, AI-only persistence path.
- Kebu Code's `action: "draft"` returns `documentDraft` (plain Markdown `content` + a revision), persisted through the exact same `kebu_code_documents` row and `revision`/`history` mechanism a manual save uses — confirmed by reading `app/api/code/documents/route.ts`: the AI path produces a draft the client must still submit through the ordinary `action: "save"` path to persist it, identical to a hand-typed edit.
- The parallax/canvas edit-suggestion routes (A4) are explicit in their own code comments that they touch **zero** storage themselves — the client applies the returned patch through the identical manual commit function, so there is categorically no "AI-only" stored state for these capabilities to begin with.

**Not done this round, named precisely:** bringing up a real local Supabase stack and mechanically opening a BIFM-generated site and a Yandé-drafted Kebu Code document in a fresh session with AI disabled, confirming render/edit/export/publish end-to-end with screenshots — the rigor D33 already established for the base Builder flow. This is the natural next slice for whoever picks up Task C/D further, using the exact same real-local-Supabase pattern D33 built (`npm run setup:local-dev` per D49), not a new mechanism.

---

## Reconciliation addendum (2026-12-30, after a real collision was found)

This document originally reported D32's 11-capability tool registry and the MCP per-caller-scoping fix as this round's own, with ledger rows D50/D51. Both claims needed correction once canonical (`work/kebu-creative-integration-candidate`) was re-fetched at tip `18928971`:

1. **D32's registry merged into canonical during this same round**, via the separately-dispatched Creative Quality Lab/bidirectional-MCP agent's branch. Task A §A8/A9 above, which found D32 absent from canonical, is **now stale** — `suggestYandeCreativeEdit`/`lib/yande/creative-tools-registry.ts` are real on canonical as of `18928971`. The parallax/canvas edit-suggestion routes this task touched were re-pointed onto that shape (see below) rather than left on the stale direct-`yandeStructured` call this document originally described.
2. **The MCP per-caller-scoping fix was independently duplicated.** The same Creative Quality Lab/bidirectional-MCP agent also built real per-caller MCP authorization (`MCP_TOKENS`) against the identical gap this task found and fixed as `MCP_SCOPED_TOKENS` — on a separate branch, the same round, neither aware of the other. That branch's fix merged into canonical first. On merging canonical into this branch, the two designs were compared point-by-point (binding mechanism, fail-open/fail-closed defaults, `list_users` handling, legacy-token compatibility, test coverage) — canonical's `MCP_TOKENS`/`assertTenantAccess` is the more complete design (real audit logging, MCP tool annotations, an explicit per-token tool allowlist, and fail-closed-by-default for any unmapped tool, versus this task's opt-in-per-call-site scoping) — so it was kept as-is, and this task's own `MCP_SCOPED_TOKENS` mechanism (and its helper functions) were discarded rather than kept as a second scheme. Full comparison and the real evidence for this decision: ledger row **D56**.

See `docs/KEBU_DEFERRED_ITEMS_LEDGER.md` rows **D56** (the MCP-authorization duplicate-infrastructure finding and its reconciliation — not re-claiming the original fix) and **D57** (AI Independence toggle + regression suite — in progress, this round's real slice, renumbered from D51 and corrected for the D32 merge above) for the evidence-bearing entries, and queue row **#25** (renumbered from #24, which the Quality Lab/MCP work now occupies) in `docs/KEBU_IMPLEMENTATION_QUEUE.md`.
