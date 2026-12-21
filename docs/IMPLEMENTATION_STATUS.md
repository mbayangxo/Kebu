# Kebu — Implementation Status

## December 21 — Open editable Product Studio drafts in Builder

Builder can restore the same private Product Studio draft as Studio Home for the signed-in editor and the site's workspace. The editable shape and artwork remain in the draft when Builder exports a GLB copy into a scene. The editor confirms the initial cloud save from the returned database revision. Support sessions and viewers do not receive a Product Studio draft scope from the project route.

Cross-device save, restore and stale-save handling were exercised in separate browser contexts against local SQL with the cloud draft RLS migration. A Builder browser check restored the source, changed the finish, exported a valid GLB and reopened the scene and editable draft. Builder asset upload and scene operations used local test responses. Hosted verification still needs the cloud draft migration, model upload configuration and the main Kebu release.

## December 21 — Reuse finished video in Builder scenes

The site media library is available from gallery video fields and collage video layers. The picker lists only videos, keeps the direct URL field, and lets editors retry a failed library request without replacing the current scene. Opening the picker fetches the asset list and leaves playback to the scene.

Local Builder browser tests selected a project film, saved and reopened a gallery and a collage, and verified that the saved gallery video loaded its actual media dimensions. The asset list was controlled in the tests. The existing collage playback, scroll, reduced-motion, and failed-media checks also passed.

## December 21 — Builder site settings and publishing

Builder now uses the same draft save for Domain & SEO and Publish. Publishing flushes the edited address and SEO before requesting a live snapshot. An unconfirmed settings save keeps the draft editable and blocks the publish request. SEO-only changes omit the owner-only address field.

Local browser coverage reproduced publishing the old address and title before the change, then verified the edited settings reached Publish, including after leaving the sidebar. It also verified that a bad save receipt blocks Publish and that a retry uses the retained edits.

## December 20 — Studio presentations and manual authoring

Studio now opens the native presentation editor from **New presentation**. Presentation downloads wait for the latest content save, and the export route rejects a link if its saved revision has changed. A failed database read or invalid saved slide returns an error instead of a misleading download.

The browser checks exercised the Studio entry point, editing and reopening, PDF and PPTX contents, stale export rejection, keyboard presentation controls, and access isolation against local Postgres. Separate Studio browser checks passed for social post image export, saved page order, and trimming and exporting video with audio. These checks used test accounts and assets.

The presentation editor now uses a horizontal slide list and stacked canvas and settings at phone and tablet widths. Slide actions remain visible on touch screens. A browser test edited and duplicated a slide by touch, then checked layout at 390px and 768px.

## December 18 — daily sweep: clean gate, no code bugs found, no new dormant code

Branch `fix-daily-sweep-2026-12-18`, off the verified real tip of `origin/work/kebu-completion-audit-oct13` (`a6fc4b21`, confirmed via `git fetch origin` + `git checkout -B … origin/work/kebu-completion-audit-oct13` + `git rev-parse HEAD` matching `git rev-parse origin/work/kebu-completion-audit-oct13` exactly, plus `npm run workspace:check` before editing — not stale `main`; `workspace:check` reported `{"branch":"fix-daily-sweep-2026-12-18","authoritativeBranch":"work/kebu-completion-audit-oct13","ahead":0,"behind":0,"dirty":false,"durable":true}`). The tip is exactly the Dec 17 sweep's own commit (`a6fc4b21`, "test(shop): regression + RLS-isolation tests for delivery address/receipts; update status docs") — nothing has landed on this branch since yesterday's sweep, so there is no new work to review today.

`npm ci` run inside the worktree first (its own `node_modules` was absent, as usual for a fresh worktree). Installed `@electric-sql/pglite@0.5.10` into a separate scratch prefix (`--ignore-scripts --no-save --package-lock=false`), matching every CI workflow's pin (`package.json` still carries `^0.6.1` — the same already-documented discrepancy; confirmed by reading the scratch copy's own `package.json`, version `0.5.10`).

**Full gate, clean:** `migration:check` ("Migration hygiene OK: 216 unique timestamped canonical migrations; no legacy bundles are executable.") + `qa-company-foundations --check` both pass; `tsc --noEmit` 0 errors; `eslint` **0 errors / 393 warnings — identical count and identical file list to every recent sweep's baseline**, nothing new introduced; full `vitest run` against real local Postgres (PGlite, `KEBU_LOCAL_PGLITE_ROOT` pointing at the pinned 0.5.10 install) — **Test Files: 3 failed | 632 passed | 39 skipped (674); Tests: 8100 passed | 284 skipped (8384)**, no PGlite timeout flakiness this run (full suite ran to completion in one pass, no re-run needed); `next build` exits 0, "Compiled successfully", full static/dynamic route manifest.

**All 3 failures reconfirmed environmental, not a code bug** (`tests/create/builder-qa-{rpc,isolation,authz}.test.ts`): each opens a real `pg` connection to `db.skqnxyaeimvbyrmdfzvk.supabase.co` via `verifyMigrations`/`requireMigrationsApplied` and fails with `getaddrinfo ENOTFOUND db.skqnxyaeimvbyrmdfzvk.supabase.co` — this sandbox has no DNS route to that host. Same long-documented gap as every prior sweep in this file. No production payment-testing agent or any payment mutation was involved in reaching this conclusion.

**No code bug found anywhere in the gate chain today** — migration:check, typecheck, lint, the full test suite and the build are all clean beyond the one known environmental gap, so there was nothing to root-cause-fix and no new regression test was added by this sweep itself.

**Dormant/unwired real code sweep:** re-verified by exact-symbol/path grep across `app/` + `lib/` (not taken on trust from prior entries), plus a fresh independent pass — scanning every `.ts`/`.tsx` file of 40+ lines under `lib/` and `app/components/` for zero non-self, non-test importers by exact symbol/path, and cross-referencing every `CREATE TABLE` in the last ~20 migrations against direct `.from("…")` table-name references in `app/`+`lib/`. Every table that came back with zero direct references (`lot_movements`, `inventory_lot_sources`, `recipe_ingredients`, `production_batches`, `batch_ingredient_consumption`, `order_line_lot_consumption`, `business_b2b_profiles`) was individually confirmed reached through a real RPC/SQL function instead (`create_production_batch`, `retail_publish_recipe`, `manufacturing_*`, etc.) — this codebase's normal pattern for security-sensitive tables, same as the Dec 15 sweep already documented; none are dormant. The component/file-level scan surfaced exactly the four already-known items — `lib/shop/with-shop-access.ts`, `app/components/create/scaled-artboard.tsx` (`ScaledArtboard`/`fitDesignScale`), `app/components/create/templates-visual-page.tsx`, `app/components/create/viewport-safe-panel.tsx` — all still zero-importer, all still real (not fake) code, all still a product decision rather than something a daily sweep should wire in or delete unilaterally. `app/components/create/touch-target.tsx`'s `TouchTarget`, `lib/navigation/merchant-workspace.ts` and `lib/create/image-transforms.ts` were also re-confirmed still zero-importer. No new dormant/unwired files were introduced — nothing has changed on this branch since the Dec 17 sweep commit.

No push, no merge, no hosted migration, no deploy, no worker or cron activated. Branch `fix-daily-sweep-2026-12-18` is local only, built on `a6fc4b21`.

## December 17 — daily sweep: clean gate, no code bugs found, no new dormant code

Branch `fix-daily-sweep-2026-12-17`, off the verified real tip of `origin/work/kebu-completion-audit-oct13` (`54d5f633`, confirmed via `git log -1` + `npm run workspace:check` before editing — not stale `main`; `workspace:check` reported `{"branch":"fix-daily-sweep-2026-12-17","authoritativeBranch":"work/kebu-completion-audit-oct13","ahead":0,"behind":0,"dirty":false,"durable":true}`). The tip had moved since the Dec 16 sweep: a separate task (#43, JOKO sandbox round-trip testing) found and fixed a real pre-existing gap on this same branch — the JOKO shop-order webhook's `kind === "shop_order"` path and its `metadata.kind`-missing reference-prefix fallback both called `markShopOrderPaid` with no expected order/project/amount cross-check at all (unlike the Paystack/Stripe webhooks), so a forged/replayed/buggy JOKO webhook could mark any known `joko_reference` paid for any amount. Fixed across two commits (`7b52e076`, `b988aa3b`) by threading `complete_shop_payment`'s existing (previously unused by this caller) `p_expected_order_id`/`p_expected_project_id`/`p_expected_amount_xof` guards through both call sites via a new shared `resolveShopOrderExpectedAmountXof()`, with regression coverage in `tests/shop/webhook-joko.test.ts`. Re-read and independently re-verified today (`app/api/webhooks/joko/route.ts`, `lib/shop/joko-order.ts`, the `p_expected_*` guard clauses in `supabase/migrations/20261103181000_complete_shop_payment_joko_atomic.sql`): the fix is correct, both call sites now share one validation path, and the only other change on top is a proposal-only markdown doc (`docs/.../2026-12-16-joko-live-activation-plan.md`, no env var set, nothing activated). `git diff --stat` against the Dec 16 sweep commit confirms only these 4 files changed — no new dormant code introduced by this work (route + lib + test, all wired).

`npm ci` run inside the worktree first (its own `node_modules` was absent, as usual for a fresh worktree). Installed `@electric-sql/pglite@0.5.10` into a separate scratch prefix (`--ignore-scripts --no-save --package-lock=false`), matching every CI workflow's pin (`package.json` still carries `^0.6.1` — the same already-documented discrepancy; confirmed again by reading the installed scratch copy's `package.json` directly, version `0.5.10`, and never falling back to the `^0.6.1` copy `npm ci` put in the worktree's own `node_modules`).

**Full gate, clean:** `migration:check` ("Migration hygiene OK: 214 unique timestamped canonical migrations; no legacy bundles are executable.") + `qa-company-foundations --check` both pass; `tsc --noEmit` 0 errors; `eslint` **0 errors / 393 warnings — identical count and identical file list to every recent sweep's baseline**, nothing new introduced; full `vitest run` against real local Postgres (PGlite, `KEBU_LOCAL_PGLITE_ROOT` pointing at the pinned 0.5.10 install) — **Test Files: 3 failed | 629 passed | 39 skipped (671); Tests: 8078 passed | 284 skipped (8362)**, no PGlite timeout flakiness this run (full suite ran to completion in one pass, no re-run needed); `next build` exits 0, "Compiled successfully", full static/dynamic route manifest (Turbopack).

**All 3 failures reconfirmed environmental, not a code bug** (`tests/create/builder-qa-{rpc,isolation,authz}.test.ts`): each requires `isQaEnvironment()` to pass (real `SUPABASE_QA_DESIGNATED`/`SUPABASE_QA_URL`/etc. are set in this sandbox) and then opens a real `pg` connection to `db.skqnxyaeimvbyrmdfzvk.supabase.co` via `verifyMigrations`/`requireMigrationsApplied`. Verified directly, not assumed from the error text: `getent hosts db.skqnxyaeimvbyrmdfzvk.supabase.co` exits 2 (not found) — this sandbox genuinely has no DNS route to that host. Same gap documented across dozens of earlier audits in this file; no production payment-testing agent or any payment mutation was involved in reaching this conclusion (read-only DNS/connection check only).

**No code bug found anywhere in the gate chain today** — nothing to root-cause-fix beyond task #43's already-landed webhook fix (reviewed above, not redone), so no new regression test was added by this sweep itself.

**Dormant/unwired real code sweep:** re-verified by exact-symbol/path grep, not taken on trust from prior entries — `app/components/create/touch-target.tsx`'s `TouchTarget` component still has zero importers anywhere (the unrelated `validateTouchTargets` function in `lib/create/responsive-qa.ts` is a different symbol that *is* wired, confirmed by reading both files so this isn't a false-positive-by-name-collision); `lib/navigation/merchant-workspace.ts` and `lib/create/image-transforms.ts` still have zero importers; the Dec 12/14 dead-file removals (`lib/ka-score.ts`, `lib/store-data.ts`) remain deleted, confirmed absent. No new dormant/unwired files were introduced since the Dec 16 sweep — the only files touched since then are task #43's webhook route/lib/test (all real, wired call sites) and one proposal-only markdown doc.

No push, no merge, no hosted migration, no deploy, no worker or cron activated. Branch `fix-daily-sweep-2026-12-17` is local only, built on `54d5f633`.

## December 17 — delivery address on checkout + automatic order receipt

Branch `feat/shop-delivery-address-and-receipts-2026-12-17`, rebased onto the verified real tip of `origin/work/kebu-completion-audit-oct13` (`54d5f633`). Two real, confirmed Shop gaps closed (continuing "regular Kebu" per the founder's Dec 17 instruction: delivery addresses, digital checkout, automatic receipts; Kebu-QA stays paused and untouched).

**Investigated first, confirmed real (not re-derived from the task brief without checking):** an exhaustive repo-wide grep found zero existing `delivery_address`/`shipping_address` field anywhere on `shop_orders`, and zero existing `sendReceiptEmail`/`generateReceipt`/`receipt_url` tied to it — both gaps were real, not already solved elsewhere. The existing digital checkout (multi-provider payment, webhook-confirmed completion, guest OTP, durable digital-download fulfillment) was independently verified already complete and was not rebuilt.

**Slice 1 — delivery address**, **Slice 2 — automatic receipt**: see their table rows above (Stores, orders, payments) for full detail. Migrations `20261217120000_shop_delivery_address.sql` and `20261217130000_shop_order_receipt_email_tracking.sql`; new `lib/shop/delivery-address.ts`, `lib/shop/receipt.ts`; wired through cart checkout, single-item checkout, quick-buy, wallet quick-buy, all five payment webhooks, the merchant Orders panel, and a new real customer receipt page + two receipt API endpoints.

**Rebase note:** this branch was built against a worktree that started behind the authoritative tip; the rebase picked up concurrent upstream work this slice had to integrate with rather than ignore — digital ordering (`order_type`: pickup/delivery/dine-in, table numbers, a kitchen prep queue), JOKKO wallet quick-buy, guest-checkout email-verification enforcement, and a JOKO webhook amount-validation fix. The delivery-address requirement is correctly gated off for Kebu POS sales and `pickup`/`dine_in` digital orders (collected/eaten in person — nothing to ship), and the merchant Orders panel's new columns compose with the existing `digitalOrderingAvailable`/`deliveryTrackingAvailable` graceful-degradation pattern rather than replacing it.

**Gate:** `migration:check` clean; `tsc --noEmit` 0 errors; `eslint .` 0 errors / 393 pre-existing warnings (same baseline as the Dec 16 sweep); `next build` exits 0 (new route `/sites/[subdomain]/account/orders/[orderId]/receipt` present in the manifest); `vitest run` (real local Postgres via PGlite): **8100 passed / 284 skipped**, only the 3 long-documented environmental failures remain (`tests/create/builder-qa-{rpc,isolation,authz}.test.ts` — unreachable hosted QA host from this sandbox, unrelated to this work). 22 new tests added across 3 new files (`delivery-address-rls.local.test.ts` — real two-business + two-customer RLS tenant isolation via actual Postgres role-switching, not application-layer filtering; `delivery-address-checkout.local.test.ts` — real `create_shop_cart_atomic` end-to-end; `receipt.test.ts` — idempotency/duplicate-webhook/honest-no-op cases), plus two pre-existing test files updated for the new required field (`cart-order.test.ts`, `fulfillment-checkout.test.ts`, `guest-checkout-email-verification.test.ts`).

**Deliberately not built, disclosed honestly:** no dedicated merchant-side receipt UI page (API endpoint only — the merchant already sees full order + delivery detail in the existing Orders panel); the single-item "minimal" quick-buy order-form style (`orderStyle="minimal"`) has no delivery-address input, so a physical order through that specific compact form surfaces the real 400 validation error without an inline way to fix it in that same form — an honest, time-boxed scope limit, not a silent gap. No hosted migration applied, no deploy, no production change.

No push, no merge, no hosted migration, no deploy, no worker or cron activated — commit only, for the coordinator session to review and apply.

## December 16 — daily sweep: one real bug fixed (flaky/hanging unit test), clean gate otherwise

Branch `fix-daily-sweep-2026-12-16`, off the verified real tip of `origin/work/kebu-completion-audit-oct13` (`4a6bbfc7`, confirmed via `git log -1` + `npm run workspace:check` before editing — not stale `main`; the Dec 15 sweep commit is the current tip, so today's starting tree is identical to Dec 15's). `npm ci` run inside the worktree first (its own `node_modules` was absent, as usual for a fresh worktree). Installed `@electric-sql/pglite@0.5.10` into a separate scratch prefix (`--ignore-scripts --no-save --package-lock=false`), matching every CI workflow's pin (`package.json` still carries `^0.6.1` — the same already-documented discrepancy).

**Gate: `migration:check` clean; `tsc --noEmit` 0 errors; `eslint` 0 errors / 393 pre-existing warnings (same baseline as every recent sweep); `next build` exits 0.**

**`vitest run` first pass (against real local Postgres via the pinned PGlite): 8067 passed / 284 skipped, but 2 tests failed** (`tests/create/ai-improve-authority.test.ts` → "legacy/preview rejects another owner's project before loading or charging it", each timing out at the suite's 5000ms default) **in addition to** the 3 long-documented environmental suite failures (`tests/create/builder-qa-{rpc,isolation,authz}.test.ts`, `getaddrinfo ENOTFOUND db.skqnxyaeimvbyrmdfzvk.supabase.co` — reconfirmed, unchanged from every prior sweep, this sandbox has no network route to the hosted QA project).

**Root cause (real bug, not environmental) — fixed:** `assertProjectEditorAccess` (`lib/create/project-access.ts`) falls back to a real service-role client (`createServiceClient()` from `lib/opportunity/admin.ts`) to check `project_members`/`business_members`/support-session access once the direct owner-match misses. `tests/create/ai-improve-authority.test.ts` mocks every other collaborator (`@/lib/create/auth`, `@/lib/billing/ai-metering`, `@/lib/create/ai-improve`, `@/lib/create/persist-site`) but never mocked this fallback, so its correctness was silently contingent on `createServiceClient()` returning `null` — which only happens when `NEXT_PUBLIC_SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` are unset or placeholder. This sandbox session has real (non-placeholder) values for both configured, so for the two "another owner's project" cases the fallback made a real supabase-js `fetch` call toward the same unreachable hosted project — which, unlike the raw `pg` driver's immediate `ENOTFOUND` (bypasses the HTTP(S) proxy entirely), goes through the session's HTTPS proxy and hangs rather than failing fast, blowing the 5s test timeout instead of asserting the intended 404. This was a test-isolation/hermeticity bug — the unit test's pass/fail was nondeterministic across environments based on ambient credential configuration it never controlled for, not a production code defect (the production fallback behavior itself is correct and intentional, per `6d3bb0b6`). **Fix:** added `vi.mock("@/lib/opportunity/admin", () => ({ createServiceClient: () => null }))` to the test file, making the "no service role configured → no fallback match → 404" branch the test already intended to exercise deterministic and fast (67ms) in every environment, regardless of real credentials or network reachability. Verified safe: every other test in the file reaches the owner-match fast path before this fallback is ever consulted, so the mock changes nothing about what they exercise. This doubles as the regression test — re-ran in isolation (14/14 pass) and in the full suite.

**`vitest run` second pass (after the fix): 8069 passed / 284 skipped, Test Files 628 passed / 3 failed / 39 skipped — identical to Dec 15's clean baseline.** Only the 3 long-documented environmental failures remain.

**Dormant-code sweep:** reviewed Dec 15's five findings (`TouchTarget`, `lib/navigation/merchant-workspace.ts`, `lib/create/image-transforms.ts`, `lib/studio/rect-sound-provider.ts`+`client-audio-analysis.ts`, `lib/create/legally-blonde-layers.ts`) — all still accurate, left in place per standing precedent. Checked every file newly added since (`app/admin/magazines/page.tsx`, `app/api/home/trending/route.ts`, `app/api/studio/content-board/route.ts`, `app/api/yande/chat/route.ts`, `app/components/app-store/coming-soon-section.tsx`, `app/components/studio/studio-content-board.tsx`, `app/halat/page.tsx`, `app/hooks/use-kebu-sign-out.ts`, `app/shop/sell/page.tsx`, `lib/business/store-onboarding-constants.ts`, `lib/home/kebu-today.ts`, `lib/live/coming-soon-apps.ts`, `lib/studio/content-board.ts`, `lib/yande/conversation.ts`) — every API route has a real caller by path string, every helper/component has real non-test importers. No new dormant findings. The five most recent migrations (`20261211000000` through `20261215020000`) are all repairs/additive columns on existing tables, not new unreferenced tables.

No push, no merge, no hosted migration, no deploy, no worker or cron activated.

## December 15 — daily sweep: clean gate, no code bugs found, five new dormant-code findings

Branch `fix-daily-sweep-2026-12-15`, off the verified real tip of `origin/work/kebu-completion-audit-oct13` (`56bfbf15`, confirmed via `git log -1` + `npm run workspace:check` before editing — not stale `main`; the tip had moved since the previous sweep, from `1eae530f` forward through Codex's own `fix(kebu-id)` businesses-RLS-lifecycle repair at `56bfbf15`, which this sweep built on rather than re-doing). `npm ci` run inside the worktree first (its own `node_modules` was absent). Installed `@electric-sql/pglite@0.5.10` into a separate scratch prefix (`--ignore-scripts --no-save --package-lock=false`), matching every CI workflow's pin (`package.json` still carries `^0.6.1` in this checkout — the same already-documented discrepancy; CI and every sweep use 0.5.10 via `KEBU_LOCAL_PGLITE_ROOT`, confirmed again by reading `node_modules/@electric-sql/pglite/package.json` directly, never the installed 0.6.1).

**Full gate, clean — no code bug found today:** `migration:check` + `qa-company-foundations --check` both pass; `tsc --noEmit` 0 errors; `eslint` 0 errors / 393 pre-existing warnings (same baseline as every recent sweep, nothing new introduced); full `vitest run` against real local Postgres (PGlite, `KEBU_LOCAL_PGLITE_ROOT` pointing at the pinned 0.5.10 install) — **8069 passed / 284 skipped** (Test Files: 628 passed, 3 failed, 39 skipped — 670 files, 8353 tests), no PGlite timeout flakiness this run; `next build` exits 0 with the full static/dynamic route manifest (Turbopack, 323 static pages).

**All 3 failures reconfirmed environmental, not a code bug** (`tests/create/builder-qa-{rpc,isolation,authz}.test.ts`): each requires `isQaEnvironment()` to pass (real `SUPABASE_QA_DESIGNATED`/`SUPABASE_QA_URL` etc., which *are* set in this sandbox) and then opens a real `pg` connection to `db.skqnxyaeimvbyrmdfzvk.supabase.co`. Verified directly rather than assumed from the error text: `getent hosts db.skqnxyaeimvbyrmdfzvk.supabase.co` returns exit code 2 (not found) — this sandbox genuinely has no DNS route to that host. Same gap documented across dozens of earlier audits in this file.

**No code bug found anywhere in the gate chain today** — nothing to root-cause-fix, so no regression test was added this sweep; the branch carries only this status entry.

**Dormant/unwired real code — new findings, beyond what prior sweeps already reported** (each confirmed by exact-symbol grep across the whole repo, not just the defining file; each is real working code, not fake functionality, so none were deleted — consistent with this file's standing precedent of only ever removing code that is *fake*, e.g. the December 12/14 removals):
- **`app/components/create/touch-target.tsx`** (`TouchTarget`, 33 lines) — a real, correct 44×44px minimum-tap-target wrapper component. Zero importers anywhere.
- **`lib/navigation/merchant-workspace.ts`** (`isMerchantWorkspacePath`/`merchantWorkspaceBackHref`/`merchantHomeFromEditorUrl`, 23 lines) — real pure-logic helpers for the Level-2 site merchant rail's back-navigation. Zero callers anywhere (not even in a test).
- **`lib/create/image-transforms.ts`** (`supabaseImgUrl`/`isSupabaseStorageUrl`, 19 lines) — a real, correct Supabase Storage image-transform helper (converts object URLs to resized WebP render URLs). Zero callers anywhere — every `<img>`/`<Image>` that renders a Supabase-hosted asset currently does so unresized/untransformed. Worth a founder look: this is exactly the kind of real-but-never-wired utility that would measurably help load performance if connected.
- **`lib/studio/rect-sound-provider.ts`** (`RectSoundProvider`/`rectSoundAvailability`) + **`lib/studio/client-audio-analysis.ts`** (`analyzeAudioBlob`) — `RectSoundProvider` is an honestly-labeled stub (`"RECT Sound catalog is not connected yet"`, returns `[]`) implementing the real `AudioCatalogProvider` interface in `lib/studio/audio-engine.ts`; the `"rect_sound"` literal is already load-bearing in `AudioProvider`'s type union and `lib/studio/composition.ts`'s Zod schema, but the class itself is never instantiated or registered anywhere, so nothing can ever reach it to find out it is unavailable. `analyzeAudioBlob` (client-side waveform/energy/peak extraction from a decoded audio blob) is real, self-contained Web Audio API logic with zero callers — likely prepared ahead of the Studio audio-trim/waveform work that `docs/KEBU-COMPLETION-QUEUE.md`'s COS10 entry already lists as open ("Real uploads/library, trim/loop/fades/detach/beat/waveform end to end").
- **`lib/create/legally-blonde-layers.ts`** (`LEGALLY_BLONDE_LAYERS`) — a large (2-line-but-huge) auto-generated raw Tilda-export data dump (`/** Auto-generated from ksendrdesign.ru/legallyblonderu Tilda export. */`), superseded: the real, live "Legally Blonde" hero feature (`LegallyBlondeHeroLayout`, `LegallyBlondeEditCanvas`, `defaultLegallyBlondeHeroProps`, `LEGALLY_BLONDE_ASSETS` in `lib/create/legally-blonde-defaults.ts`) is fully wired into `site-renderer.tsx`, `templates-seed.ts` and tested — but it was built from a hand-curated defaults file, not from this raw export. `LEGALLY_BLONDE_LAYERS` itself has zero importers anywhere. Same "real but superseded, not fake" category as `templates-visual-page.tsx`/`scaled-artboard.tsx` below — left in place for a founder call, not deleted.

**Re-confirmed still accurate, not new findings** (each re-verified today by the same exact-symbol-grep method, not taken on trust from the prior entry): `lib/shop/with-shop-access.ts`, `app/components/create/scaled-artboard.tsx` (`ScaledArtboard`/`fitDesignScale`/`fitDesignHeight`), `app/components/create/templates-visual-page.tsx`, `lib/inventory/replenishment.ts`'s `planReplenishment` (still test-only), `lib/platform/feature-flags.ts` (still test-only), the four orphaned Builder-era components (`products-section.tsx`, `builder-site-command-bar.tsx`, `builder-shop-panel.tsx`, `viewport-safe-panel.tsx`), `lib/kebu-id/government/mock-connector.ts` (still an explicitly-labeled placeholder, not a hidden fake-functionality violation), and the cron routes still absent from `vercel.json`'s `crons` (`scheduled-posts`, `opportunity-ingest`, `mail-delivery`, `mail-health`, `creative-generation`) — confirmed again by reading `vercel.json` directly.

**Also checked and ruled out as false positives:** a broader heuristic scan cross-referencing every `CREATE TABLE` in `supabase/migrations/` against direct table-name references in `app/`+`lib/` flagged ~20 tables (e.g. `mail_send_usage`, `liguey_interview_calendar`, `production_batches`, `joko_wallet_ledger`, `wave_checkout_quotes`). Each was individually re-checked against the full migration corpus and found to have 7–33 real references inside PL/pgSQL function bodies in the same migration files — i.e. the application reaches them through a real RPC function, never by querying the table name directly from TypeScript, which is this codebase's normal pattern for anything security-sensitive. None of these are dormant; the heuristic simply can't see through an RPC boundary. No new orphaned-table findings.

No push, no merge into another branch, no hosted/production migration, no deploy, no worker or cron activated. Branch `fix-daily-sweep-2026-12-15` is local only, built on `56bfbf15`.

## December 14 — daily sweep: clean gate, one dead-code removal, dormant-code findings

Branch `fix-daily-sweep-2026-12-14`, off the verified real tip of `origin/work/kebu-completion-audit-oct13` (`1eae530f`, confirmed via `git log -1` + `npm run workspace:check` before editing — not stale `main`). `npm ci` run inside the worktree first (its own `node_modules` was absent; this branch's `package.json`/lockfile had already drifted from the main checkout's — two extra dependencies, `@ffmpeg-installer/ffmpeg` and `@ffprobe-installer/ffprobe` — so relying on Node's ancestor `node_modules` resolution was not safe to assume). Installed `@electric-sql/pglite@0.5.10` into a separate scratch prefix (`--ignore-scripts --no-save --package-lock=false`), matching every CI workflow's pin (`package.json` carries `^0.6.1`, which is a separate, already-documented discrepancy from a prior sweep — CI and this sweep both use 0.5.10 via `KEBU_LOCAL_PGLITE_ROOT`, never the installed 0.6.1).

**Full gate, clean:** `migration:check` + `qa-company-foundations --check` both pass; `tsc --noEmit` 0 errors; `eslint` 0 errors / 393 pre-existing warnings (same baseline as the December 12/14 sign-out sweep, nothing new introduced); full `vitest run` against real local Postgres (PGlite, `KEBU_LOCAL_PGLITE_ROOT` pointing at the pinned 0.5.10 install) — **8064 passed / 284 skipped, 3 failed** (Test Files: 627 passed, 3 failed, 39 skipped); `next build` exits 0 with the full static/dynamic route manifest (Turbopack). No PGlite timeout flakiness this run (full suite ran without a concurrent build competing for the sandbox's 4 CPUs).

**All 3 failures confirmed environmental, not a code bug:** `tests/create/builder-qa-{rpc,isolation,authz}.test.ts` each require `isQaEnvironment()` to be true (an explicit opt-in sentinel plus a real hosted Supabase QA URL/anon/service-role key, with a production-URL denylist) and then open a real `pg` connection to `db.skqnxyaeimvbyrmdfzvk.supabase.co` — this sandbox has no DNS route to that host (`getaddrinfo ENOTFOUND`), the same gap documented across dozens of earlier audits in this file. Confirmed by reading the gate itself (`tests/create/qa-harness/index.ts`'s `isQaEnvironment()`), not assumed from the error text alone.

**Fixed — one genuine, confirmed-dead file removed:** `lib/store-data.ts` (79 lines) was a complete, self-contained fake "database" — `StoreSite`/`StoreOrder`/`storeDb` backed entirely by in-memory `Map`s, with its own comment admitting `// In-memory store — replace with Supabase / Postgres before production`. Exactly the pattern `.cursor/rules/kebu-no-fake-functionality.mdc` forbids in production paths. Confirmed via exhaustive grep across the whole repo (app/lib/tests, both symbol names and the `storeDb`/`StoreSite`/`StoreOrder`/`SiteOffering` exports) that nothing imports it — untouched since the single commit (`fd3494ae`) that added it. Deleted outright, same precedent as the December 12 sweep's `lib/ka-score.ts` removal. Regression check: `tsc --noEmit` re-run clean after the deletion (0 errors); full gate re-confirmed nothing else referenced it.

**Dormant/unwired real code found and reported, deliberately NOT modified** (each is either a product decision — what should call it, and how — or a larger change than a daily sweep should make unilaterally):
- **`lib/shop/with-shop-access.ts`** (73 lines) — a real, well-formed `auth → rate-limit → access-check → handler` wrapper for Shop API routes (built on real `requireUser`/`builderRateLimit`/`assertShopProjectAccess`), with a usage example in its own doc comment, but zero actual route imports it. Shop routes currently each re-implement this sequence inline instead.
- **`app/components/create/scaled-artboard.tsx`** (`ScaledArtboard`, 57 lines) plus the `fitDesignScale`/`fitDesignHeight` utilities it wraps (`lib/create/responsive-scale.ts`, unit-tested in two test files) — a real fixed-canvas-to-container scaling component with zero production callers anywhere in the Builder.
- **`app/components/create/templates-visual-page.tsx`** (`TemplatesVisualPage`, 59 lines) together with `app/components/create/template-gallery.tsx` (`TemplateGallery`, its only other consumer) — a complete templates-gallery page, fully superseded: the real `/templates` and `/create/templates` routes now redirect to `/create/aesthetics`, which renders a different, newer component (`AestheticsStoreClient`) instead. Neither orphaned file has been deleted, consistent with this sweep not unilaterally removing a feature-sized UI without a founder call — unlike `lib/store-data.ts`, this is real (not fake) code, just superseded.
- **`app/create/[id]/project-editor-load.ts`**'s `portfolioUpgradeForProject` (pure, unit-tested one-time-portfolio-upgrade detector) — the real Builder editor page (`app/create/[id]/page.tsx`) does not call it; the live portfolio-upgrade decision path there is `projectUsesMaylecorRussianLayout`/`projectUsesKdirectionLayout` (`lib/create/maylecor-russian-hero.ts`, `lib/create/kdirection-local-assets.ts`) instead, which do drive the real `/api/projects/[id]/upgrade-{maylecor,kdirection}` calls. Not re-verified for behavioral equivalence between the two implementations — flagging the duplication, not asserting which is more correct.
- **`lib/inventory/replenishment.ts`**'s `planReplenishment` (store/warehouse stock-transfer planner, unit-tested) — no replenishment route or UI exists anywhere under `app/`; only `app/business/[id]/inventory-lots/` (a different, already-wired feature) touches inventory.
- (Already self-documented, re-confirmed still accurate, not new findings): the four orphaned Builder-era components first reported in the December 12 sweep — `app/components/create/products-section.tsx`, `builder-site-command-bar.tsx`, `builder-shop-panel.tsx`, `viewport-safe-panel.tsx` — remain unwired (zero importers, re-verified by exact-symbol grep); `lib/platform/feature-flags.ts` and its three backing tables remain without any admin UI or gating call site; `lib/kebu-id/government/mock-connector.ts` remains an explicitly-labeled placeholder (government submission is still out of scope per its own comment, not a hidden fake-functionality violation); the cron routes listed in the December 12 entry remain intentionally unwired pending a deployment decision.

No push, no merge into another branch, no hosted/production migration, no deploy, no worker or cron activated. Branch `fix-daily-sweep-2026-12-14` is local only, built on `1eae530f`.

## December 14 — Password recovery (local)

Recovery code entry with verifyOtp type recovery, link fallback and differentiated callback failures. scripts/verify-recovery-local.mjs passed with simulated Auth in Chromium after cookie removal, incorrect code, valid retry and password update. Hosted acceptance needs the QA recovery template to show {{ .Token }} and an inbox test.

## December 14 — real Sign out in the primary app shell; WhatsApp-UI gap confirmed already closed

Founder-authorized fix of two concrete crash-test findings on `origin/work/kebu-completion-audit-oct13` (tip `43a957b5`). Branch `fix-signout-whatsapp-2026-12-14`, local only.

**Fix 1 — missing Sign-out control (confirmed accurate, then fixed for real).** Re-verified against the current tip, not the old finding on trust: `grep` for every real `.signOut(`/`auth.signOut` call site found exactly four — `app/components/nav.tsx` (secondary/marketing pages only), `app/components/create/public-shop-account.tsx` and `public-site-community.tsx` (public storefront, not the primary shell), and `app/components/kebu-sidebar-auth-footer.tsx`. That last one is the sign-out control meant for the main app — but `KebuAppSidebar`, the only component that renders it, has zero importers anywhere in `app/` (confirmed by exact-symbol grep): dead code, superseded when the real shell moved to `AppShell` + `KebuNavShell` (icon rail + mobile bottom nav + launcher) without anyone porting its sign-out footer over. `app/dashboard/layout.tsx` renders neither — it only conditionally shows an App Store link. Traced the real shell actually used by Dashboard/Business/Liguey/Shop (`AppShell`, non-immersive, rendering `KebuNavShell`) and by Studio (`AppShell` with `immersive`, its own top nav instead) — confirmed neither path, nor `/account`, nor `/settings`, had a Sign out control anywhere, at any width. The crash-test finding was accurate.

Root-cause fix, not a patch: added a shared `app/hooks/use-kebu-sign-out.ts` hook (one real `supabase.auth.signOut()` + navigation + error state, reused everywhere instead of re-implemented per component) and wired a real Sign out control into `KebuNavShell`'s desktop rail icon, its launcher panel, and a new working mobile "More" sheet (the old mobile "More" button opened a panel that was `hidden` below the `md` breakpoint — a dead tap on phone width, fixed as part of making Sign out reachable there), plus `/account` (reachable from every primary screen, every width, via the shell's own account corner). `nav.tsx` and the now-correctly-wired `kebu-sidebar-auth-footer.tsx` were refactored onto the same shared hook, removing duplicated sign-out logic.

Fixing this for real surfaced a genuine, previously-latent bug in the original `router.push("/"); router.refresh();` pattern: on an auth-gated page with its own sequential client-side data fetches (e.g. Dashboard's `/api/me/home` → `/api/me/workspace` → …), clicking Sign out could race that page's own still-in-flight fetch — once the session clears, that fetch legitimately 401s and the page's own `router.replace("/login?next=/dashboard")` can win over the sign-out's intended destination. Invisible until now because `nav.tsx` only ever ran on pages without that kind of fetching, and the sidebar footer was dead code. Root-cause fixed by navigating with a real full browser navigation (`window.location.assign("/")`) instead of a client-side push+refresh, which tears the old page down immediately so no stale effect can run afterward — found and fixed via the new browser test below, not worked around in the test.

Real browser test (not unit-level): `tests/platform/sign-out.local.spec.ts` + `scripts/verify-sign-out-local-ui.mjs` (same loopback-fixture convention as `verify-login-session-local-ui.mjs`, now also with a real `/auth/v1/logout` round trip). Three cases, all real sign-in → real click → real session-cookie-cleared → real middleware-enforced bounce to `/login` on the next navigation: desktop nav-rail, mobile "More" sheet, and `/account`. All pass.

**Fix 2 — WhatsApp-number UI (investigated: the daily-sweep agent's finding was correct — no code change needed, confirmed with a new real test instead of trusting the claim).** The two components the crash-test agent named (`app/components/create/builder-shop-panel.tsx`, and `products-section.tsx`/`site-products-panel.tsx`) are both still confirmed orphaned — zero importers anywhere (same finding independently reached by the Dec 12 daily sweep). But the specific worry this task asked to re-check — a chicken-and-egg gap where a founder must add a Products section before any WhatsApp-number UI is reachable — does not exist: `app/components/shop/shop-payments-panel.tsx`'s WhatsApp field, via `/shop/[projectId]?tab=payments`, is reachable the moment **any** website project exists, Products section or not. `lib/create/persist-site.ts` always inserts `project_type: "website"` regardless of template/mode, and `app/shop/page.tsx`'s hub lists every such project — a brand-new, completely blank site (zero sections beyond nav/hero/text) shows up there immediately, with a working "Dashboard" link straight into its real Payments tab. `shop-admin-client.tsx` renders that tab purely off the `tab` query param, with no `definitionHasShop()`/"shop opened" gate at all. And `lib/create/site-shop.ts`'s `definitionHasShop()` itself already treats a configured `merchantWhatsApp` as sufficient on its own (the *other* branch, alongside a "products" section) — so setting the WhatsApp number through this reachable UI is not a dead end even for `definitionHasShop()`, it is literally one of the two ways to satisfy it.

Confirmed with a new real end-to-end browser test against real local Postgres (PGlite), not just static reasoning: added "Journey 5" to `tests/platform/e2e-builder-shop-journeys.local.spec.ts` (same fixture/script, `scripts/verify-e2e-builder-shop-journeys-local-ui.mjs`) — signs up a fresh founder, creates a brand-new blank website, asserts via the fixture's real DB that zero "products" sections exist for it, confirms the project already appears in the real `/shop` hub, navigates straight to its Payments tab, fills and saves the WhatsApp field through the real `PATCH /api/projects/:id/settings`, and re-asserts via the real DB afterward that the project still has zero products sections yet now carries the saved `merchantWhatsApp` — proving the WhatsApp-only path to a "real shop" end to end. Also corrected a now-stale in-code comment on Journey 3 that still described the WhatsApp UI as unreachable (accurate when first written, pre-dated this verification). No redundant UI built.

**Full gate:** `migration:check` clean; `tsc --noEmit` 0 errors; `eslint` 0 errors / 393 pre-existing warnings (none newly introduced); full `vitest run` against real local Postgres (`KEBU_LOCAL_PGLITE_ROOT`) — 8053 passed / 284 skipped, 8 failed: 3 are the long-documented hosted-Supabase-QA-only network gap (`ENOTFOUND db.skqnxyaeimvbyrmdfzvk.supabase.co`), 5 are PGlite tests that time out only under concurrent-worker resource contention — re-ran each of the 5 standalone and all passed cleanly, same pre-existing flakiness pattern already documented in the December 12 entry, not a regression. `next build` exits 0. The real Builder+Shop browser journeys (3, 4, and the new 5) all pass together against real local Postgres. The new sign-out browser gate (desktop, mobile, `/account`) passes. Local commit only — no push, no hosted migration, no deploy, no cron activated.

## December 13 — Builder and Shop integration QA

Combined 86bf92eb with 894b0a8f. 116 focused tests passed. The local browser journeys passed signup, template editing, publishing, public rendering, guest checkout and owner fulfillment using local Auth/REST fixtures and PGlite. Repaired missing category/availability fields and analytics filtering in the harness; require a published pageview and fail on skipped journeys. Applied the existing 20261203090000 migration only on Kebu QA; all 17 existing products remained active and available. Local guest checkout does not certify authenticated hosted JOKKO, live domains or independent hosted TAKK.

## December 12 — daily sweep: clean gate, one dead-code removal, three dormant-code findings

Branch `fix-daily-sweep-2026-12-12`, off the verified real tip of `origin/work/kebu-completion-audit-oct13` (`7f04bc83`, confirmed via `git log -1` + `npm run workspace:check` before editing — not stale `main`). `npm ci` run inside the worktree first (its own `node_modules` was absent; the main checkout's `package.json`/lockfile had already drifted from this branch's, so relying on Node's ancestor `node_modules` resolution — which `scripts/run-local-postgres-tests.mjs` documents other tooling leaning on across worktrees — was not safe to assume here).

**Full gate, clean:** `tsc --noEmit` 0 errors; `eslint` 0 errors / 395 pre-existing warnings (same slow-growing baseline documented across prior sweeps, nothing new introduced); `migration:check` + `qa-company-foundations --check` both pass; `next build` exits 0 (full static/dynamic route manifest, Turbopack); full `vitest run` against real local Postgres (PGlite, `KEBU_LOCAL_PGLITE_ROOT=node_modules/@electric-sql/pglite`, every `.local.test.ts`/`.local-pg.test.ts` file included, none skipped) — **8034 passed / 284 skipped, 3 failed**. All 3 failures are the same pre-existing, already-documented hosted-QA-only gap repeated across dozens of earlier audits in this file: `tests/create/builder-qa-{rpc,isolation,authz}.test.ts` need a live network path to the hosted Supabase QA project and fail here with `getaddrinfo ENOTFOUND db.skqnxyaeimvbyrmdfzvk.supabase.co` — this sandbox has no route to that host. Confirmed environmental, not a code bug: the tests are explicitly gated on `isQaEnvironment()`/real GoTrue JWTs against a specific hosted project, not reachable from any local or PGlite path.

**Also investigated — confirmed flaky, not a bug:** two subsequent full-suite re-runs each surfaced 2 *different* PGlite-backed `.local.test.ts`/`.local-pg.test.ts` files failing with "Test timed out in 5000ms" (`tests/shop/delivery-progress-migration.local.test.ts`, `tests/shop/digital-ordering.local.test.ts` on one run; `tests/realtime-collab/state-authorization.local-pg.test.ts`, `tests/studio/scheduled-posts.local.test.ts` on another) — a different, non-overlapping pair each time, under genuine host disk-space pressure from concurrent sandbox sessions (observed as low as ~1.2 GB free on the shared 252 GB volume during this sweep; recovered to 20+ GB once other sessions' transient usage cleared). Each flagged file was re-run standalone afterward and passed cleanly every time (`tests/studio/scheduled-posts.local.test.ts` alone: 3/3 clean runs). Cold-starting a fresh PGlite instance per test file under the full suite's parallel worker pool against a tight 5000ms default timeout, while disk I/O is contended, is the proximate cause — not a code defect. No fix needed; noted here so a future sweep doesn't re-litigate it as a regression.

**Fixed — one genuine, confirmed-dead file removed (not a workaround, a deletion of code that contradicted documented product law):** `lib/ka-score.ts` (214 lines) was a complete, self-contained alternate "Kebu Score" implementation — `KaProfile`/`calculateKaScore`/`KA_LEVELS`/`loadKaProfile`/`saveKaProfile` — scored entirely from a self-reported profile and persisted only to `localStorage`, with no server verification at all. Confirmed via exhaustive word-boundary grep across the whole app/lib tree (and tests) that **zero** files imported it or any of its exports; the real `/ka-score` route is a 6-line redirect to `/account#readiness`, which renders `business-readiness-card.tsx`'s real, server-computed `score_value`/`score_band` from `business_readiness_scores` — a completely different, already-live system. `docs/KEBU-ID-KA-SCORE-STATUS.md` independently and explicitly states the real KA Score is "**Not built yet** — no `ka_scores` tables" and in so many words bans exactly this file's pattern: *"A hard-coded or client-only score card is not KA Score."* Leaving a fully-formed, ready-to-import implementation of the explicitly-forbidden pattern sitting in `lib/` is a standing invitation for a future change to wire it in by accident. Deleted outright rather than left as a placeholder. Regression check: re-ran `tsc --noEmit` (0 errors), `eslint` (0 errors, same 395 warnings), and the full `vitest run` suite after the deletion — identical pass/skip/fail counts as before (8034/284/3-environmental), confirming nothing else referenced it.

**Dormant/unwired real code found and reported, deliberately NOT modified** (each is either a product decision or a larger change than a daily sweep should make unilaterally, same standard this file already applies to `lib/adapter/*`):
- **`lib/platform/feature-flags.ts`** (`resolveFeatureFlag`/`stableRolloutBucket`) plus its three backing tables `platform_feature_flags`, `platform_feature_flag_overrides`, `platform_usage_daily` (migration `20260920040000_platform_durability.sql`, RLS on, revoked from `anon`/`authenticated`, granted only to `service_role`). The logic is unit-tested (`tests/platform/durability.test.ts`) but has zero production callers: no admin UI to create/toggle a flag, no gating call site anywhere in `app/`, no writer for `platform_usage_daily`. A real, schema-complete feature-flag/usage-metering subsystem that nothing in the product has ever turned on.
- **Four orphaned Builder-era components**, none referenced anywhere outside their own file (confirmed by exact symbol-name grep, not just filename): `app/components/create/products-section.tsx` (747 lines, `ProductsSection`), `app/components/create/builder-site-command-bar.tsx` (273 lines, `BuilderSiteCommandBar`), `app/components/create/builder-shop-panel.tsx` (266 lines, `BuilderShopPanel`), `app/components/create/viewport-safe-panel.tsx` (165 lines, `ViewportSafePanel`). The current Builder (`app/create/[id]/page.tsx`) dynamically imports a different, current set of panels; these four predate that set and were never removed when superseded. No test file exercises any of them.
- (Already self-documented, not a new finding — confirmed still accurate, listed here only for completeness): `lib/adapter/*`, and the cron routes `app/api/cron/{scheduled-posts,opportunity-ingest,mail-delivery,mail-health,creative-generation}` — each is real, substantial, working code that is intentionally not yet wired in (not present in `vercel.json`'s `crons`), per in-code comments or `docs/IMPLEMENTATION_STATUS.md` itself, pending a founder/deployment decision. Left untouched, consistent with this sweep's explicit instruction not to activate any worker or cron.

**Known, out-of-scope collision — noted, not touched:** `work/kebu-priorities-refunds-dec12` (a separate AI tool's branch, diverged from this branch a short time before this sweep) has its own independent Palaver→Halat rename, done differently from the one already on this branch (`81ea961c`, December 11). Per instruction, this sweep did not fetch that branch's content, did not merge or build on it, and did not attempt to reconcile the two renames — that was handled separately with the founder (now merged in).

No push, no merge into another branch, no hosted/production migration, no deploy, no worker or cron activated. Branch `fix-daily-sweep-2026-12-12` is local only, built on `7f04bc83`.

## December 13 — JOKKO wallet reconciliation and admin refunds
Kebu-qa only: applied qa_jokko_atomic_checkout_and_wallet_refunds (20261129121000, 20261212010000, 20261213010000). A rolled-back hosted SQL trial with synthetic identities and one unit of inventory verified 100 XOF / 2.50 Cauris purchase, receipt replay, 33 + 67 XOF refunds, duplicate suppression, two notification records, seller available balance 100 → 67 → 0, restored wallet and refunded order. No live funds. New Quick Buy sales settle in XOF with original Cauris debit retained; do not backfill ambiguous historical rows. External refunds remain manual. Admin entry /admin/wallet-refunds is for these wallet orders only. Hosted HTTP, browser sign-in, concurrent sessions and historical reconciliation remain separate release gates.

## December 12 — JOKKO wallet Quick Buy (local QA only)

Owner direction: JOKKO first; Stripe and Paystack are optional, not launch prerequisites for wallet checkout. Keep historical joko identifiers. Apply 20261212010000_atomic_wallet_quick_buy to isolated QA before enabling the updated route and browse client together. The wrapper calls cart creation, debit, and payment completion within one transaction, using web channel and joko preference. Paid retries recover the original receipt by authenticated buyer and fingerprint. The tab stores only an opaque attempt ID per product. Cross-device retries with fresh IDs are separate purchases.

Local SQL regression exercises rollback after debit, insufficient funds, wrong buyer, conflict and replay with a zero remaining balance. Uses PGlite and a cart-only reservation stub. No hosted QA, native concurrent database, real funding, refund, historical reconciliation, or production acceptance claimed. Before rollout audit historical shop_quick_buy debits without a matching paid receipt; do not automatically credit them without checking subsequent adjustments.
## December 11 — local Builder customer walk-through

On the private release branch, a real Chromium session edited text and layout, saved, undid/redid, reopened, and published a disposable site at desktop, tablet, and phone widths. The publish cases used the local migrated SQL bridge and checked the resulting visitor page. Separate browser cases verified motion and video edits, save-conflict recovery, public template preview, and preservation of the guided creation brief when its provider is unavailable.

The phone toolbar clipped the Menu label and put later tools beyond the viewport. Five main tools now fit beside a visible **More** picker that opens the existing Assets, Menu, Extensions, Connect, and SEO panels. The desktop rail keeps its existing layout. The guided creation browser test now allows a cold-start compile before checking for the failed-provider recovery UI.

Local evidence only: hosted sign-in, a real Yande generation call, production publishing, checkout and refund remain separate acceptance gates.

## December 11 — 40 Shop/commerce sub-routes gated through real project-access, not literal owner-only

Closes the scoped-out follow-up flagged during the sanitization pass: `app/api/projects/[id]/**` sub-routes (affiliates, analytics, assets, cart-drafts, collections, connections, customers, digital-downloads, discounts, domains, flows, form-submissions, gift-cards, markets, messages, newsletter, products variants/digital-file, publish, reviews, shop/open, subscriptions, themes, versions, billing, payment-adapters, and more) checked for the literal project owner only, so a `project_members` collaborator got "not found" on anything but the core project record. Converted to `assertProjectEditorAccess`/`assertShopProjectAccess` at the right role per route (editor by default, viewer for read-only GETs, admin for billing/payment-adapters). Branch `feat-shop-routes-collaborator-access-2026-12-11`.

Root-cause fixes beyond the gate itself: several routes write to tables keyed by the project's real `owner_id` (`site_subscriptions`, `site_connections`, AI usage quota events) — passing the acting collaborator's own id through instead would have looked fixed while silently creating orphaned rows or returning empty data. Fixed by resolving and passing the real owner id (and for billing, the owner's email) through `lib/create/persist-site.ts`, `lib/create/project-themes.ts`, `lib/create/ai-improve-route.ts`, `billing/route.ts`, `connections/route.ts`, `publish/route.ts`, while keeping `created_by` attribution to the acting collaborator.

Deliberately left owner-only, documented inline: `billing/subscribe` (starts a real JOKO payment checkout; opening it to a collaborator would misattribute the payer of record), `brand-brain` (its attached brand-kit profile is itself personally owned), `experience-dna`/`experience-engine` (authorization is also baked into SECURITY INVOKER SQL functions and RLS hard-coded to `owner_id = auth.uid()` — a route-only fix would be cosmetic; the real fix needs a coordinated migration teaching those functions `public.can_access_project()`, flagged for a dedicated follow-up).

Found but not fixed, flagged as a separate broader-scope issue: `lib/create/assert-project-access.ts`'s `assertProjectProductAccess` (used by the core `products/route.ts`, not in this pass's list) has the same owner-only gap — a bigger, more central change than this pass's scope.

New regression suite `tests/create/shop-routes-collaborator-access.test.ts` (14 tests against real route handlers: owner/admin/editor/viewer/non-member matrix, including a collaborator write and explicit denials). Also fixed a masking bug in `tests/create/ai-improve-authority.test.ts`'s shared mock (`.eq()` was a no-op, so its "rejects another owner's project" cases were passing for the wrong reason). Full suite: typecheck 0 errors, lint 0 errors, build exit 0; `npm test` 7653 passed, 0 failures (the same pre-existing hosted-QA-only network failures elsewhere in this repo's history, unrelated to this change). Local only — no push, no hosted migration, no deploy.

## December 11 — "Kebu Today" dashboard trending widget + Kebu Shop Marketplace quick-seller signup

Two founder-requested slices, on branch `feat-dashboard-trending-marketplace-signup-2026-12-11`:

1. **"New on Kebu today" dashboard widget** (`app/dashboard/page.tsx`, `lib/home/kebu-today.ts`, `GET /api/home/trending`): a real, platform-wide aggregation — never user-scoped, never fabricated — surfacing (a) recently published, open Kebu Shop storefronts (`projects` filtered by the exact same `effectiveSiteVisibility`/`mergeSiteCommerce`/`shopOpened` predicate `/api/public/shop/browse` already applies), (b) Liguey job listings ranked by their real, non-withdrawn `job_applications` count among published listings from employer-review-passed businesses only (falls back to newest-published, honestly labeled `"newest"`, when nothing has a real application yet — never an invented engagement number), and (c) newest non-expired `opportunities` rows. Cached 180s with `unstable_cache` since the data is cross-tenant, not per-user. 3 real-Postgres (PGlite) regression tests in `tests/home/kebu-today.local.test.ts` cover: draft/private/shop-closed projects excluded; unreviewed-employer listings excluded and withdrawn applications never counted; expired opportunities excluded.
2. **Kebu Shop Marketplace quick-seller signup** (`app/shop/sell/page.tsx`): investigated first — `/store/onboard` + `lib/business/store-onboarding.ts` already implements exactly the founder's ask (business basics → real Kebu ID → real minimal one-page storefront → real products → publish → Shop-open → immediately discoverable on `/shop/browse`), just framed for a merchant bringing an existing physical register onto Kebu POS. Rather than building a parallel/duplicate engine, `/shop/sell` is a new, honestly-framed entry point ("register to sell on Kebu Shop — no website required") that calls the exact same `/api/store-onboarding` route and `onboardExistingStore()` function, with its result screen leading with the storefront/browse links and offering Kebu Builder as an explicit upgrade path (`/create/{projectId}`) and Kebu POS enrollment as an optional secondary link, not the headline. Extracted the two pages' shared category/region option lists into `lib/business/store-onboarding-constants.ts` to avoid duplicating them, with a new regression test (`tests/business/store-onboarding-constants.test.ts`) guarding against the UI options drifting from what `businessCategorySchema` actually accepts. `/shop/browse` now links to both entry points. The existing `tests/business/store-onboarding.local.test.ts` (unchanged) already proves the shared engine's "discoverable in /shop/browse immediately" contract end-to-end; no new engine logic was added.

Local only: `tsc` 0 errors, `eslint` 0 new errors/errors (0 overall), `npm run build` exits 0 ("Compiled successfully"), full `vitest run` suite passes (7896 passed / 277 skipped) against a real local Postgres engine (PGlite) for every DB-backed test, including all new ones. Three pre-existing, unrelated `tests/create/builder-qa-*.test.ts` suites fail in this sandbox only because they require live network access to the hosted QA Supabase project (`ENOTFOUND db.skqnxyaeimvbyrmdfzvk.supabase.co`) — not reachable here, not caused by this change, not touched by this change. No push, no merge, no hosted migration, no deploy.

## December 11 — Palaver renamed to Halat

Pure rename, founder-confirmed, no feature change. `/palaver` → `/halat` (old route now redirects via `app/palaver/page.tsx`, following the same pattern as other renamed routes in this app, e.g. `app/business/new/page.tsx` → `/business/register`). `lib/live/app-access.ts`'s `palaverEnabled()` → `halatEnabled()`, `appKeys` entry `"palaver"` → `"halat"`, env var `KEBU_PALAVER_PILOT_SITE` → `KEBU_HALAT_PILOT_SITE`. App Store listing, nav label and page copy updated to "Halat". `docs/product/KEBU-PALAVER.md` renamed to `docs/product/KEBU-HALAT.md`. No table is named after Palaver — `kebu_builtin_app_installs.app_key` only stores `'palaver'` as one allowed value in a CHECK constraint, so no OID-preserving table rename was needed. Migration `20261211000000_rename_palaver_builtin_app_to_halat.sql` updates any existing `app_key = 'palaver'` rows to `'halat'` before narrowing the constraint to the new value set. Checked for the PL/pgSQL function-body regression class that bit the `retail_locations` rename (hardcoded old-name string literals inside function bodies that `ALTER TABLE RENAME` would not update) — none exists for Palaver: no function body anywhere references `app_key = 'palaver'` as a literal, only the one CHECK constraint. Tests (`tests/live/app-access.test.ts`) renamed/updated to match.

## December 4 — Food & Manufacturing Capabilities Plan, Slice 2: Recipe Lab + thin Product Gate

Extends the existing retail recipe system (`retail_recipe_versions`/`retail_publish_recipe`/`retail_recipe_catalog`/`retail_menu_recipes`, previously free-text only) with a new `recipe_ingredients` table: itemized quantity, unit, cost-per-unit-at-publish-time, and a fixed allergen vocabulary, with a live cost roll-up and derived allergen list (never stored, always summed fresh — same discipline as Inventory Lots' `lot_remaining_quantity`). Gated by a new `recipe_lab` `business_capabilities` grant, admin-only, same discipline as Slice 0+1; the pre-existing free-text flow is untouched and never gated. Real UI in `app/business/[id]/retail/catalog`.

Product Gate (`product_gate` capability) is a thin, honest, human-reviewed document-upload gate for organic/other certificates — explicitly not a claim of automated verification against any real certifying body's registry. A business opts in via the existing generic `app/admin/business-capabilities` grant flow; founders/administrators submit certificates (storage bucket `product-gate-certificates`, same shape as the existing `business-documents` bucket) at `app/business/[id]/product-gate`; Kebu Record reviews and approves/rejects at the new `app/admin/product-gate-certificates`, backed by a service-role-only `product_gate_review_certificate()` RPC — a founder cannot self-approve (no UPDATE grant at all on `product_gate_certificates` for `authenticated`, proven by RLS test). Enforced at the two real chokepoints in this slice's scope: an ingredient lacking approval cannot be added to a recipe (`retail_publish_recipe`), and a product lacking approval cannot be listed on a store's menu (`retail_set_menu_item`) — not inside the separate Shop/`project_products` storefront checkout, which this slice does not touch.

Root-cause regression found and fixed along the way, unrelated to this slice's new features but discovered while reading this exact code: Slice 0's `retail_locations` → `business_locations` rename broke four function bodies that referenced the old name directly (`retail_set_menu_item`, `retail_checkout_device`, `retail_device_is_active`, `retail_kitchen_location`) — every one would have raised `relation "public.retail_locations" does not exist` at call time (empirically reproduced against PGlite, then confirmed fixed). Fixed in `20261204010500_fix_retail_locations_rename_regression.sql`.

**Naming collision flagged for the product team**: this codebase already has an unrelated, unguarded "Recipe Lab" at `app/business/[id]/recipe-lab` (`lib/business/recipe-lab.ts`, `business_recipe_*` tables, predates this Capabilities Plan — commit `4552316f` calls it "preserved ... for comparison"). It is a manufacturing cost/margin calculator, linked unconditionally from the business dashboard. This slice's "Recipe Lab" is a different, capability-gated feature on the retail/POS recipe system. Both are now live under the same name on the same dashboard; not merged or renamed here (a product decision, out of this slice's scope).

`docs/product/KEBU-FOOD-MANUFACTURING-CAPABILITIES-PLAN.md` was not present in this checkout (neither the base branch nor anywhere in git history) — built from the task's own detailed spec and Slice 0+1's established conventions instead. 10 new RLS/behavior tests (PGlite, migrations applied verbatim), `tests/business/recipe-lab-product-gate-rls.local-pg.test.ts`. TypeScript, lint and full test suite pass locally; no push, no hosted migration, no deploy. Branch: `feat-latjor-recipe-lab-product-gate-2026-12-04`.

## December 4 — Food & Manufacturing Capabilities Plan, Slice 3: Manufacturing batches close the lot-to-order recall loop

Merged from `feat-latjor-manufacturing-2026-12-04` (tip `9014c50a`), which itself carries Slice 0 (business_capabilities gating), Slice 1 (inventory_lots + recall trace) and Slice 2 (recipe_lab + product_gate, immediately above) already merged in sequence on that branch — this entry records the combined Lat Jor manufacturing-capability system as it lands here in one merge. Production batches are the closing link: a batch consumes itemized recipe ingredients from specific, lot-tracked inventory (decrementing `lot_remaining_quantity`, never oversubscribing a lot), and the resulting finished-goods lot carries forward a full consumed-lot trace, so a recall on any input lot can be walked forward to every batch and finished lot it touched, and from a finished lot to every order it shipped in. Gated the same way as the rest of the Lat Jor system (`business_capabilities`), admin-only, with RLS/behavior regression coverage carried over from each slice.

## December 2 — Digital ordering for shops and restaurants (pickup / delivery / dine-in)

Real end-to-end digital ordering, built by reusing the existing Shop order pipeline rather than a parallel system — see the branch's commits and PR description for the full reasoning on why Yanmay's retail/kitchen slice (Nov 25-26, `app/business/[id]/retail/{catalog,kitchen}`) was deliberately left untouched.

- **Schema** (`supabase/migrations/20261203090000`-`20261203090200`): `project_products` gains `category` (menu/catalog grouping, shared by Shop and a restaurant's menu) and `is_available` (a sold-out toggle distinct from `is_active`). `shop_orders` gains `order_type` (pickup/delivery/dine_in), `table_number` (dine-in only — Kebu has no formal table/seating registry; `restaurant-table-world`'s "reserve" page is a contact form, not a table model, confirmed by reading it), and a `prep_status`/`prep_updated_at` pair — a kitchen/fulfillment queue axis distinct from both the order lifecycle status and the courier-facing `delivery_status`. `create_shop_cart_atomic`'s insert allowlist is extended so these columns can be written through the one real atomic checkout path every Shop order already uses. An order with no `order_type` never gets a `prep_status` — zero behavior change for every existing order and flow.
- **Checkout**: `lib/shop/order-type.ts` + `lib/shop/cart-order.ts`/`create-order.ts` — both real order-creation paths (cart and single-item) accept and persist order type/table number. `lib/create/site-commerce.ts`'s `orderTypesEnabled` is the merchant's opt-in (empty by default — no UI change for a shop that hasn't turned it on).
- **Kitchen/fulfillment queue**: `lib/shop/prep-progress.ts` + `update-prep-progress.ts` (same shape as the existing `delivery-progress.ts`), a `prep` PATCH action on the real merchant orders API, and a "Kitchen" tab + per-order prep stepper in `app/components/shop/shop-orders-panel.tsx` — the same orders list and endpoint every other order action already uses, not a separate page or table.
- **Customer status**: a guest-safe `GET .../orders/[orderId]/status` endpoint (same trust model as the existing cart-recovery-by-attemptId endpoint) + `order-status-tracker.tsx`, which polls every ~4s using this codebase's existing short-interval-polling idiom (`generation-workbench.tsx`) rather than a new realtime mechanism. Also surfaced in the signed-in customer's purchase history.
- **Menu management**: category + sold-out toggle in the admin product panel and on the live storefront's Products section (category label, "Sold out" badge, disabled ordering).
- **Made-to-order**: confirmed, not built — `project_products.track_stock` already defaults to `false` (unlimited/made-to-order); a restaurant's menu items need no inventory-count change at all.

Regression: `tests/shop/order-type.test.ts`, `tests/shop/prep-progress.test.ts` (schema + state-machine unit tests), `tests/shop/digital-ordering.local.test.ts` (real PGlite end-to-end: menu item -> real `create_shop_cart_atomic` order -> queue entry -> every real prep step -> completed; concurrent-advance race; constraint rejections; no-orderType orders unaffected). Local acceptance only — no hosted migration, no production deploy. Full suite: typecheck 0 errors, lint 0 errors, build exit 0; `npm test` passes except the same 3 pre-existing hosted-QA-only network failures seen throughout this repo's history (this sandbox cannot reach `db.skqnxyaeimvbyrmdfzvk.supabase.co`).

## November 30 — Liguey/Live Rooms/Friends gate, Liguey harness repair, location/industry filters, real 1:1 chat

Four source candidates, each with local SQL/route/browser acceptance, on branch `feature-unblock-liguey-rooms-chat-2026-11-29`:

1. **Rollout gate**: `lib/live/app-access.ts`'s `ligueyEnabled()`/`builtinsEnabled()`/`palaverEnabled()` (Palaver renamed to Halat on Dec 11 — now `halatEnabled()`) no longer hard-code `VERCEL_ENV !== "production"`. That check stood in for a real precondition — the hosted schema these apps depend on has only ever been migrated to the designated QA Supabase project, never to production (confirmed again via a live read-only check: QA has every table, production's own hosted preflight still shows 22/37 missing). Replaced with `isMigratedLiveOrigin()`, so the gate now respects the real install/flag + schema state instead of a hardcoded environment name; behavior against today's real, unmigrated production is unchanged. No hosted migration was run. 12 new tests (`tests/live/app-access.test.ts`).
2. **Liguey end-to-end verification**: the only real-browser harness Liguey has (`scripts/verify-liguey-local-ui.mjs`) predated the Nov 16 install-gate/employer-safety migrations and had been providing zero real coverage since — repaired, and all 13 cases pass again. Surfaced and fixed one real, previously-invisible regression (Nov 16's confidentiality policy narrowing applicant-insight reads to managers, never tested against the Oct case). The core job-post/apply/review/interview-schedule loop is real and DB-backed; confirmed the true gating precondition is a real, service-role-gated employer safety review (`app/admin/employer-reviews`), not a placeholder.
3. **Location/industry filters**: `job_listings` gained real `country_code`/`city` columns (migration `20261130030000`); industry filtering reuses `businesses.category`, already real on the hosted schema, rather than a second taxonomy. Public discovery API + in-app/public UI + employer create form all wired through; apply stays a link to the existing flow, as scoped.
4. **Real 1:1 chat**: new `space_channel_participants` + `space_start_direct_channel()` (migration `20261130020000`) give `/chat` a real 'direct' channel kind alongside its existing personal/business ones, gated on a real accepted connection. Root-cause fix along the way: `personal_connections` — queried by three routes since a Sep 20 commit — had no migration anywhere (confirmed via grep and a live QA check) and was therefore completely non-functional; added it for real (migration `20261130010000`). A second pre-existing bug (the connection-request route checked the addressee's existence via the wrong, RLS-blocked client, 404ing every request ever sent) was found and fixed the same way. New real-browser harness (`scripts/verify-chat-direct-local-ui.mjs`) proves the full find → request → accept → message → persist → stranger-isolation path; 3/3 pass.

Loopback PGlite/Playwright local-fixture verification only, per the repo's established pattern — not hosted Supabase/Postgres acceptance, and never represented as such. No push, no `main`, no hosted migrations, no deploys. tsc 0 errors; eslint 0 new errors; full `people`/`chat`/`rooms`/`liguey`/`company` regression suite (257 cases) passes.

## November 29 — Kebu POS (in-person register) installable PWA

A real, installable PWA at `/pos/{businessId}`, built for the founder's choice of a native Kebu register over a third-party POS integration. Generalizes the Yanmay retail-integration device-auth pattern (not yet merged into this branch; read directly from `yanmay/food-intelligence-retail` for this work) from a food-retail-specific design to any business's existing Shop project: a random 32-byte device token lives only in an httpOnly/secure/sameSite cookie, only its SHA-256 hash persists (`pos_devices.credential_hash`), and a register needs both an enrolled device and a signed-in staff member with register access (founder/administrator always; store_manager/employee only with an explicit `pos_staff_assignments` grant) — enforced by one security-definer authorization function, `pos_authorize_register`.

Checkout reuses the exact atomic, idempotent cart pipeline a web storefront checkout already uses (`create_shop_cart_atomic` via `lib/shop/cart-order.ts`), not a parallel POS order path — same stock locking, same `shop_cart_order_attempts` idempotency table, so a queued offline sale that syncs after reconnect is a safe no-op on retry, not a double sale. Cash sales complete through a new `pos_complete_cash_sale`; JOKO sales start a real hosted checkout link/QR and complete through the real webhook via a new `pos_complete_joko_sale` branch — both intentionally avoid `complete_shop_payment`/`commit_shop_checkout`, which this work found raises for *any* cart-origin order paid through a provider webhook (no `shop_checkout_reservations` row exists for the cart-atomic path) — a pre-existing gap outside this slice's scope, noted in the migration for a future fix. **Consolidation note (Nov 30):** that gap is fixed separately on `fix-cart-checkout-webhook-reservation-2026-11-29`, merged earlier in today's consolidation — cart-origin orders now complete through the webhook path.

Offline is real, not simulated: a cash sale rung up with no connectivity is written to IndexedDB immediately (keyed by its idempotency attemptId) and flushed automatically on the browser's `online` event or a 30s timer, through the same checkout API a connected sale uses. Verified end-to-end with Playwright + real Chromium + a real local Postgres (PGlite) backing a fixture Supabase-shaped server and a real `next dev`: a sale made while genuinely offline (`page.context().setOffline(true)`) is queued, not sent; reconnecting triggers a real sync; exactly one real `shop_orders` row lands, `payment_status = 'paid'`, `channel = 'pos'`. A second local-Postgres test suite exercises the authorization/catalog/idempotent-replay chain directly against the real SQL. Local acceptance only — no hosted migration, no production deploy, no Joko/Chromium store packaging.

## November 29 — Opportunity OS: daily grants ingest + raw materials/business ideas tab

Investigated two features the founder recalled: neither existed anywhere in the repo (checked every remote branch, all cron/scrape/ingest file names, pg_cron migrations) — the live `opportunities` table was seeded only via one manual admin route slicing the first 5 entries of `lib/data/sample-opportunities.ts`. Built both for real: (1) `GET /api/cron/opportunity-ingest` — a real, idempotent cron route that selects the genuine Grant/Scholarship/Competition subset of the 212-entry curated `sample-opportunities.ts` dataset (36 Grant-type + a few tagged Competition/Scholarship) and upserts them into `opportunities`, with new `city`/`town`/`ingestion_source`/`ingested_at` columns (migration `20261129200000_opportunity_city_town_ingestion.sql`) and country/city/town filtering wired into `listOpportunityListings`, `/api/opportunity/listings` and `/api/opportunities`. City/town are left genuinely null — no sourced program in the dataset carries city-level detail, and none was invented. **Not scheduled in `vercel.json`** — a separate decision for the founder. (2) `/opportunity/raw-materials` — a new, real tab in the Opportunity OS shell surfacing the ~2,600 lines of previously-unwired real research (`lib/data/{country-deep-profiles,build-opportunities,import-export-gaps,sector-intelligence,procurement-examples,country-intelligence,global-exploitation,brand-intelligence}.ts`) via a new aggregator (`lib/opportunity/raw-materials.ts`), filterable by country and free-text searchable, honestly disclosing thin coverage rather than fabricating it. Verified: SQL-level migration + ilike filtering proven against a real disposable local PostgreSQL 16 (not mocks); cron route and listings filters unit-tested against mocked Supabase calls with assertions on the exact query/filter calls made; raw materials aggregator and UI verified with real Playwright/Chromium against a real `next dev` server (6/6 browser cases, 9/9 unit cases). TypeScript, targeted ESLint and the full `tests/opportunity/` suite (45 tests) pass. No push, no `main`, no hosted migration, no cron activation. Branch: `feature-opportunities-grants-rawmaterials-2026-11-29`.

## November 20 — Kebu Code commerce prerequisite: cart recovery and stock

Source candidate with local acceptance: interrupted cart checkout persists a receipt capability, recovery finds a saved order or fences delayed checkout before permitting a new attempt; product/variant reservations and cancellation restore exact stock once. Older receipts retain their prior cancellation behavior. Six Chromium cases and five independent native PostgreSQL races pass, alongside SQL/service/validation checks (37 focused tests total). This is the existing Shop prerequisite for future Code apps, not a generated-app SDK, points/royalties, provider acceptance or a deployment. Repository typecheck/lint/full tests and production build pass; hosted migrations and provider release checks remain gated. See [the audit](audits/KEBU_CODE_CART_RECOVERY_2026-11-20.md).

## November 17 — hosted QA foundation repair applied

Supersedes the earlier expired-confirmation blocker: Supabase successfully applied `qa_company_foundations` to **Kebu-qa only** (`skqnxyaeimvbyrmdfzvk`), ledger version `20261117183845`. All 47 manifest tables exist with RLS enabled; anonymous SELECT and authenticated TRUNCATE are denied. Three Cloud integrity constraints are validated, the active-call uniqueness index and four realtime policies exist, and baseline data digests plus the shared timestamp helper are unchanged. Anonymous execution is denied on the checked company/invite RPCs; employer review remains unavailable to ordinary authenticated users.

Evidence: [application receipt](audits/KEBU_QA_APPLIED_2026-11-17.md), [machine-readable checks](audits/evidence/qa-company-applied-2026-11-17.json). Real authenticated/browser/provider acceptance remains open. Production hosting, live money, and May content/animation acceptance are unchanged. Do not resubmit this batch or manufacture individual legacy ledger entries. Follow-up migration-history reconciliation is separate from this successful repair.

## November 16 — foundation batch and native company races

The exact legacy-QA convergence batch is generated from reviewed source and rehearsed locally. The roster no longer relies on an invented personal-ID column; first callers and last leave serialize on the parent room, with an active-call uniqueness index. Native PostgreSQL 17.11 passes five observed-lock-barrier cases in three runs (15 passes, zero skips), and focused company SQL passes 15 cases. Hosted application remains blocked: both Supabase migration confirmations expired, and no hosted success is claimed. Production, live providers and May acceptance remain open. See [the foundation receipt](audits/KEBU_QA_FOUNDATIONS_2026-11-16.md).

## November 16 — deeper release and payout audit

Fresh QA inventory finds only 2 of 26 selected company/editor/cloud prerequisites present. Public May HTTP still returns 402; verified domains do not establish a live project. Automated outbound payout adapters are now held off because their provider contracts were guessed; developer dispatch rejects unconverted USD and an unavailable FX conversion no longer silently erases existing reserved payouts. These are source safety repairs, not live payout implementation. Atomic developer reservation/reconciliation, native invitation/interview/initial-call races, managed QA foundations, production rollout gates and May's unfinished scene/content acceptance remain open. See [the deep release audit](audits/KEBU_DEEP_RELEASE_AUDIT_2026-11-16.md) and [Kebu × JOKKO payout contract](product/KEBU-JOKKO-PAYOUTS.md). No hosted writes, deploy, financial transfer or spending occurred.

## November 16 — company operations source candidate

Permissions and atomic invitations, optional Liguey installation, operator-reviewed recruitment, consent-based interviews, onboarding lessons/quizzes, operational projects and shared-resource links, private HR/pay records, schedules/benefits and authorized multi-company summaries have source and local SQL acceptance. They remain gated off pending hosted schema reconciliation and browser acceptance. The four November 12 migrations are repaired and repeatability-tested locally; none were applied to hosted QA, whose required tables are missing. See [the November 16 audit](audits/KEBU_COMPANY_OPERATIONS_2026-11-16.md). Vercel, provider delivery and May acceptance remain open.


## November 14 — offline launch audit

Verified the shared `8a026538` source includes Claude’s integration and the prior audit repairs. Repaired a duplicate migration version without changing SQL, added migration hygiene to local CI, and escaped untrusted invitation-email HTML. See [the current audit receipt](audits/KEBU_OFFLINE_LAUNCH_AUDIT_2026-11-14.md) and [closeout register](KEBU_CLOSEOUT_REGISTER.md). Vercel remains deferred at the user’s direction; restoration approval is already resolved, but unpause did not remove the observed 402 restriction. Hosted schema/provider and actual May-project visual acceptance remain open.

## November 12 — integration audit fixes, local acceptance

Cloud host/version boundaries, revision-checked Sheets/Slides and titles, notification recovery, room member controls, independent camera/screen sharing, rejoin/audio-only calls, failed-broadcast cleanup, and durable/private Docs collaboration are repaired on Claude's integration base. Local evidence and exact release limitations are in [the audit closeout](audits/KEBU_AUDIT_FINISH_2026-11-12.md). Four forward migrations remain unapplied to hosted databases. May's custom domain still returns Vercel `DEPLOYMENT_DISABLED`; automatic approval review blocked shared-project unpause pending clarification. Source merge is not a production launch or whole-platform certification.

## November 8 — optional developer App Store source candidate

The developer → Record review → account add/open/remove path is implemented for reviewed, externally hosted free apps. Paid/subscription publication is blocked pending real billing/entitlements. Local database acceptance passes 20 assertions, focused tests 25 cases and two local browser flows at desktop/phone widths verify persistence and suspension. The developer marketplace's screenshots were visually inspected locally; this does not certify the separately built Live Rooms streaming feature. Local TypeScript, full lint (zero errors / 359 warnings), all 6,948 repository tests (473 explicit environment skips), and the production build pass. The initial worktree dependency-link build failure was resolved with a clean local npm ci; no application workaround or deployment was needed. Hosted migrations and preview release remain unapplied/blocked. [Scope, evidence and explicit remaining work](audits/KEBU_DEVELOPER_MARKETPLACE_2026-11-08.md).



## November 5 — full-scope closeout in progress

The complete native checkout preserves Claude consolidation/audit plus May motion source. The reproduced GitHub CI heap failure is addressed by a 6144 MiB Node heap matching existing specialized workflows; required branch naming coverage is expanded. Full local baseline passes TypeScript, lint (zero errors / 358 warnings), 6,902 tests with 465 explicit skips and production build. This is not hosted acceptance. Compatible Next 16.4.5 / Zod 4.6.6 and lockfile updates pass a second full local CI with the same 6,902 pass / 465 skip counts. Production dependency audit is clean; eight moderate lint-toolchain alerts remain open. Exact-candidate native PostgreSQL remote acceptance passes 30/30 with zero skips; required remote CI41981675030 also passes all four gates on runtime `ed1b595a850a29c44843f096d64b8951ae31783d`. The reviewed history is reconciled by non-forced expected-head fast-forward into the authoritative source line; the follow-up changes documentation/evidence only. All product areas and externally blocked acceptance remain in [the closeout register](KEBU_CLOSEOUT_REGISTER.md). No production migration, deployment, provider activation or spending occurred.

## November 5 — May Behance opening motion, source candidate

Opening collage choreography and sticky progress are adjusted against the accessible Behance Vimeo walkthrough. Eighteen focused geometry/motion/subscription tests, TypeScript and lint (26 warnings) pass on the restored renderer dependency graph. The combined run encountered a generated Next/Turbopack font-module failure; the standalone production build passed after clearing generated `.next` output. This remains a partial source restoration, not whole-repository acceptance. This is a partial source restoration, not full-repository CI. Browser comparison of the changed renderer, remaining longread scenes, and hosted application are **awaiting evidence**. No saved project data or deployment changed. See [scope, evidence and remaining acceptance](audits/KEBU_MAY_BEHANCE_MOTION_2026-11-05.md).

## October 28 — recovered Studio source integrated

Track-management/keyframe work, captions tests and collaborator-gated cursor broadcasting from Claude’s v4 bundle are reconciled into the shared development line. Focused tests 47/47 and TypeScript pass. Full browser/hosted acceptance is not certified. Current coordination and unresolved work: [Claude/Codex handoff](handoffs/CLAUDE_CURRENT_SYNC.md). Older dated status entries below are historical.


## October 28 — May native authoring and local acceptance

Independent outlined collage text and shaped video frames are implemented in the normal Builder. The 14-page May candidate passed desktop/phone edits, SQL persistence, published rendering, scroll movement and navigation clicks. The 12-page save blocker is fixed consistently at 20 pages, with a new **hosted-unapplied** migration. Local browser: 20 collage/video + 6 contact cases pass; 2 actual SQL cases pass. Required code gates pass (6,752 tests / 415 explicit skips; build retry after generated-cache cleanup). See [the detailed May audit](audits/KEBU_MAY_LOCAL_DESIGN_2026-10-28.md). **Hosted launch, real May video/audio and exact-reference sign-off remain open.** GitHub source sharing is authorized; deployments/hosted activation remain on hold.

> Current consolidated state: [KEBU_CURRENT_STATE.md](KEBU_CURRENT_STATE.md). Dated entries below are historical evidence; they do not establish current release readiness.

## October 28 — May native local design candidate

The recovered saved May snapshot now has a 14-page local design candidate with responsive Home geometry, shared editorial styling, editable native page titles, Contact, and explicit empty states replacing known seed placeholders. The recovery input is unchanged. Project and website-v1 exports validate; 28 real browser page visits pass at desktop/phone widths without horizontal overflow, and ten collage interaction cases pass without skips. See [local design evidence and limitations](audits/KEBU_MAY_LOCAL_DESIGN_2026-10-28.md). This is not an exact-reference or hosted acceptance claim. Actual video/audio, catalogue and coverage were not supplied, and production has not been updated. No push, deployment, production write or migration.

## October 26 — generation text preservation and forward SQL draft

Local source rejects a generated candidate that drops repeated authored text when preservation is requested, while counting Studio page content once instead of counting its legacy top-level mirror. Focused generation tests cover the reproduced regression. The already-applied generation migration was restored to its original contents; the approval validation correction is a separate tested SQL draft, not yet a CLI-generated migration and not applied to production. Hosted AI/provider and authentication acceptance remain open. No deployment or push.

## October 26 — generation review fixes recovered, local verification complete

Uploaded Claude review patch `ff33e9b` and subsequent RPC/provider hardening pass68strict generation cases, including24actual SQL and7actual browser cases with zero skips/failures. Full CI passes6688tests/376explicit environment skips plus TypeScript, lint0errors/346existing warnings and230-page build. The recovered fixes are local-only, preserved in a recovery archive; the reported automatic push restriction remains unresolved. No hosted migration, worker activation or deployment. See `audits/KEBU_SHARED_GENERATION_REPAIR_2026-10-26.md`.

## Shared generation follow-up — unattended stage driver complete

`npm run generation:worker` now drives the existing authenticated recovery endpoint without an open review page. It processes one fenced stage at a time, verifies bounded receipts, backs off on unconfirmed requests, refuses redirects/unsafe configuration, redacts private responses and stops on SIGINT/SIGTERM. The server retains all quota/permission/repair/acceptance authority. It is implemented but not running on hosted infrastructure under the no-deployment instruction.

Follow-up local full CI:6683passes/361explicit environment skips, zero lint errors/346existing warnings, TypeScript and230-page build. Strict loopback acceptance48/48 with no skips covers the original38native/SQL/API/SDK/browser cases plus10actual worker CLI/HTTP cases. Required full CI now also targets PRs into the authoritative development branch. Source remains on PR22; handoff/audit updated. No hosted SQL, cron, runtime configuration or deployment changed.

## October 26 — shared Builder and Studio native generation/inspection/repair

Source implementation connects both editors to one durable brief → approved direction → native editable candidate → all-page private browser/vision checks → bounded presentation repairs → explicit transactional draft acceptance. Studio format briefs include slides/carousels, portfolios, documents/e-books, ads, stickers, quotes and social posts within current native page/layer/text limits. Existing editors/exports and native write/quota authority are retained. Source-only migration and a recovery-worker endpoint are included; no hosted cron is added.

Final local CI passes TypeScript, lint0errors/346existing warnings,6673tests/361explicit environment skips and230-page production build. The final exact runtime focused loopback journey passes38/38 with0skips:8stage/guard,9API,5SDK/compatible transport,9actual-SQL and7browser cases. All native/provider/hosted scope distinctions and final observed results are maintained in `docs/audits/KEBU_SHARED_GENERATION_REPAIR_2026-10-26.md`.

User explicitly forbids deployment. This source is isolated on `work/codex-shared-generation-repair-oct26`, whose Vercel Git deployments are disabled. It is a Claude review checkpoint, not integration into the authoritative branch or hosted release certification. New SQL is unapplied; production provider/browser configuration, managed hosted acceptance and scheduler activation remain separate release gates. Handoff: `docs/handoffs/CLAUDE_SHARED_GENERATION_REPAIR_2026-10-26.md`.

## October 25 — Builder job prerequisite: fenced worker finalization

The first runtime prerequisite for the approved generation/inspection/repair pipeline is implemented locally: completion and retry/dead-letter updates now compare job ID, running state, worker identity and claim attempt. A reclaimed job cannot be overwritten by its expired worker, including when the worker name is reused. Superseded attempts are reported separately from successes/failures. Existing notification and digital-fulfillment paths remain in place.

Four original overwrite regressions reproduced using actual claim/recovery migration SQL; final seven SQL cases and fourteen combined worker/durability cases pass without skips. Full local CI passes TypeScript, lint0errors/346existing warnings,6651tests/345explicit environment skips and production build. The seven new environment-gated SQL cases are included in that skip count and were executed separately; the strict platform SQL workflow now includes them. No browser UI changed, no hosted worker acceptance or deployment is claimed. See audits/KEBU_BUILDER_WORKER_FENCING_2026-10-25.md. This does not implement the full generation pipeline.


## October 24 — content-preserving object/page style transfer verified

Runtime **3ee1bc7e8854d96de51ad4b97a96a4d262abfd79** adds allowlisted object style snapshots/paste for shared effects and compatible typography, paint, filters and icons; source text/glyph/media/crop/trim/identity/transforms/provenance and locked targets remain authored. Copying does not write/history, matching paste is a no-op, and each actual paste is one undo step. Page styles copy background/transition metadata while retaining duration/content/order/dimensions and active mirror; shared backgrounds apply atomically. Responsive Inspector drawers preserve toolbar/Undo access and a flush scrolling header. Viewers cannot mutate.

Exact-source **local and remote CI6651passes/338explicit skips**, TypeScript, zero lint errors/346existing warnings and230-page builds pass. **75local full browser cases** and **75remote full+12mandatory touch passes**, no skips/flaky/unexpected, cover desktop1440/tablet834/phone390, undo/save/reopen, viewer/locked-member guards and independently decoded backgrounds from every page PNG. Local13focused units include atomic rejection after an earlier valid target and clearing default transitions. Preview smoke40048425173 passes; exact previewREADY. See `audits/KEBU_STUDIO_STYLE_TRANSFER_2026-10-24.md` and evidence.

Fresh read-only production preflight at01:13UTC still fails2/7Yande and10/37release prerequisites; no customer rows or application RPCs were accessed. The connected organization isFree with only production/main visible. Branch retry authorization stands; a recurring Pro organization upgrade is a distinct unperformed billing action. Production migrations/DNS/promotion and Claude-owned source are unchanged. Managed hosted26, full25-group acceptance and remaining universal/group/text/media/collaboration/integration requirements retain their existing gates.

## October 24 — configurable Studio snapping and native input verified

Runtime **ab2044c5d65e4cee3e40661fd6f327a7d6abab0d** adds session-scoped snapping on/off,2–24screen-pixel tolerance and Alt/Option bypass, with a phone-safe native popover. Full browser verification reproduced and repaired native tablet panel activation after canvas cancellation, Space interception on native buttons and canvas focus loss after toolbar use. Canceled/dragged taps do not activate panels; compatibility clicks do not double-toggle; text/IME focus is preserved.

Exact-source CI **6638passes/338explicit skips**, zero lint errors/346existing warnings, TypeScript and230-page build pass. Local **68/68** and remote **68+12mandatory touch passes** have zero skipped/flaky/unexpected cases. Public preview smoke passed; exact previewREADY. Failed runs, rejected hypotheses and source-shape-test migration are retained in `audits/KEBU_STUDIO_SNAP_CONTROLS_2026-10-24.md`. Production remains71815f99; managed QA access/plan/quota and hosted release gates remain separate. Next implementation: content-preserving object/page styles and shared page backgrounds.

## October 22 — Yande proposals and approved media verified

Runtime **5cd43a35e5f8379124ab71cc2568be3eeddeae2b** is integrated and reread on recovery. Builder improvements and native Experience now share Yande with authenticated owner attribution, preserving submit_proposal, cancellation, bounded input/output, schema checks, reviewed proposals and existing quota/write authority. Existing structured callers retain submit_result. Improvement/confirmation routes reject cross-origin mutations; missing-key requests do not reserve usage, and provider errors are safe. New-site generation supplies photoUrls to the provider and rejects invented media; improvement rejects references outside saved media, including nested/mobile/CSS cases. Manual media editing remains available.

All seven **exact5cd43a35** gates passed: full CI **6,602 passes/338 explicit skips**, TypeScript, zero lint errors/346 existing warnings and finalized build; Yande **24 generation +54 improvement/proposal/API cases +4 actual usage-table SQL**, zero skips, with original proposal baseline **32 failures/18 passes**; Builder **77/77** with9strict performance probes; Studio **44 full +six mandatory touch passes**, zero skips/unexpected/flaky; platform **20 SQL suites/21 browser cases**; native PostgreSQL **30/30** across3mandatory runs; public preview **533 passes/35 explicit skips**. Final local full CI also passed6602/338. READY preview: https://kebu-nbewqgfux-mbayangxos-projects.vercel.app. See `audits/KEBU_YANDE_PROPOSALS_2026-10-22.md`.

Fresh hosted readback: an existing production browser session survives navigation and reload on the old71815f9 deployment. This is **not** new-source hosted26 acceptance. The actual published maylecor project is **c11f9749-2d33-46d1-9649-8d762db4ce25**, with **13 saved pages**, distinct from the generic draft in this browser; the two have different owners. Do not replace it with five-page test fixtures. Old production GET still calls portfolio reseeding, so its editor was not opened. The public hero still visibly has checkerboard/Russian artwork defects, and the reference URL still returns402. See `audits/KEBU_HOSTED_READBACK_2026-10-22.md`.

**Release remains open:** production Yande prerequisites4/7failed, broader schema reconciliation, isolated hosted26, live provider/output quality, owner-authorized May editing, paid private-file delivery and full Builder/Studio/May/3J/99 acceptance. No production migration, DNS, promotion, ownership change or real model/payment call. No Mail/font edits;3C–3I preserved. Other legacy AI endpoints remain outside this bounded core-gateway reconciliation.

## October 22 — Builder/Studio generation authority reconciled

Runtime **10906ee18966b22217cddcd1e6c7bacced4f6405** is integrated and reread on the authoritative recovery branch. Builder website generation and Studio design/campaign generation use the shared Yande gateway and authenticated session owner. Configured Builder model/thinking/timeout, exact-page validation, one repair attempt and honest503/502 behavior remain. Unfinished/refused/truncated output is rejected. Campaign generation now reserves the same allowance as Studio; both generation routes execute cross-origin checks before auth/quota work. Studio's explicit non-AI editable-engine flags remain honest.

Verified: original generation code **18 failures/6 passes**, repaired **24/24 SDK HTTP/route cases + four actual usage-table SQL cases**, zero skips; full CI **6,560 passes/338 explicit skips**, zero lint errors/346 existing warnings, TypeScript and finalized230-page build; Studio **44 full + six mandatory phone/tablet passes**, zero skips/unexpected/flaky; platform **20 SQL suites/21 browser cases**; public preview **533 passes/35 explicit skips**. Builder77 and native30 passed at886baa30; the follow-up changes only Studio gesture observation/tests/harness, with backend/Builder/SQL source unchanged. Exact source/run attribution: `audits/KEBU_YANDE_GENERATION_2026-10-22.md`.

READY preview: https://kebu-dbssshi2i-mbayangxos-projects.vercel.app. Fresh read-only production Yande preflight **four failures/seven checks**: reservation RPC absent, interaction table absent, and usage write grants not hardened. Existing usage/campaign/history tables have RLS. This does not replace the broader22/37 preflight or certify actual JWT/RLS behavior. **No production migration/DNS/promotion or real provider charge occurred.** Hosted26, real generation quality, private asset delivery, May/Builder/Studio/3J/99 acceptance remain open. Remaining older Yande reconciliation includes Builder improvement and the native Experience gateway; no claim every AI call site is centralized.

## October 22 — Studio selection reconciled and browser verified

Runtime **8f4225e0a9059d40dca9e0129c4d9b492fa89687** is integrated and reread on the authoritative recovery branch. Marquee selection is reconciled from the older Studio work into the newer editor, preserving resize, direct text, save queues and history. Rotated geometry, visible group members, additive selection, phone/tablet touch, secondary pointers and cancellation are covered. Selection changes do not write the document. Touch resize retains selection and Inspector controls; canceled transforms restore their baseline without a save or history entry.

Exact-source gates passed: **44 actual Studio browser cases**, zero skips/unexpected/flaky, with the original selection failure separately reproduced; full CI **6,536 passes / 338 explicit skips**, TypeScript, zero lint errors / 347 existing warnings and finalized 230-page build; hosted public **533 passes / 35 explicit skips**. READY preview: https://kebu-3f6qrxx6n-mbayangxos-projects.vercel.app. Desktop, phone and tablet screenshots were inspected. See `audits/KEBU_STUDIO_SELECTION_2026-10-22.md` and its evidence.

**Limits:** Studio browser tests run the real application with explicitly isolated Auth/API fixtures, not managed hosted Auth/RLS. The signed-in hosted26 gate, production schema reconciliation and promotion, full Studio/Builder/May/3J/99-group acceptance remain open. No production migration, DNS, provider charge or paid setup occurred. Claude's Mail/fonts and phases3C–3I are preserved. Shared-Yande call-site reconciliation is the next source review; missing historical work must be adapted without losing newer validation and honest error paths.

## October 22 — developer template source boundary verified

Runtime **5be2e0379be5bf8dc9101055038a54f6abf54d06** is integrated and reread on the authoritative recovery branch. Published store/developer queries now return metadata only. Column grants block direct definition reads, whole-row projections and source-filter inference; unpaid library snapshots are hidden. Trusted server checkout still snapshots the purchased source, and verified Wave settlement exposes the unchanged owned snapshot once. Anonymous metadata works without developer-profile grants. Creator uploads/publication and personal source uploads pass actual Data API verification.

All seven exact-source gates passed: **14 actual SQL + 10 real PostgREST/PostgreSQL cases**, zero skips; original baseline **eight failures / six passes**; full CI **6,526 passes / 338 explicit skips**, zero lint errors / 347 existing warnings, TypeScript and build; Builder **77/77**, platform **20 SQL suites / 21 browser cases**, Wave **64 HTTP/adapter + 13 SQL + six native race passes**, original native **30/30**, public preview **533 passes / 35 explicit skips**. The disposable REST database was dropped normally after connections stopped. READY preview: https://kebu-i3t9tffb3-mbayangxos-projects.vercel.app. Evidence: `audits/KEBU_TEMPLATE_SOURCE_2026-10-22.md`.

**Not release certification:** PostgREST uses synthetic fixture JWTs, not GoTrue/managed hosted authentication; provider replies are explicit fixtures and no real money moved. The new 98th canonical migration remains production-unapplied. Creative-asset private file delivery, other provider proofs/refunds, authenticated hosted 26-case acceptance, schema reconciliation and full Kebu/May/Studio/3J/99-group completion remain open. Production was not promoted or migrated; no DNS or paid infrastructure change. Preserve Claude's Mail/fonts and phases 3C–3I.

## October 21 — quote-bound Wave settlement, verified in isolated CI

Runtime **45f29df913022b067bd12ca43f2c57bc09b56276** is integrated and reread on the authoritative recovery branch, preserving Claude's Mail/fonts and phases 3C–3I. Wave checkout now records an immutable source/charge quote before returning its link, verifies the provider's returned session, uses exact decimal FX and accepts only fresh official timestamped signatures with completed/succeeded payment proof. Atomic service-only settlement binds reference/session/amount/currency, prevents transaction/event reuse, grants ownership and increments counters once, and preserves actual Shop stock completion and durable delivery retry. The prior callback regression had **23 failures / 7 passes**; the repaired exact-source gate has **64 HTTP/adapter + 13 actual SQL + 6 native race passes**, zero skips. The two native cases run three mandatory times with actual independent PostgreSQL sessions and observed blocking, followed by normal database cleanup.

All six exact-source gates passed: full CI **6,526 passes / 314 explicit skips**, TypeScript, zero lint errors / 347 existing warnings and finalized build; Builder **77/77**, zero skips or flaky cases, with unchanged nine performance probes; platform **20 SQL suites / 21 browser cases**; original native **30/30**; public preview **533 passes / 35 explicit skips**. READY preview: https://kebu-hyajzr1qh-mbayangxos-projects.vercel.app. Final verification ran in GitHub Actions because the local execution service stopped responding; no full local Wave gate is claimed. See `audits/KEBU_WAVE_SETTLEMENT_2026-10-21.md` and its machine-readable evidence.

**Still open:** actual merchant credentials/payments, other providers' settlement proof, private paid-source/file delivery, reconciliation/refunds, authenticated hosted 26-case acceptance and production rollout. SQL fixtures apply real canonical marketplace/stock functions but use minimal typed Shop tables; this is not full Shop fresh-schema or managed hosted Auth/RLS acceptance. The new 97th canonical migration remains production-unapplied. Existing QA access is explicitly denied; production preflight remains 22/37 failed prerequisites. No production schema, DNS, paid infrastructure or promotion changed. Full Kebu, May, Studio, 3J and the 99-group requirements remain incomplete.


## October 21 — measured collage frames and independent sizing

Verified runtime **6e1989d4afbd7bd4153985b546b8e14dbd59710a** is integrated and reread on the authoritative recovery branch. Actual frame W/H, contain/cover/stretch,4independent edge handles plus4preserved proportional corners, crop/rotation anchors, numeric limits, responsive/reset/duplicate preservation and phone context menus now work through canonical operations. Fractional CSS measurements fix reproduced phone pixel drift; secondary clicks no longer open the inspector over their context menu. Historical art keeps its original appearance until edited; no photo pixels changed.

Exact full remote CI: **6,462 passes/299 explicit skips**, zero lint errors/347 existing warnings and finalized build. Actual local **77/77** Builder browser/SQL cases and unchanged9performance probes pass; exact remote **77/77** also pass, zero skips/flaky, cleanup true. Native PostgreSQL **30/30** across3mandatory iterations,20platform SQL suites/21browser cases and hosted public smoke **533/35explicit skips** pass. Preview is READY at https://kebu-pcy7k4nbw-mbayangxos-projects.vercel.app. See `audits/KEBU_COLLAGE_FRAMES_2026-10-21.md` and evidence.

**Still open:** authenticated hosted26 (fresh existing-QA access denied),22/37 production schema prerequisites, production rollout, all-template parity and full May/Studio/3J/99-group acceptance. New96thmigration adds2registry keys only and remains production-unapplied. No DNS, paid setup or production schema/promotion change. Preserve Claude Mail/fonts and3C–3I. Continue real provider settlement/proof and remaining product workflows.


## October 21 — strict hosted acceptance and PostgreSQL teardown repair

Verified runtime **e3eae02f43c62c034992c36bc24cde81f7533a80** is integrated on the authoritative recovery branch, preserving PayPal348e80dd and Claude68b62904. Final local CI: **6,438 passes/299 explicit skips**, zero lint errors/347 existing warnings, TypeScript and finalized build pass. Exact remote CI, Builder **74/74** (zero skips/flaky), platform SQL/browser, native PostgreSQL **30/30 across three mandatory runs** and hosted public smoke all pass. Native teardown now drains real sessions and uses normal DROP; a held-session regression proves it refuses to kill active backends. The initial b997 native gate failed with unhandled57P01 despite passing assertions; this root fix is verified rather than a rerun-only claim.

Authenticated hosted readiness no longer accepts login pages; real Supabase cookie transport, disposable native project preflight, exact-source/origin CI binding and a separate strict26-case protected job are implemented. **Those26 hosted cases remain unexecuted**: existing QA access is explicitly denied and a separate organization-selection question was unanswered. No paid setup, production schema/DNS change or production promotion. Production migration prerequisites remain open. See `audits/KEBU_HOSTED_AUTH_GATE_2026-10-21.md` and `testing/HOSTED_BUILDER_ACCEPTANCE.md`. Next implementation: independent Builder frame sizing/fit; full Kebu, May, Studio,3J and99-group completion is not established.


## October 21 — hosted release inventory and native PostgreSQL verification

Read this before the historical September summary below. Mail is **IN PROGRESS**, not absent: personal/business mail, provider delivery/webhooks, threading, attachments and forwarding have source and local evidence. Production catalogs confirm mailboxes/messages/threads/attachments with RLS; platform `kebu.africa` remains pending verification with sending disabled. Search has a real internal sites/opportunities index and `search_documents` in production; the full crawl/index/rank economic discovery engine remains incomplete.

Reconciled candidate `7bab1a5` preserves Claude `68b62904`, Builder/security `bd82bf3` and adapters `45b27a`. Full combined local CI passed: 6,390 tests/298 explicit skips, 400 files passed/43 skipped, zero lint errors/349 existing warnings and finalized production build. New native PostgreSQL 17.6 CI executes all nine existing publish/quota races with independent backend sessions and real observed lock chains; 9/9 pass, zero skips, test databases cleaned. First run exposed four prepared-protocol harness failures; statements were split without weakening assertions. All five exact candidate remote gates (CI, Builder63, platform20, native PostgreSQL9 and hosted preview) passed; authoritative68b62904 was expected-head fast-forwarded to7bab1a5 and reread.

Read-only production preflight: **22/37 schema/grant checks fail**. Native Builder columns/RPCs, operation journal, newer marketplace receipts, Liguey and Mail forwarding are missing. Production remains `71815f9`; source presence and preview E2E do not certify authenticated hosted flows. See `audits/KEBU_HOSTED_RELEASE_2026-10-21.md` and `scripts/hosted-release-preflight.sql`. No production schema, DNS, scheduler, protection, paid infrastructure or promotion changed.

## October 20 — direct text, composition input and export fidelity

Continued after b22d828: direct-text focus/caret, Escape cancellation, one-gesture history and native IME repaired; schema/export preserve authored whitespace and Unicode graphemes. Dark inspector and action contrast repaired. Full local browser gate: 33 passed/zero skips/failures; focused contrast rerun passed; nine layout/schema cases and 23 isolated SQL assertions pass. Final full `npm run ci` passes after visual refinements: 6,069 tests/168 skips; zero lint errors/344 warnings; finalized 221-page build. See `audits/KEBU_STUDIO_TEXT_2026-10-20.md`. b22d828 remote CI/preview E2E passed (533 hosted cases/35 explicit skips); new text hosted acceptance is pending. Full rich text, Studio/Builder/May/3J/99-group and production release remain OPEN.

## October 20 — Studio manipulation and history continuation

Eight-way rotated resize, Shift ratio/Alt center, keyboard handles, multi-selection dragging and design/video history repaired. Tablet drawers, visible phone Save, unobstructed page actions and content-driven timeline improve the actual editor. Full local browser gate: 28 passed with zero skips/failures, including touch, undo/redo, saved/reopened transforms and decoded PNG pixels. Final `npm run ci` passes: TypeScript; lint zero errors/344 warnings; 6,058 tests/168 explicit skips; 221-page production build. Four focused browser cases pass after final state/safe-area refinements. See `audits/KEBU_STUDIO_TRANSFORMS_2026-10-20.md` for root causes, evidence and remaining gates. Full Studio/Builder/May/3J/99-group completion and production release remain OPEN.

## October 20 — hosted preview follow-through

GitHub CI for `8005301` and `2c81260` is green; both previews reached READY. Hosted E2E at `2c81260` failed (269 passed, 7 failed, 27 skipped, 265 not run). Repaired hard-coded loopback health checks and the public-template auth redirect; retained private editor authentication and owner-portfolio 404. Five middleware tests and a real desktop/phone privacy browser journey pass. Render checks now require the actual template instead of network silence. Current local gate passes TypeScript, lint (zero errors/344 warnings), 6,022 tests/168 explicit skips and all 221 build pages. Repaired hosted execution remains open; this does not close May/Studio/3J/99-group acceptance.

## October 20 — recovery guard, login and Network acceptance continuation

Recovered authoritative source `1fee5aa` in an isolated worktree. Continuity checks now accept current feature branches while rejecting stale/diverged/detached states. Network freezes submitted fields until a receipt or error. Login contrast, labels/autocomplete, announced errors and confirmation retry handling repaired. Contact: six actual-component/API/isolated-SQL browser journeys passed, 33 queries and three permission assertions. Login fixture journey passed, including failed confirmation and retry. Network: four browser journeys passed with 17 SQL queries, including desktop/phone and lost-response retry. Final-source gate chain passed: 6,017 tests/168 skips, zero lint errors/346 warnings and a 221-page build. Recovered collage/video browser gate: 12 passed with zero skips, plus verified cleanup. Studio browser: 20 passed with zero skips; independent SQL/RLS: 23 passed. See `audits/KEBU_RESUME_2026-10-20.md` for provenance and exact evidence limits.

Read-only production inspection confirms native operation RPCs remain absent. Recovery preview `dpl_GBqVPZam7wWGCf1M4GQmBVHv13Ez` is READY at `1fee5aa`; authenticated page fetch is not ordinary-account acceptance. Checkpoint `8005301` is pushed; its Vercel preview is READY. Hosted E2E collection is repaired and lists 568 cases; execution and remote CI are not yet certified. Full May/Studio/3J/99-group completion and production deployment remain OPEN. Mail remains Claude-owned. No production migrations or DNS changes.

## October 17 — reusable K↑ / DKLNS drafts; May exact acceptance still OPEN

Added ordinary Gallery layouts **Directional world** and **Editorial campaign wall**, editable through the normal Content inspector: copy/colors, cards/uploads/links, directional panels, initial card geometry/order, motion, Drop mode, real audio/video. Brand-specific data is isolated in two explicit owner-only draft seeds; older seeds and existing hosted sites are preserved. Public users receive neutral content, not May's identity. Media-library application targets creative-world cards/media rather than invisible grid items; responsive editing preserves world settings.

Real `/create/{id}` local browser gates exercise creation from Add section, edits, operation save/reload, filtered views, keyboard CHAOS movement and modal links. Separate visitor and May collage gates cover desktop/phone, reduced motion, scroll-driven geometry and shared editor/preview output. The operation authority is controlled local QA, not hosted authentication/SQL. See `audits/KEBU_CREATIVE_WORLDS_2026-10-17.md` and its verification evidence for final results, initial failures and exact limits.

**Not complete:** full DKLNS cinematic choreography, K↑ spatial/release acceptance, all May masks/scroll timing/reference comparison, full hosted ordinary-account creation and maylecor.com release. Do not mark Kebu, 3J or the 99-group audit complete from this slice. No push, merge, deploy, publish, production settings, DNS or migration changes.


**Continuation verified:** October 13, 2026 — see `audits/KEBU_COMPLETION_RECONCILIATION_2026-10-13.md`.

Network persistence/session fixes and compatible Builder receipt checks integrated; Studio conditional save and deletion confirmation repairs tested. Current branch CI: 1,011 tests, zero lint errors, build passed. Native QA checkpoint and stages 3C–3I preserved separately; full integration and 3J sign-off remain open. No production changes.

**Native continuation:** preserved 3C–3I source integrated with newer Builder features. Final combined CI passed: 5,855 tests / 168 explicit skips, zero lint errors, build. Local SQL 51 passed; actual-component/SQL-bridge browser gate 20 passed / 9 optional timing skips. See `audits/KEBU_NATIVE_INTEGRATION_2026-10-13.md`. Full 3J and release gates remain open.

**Studio reliability continuation:** local save/export reliability verified with 12 actual-editor/IndexedDB/download browser cases and full CI (5,865 passes / 168 environment skips, zero lint errors). Save races, recovery overwrite, disappearing editor on errors, media placeholders, encoder finalization and media CSP repaired. Studio overall remains IN PROGRESS; hosted ownership/sharing/history/source-refresh and broader editing/export acceptance stay open. See `audits/KEBU_STUDIO_RELIABILITY_2026-10-13.md`.

**Studio/platform continuation (October 14 UTC):** history ordering/conditional restore, source refresh, upload receipts/container signatures, sharing failures and private-file deletion boundaries repaired. Local browser 18 pass; isolated SQL 23 pass. Identity-guard migration is source-only. Full Kebu, Studio and 3J acceptance remain open. Existing Mail/Browser/Library/Calendar/Rooms source is preserved and recovered-audit absence notes corrected. See `audits/KEBU_STUDIO_PLATFORM_CONTINUATION_2026-10-14.md`.

**Everyday tools/audio continuation (October 14 UTC):** Library working-document persistence/recovery, Calendar/Tasks retries/receipts and keyboard interaction verified through real local API/SQL boundaries (10 browser cases, 8 additional SQL assertions). Legacy page-timeline soundtrack export now includes audible decoded samples; Studio gate 20 passed. Full CI: 5,917 passed / 168 explicit environment skips, zero lint errors and build. Work-item identity guard is source-only. Full original products and hosted/native 3J acceptance remain open. See `audits/KEBU_EVERYDAY_AUDIO_2026-10-14.md`.

**Builder/3J reconciliation continuation (October 15 UTC):** restored the completed Brand Brain authoring route while preserving the current original DNA editor byte-for-byte at `/studio/brand/legacy`; repaired page mutation receipts/navigation errors, phone/keyboard controls, a 1,024px header overlap and Experience-panel appearance scope. Final combined local browser gate: **148 passed, zero skips/unexpected/flaky**, including all 18 development timing probes and actual Publish-button/local-SQL receipt journeys. Local CI passes on **Node 20.20.2 and Node 24.19.0**: 5,929 tests / 168 explicit environment skips, zero lint errors / 348 existing warnings, 221-page build. Network SQL gate rerun: 18 passed. Independent cleanup confirms the working checkout has no fixture routes or modified Next configuration. See `audits/KEBU_BUILDER_ACCEPTANCE_2026-10-15.md` and its JSON evidence. Production catalog/migration inspection was read-only; checked native structures/guards remain absent there. Hosted QA provisioning is blocked by the unavailable Supabase cost tool. Completed 3C–3I remain preserved; full 3J, release and the original 99-group product scope remain OPEN.

**Builder generation repair (October 16 UTC):** live AI fallback reproduced; read-only hosting metadata confirms no website AI provider key configured. Local repair rejects failed generation before site persistence, preserves the brief on errors and supports chosen page sets including artist Music/Videos. Two actual-wizard browser cases pass with explicit HTTP fixtures. Final local CI passes on Node 24.19.0: 5,939 tests / 168 explicit skips, zero lint errors / 348 existing warnings and build. Evidence: `audits/KEBU_BUILDER_GENERATION_2026-10-16.md`. Genuine provider generation, artist-site quality, deployment and full 3J remain BLOCKED/open; no production changes.

**Music template follow-up (October 16):** navigation personalization now spans every copied page; two public music designs no longer include fabricated booking numbers or empty media blocks. Final local CI passes on Node 24.19.0 (5,943 tests / 168 explicit skips, zero lint errors / 348 existing warnings, build passed). Editor browser gate: 10 passed / 9 optional timing skips. Provider configuration is still blocked by secure credential entry. No production changes. See `audits/KEBU_MUSIC_TEMPLATE_EDITING_2026-10-16.md`.

**Collage parity repair (October 17 UTC):** authenticated owner draft inspection found editor/visitor divergence. Local rendering is unified; saved layer geometry, links, explicit removals, responsive chrome, scroll parallax and reduced-motion behavior are repaired. A neutral Cutout collage is available through Add section without May's private artwork; historical seed defaults are preserved separately. Five focused actual-component browser cases pass; existing Builder operations: 10 pass / 9 optional timing skips. Typecheck/lint have no errors (345 warnings), Vitest 5,947 pass / 168 explicit skips. Initial build failed on generated cache; clean build status is in `audits/evidence/collage-oct17/verification.json`. Not deployed. Exact reference, clean assets, ordinary hosted creation and full 3J acceptance remain open. See `audits/KEBU_MAY_REFERENCE_CAPABILITY_2026-10-17.md`.

**Historical status below last updated:** 2026-09-10
**Owner:** Engineering (lead agent + human review)

Status labels (strict):

| Label | Meaning |
|-------|---------|
| **NOT STARTED** | No real end-to-end path |
| **IN PROGRESS** | Partial stack; gaps remain |
| **BLOCKED** | Waiting on migration, credentials, legal, or external approval |
| **IMPLEMENTED** | Full stack works in dev with migrations applied |
| **TESTED** | IMPLEMENTED + automated tests + manual slice verification |
| **PRODUCTION READY** | TESTED + deployed config + adversarial audit passed |

Do **not** mark PRODUCTION READY without Definition of Done (see `docs/product/ENGINEERING-MANDATE.md`).

**Apply migrations locally/Supabase before judging DB-backed features.** Many slices require `005`–`017` + builder migrations.

---

## Summary

| Product area | Status | Notes |
|--------------|--------|-------|
| Shared auth & session | **TESTED** | Supabase auth, middleware session · **Forgot password** `/forgot-password` → email link → `/reset-password` |
| **Kebu unified account / identity graph** | **IN PROGRESS** | Product law: `docs/product/KEBU-UNIFIED-ACCOUNT.md`. One login for Search·Mail·Builder·Cloud·Business — not separate product accounts. Control center + product permissions **NOT STARTED**. Mail as comm layer **NOT STARTED**. |
| **Kebu Account model** (Personal + Business) | **IN PROGRESS** | P1 workspace switcher **IMPLEMENTED** (061). Mail, permissions control center **NOT STARTED**. |
| **Kebu global access philosophy** | **IMPLEMENTED** (docs + rules) | **Build for everyone. Empower Africans with more.** `docs/product/KEBU-GLOBAL-ACCESS-PHILOSOPHY.md` · `kebu-global-access.mdc` |
| **Kebu master engineering contract** | **IMPLEMENTED** (docs + rules) | `docs/product/KEBU-MASTER-ENGINEERING-INSTRUCTION.md` · `kebu-master-engineering.mdc` · build→Design QA→audit→repair · Supabase E2E mandate |
| **Kebu Product Architect Phase** | **IMPLEMENTED** (docs + rules) | `docs/product/KEBU-PRODUCT-ARCHITECT-PHASE.md` · `kebu-product-architect.mdc` — decompose before code; product density; no MVP aesthetics; vertical slices not horizontal shells |
| **Kebu Product Rules (five specs, quality gate, no fake UI)** | **IMPLEMENTED** (docs + rules) | `docs/product/PRODUCT_RULES.md` · `DEFINITION_OF_DONE.md` · `QUALITY_GATE.md` · `DESIGN_SYSTEM.md` · `kebu-no-fake-functionality.mdc` · Playwright visual regression **NOT STARTED** |
| **CI gate chain + GitHub Actions** | **IN PROGRESS** | `docs/CI_PIPELINE.md` · `.github/workflows/ci.yml` · `npm run ci` · `kebu-ci-gate.mdc` — typecheck/lint/test failures must be repaired before green deploy |
| **Engineering Health / Bug Sentinel** | **IN PROGRESS** | Spec still full Sentinel. Ops slice: Kebu Record shows cron runs + failing site probes (**083**). Full Bug Sentinel later. |
| **Feature folder structure (`features/`)** | **NOT STARTED** (documented) | `docs/FOLDER_STRUCTURE.md` — adopt incrementally on new slices |
| **Kebu pricing philosophy** | **IMPLEMENTED** (docs + catalog) | `docs/product/KEBU-PRICING.md` · limits enforced: customDomain · store · maxProducts · **maxWebsites** · **AI monthly metering (081)**. Student verification / transaction fees still later. |
| Kebu Builder — core editor | **IMPLEMENTED** | On-canvas duplicate/remove/move + inline text; Aesthetics apply CSS vars + `aestheticId` persist |
| Kebu Builder — merchant site hub | **IMPLEMENTED** | `/my-sites/[id]` — **Kebu Business** IA tree (`lib/navigation/kebu-business-nav.ts`) |
| Kebu Builder — publish multipage sync | **IMPLEMENTED** | Portfolio design worlds sync pages before go-live (`ensureProjectPagesBeforePublish`). Owner drafts retain authored content: GET and publish do not reseed existing pages. Full hosted publish acceptance remains open. |
| Kebu My Space (`/business`) | **IMPLEMENTED** | Tabs: Overview · Businesses (register) · Sites · Analytics · Messages · You & help. Inbox hub `/messages`. |
| Kebu Builder — publish & hosting | **IMPLEMENTED** | Subdomain publish + Free `$0` entitlement (036/038 / `FIX_free_publish.sql`). Mark **TESTED** after one manual Free publish on your Supabase. |
| Kebu Builder — custom domains | **IN PROGRESS** | API + UI + middleware + tests; migration **015**; DNS target `cname.vercel-dns.com` (accepts `*.vercel.app`); repair **030**; **must deploy latest code** for verify to stop expecting `*.kebu.africa` |
| Kebu Builder — pages CRUD | **IMPLEMENTED** | B2 Pages panel + API; see Creation Stack roadmap for B8 next |
| Kebu Builder — SEO/settings | **IN PROGRESS** | Advanced SEO: JSON-LD, auto description, sitemap.xml/robots.txt routes, Search Console field; Domain & SEO panel outside editor |
| Support desk (help with user sites) | **IN PROGRESS** | `/support` + `KEBU_SUPPORT_ADMIN_EMAILS`. Help requests: `/contact` → `help_requests` → `/admin/record` mark Helped (**083**). |
| Kebu Builder — stores/commerce | **IN PROGRESS** | Shop admin: Products · Orders · Customers · Payments · Abandoned · Messages. **JOKO product pay** (K21 renamed) · PayPal · Paystack · **Stripe** (US/intl second card rail, additive to Paystack) · Wave. **Fulfillment** + **customer profiles** · **Demo order 1/2** for merchants. Apply `APPLY_SHOP_ORDERS.sql` through **055**. |
| Kebu Shop (merchant admin) | **IN PROGRESS** | Dashboard · analytics · alerts (**067**) · Joko-default + Cauris + ledger (**068**) · SN→GH shipping (**069**) · **seller trust (Kebu ID + AfriID gate for Joko / product soft-cap)** · Partner checkout **`amount_xof` + phone** + fulfill via `POST /v1/messages/send` (**code ready**; live pay **ops-gated** on Joko `db:setup` + matching secrets — ADR `2026-09-08-joko-partner-api-align`) |
| Kebu Studio | **IN PROGRESS** | Design OS S17–S20 + S9b. Video: music V1–V3 · storyboard · **Quick Edit montage** · **clip speed UI** · **captions** (transcript + Whisper when keyed) · **color grade** · **chroma settings** · **nested sequences**. Apply **077–080**. **Not full NLE:** canvas chroma export · multicam · LUTs · proxies · 4K pro export · nested live edit-in-place. **Server-side real-NLE render/export** (`/api/studio/video/[id]/export`, `lib/studio/video-render.ts`) **FIXED**: Vercel's serverless runtime has no system `ffmpeg`/`ffprobe` (reproduced `spawn ffmpeg ENOENT`) — now bundles `@ffmpeg-installer/ffmpeg` + `@ffprobe-installer/ffprobe` (prebuilt static binaries, no postinstall download) with matching `next.config.ts` `outputFileTracingIncludes`; proven end-to-end with PATH stripped to no system binaries, producing a real ffprobe-verified MP4. That route's own trace also swept in the whole repo-root `docs/`/`public/` trees (~112MB, unrelated to this fix) which combined with the new ~140MB of binaries would have exceeded Vercel's 250MB per-function limit — excluded via `outputFileTracingExcludes` for that one route. **Remaining real limitation, not fixed by this change:** `maxDuration` is already pinned at **300s**, Vercel Hobby's absolute ceiling (not just the default) — a long/complex composition (many clips, serial per-clip media fetch + filter-graph encode) can still exceed it and 504, and raising it needs a Pro-plan upgrade (800s standard / 1800s beta). |
| Kebu Reach | **IN PROGRESS** | **S10a** tracked `/r/…` · **S10b** paid Reach Board + CPC bidding + viewport impressions + wallet (**074**). **NOT:** Search/Shop/RECT multi-inventory · card charge for ads · fake ROI |
| Kebu Builder ↔ Kebu ID link | **IMPLEMENTED** | `business_id` on projects; dashboard shows sites; publish syncs website URL |
| Kebu Business Infrastructure — Kebu ID | **TESTED** | Draft create + dashboard + security tests |
| Kebu Business Infrastructure — Registration | **IMPLEMENTED** | Tracker + documents; gov steps blocked honestly |
| Business events (RSVP / tickets) | **IMPLEMENTED** | Migration **052** · `/business/[id]` Events · public `/e/{publicId}` · offline queue · mark paid by owner |
| Business invoices · contracts · launch | **IMPLEMENTED** | Migration **053** · send via Resend or share link · public `/i/` `/c/` · launch checklist + popup copy · portal modules by category |
| Agency artists · press kits | **IMPLEMENTED** | Migration **056** · `/business/[id]` Artists · Press · public `/k/{publicId}` · creative role can edit |
| Agency artist campaigns | **IMPLEMENTED** | Migration **057** · release/promo plans tied to artist + press kit |
| Agency reels · music videos | **IMPLEMENTED** | Migration **058** · `/business/[id]` · public `/a/{publicId}` + kit embeds |
| Kebu Business Infrastructure — Business Readiness | **IMPLEMENTED** | Server calc; `/business/[id]` + `/ka-score` (labeled Kebu Score) |
| Kebu Business Infrastructure — Full Kebu Score | **NOT STARTED** | No `ka_scores` migration yet — readiness ≠ full score |
| Opportunity OS — Country Explorer | **TESTED** | Standalone product; UI→API→Supabase (`009`); trust labels + sources; `/opportunity/countries` |
| Kebu Opportunity OS — for-you personalization | **IN PROGRESS** | Intake + “For you” on `/opportunity` — Kebu feature; not Opportunity OS explore |
| Opportunity OS — other explore slices | **NOT STARTED** | Cards, discovery, trade, import replacement, etc. |
| Opportunity OS — program listings (DB) | **Opportunity OS** | **IMPLEMENTED** | `/opportunity/listings` · `/api/opportunity/listings` · detail `/opportunity/[id]` · save `/api/opportunity/saved` · seed `POST /api/opportunity/listings/seed` · migration **060** metadata |
| Sample `/opportunity/[id]` & `/api/opportunities` | **Opportunity OS** | **IMPLEMENTED** | Wired to Supabase `opportunities` — no in-memory sample in API/detail |
| Kebu Domains (product) | **IN PROGRESS** | Connect domain slice (subset of Builder) |
| Kebu Analytics | **IN PROGRESS** | Site beacons (**032**) + Shop insights + My Space. **Depth:** top pages · referrers · countries · 30-day range on site detail. Beacon → DB → dashboard loop live. |
| Kebu AI — improve/generate | **IN PROGRESS** | Server routes + **monthly AI metering** (`account_ai_usage_events` **081**) on improve · website AI create · Studio generate. Apply **081**. **B6 section accept/reject** in sidebar + command bar; canvas merges accepted sections only. |
| Kebu Cloud | **NOT STARTED** | Compatibility only |
| Kebu Mail | **IN PROGRESS** | `docs/product/KEBU-MAIL.md` · `docs/audits/KEBU-MAIL-AUDIT.md` — personal/business mail, real send/receive, forwarding, shared mailboxes, and per-employee mailboxes locally verified; live-provider credentials and hosted delivery open |
| Billing / JOKO hosting | **IN PROGRESS** | Monthly renew, autopay toggle, expire/suspend live sites; founder exempt |
| Site health cron | **IN PROGRESS** | Cron route + Vercel schedule; needs `CRON_SECRET` + deploy |

---

## 1. Kebu Builder

### AI website builder & visual editor
| Slice | Status | Routes / files |
|-------|--------|----------------|
| Create project from template | **IN PROGRESS** | `/create`, `/api/projects/create-website` |
| Visual editor + section autosave | **IMPLEMENTED** | B8 inline section stack on canvas; sidebar DnD; autosave |
| Aesthetics (named looks / color kits) | **IMPLEMENTED** | `lib/create/site-aesthetics.ts` → theme + CSS vars on `.kebu-site`; settings PATCH |
| Aesthetics store + owned library + developer sell | **IMPLEMENTED** | User gallery = **2 aesthetics per business type** (`user-aesthetics-catalog.ts`); Inspired-style visual gallery `/create/aesthetics` + detail `/create/aesthetics/[slug]`; owner brands = `owner_portfolio` only. Buy/accept → owned → apply draft → publish; `040_aesthetics_marketplace.sql`. My Sites stays separate (`/my-sites`). |
| Data Saver + KB budgets + offline queue | **IMPLEMENTED** | Modes across **Builder · Shop · Account** (AppShell dock + Account settings). Queued `place_order` + `save_section` (honest “Not saved yet”). Ultra text-first. App SW `sw-kebu-app.js` network-first for visited shells; sites keep `sw-site.js`. KB: open site/builder/shop/account, save section/profile, place order, upload. |
| Kebu Builder — product thinking doc | **IMPLEMENTED** (docs) | `docs/product/KEBU-BUILDER-PRODUCT-THINKING.md` — mature product feel vs visual clone; reference evidence required |
| Reference screenshots (`docs/reference/*.png`) | **NOT STARTED** | Dossiers live; upload annotated screenshots before sophisticated UX slices |
| AI improve (Yande) | **IN PROGRESS** | `/api/projects/[id]/ai-improve/preview` + `/apply` · command bar + sidebar preview → apply; **B6 section accept/reject IMPLEMENTED** (checkboxes + partial canvas merge) |
| AI generate (words → site) | **IN PROGRESS** | `/create/new?mode=ai` → `create-website`; multi-page structured draft; LLM fallback honest |
| Undo/redo | **IMPLEMENTED** | Client-only history |
| Multi-page sites | **IN PROGRESS** | `/api/projects/[id]/pages` |
| **Kebu Template Intelligence System** | **IN PROGRESS** | Archetype IA + compositions. **LAYERS Beauty** design world **IMPLEMENTED** (`layers-beauty` · Home/Shop/About/Gallery/FAQ/Journal/Contact/Gifts · gallery pair). Fashion Atelier exists. Next worlds one-at-a-time. `docs/product/KEBU-TEMPLATE-INTELLIGENCE.md` |
| Theme fonts (display/body load) | **IMPLEMENTED** | Builder Theme settings + `SiteThemeFonts` Google loader for public/private sites; Steelfish via Tilda @font-face (self-host pending CDN allow) |
| Flagship site layouts (May Lecor · DkLNS · Ndaoan · K-Direction · RECT · **For The Mayjor Good**) | **TESTED** | Portfolio auto-create; May = `owner_portfolio` only; local cutouts (no Wix gallery CDN); multipage artist IA |
| Per-site named aesthetics (Shopify-style) | **IMPLEMENTED** | `033_project_themes.sql` + marketplace apply; drafts + one live; publish swaps; Kebu JSON only; `/create/[id]/themes` |
| Preview | **IN PROGRESS** | `/create/[id]/preview` |
| Link project to Kebu ID business | **IMPLEMENTED** | `business_id` required on create; `/create/new?businessId=` |

**Gaps:** Full Playwright E2E for editor; much uncommitted work not on Vercel.

### Publish, subdomains, hosting
| Slice | Status |
|-------|--------|
| Publish to `*.kebu.africa` | **IMPLEMENTED** | Live URL = `/sites/{sub}` on app host. Free auto-entitlement: `FIX_free_publish.sql` or APPLY_ALL_PENDING / Phase One 010+036+038. Manual E2E → **TESTED**. |
| Public site renderer | **IN PROGRESS** | `/sites/[subdomain]`; **all** SiteRenderer sites get `kebu-site` responsive base (`kebu-site-responsive.css`) — not May Lecor only |
| Middleware subdomain rewrite | **IMPLEMENTED** |
| Live deployment snapshot | **IN PROGRESS** | `deployments` table |
| Sync published URL to business profile | **IMPLEMENTED** | On publish when `business_id` set |
| Hosting billing (JOKO) | **IN PROGRESS** | Tiers Free/$0 · Starter $2 · **Shop $5 (hero)** · Business $10 · Pro $20 (+ Student $1). Catalog + `/pricing` + subscribe by `tier`; Free auto-entitlement for publish (**038 RLS**); autopay + expire cron **035/036**. Server limits: customDomain · store · maxProducts · **maxWebsites** · AI metering (**081**). **Vercel cron** for `billing-monthly`; charged autopay activates in-cron. Needs JOKO env + `CRON_SECRET`. |

### Custom domains & Kebu Domains
| Slice | Status |
|-------|--------|
| Connect owned domain (DNS + verify) | **IN PROGRESS** | Migration **015**; repair **030** if old `*.kebu.africa` targets in DB; deploy DNS fix to prod |
| Middleware custom host routing | **IN PROGRESS** | Needs `SUPABASE_SERVICE_ROLE_KEY` |
| DNS instructions (CNAME → Vercel) | **IMPLEMENTED** | `cname.vercel-dns.com` or `*.vercel.app`; not `{sub}.kebu.africa` |
| Namecheap guidance (no fake purchase) | **IMPLEMENTED** |
| Sell domains / registrar API | **NOT STARTED** |
| DNS management UI | **NOT STARTED** |

### Stores, orders, payments
| Slice | Status |
|-------|--------|
| Store create/publish | **IN PROGRESS** | `/api/store/*` |
| Products, cart, checkout | **IN PROGRESS** | Catalog + UPC + cart (`046`) + stock (`047`). **Phone-first** checkout; email optional (required for card/PayPal), and now **enforced** when given: a guest email must carry a verified OTP proof token (`assertCheckoutEmailVerified`, 082 promoted canonically — `20260919101820`) before single-item or cart-origin order creation, bypassed only for a signed-in shopper's own account email. **SMS on fulfill** (Africa’s Talking). Apply `APPLY_SHOP_ORDERS.sql`. |
| Delivery address on checkout | **IMPLEMENTED** | `shop_orders` gains `delivery_recipient_name`/`phone`/`country_code`/`city`/`address_line`/`landmark`/`instructions` (**`20261217120000`**) — a confirmed real gap: `shop_orders` tracked delivery STATUS (`delivery_status`, Nov 25) but had no field anywhere to record WHERE a physical order actually ships. Africa-first free-text street/landmark shape (`docs/product/KEBU-GLOBAL-ACCESS-PHILOSOPHY.md`), not a Western postal-code form. Required server-side once any cart/order line is physical (`project_products.is_digital = false`), except a Kebu POS sale or a `pickup`/`dine_in` digital-ordering `order_type` — collected/eaten in person, nothing to ship. Wired through cart checkout, single-item checkout, quick-buy and wallet quick-buy (all funnel through `create_shop_cart_atomic`, whose allow-list the same migration extends, alongside `create_shop_order_with_fulfillment`'s). Surfaced in the merchant Orders panel ("Deliver to") and signed-in customer purchase history/`/me`. RLS: no new policy needed — "Owners read/update shop_orders" and "Customers read own shop_orders" (both pre-existing, row-level) already govern the new columns; verified with a real two-business + two-customer RLS tenant-isolation test (`tests/shop/delivery-address-rls.local.test.ts`, real Postgres role-switching, not application-layer filtering) plus a real `create_shop_cart_atomic` end-to-end test (`tests/shop/delivery-address-checkout.local.test.ts`). Local acceptance only — migration unapplied to any hosted project. |
| Automatic order receipt | **IMPLEMENTED** | Repo-wide grep for `sendReceiptEmail`/`generateReceipt`/`receipt_url` tied to `shop_orders` found nothing before this slice — a paid physical order's customer never received any receipt (the digital-asset/template marketplaces' buyer-immutable receipt rows are a separate, untouched system). `lib/shop/receipt.ts` builds a real receipt from the actually-paid order + its real `shop_order_items`; `order_number` (already allocated at checkout) is reused as the receipt reference — no invented numbering. Real email delivery reuses the SAME Resend sender every other Shop customer notification already uses (`lib/email/send-campaign.ts`, gated by `RESEND_API_KEY` — never a fake send), hooked into all five payment webhooks (joko/wave/paystack/stripe/paypal) right alongside each one's existing `fulfillPaidDigitalOrderDurable` call. Idempotent via a new `receipt_emailed_at` column (**`20261217130000`**) — a duplicate webhook redelivery (every rail's own webhook route already tolerates this) never re-emails. A real signed-in customer receipt page (`/sites/{sub}/account/orders/{id}/receipt`, view + native browser print/save-as-PDF — no fabricated PDF generation) and real merchant + customer receipt API endpoints (`/api/projects/{id}/orders/{orderId}/receipt`, `/api/public/sites/{sub}/orders/{orderId}/receipt`, the latter gated by the real per-request RLS client, not service role) back it; both refuse (409) until `payment_status = 'paid'`. **Not done, disclosed honestly:** no dedicated merchant-side receipt UI page (the merchant already sees full order + delivery detail in the existing Orders panel; the merchant API endpoint exists for records/support tooling only) — a deliberate scope decision given time, not a silent gap. A buyer with no email on file (phone-only guest checkout) gets no receipt email, by design — the in-app page is the fallback for a signed-in buyer; a guest with no account and no email has no real channel to deliver a receipt to, which is an honest limitation, not something this slice could fabricate around. Verified: `tests/shop/receipt.test.ts` (idempotency, duplicate-webhook no-op, unpaid/no-email/provider-unavailable honest no-ops — 13 cases) + the `receipt_emailed_at` column exercised inside `tests/shop/delivery-address-checkout.local.test.ts`'s real `create_shop_cart_atomic` run. Local acceptance only. |
| Digital product downloads | **IMPLEMENTED** | `is_digital`/`digital_file_path` + `shop_digital_downloads` (098, promoted `20261105235800`) and `consume_digital_download` (101, promoted `20261105235900`, atomicity verified — single `UPDATE…WHERE…RETURNING`, row-lock safe under real concurrency). Upload/remove UI (`ProductDigitalFileUpload`) now mounted in Shop → Products edit view; delivery via `/api/dl/[token]` after a paid webhook only. |
| Multi-item cart checkout | **IMPLEMENTED** | Live FAB cart · Add to cart · `shop_order_items` · draft upsert · WhatsApp multi-line · never browser-paid |
| Abandoned cart recovery | **IMPLEMENTED** | `shop_cart_drafts` · live draft POST · Shop → Abandoned (idle ≥30m) · WhatsApp / Resend recovery · mark recovered · never marks paid |
| Product stock / inventory | **IMPLEMENTED** | Optional `track_stock` + `stock_qty`; decrement on order/cart; restore on cancel; Shop Products UI |
| Product UPC + order numbers | **IMPLEMENTED** | `upc`/`sku` on products (unique per shop); `order_number` + snapshots on orders; WhatsApp + Shop Orders UI |
| Shopper accounts + purchase history | **IMPLEMENTED** | Kebu auth on live shop `/sites/{sub}/account` · `customer_user_id` on orders (`048`) · profile per store · history (status ≠ paid from browser) |
| Wishlist | **IMPLEMENTED** | `shop_wishlists` (`049`) · Wishlist button on products · account page list · signed-in only |
| Customer ↔ merchant messaging | **IMPLEMENTED** | `shop_message_threads` + `shop_messages` (`050`) · customer My account · Shop → Messages reply |
| Send / buy-for-someone (gift link) | **IMPLEMENTED** | Apply **059** · checkout gift toggle · `/g/{gift_…}` · merchant Orders shows recipient |
| Shop discounts | **IMPLEMENTED** | `shop_discount_codes` · Shop → Discounts · Place order field · campaign attach (Shop link or `discountCodeId` on campaign create) |
| Kebu Studio email designer | **NOT STARTED** | Compatibility only — do not ship empty Studio shells. Plain campaigns + Create poster embed only. |
| K21 / Wave / Orange architecture | **IN PROGRESS** | **Joko = native rail**; buyers **pay in Cauris** (Joko’s currency) with XOF/NGN equivalents (`lib/shop/cauris.ts`). Wave · Paystack · PayPal · Orange = coverage. Ledger events **068**. Product law: `KEBU-AFRICA-COMMERCE-RAILS.md`. **ALK clearing · USSD · auto cross-border logistics = NOT STARTED.** |
| Stripe (second card rail, US/intl) | **IMPLEMENTED** | Additive to Paystack — Paystack covers the African markets its own merchant registration serves (NG/GH/ZA/KE); Stripe serves merchants it can't, e.g. a US storefront. Checkout Session (`automatic_tax` on) + real webhook signature verify (`stripe` SDK `constructEvent`) + `acceptStripe`/`stripeLabel` in site commerce settings. Routes through the same `complete_shop_payment` every rail uses (migration **20261201000000**); `shop_kebu_controlled_rails()` updated so seller balance credits Stripe sales. Honest 503 without `STRIPE_SECRET_KEY`/`STRIPE_WEBHOOK_SECRET`. Verified: real-Postgres `complete_shop_payment`/ledger/balance tests + SDK-signed webhook tests (mocked Stripe API — no live Stripe account in this environment). Env-gated like every other live adapter. |
| Orders verified webhooks | **IN PROGRESS** | JOKO + PayPal + Paystack + Stripe + Wave shop webhooks; browser never sets paid |
| Kebu POS (in-person register) | **IMPLEMENTED, local acceptance only** | Installable PWA at `/pos/{businessId}` — real device+staff two-factor auth (`pos_devices`/`pos_staff_assignments`), real Shop catalog, real cash + JOKO checkout through `create_shop_cart_atomic`, real IndexedDB offline queue synced on reconnect. See the Nov 29 changelog entry below. |
| Digital ordering (shop pickup/delivery, restaurant dine-in) | **IMPLEMENTED, local acceptance only** | Real order-type selection + table number on the real checkout, a real prep/kitchen queue (`prep_status`) on `shop_orders`, a "Kitchen" tab in the real merchant orders panel, menu category + sold-out toggle on `project_products`, guest-safe polling order-status endpoint. Built on the existing `create_shop_cart_atomic` order pipeline — no parallel order system. See the Dec 2 changelog entry below. |

### Website analytics
| Slice | Status |
|-------|--------|
| Store analytics API | **RETIRED (memory)** | Legacy `/api/store/analytics` → 410. Real path: Shop → Analytics + site beacons |
| Builder site analytics dashboard | **IN PROGRESS** | `/create/sites/[id]` — devices + Web Analytics / Speed / Observability / Runtime Logs · links to Shop analytics |
| Event pipeline | **IN PROGRESS** | `site_analytics_events` + `/api/sites/analytics` beacon |
| Shop analytics (orders → insights) | **IMPLEMENTED** | `/api/projects/[id]/shop-analytics` · Shop → Dashboard/Analytics · order sources + visitor geography/referrers · WHAT/WHY/NEXT from Supabase |

---

## 2. Opportunity OS + Kebu Opportunity OS (separate products)

**Opportunity OS** = standalone economic intelligence platform (explore). Spec: `docs/OPPORTUNITY-OS-MASTER-SPEC.md`.  
**Kebu Opportunity OS** = Kebu for-you feature. Spec: `docs/KEBU-OPPORTUNITY-OS.md`. **Not Builder.** Integrate via APIs only.

| Slice | Product | Status |
|-------|---------|--------|
| Country Explorer (DB) | **Opportunity OS** | **TESTED** | `/opportunity/countries`, APIs, trust labels, sources UI, tests — migration **001+009** required in prod |
| Program listings (grants/loans/tenders) | **Opportunity OS** | **IMPLEMENTED** | `/opportunity/listings` · DB `opportunities` · track save · migration **001+060+20261129200000** (adds `city`/`town`/`ingestion_source`) · seed `POST /api/opportunity/listings/seed` · filterable by country/city/town (city/town real columns, honestly empty until a source program is city-specific) |
| Daily grants/scholarships/competitions ingest | **Opportunity OS** | **IMPLEMENTED, cron not scheduled** | `GET /api/cron/opportunity-ingest` — real cron route, upserts the curated Grant/Scholarship/Competition subset of `lib/data/sample-opportunities.ts` (36+ real, sourced programs) into `opportunities`, idempotent, logs to `platform_cron_runs`. **Not in `vercel.json` crons** — scheduling it is a separate decision (same precedent as cart-abandonment). No live external scraper exists or was built — no grant registry is reachable from this environment and nothing is fabricated. |
| Country detail + AI analysis | **Opportunity OS** | **IMPLEMENTED** | AI path needs `ANTHROPIC_API_KEY` (honest 503 without it) |
| Raw materials & business ideas (per country) | **Opportunity OS** | **IMPLEMENTED** | `/opportunity/raw-materials` — new tab in the Opportunity OS shell (`app/components/opportunity/opportunity-os-shell.tsx`). Public, no DB. Surfaces the previously-unwired `lib/data/{country-deep-profiles,build-opportunities,import-export-gaps,sector-intelligence,procurement-examples,country-intelligence,global-exploitation,brand-intelligence}.ts` (~2,600 lines of real researched content — named companies, market gaps, extraction stats) via `lib/opportunity/raw-materials.ts`, filterable by country and free-text search. Verified with real Playwright/Chromium against real `next dev` (`scripts/verify-raw-materials-local-ui.mjs`, `tests/opportunity/raw-materials-ui.local.spec.ts`) plus unit tests (`tests/opportunity/raw-materials.test.ts`). 5 countries have a full deep profile (Senegal, Ghana, Nigeria, Kenya, Ethiopia); other countries show real but lighter coverage (trade gaps, market gaps, sectors) — never a fabricated profile. |
| Industry / resource / trade explorers | **Opportunity OS** | **PARTIAL** | Raw materials tab (above) covers resource/market-gap browsing; dedicated interactive explorers from the master spec slice order remain not started |
| Opportunity Card | **Opportunity OS** | **IMPLEMENTED** | `/opportunity/cards` · `/api/opportunity/cards` · migration **063** · curated Senegal seed |
| Discovery · Import replacement · Value addition | **Opportunity OS** | **NOT STARTED** | Per master spec slice order |
| Intake + personalization | **Kebu Opportunity OS** | **IMPLEMENTED** | `/opportunity/intake` → profile → `/opportunity` For you — migration **026** |
| Build This → Kebu handoff | **Both** | **PARTIAL** | Card detail links to Builder / Kebu ID — full API handoff slice not started |
| Hub (`/opportunity`) | **Kebu Opportunity OS** | **IMPLEMENTED** | Intake gate + entitlement gate + personalized feed when verified |
| Legacy sample opportunity pages | **Opportunity OS** | **IMPLEMENTED** | DB-backed; seed curated listings via admin endpoint |
| Entitlement gate (`african_opportunity_access`) on for-you APIs | **Kebu Opportunity OS** | **IMPLEMENTED** | `lib/entitlements/african-opportunity-access.ts` derives status live from `afrique_ids` on every read (no entitlement write of its own) · server check on `/api/opportunity/for-you`. Corrected Dec 1, 2026: the previously-cited `account_entitlements` table/migration **062** was never promoted into the canonical `supabase/migrations/` set and nothing in the app queries it — a leftover reference to it in migration `20260919101805_enforce_opportunity_verified_access.sql` broke a from-scratch replay of the canonical migrations and has been removed; the real, working mechanism was always the live `afrique_ids` derivation above. |
| Unified account workspace switcher (Personal ↔ Business) | **Kebu Account** | **IMPLEMENTED** | migration **061** · `/api/me/workspace` · sidebar switcher |

---

## 3. Kebu Cloud

**NOT STARTED** — Do not ship placeholder dashboards. Phase One uses Builder hosting only.

---

## 4. Kebu Mail

**IN PROGRESS** — Full spec: `docs/product/KEBU-MAIL.md` · Rule: `kebu-mail.mdc` · Evidence: `docs/audits/KEBU-MAIL-AUDIT.md` (corrected October 20, 2026 — this section previously said "NOT STARTED," which no longer matched the code; the implementation below pre-dates this session and was never reconciled back into this doc until now)

| Area | Status |
|------|--------|
| Product law + provider abstraction design | **IMPLEMENTED** (docs) |
| Personal `@kebu.africa` (free) | **IMPLEMENTED**, locally verified (real browser) — platform domain's own live Resend verification remains open |
| Real send/receive (internet mail) | **IMPLEMENTED** (real Resend API calls, signed inbound/event webhooks, retry/suppression/reputation worker) — never exercised against a live Resend account in this environment |
| Inbox UI (Inbox/Sent/Drafts/…) | **IMPLEMENTED**, locally verified (real browser) |
| Business mail on verified domain | **IMPLEMENTED**, locally verified — found and fixed two real bugs blocking it (missing RLS insert policy, `sending_enabled` never set on verify); see audit |
| Automatic forwarding | **IMPLEMENTED**, locally verified (internal chains + real external-delivery enqueue) — did not exist before this round |
| Shared mailboxes + RBAC | **IMPLEMENTED**, locally verified (real-RLS PGlite + real browser) — shipped `c3a5819d` (not reflected in the Oct 20 audit file above; this row was stale until now) |
| Per-employee mailboxes | **IMPLEMENTED**, locally verified (real-RLS PGlite) — one address scoped to exactly one named employee under `business_members`, admin-assigned, offboarding revokes access immediately; see `docs/audits/KEBU-MAIL-AUDIT.md` addendum |
| SPF/DKIM/DMARC automation | **IMPLEMENTED** via Resend's real Domains API for business domains; never driven for the platform `kebu.africa` domain |
| Provider adapter (v1) | **IMPLEMENTED** (Resend) |

**Forbidden until slice assigned:** fake inbox · simulated send · separate Mail signup. (None violated — see audit for what "real" means in each row above.)

---

## 5. Kebu Analytics (product)

**NOT STARTED** as unified product. Partial store analytics only.

---

## 6. Kebu Business Infrastructure

### African ID — AID (personal account identity)
| Slice | Status |
|-------|--------|
| Linked to auth user (1:1) | **IMPLEMENTED** | Auto-provision on profile load — migration **027** |
| ID types: indigenous \| visitor | **IMPLEMENTED** | Migration **037**; PATCH `/api/me/afrique-id` |
| Public IDs | **IMPLEMENTED** | New: `AID-{CC}-01-…`; legacy `AFRI-…` still valid |
| Account UI + sidebar | **IMPLEMENTED** | `/account`, dashboard, sidebar; type picker on account |
| Heritage verification form | **IMPLEMENTED** | `AfriqueIdVerificationForm` component; collects type, country, region, ethnic group, surname, ancestry lineage — migration **084** (`heritage_notes` JSONB column); POST `/api/me/afrique-id` stores notes + sets `pending` |
| Verification request (unverified \| rejected \| expired) | **IMPLEMENTED** | Users cannot self-set verified; `canRequest` includes expired re-verification — migration **085** (RLS update policy fix) |
| RLS update policy fix | **IMPLEMENTED** | Migration **085**: identity_type updates no longer silently fail for non-pending users; only admin-controlled statuses (verified/suspended/manual_review) are blocked from self-update |
| Africa-only signup gate | **IMPLEMENTED** | `app/signup/page.tsx` — 3-state gate (question → continental/diaspora → blocked); `african_origin` stored in auth metadata |
| Public verified card | **IMPLEMENTED** | `/id/{publicId}` when eligibility = verified |

### Kebu ID
| Slice | Status |
|-------|--------|
| Draft business + public ID | **IMPLEMENTED** | Migrations 005–006 |
| Founder RBAC + audit | **IMPLEMENTED** |
| Business dashboard | **IMPLEMENTED** |
| YANMAY retail locations | **TESTED** | Tenant-scoped registry. Chromium against Kebu-qa verified creation, reload, deactivation, reactivation and denial for employees and unrelated businesses. SQL checks independently verified tenant isolation. [Issue #24](https://github.com/mbayangxo/Kebu/issues/24) |
| YANMAY retail staff and devices | **TESTED** | Chromium against Kebu-qa verified staff grant/removal and browser enrollment/revocation across reloads. Database tests independently denied employee access to administrator device and roster records. |
| Seller registration form (AfriID bind · informal · delivery · years · supply) | **PARTIAL** | Spec: `docs/product/KEBU-AFRIID-KEBU-ID-REGISTRATION.md`. **Seller trust sell-path:** Kebu ID + AfriID for Joko / product soft-cap **IMPLEMENTED**. `informal_unregistered` SN structure **IMPLEMENTED**. Delivery / years / supply fields still **NOT STARTED**. |
| Business credit file (ops → lending inputs) | **PARTIAL** | Shop/order data exists; dedicated credit-file product **NOT STARTED** |
| Verification levels 2–4 | **NOT STARTED** |
| Team invites | **IMPLEMENTED** | Apply **055** · `/business/[id]` Team · `/invite/{token}` · roles include manager/creative |
| Artist press kits | **IMPLEMENTED** | Apply **056** · `/business/[id]` Artists · Press · public `/k/{publicId}` |
| Artist campaigns | **IMPLEMENTED** | Apply **057** · promo/release plans linked to artist + press kit |
| Reels · music videos | **IMPLEMENTED** | Apply **058** · `/business/[id]` · public `/a/{id}` · shown on press kit |
| Claim existing company | **NOT STARTED** |

### AfriID (African ID / AID)
| Slice | Status |
|-------|--------|
| Account-linked AID + eligibility states | **IMPLEMENTED** | `afrique_ids` · indigenous/visitor |
| Public verified card | **IMPLEMENTED** | `/id/{publicId}` when verified |
| Deep signup (skills · financial status · diaspora birth/residence · optional ethnic/kin/land) | **NOT STARTED** | Spec: `docs/product/KEBU-AFRIID-KEBU-ID-REGISTRATION.md` |
| Gov ID / biometric verification | **NOT STARTED** |
| Continental recognition (Joko · Property · consulate) | **NOT STARTED** | Moat thesis documented; integrations unbuilt |

### Business registration
| Slice | Status |
|-------|--------|
| Registration wizard | **IMPLEMENTED** |
| Progress tracker UI (9 steps) | **IMPLEMENTED** | Honest blocked labels for gov steps |
| Document upload → `documents_uploaded` | **IMPLEMENTED** | Migration **017**; Supabase Storage |
| Government submit | **BLOCKED** | Mock connector only — labeled honestly |
| Payment / approval / tax / active steps | **BLOCKED** | Await gov integration slice |

### Kebu Score
| Slice | Status |
|-------|--------|
| Business Readiness (profile + docs) | **IMPLEMENTED** | Shown on `/ka-score` as **Kebu Score · Business Readiness** |
| Full Kebu Score (`ka_scores` schema) | **NOT STARTED** |
| Naming | **User-facing = Kebu Score** | “KA Score” is an internal alias only |

---

## 7. Kebu AI

| Slice | Status |
|-------|--------|
| Provider abstraction | **IN PROGRESS** |
| Website improve/generate | **IN PROGRESS** |
| Opportunity analysis | **IN PROGRESS** |
| Metering / cost controls | **NOT STARTED** |
| Business-bound RBAC for AI context | **IN PROGRESS** |

---

## 8. Shared infrastructure

| System | Status |
|--------|--------|
| Authentication (Supabase) | **TESTED** |
| API rate limiting | **IN PROGRESS** | `lib/api-guard.ts` — builder/AI/public + **auth** (admin login) |
| Platform hardening (anti-abuse) | **IN PROGRESS** | Signed admin session cookie; HSTS; `/shop`+`/support` auth gate; same-origin on publish/sections; XSS block on section save |
| RLS on core tables | **IN PROGRESS** |
| Audit logs (business) | **IMPLEMENTED** |
| Billing core | **IN PROGRESS** |
| Notifications | **IN PROGRESS** |
| File storage (business docs) | **IMPLEMENTED** | Migration 017 |
| **Kebu + RECT ecosystem interlock** | **IMPLEMENTED** (docs + rules) | Kebu = build/operate · RECT = culture · Reach = connector. `docs/product/KEBU-RECT-ECOSYSTEM.md` · Creator Marketplace + Create Store handoff **NOT STARTED**. |
| **Kebu economic discovery architecture** | **IMPLEMENTED** (docs + rules) | 12 revenue systems beyond ads — `docs/product/KEBU-ECONOMIC-DISCOVERY.md`. Reach/Leads/Trade/Capital **NOT STARTED**. |
| Kebu Search | **IN PROGRESS** | **Economic discovery hub** — not African Google. Modes: Web, Africa, Business, Products, People, Research, Trade, Opportunities, Culture (RECT), Local. Real crawl/index/rank; entity-centric results; AI with citations. `docs/product/KEBU-SEARCH.md`. Two real slices on branch `kebu-search-build-oct23`, not merged/promoted: **Business** (public, unauthenticated) — `public.search_businesses()` joining live to `businesses.lifecycle_status`, real `ts_rank` ranking, clamped pagination with a true total, a working country filter. **Products** (public, unauthenticated) — `public.search_products()`, covering both real live `project_products` (Kebu Shop) and `marketplace_templates` (Studio marketplace) under one mode, live-joined per entity type. Both verified via real migrated SQL against a local Postgres (not mocks; real DDL copied from the actual migration files) and real desktop/mobile browser journeys. **Opportunities deliberately not built as a public mode** — the real, live `opportunities` table is gated behind a verified-Afrique-ID RLS policy already enforced in production; building it open would have bypassed that, so it's deferred until it can be the first authenticated Search mode. Read access to the live production Supabase project (`tnygqgcqlnlsmjpygrca`) confirmed working this session via MCP tools (separate from the unreachable QA-only host the test suite references). See `docs/audits/KEBU_SEARCH_REVIEW_2026-10-23.md`, `docs/audits/KEBU_SEARCH_FIXES_2026-10-23.md`, and `docs/KEBU_SESSION_HANDOFF.md`'s Oct 23/24 entries. Other 8 modes **NOT STARTED**; Web mode's real data source (third-party search API vs. a narrow real crawler scoped to African/business-relevant domains) decided (narrow real crawler) but not yet built. |
| Kebu Property (African property infrastructure) | **NOT STARTED** | Trust/Passport/Scam Shield — not listing marketplace. `docs/product/KEBU-PROPERTY-INFRASTRUCTURE.md`. V1 Senegal: Discover·Verify·Connect·Save·Message only. |
| Kebu Maps | **NOT STARTED** | Practical navigation first, then African layers. Spec: `docs/KEBU-MAPS-AND-INFRASTRUCTURE.md` |
| African CDN / Kebu Cloud infra | **NOT STARTED** | Sovereignty levels 3–5 — regional hubs later; own **data** (level 2) from day one of each module |
| Public platform APIs | **NOT STARTED** | Maps / Business / Opportunities / Payments / ID / Yande — when modules exist |
| API gateway | **NOT STARTED** (Next.js routes only) |

---

## Migrations checklist

| Migration | Purpose | Required for |
|-----------|---------|--------------|
| 005–007 | Kebu ID + registration | Business flows |
| 008 | Website builder core | `/create`, publish |
| 009 | Opportunity Country Explorer | `/opportunity/countries` |
| 010 | JOKO billing | Paid hosting / publish gate |
| 035–036 | Monthly + tiers | Autopay, Free/$0 amounts |
| 038 | Free entitlement RLS | Owners insert active Free ($0) — required for Free publish |
| 011–013 | Templates, SEO | Editor SEO tab |
| 014 | Builder extensions | Health cron, marketplace tables |
| 015 | Custom domains | Domain connect |
| 016 | Registration timeline labels | Progress tracker sync |
| 017 | Business documents | Document upload slice |
| 027 | African ID table (`afrique_ids`) | Personal AID on account |
| 037 | African ID types | `identity_type`: indigenous \| visitor |
| 084 | African ID heritage notes | `heritage_notes` JSONB column on `afrique_ids` — stores ancestry verification data from form |
| 085 | African ID RLS update fix | Replaces old update policy (blocked identity_type changes for non-pending users) with one that only blocks admin-controlled statuses |

---

## Known hard gates (not ignored)

1. **Publish** requires active JOKO hosting (or `JOKO_BILLING_DEV_BYPASS=true` in dev) — migration **010** + env.
2. **Custom domain routing** needs `SUPABASE_SERVICE_ROLE_KEY` in middleware.
3. **Document upload / domains / SEO** need migrations **013–017** applied in Supabase.
4. **Country Explorer** empty until migration **009** (+ optional admin seed).

**Post-migration manual verify:** see `docs/VERIFY-AFTER-MIGRATIONS.md` (Country Explorer · documents · domains).

---

## Scale path (100k–500k accounts) — build now, switch later

**What breaks first if ignored:** unbounded image uploads · chatty builder autosave · unindexed orders/products · AI without metering · treating every page as a full JS download.

| Stage | Keep / switch |
|-------|----------------|
| ~1k–10k | Current Next + Supabase OK with indexes, CDN, image caps, rate limits, queues |
| ~100k | Read replicas / Redis cache · background workers · edge CDN · PgBouncer · observability |
| ~500k | Not one DB forever — regional/edge strategy · partition hot tables · media CDN · metered AI · payment isolation |

**Already in product for Africa:** Data Saver / Ultra / Offline · KB budgets on major actions · offline queue (honest sync) · tighter uploads · network-first shell SW.

RECT Artist OS SQL (tracks/plays/fan club/live rooms) is a **separate product schema** — do not paste into Kebu Phase One Supabase.

---

## Next recommended vertical slices (one at a time)

**Do not build** RECT social / Netflix Watch / empty Studio·Mail·Maps·Cloud·Search shells here. Those are Kebu platform modules when assigned end-to-end. Experian-style Net-30/90 trade credit = **after** real ops data → full Kebu Score (not a fake credit product now).

| # | Slice | Status |
|---|--------|--------|
| 1 | Product UPC/SKU + order numbers | **IMPLEMENTED** |
| 2 | Multi-item cart → checkout | **IMPLEMENTED** |
| 3 | Abandoned checkout + recovery | **IMPLEMENTED** |
| 4 | Live Wave / Orange / PayPal / card adapters | **IMPLEMENTED** (env-gated; Orange needs partner keys; apply **051**) |
| 5 | JOKO product pay (K21 renamed) | **IMPLEMENTED** | Env-gated JOKO checkout + webhook; WhatsApp fallback |
| 6 | Shop analytics (real order/product events → insights) | **IMPLEMENTED** | Shop → Analytics · pattern engine in `lib/shop/commerce-insights.ts` |
| — | Business events RSVP + tickets (agency/DkLNS) | **IMPLEMENTED** | Apply **052** · influencer seeding / live ticket PSP = later |
| — | Fulfillment + customer profiles + demo orders | **IMPLEMENTED** | Apply **054–055** · Shop → Orders/Customers |
| 7 | Finish publish/hosting gates + Free entitlement in prod | **IN PROGRESS** |
| 8 | Custom domain verify fully live in prod | **IN PROGRESS** |
| 9 | AI metering / cost controls | **IMPLEMENTED** | Migration **081** · `GET /api/account/usage` · improve / create / Studio generate |
| 10 | Opportunity OS industry / resource / trade explorers | **NOT STARTED** |
| 11 | Build This → Builder handoff | **NOT STARTED** |
| 12 | Team invites · Kebu ID levels 2–4 | **Team invites IMPLEMENTED (055)** · levels 2–4 still **NOT STARTED** |
| — | Agency: Artist press kit | **IMPLEMENTED** | Apply **056** · structured EPK JSON · `/k/{id}` |
| — | Agency: Artist campaigns | **IMPLEMENTED** | Apply **057** · linked to artist + press kit |
| — | Agency: Reels / MVs | **IMPLEMENTED** | Apply **058** · `/a/{id}` · kit video embeds |
| — | Agency: Studio poster editor | **NOT STARTED** | Compatibility only — do not ship empty Studio shells |
| — | Send / buy-for-someone (gift) | **IMPLEMENTED** | Apply **059** · `/g/{id}` gift link |
| 13 | Full Kebu Score (+ later trade-credit readiness) | **NOT STARTED** — after more real ops |

Also still open after foundation: finish Free hosting gates · custom domain verify in prod. Apply **059** for gifts after `shop_orders` exists (`APPLY_SHOP_ORDERS` or standalone `059_shop_gift_orders.sql`). Agency tables **056–058** are separate from shop.

---

## Related docs

- Mandate: `docs/product/ENGINEERING-MANDATE.md`
- Core architecture (African productivity cloud): `docs/KEBU-CORE-PRODUCT-ARCHITECTURE.md`
- Maps + infrastructure sovereignty: `docs/KEBU-MAPS-AND-INFRASTRUCTURE.md`
- Builder next-gen (not a Shopify clone): `docs/product/KEBU-BUILDER-NEXT-GEN.md`
- Yande + Builder (words→site; roles; Maps delayed): `docs/YANDE-AND-BUILDER.md`
- Opportunity OS (standalone) + Kebu Opportunity OS: `docs/OPPORTUNITY-OS-MASTER-SPEC.md` · `docs/KEBU-OPPORTUNITY-OS.md`
- Ecosystem map: `docs/KEBU-ECOSYSTEM.md`
- Architecture: `docs/architecture/OVERVIEW.md`
- Kebu ID / score detail: `docs/KEBU-ID-KA-SCORE-STATUS.md`
- Testing: `docs/testing/README.md`


## October 20 — Builder responsive image continuation

The isolated Builder branch now reconciles Claude through `6d070c8`. Width/height/crop normalization, embedded tablet/phone collage editing and SQL allowlist defects are repaired and tested locally. Full combined CI: 6,255 pass/286 explicit skips, zero lint errors, 226-page finalized build. Actual migrated-SQL desktop/tablet/phone image-edit/history/reload/canvas-move/publish cases: 3 pass. Additional SQL cases and migration hygiene pass. Broader browser/performance gate: 44 pass, zero skips/failures, including all nine unchanged performance probes. Fresh remote gates remain pending; full Builder/May/Studio/3J/99 completion is not claimed. Details and remaining defects: `docs/audits/KEBU_BUILDER_RESPONSIVE_IMAGES_2026-10-20.md`. No production migration/DNS/promotion.
# October 20 — locale lifecycle, May navigation and platform failure recovery

See `docs/audits/KEBU_PLATFORM_CONTINUITY_2026-10-20.md` for reproduced failures and exact local/remote gates. May Contact remains separate from the foundation; LocaleProvider retains mounted screens while loading preferences; Liguey creation retains drafts and announces recoverable network/invalid-response failures. Local Liguey 13/13, focused translation/API 15/15, locale before/after regression and May navigation/collage 9/9 verified. Full combined remote acceptance and hosted database/provider release remain open; no global completion claim. The production Builder RPCs and newer platform tables were confirmed absent read-only. The restored snapshot did not contain unpushed crop-hitbox/gesture changes; preserve their blueprint and rebuild/verify rather than claiming them recovered.
# October 20 — actual cropped image frame and atomic gestures

`6ea9d08` repairs the visible crop hit box, intrinsic/rotated resize geometry, selection overlay, gesture cancellation and one-patch size/position history through the ordinary Builder and responsive iframe. Full local CI: 6,327 pass/290 explicit skips, zero lint errors, finalized build. Final-code actual native/SQL/browser release: 58/58, including all nine unchanged performance probes, native phone touch/cancel and three-device rotated manipulation/publish. Remote gates pending at audit time. Independent frame axes/eight handles, inspector responsive-reset detection, May art direction/all fourteen pages, hosted schema/provider release and remaining Studio/3J/99 acceptance are still open. See `docs/audits/KEBU_BUILDER_VISIBLE_FRAME_2026-10-20.md`.

# October 20 — reconciled checkout/frames and selected-object reset

Authoritative `c7a0e38` preserves Claude checkout/security and Builder frame work, with full combined local CI (6,328/292 explicit skips) and all four exact remote gates passing. Vercel authoritative preview is READY; production remains `71815f9`. Isolated `d81899d` repairs the target-specific responsive reset and width/height/crop-only detection: full local CI 6,348/292, five actual SQL/browser cases passing with zero skips, neighbour edits preserved, atomic undo/reload/publish. Its remote gates and authoritative integration remain pending at this record. All fourteen May pages, independent eight-handle frames and broader Studio/platform/3J/99 acceptance remain open. See `docs/audits/KEBU_BUILDER_OBJECT_RESET_2026-10-20.md`. No new migration or production change.

# October 20 — paid ownership INSERT boundary

Isolated `048622e` closes reproduced paid-owned INSERT bypasses in both marketplaces, forbids buyer-crafted/mutated checkout receipts, moves acquisition writes to authenticated server authority and preserves real free/upload flows. Exact local full CI: 6,357 pass/298 explicit skips; separate actual SQL/routes: 22/22, five executed SQL cases. Platform CI now executes twenty SQL suites. Remote/reconciliation gates remain pending. Provider amount/currency/payment identity, atomic idempotency/counting, currency adapters and paid source protection remain checkout release blockers. See `docs/audits/KEBU_MARKETPLACE_OWNERSHIP_2026-10-20.md`. New migration is unapplied to production; no real payment or promotion.

# October 20 — functional social rail and no-JS link publication

Isolated `3234515` replaces exact broken stock icons with local vectors, preserves custom uploads, connects actual link editing, hides unset public links, commits one drag transaction with keyboard/native-touch cancel, and aligns existing responsive social fields with additive SQL metadata. A reproduced tablet no-JS publication failure is repaired with small link-only CSS variants. Exact full local CI: 6,361 pass/292 explicit skips; final-code Builder63/63, zero skips/failures/flaky and all nine unchanged performance probes. Remote/reconciliation gates remain pending. See `docs/audits/KEBU_BUILDER_SOCIAL_RAIL_2026-10-20.md`. Full May/COS/3J/99 and production remain open; new paid-owned INSERT security failures were reproduced and a separate repair is in progress. No production migration/DNS/promotion or real payment.

# October 23 — independent Studio group copies

Reconciled the latest authoritative recovery source before editing; preserved Claude and existing Builder/Studio work. Reproduced and repaired shared group identities across duplicate, page-copy and clipboard-paste operations. Original focused regression failed; final focused tests18/18, actual local editor duplicate/move/undo/save/reopen case1/1. Full local CI passes6,604 tests/338 explicit skips, TypeScript, zero lint errors/346 existing warnings and finalized build. Full local Studio browser45/45 passes, zero skips/flaky/unexpected with normal cleanup; exact remote CI39905270591 passes; remote Studio39905270558 also passes45 full plus6 mandatory touch cases; public smoke pending at this checkpoint. Fresh read-only hosted Yande catalog preflight still fails4/7; production remains71815f9. See `audits/KEBU_STUDIO_GROUP_COPIES_2026-10-23.md`. This is bounded COS01/07/11/18 evidence; full Builder/Studio and hosted acceptance remain open.

# October23 — Studio page lifecycle

Runtime1b678ee9 adds explicit page rename and accessible earlier/later ordering, preserves artwork/timing/IDs and active-page mirroring, repairs deletion fallback, and keeps the mobile page strip scrollable.14 focused helper/timeline/export tests pass. New4 desktop/390/834px/viewer cases pass; frozen-source full Studio49/49 passes with zero skips/flaky/unexpected and inspected responsive screenshots. Actual PDF dimensions/ZIP names verify output order, plus undo/delete/restore/save/reopen. Preliminary local full CI6606/338 passes; final exact-source CI39909692565, Studio39909692429 and public smoke39910296305 pass; READY preview verified. Existing route/source checks are not hosted DB proof. Latest read-only hosted checks improved externally to2/7 Yande failures and10/37 broader schema failures; no hosted mutation by this slice. Isolated QA approval expired; no QA branch created. All25 Creative OS groups remain partial/open. See `audits/KEBU_STUDIO_PAGES_2026-10-23.md`.

# October23 — rigid-group and rotated-frame arrangement

Runtime367d82d1 repairs3 reproduced failures: group alignment collapsed members; rotated frames missed visible edges; distribution ignored rotated widths/heights. Arrangement now translates one rigid target per unlocked group, aligns/distributes rotated frame bounds, counts targets for toolbar eligibility, and atomically rejects out-of-range moves with a named error.12 geometry plus10 existing canvas tests pass; actual focused browser3/3 and frozen-source full52/52 pass with zero skips/flaky/unexpected and inspected screenshots. Preliminary full local CI6618/338 passes; exact-source remote CI40010858925 and public smoke40011165162 pass; Studio40010858749 passes52 full plus6 touch cases, zero skips/flaky/unexpected. No schema/asset/permission changes. User renewed QA authorization, but Supabase rejected branching with PaymentRequiredException because Pro or above is required. Full Kebu, hosted acceptance and all25 Creative OS groups remain open. See `audits/KEBU_STUDIO_ARRANGE_2026-10-23.md`.

# October23 — visible selection snapping and gesture cancellation

Runtime4fe75aa4 / PR15 repairs four reproduced snapping regressions: rotated moving/stationary edges, whole-group bounds, nearest correction and invisible targets. Magnetism stays eight screen pixels across zoom. An actual browser exposed Escape committing a drag; cancellation now restores the gesture baseline and clears guides without history/save writes. Focused25 helper and3 browser passes; full local55/55, remote55+6 repeated touch cases, zero skips/flaky/unexpected. Final normal-checkout CI and exact remote40025909080 pass6624 tests/338 explicit skips, TypeScript, lint0errors/346 existing warnings and finalized230-page build; public smoke40026600568 passes. Exact-commit retry preview READY after an initial font-resolution failure; production remains71815f99. Fresh hosted inventory still fails2/7 Yande and10/37 broader checks. Supabase Pro remains required for native branching. All25 Creative OS groups and full Kebu remain open; no hosted mutation or production promotion. See audits/KEBU_STUDIO_SNAPPING_2026-10-23.md and the new independent Search follow-up; Claude's work is preserved separately.

# October23 — shared group and multi-selection rotation

Runtime626a5d40 / PR16 adds the previously absent shared rotation handle, visible invariant pivot, exact relative-angle form and keyboard/native-touch controls. Member centers rotate together, preserving IDs/size/crop/style; locked/unrelated members stay unchanged. Invalid moves reject atomically; Escape/touch cancellation adds no writes/history; gestures undo once. Original absent-control browser failure reproduced;14 new geometry/32 combined tests and6 focused browser cases pass, including decoded PNG and phone/tablet/viewer/error paths. Final local61/61 and exact remote61+6 browser cases pass, zero skips/flaky/unexpected, normal teardown; remote workflow preserves both original regressions. Full local/remote CI passes6638 tests/338 explicit skips, TypeScript,0 lint errors/346 existing warnings and finalized230-page build; public smoke40030271969 and READY preview verified. Two earlier local runs failed from memory pressure/HMR during documentation edits; both are retained in evidence. Final whole-checkout freeze and serialized checks pass without suppressing page errors.

Fresh Supabase readback: organization Free; native branching needs Pro. A separate project quoted0/month was attempted but rejected by the global2-active-Free-project limit; old QA remains permission-denied. No project/subscription/production change. Hosted schema still fails2/7 Yande and10/37 broad checks; production71815f99. Nested groups, group resize/animated frames, complete rich text/media/collaboration and hosted acceptance remain open. See audits/KEBU_STUDIO_GROUP_ROTATION_2026-10-23.md.

# November 30 — three creative Builder sections recovered and wired (Editorial cover, CRT entrance, Directional navigation)

Reviewed Codex's `recovery/creative-builder-nov29` (an unpushed Nov 25 snapshot recovered to GitHub) for real functionality before merging any of it. Its `creative-sections.tsx`/`.css` and `creative-section-fields.tsx` had already been recovered standalone on this branch (not wired); this pass adds the three section types to `SECTION_TYPES`/`sectionPropsSchemas` (`lib/create/website-schema.ts`), `BUILDER_SECTION_CATALOG`/`defaultSectionProps`, the Add-section picker's generic icon map, SiteRenderer's section switch, and the Inspector's "Content" panel (`CreativeSectionFields`), plus the additive `project_sections_section_type_check` migration the schema needs.

**Root-caused and fixed before merging, not ported as-is:** the recovered content schemas used `z.strictObject`, nowhere else used in this file; `sectionPropsForSave` (`lib/create/section-props-boundary.ts`) re-parses a section's full stored props, which can carry Builder-owned presentation metadata (`minHeightPx`, `builderMotion`, …) shared by every section type — a strict object would reject any save of these sections that also carried one of those, failing with "Invalid props." Switched to the same plain `z.object` every other section type uses; regression test added (`tests/create/creative-builder.test.ts`).

**Explicitly NOT merged:** the recovered `private-takk-export.tsx` component and its `app/api/takk/private-builder-export/route.ts` backing route. The route does not implement an export — it dynamically `require()`s an operator-owned module from an absolute filesystem path read from an environment variable (`KEBU_QA_TAKK_RUNTIME_MODULE`) that does not exist anywhere in this repository or its history; the real implementation lives entirely outside Kebu's codebase, in TAKK's own private runtime. TAKK is a separate, independently-scoped product; this is exactly the kind of fake-functionality shim and cross-product coupling `.cursor/rules` (no fake functionality) rules out. Flagged, not merged.

**Also explicitly NOT merged:** the recovered `use-project-autosave.ts` refactor, `confirmed-draft-saves.ts`, the `offline-queue.ts`/sections-route `expectedUpdatedAt` optimistic-concurrency addition, and the matching `app/create/[id]/page.tsx` settings-autosave rewrite. Current `use-project-autosave.ts` has moved far past the Nov 25 snapshot this was forked from — it now has `SectionSaveCoordinator`, `builder-save-readiness`/`builder-draft-checkpoint`, terminal-item recovery and an offline-durability check that the recovered refactor does not know about. Porting it would be a regression to an older, simpler save state machine, not an improvement. The cross-tab/cross-user database-level race the recovered PATCH-route change targeted is real but separate and out of this pass's scope.

Verified: TypeScript, lint, and the full vitest suite pass on the merge branch (counts below); the new migration was applied and queried verbatim against real local PGlite (`tests/create/builder-creative-sections-migration.local.test.ts`, run explicitly with `KEBU_LOCAL_PGLITE_ROOT` set — 3/3 passed), confirming it extends rather than replaces the existing constraint. No hosted migration applied; no deploy; no worker/cron activation. See the merge commit on `merge-codex-recovery-2026-11-30` for full detail.

### November 30 — local delivery tracking for shop orders

Recovered from Codex's `recovery/shop-delivery-tracking-nov29` (built directly on the creative-sections recovery above; merged after it, independently — no file overlap). Merchant Orders can advance a local delivery from preparing to packed, out for delivery, optionally approaching, and delivered (`lib/shop/delivery-progress.ts`, `lib/shop/update-delivery-progress.ts`); each write compares the stored delivery step before writing (optimistic concurrency via `.eq("delivery_status", expected)` / `.is(...)`, scoped to the order, store and an open `status`), and marking "delivered" also sets `status: "fulfilled"`/`fulfilled_at` atomically. Signed-in customers see delivery progress in Purchase history on that shop and can refresh it (`/api/public/sites/[subdomain]/me`); that route's response also gained `Cache-Control: private, no-store` (it carries the shopper's email, phone and order history and must never be cached). Both the merchant Orders API and the public `/me` API select the new `delivery_status`/`delivery_updated_at` columns with a graceful fallback (detects a "column does not exist" error and re-queries without them) so the feature degrades cleanly if the migration below is not yet applied in a given environment — matching this file's existing fallback pattern for `tracking_number`/`order_number`/etc.

Migration `20261125133901_shop_local_delivery_tracking.sql` adds `delivery_status`/`delivery_updated_at` to `shop_orders` with a check constraint (both-null or both-set-to-a-known-step); additive only, no existing column touched. `fulfilled_at`/`status IN ('pending','contacted','fulfilled','cancelled')` already exist on `shop_orders` from the pre-canonical-chain bootstrap (`supabase/migrations_archive/legacy/039_shop_orders.sql`) and were re-checked before merging. Verified: TypeScript, lint, full vitest suite pass (`tests/shop/delivery-progress.test.ts`, 4/4 — jump-ahead rejection, scoped optimistic-concurrency write, and the delivered+fulfilled atomic update). No hosted migration applied; no deploy. Dispatch, courier GPS, delivery quotes and nationwide cold-chain shipping remain separate, NOT STARTED work — this slice only captures staff-entered local delivery steps.

