# Kebu — Test Integrity Gate

Recorded 2026-12-25, verbatim owner directive, triggered by a real finding: this session's regression baseline had been silently skipping an unknown number of `.local.test.ts` files all along whenever `KEBU_LOCAL_PGLITE_ROOT` was unset, masking 2 real pre-existing failures (`docs/KEBU_DEFERRED_ITEMS_LEDGER.md` row D23). The owner's instruction: this needs a **permanent** gate, not a one-time fix for the two failures found.

This is a requirements document, not a completion claim — cross-reference `docs/KEBU_COMPLETION_REGISTRY.md` for what is actually built.

## 1. Required capabilities

1. **Audit test discovery across all suites and development tracks** — confirm what Vitest/Playwright actually collect as runnable tests on each active branch, not just what a `grep`-able file count suggests.
2. **Classify every skipped test with an explicit reason** — "missing local Postgres/PGlite," "externally blocked (paid AI credential / unreachable hosted service)," "intentionally `.skip()`'d with a comment," etc. A skip with no classified reason is itself a finding, not a silent pass-through.
3. **Prevent a missing environment variable from silently excluding a mandatory acceptance test.** A test whose real prerequisite (e.g. `KEBU_LOCAL_PGLITE_ROOT`) is unset must be reported as **blocked-not-run**, distinct from both "passed" and "intentionally skipped" — never folded into a generic skip count that reads as harmless.
4. **Report discovered, executed, passed, failed, skipped, and externally-blocked counts separately.** The single collapsed "`X passed, Y failed, Z skipped`" line every batch has reported this session is not wrong, but it is not enough on its own going forward — a real regression report must show all six categories so a reviewer (human or agent) can tell the difference between "856 tests intentionally don't apply here" and "856 tests silently never ran."
5. **Verify local PGlite and PostgreSQL test environments are correctly configured** — as part of the gate itself, not assumed once at the start of a session. A disposable Postgres cluster or PGlite root that silently isn't wired up is exactly the failure mode that produced D23.
6. **Investigate and resolve the two newly discovered failures** (`tests/shop/delivery-address-rls.local.test.ts`, `tests/studio/scheduled-posts.local.test.ts`) **without weakening assertions or removing tests.** A fix that makes a failing assertion pass by loosening it, or that deletes/skips the failing test, does not satisfy this requirement — the root cause must be found and fixed, or the test's premise must be shown to be genuinely wrong (and corrected, not deleted) with evidence.

## 2. Reconciliation requirement

**Reconcile the historical regression baseline against the corrected test configuration at the next consolidated integration checkpoint** — the same checkpoint already recorded in `docs/KEBU_IMPLEMENTATION_QUEUE.md`'s "Consolidated integration audit required before merging the three active development tracks" rule. This gate's corrected, fully-categorized numbers become part of that same audit, not a separate event — every "X passed, Y failed, Z skipped" figure reported across this session's batches gets re-stated against the corrected configuration at that point, so the historical record is accurate rather than quietly superseded.

## 3. Deferred-items ledger requirement

Any newly discovered gap found while building this gate (a suite that turns out to have its own separate discovery problem, a second silently-misconfigured environment variable, etc.) is recorded as its own row in `docs/KEBU_DEFERRED_ITEMS_LEDGER.md` with dependency/completion-criteria/return-point, the same discipline as every other deferred item — never fixed quietly off to the side without a record.

## 4. Sequencing

This extends the in-progress investigation already assigned (ledger row D23) rather than starting a separate track — the same agent that found the two failures builds the permanent gate once they're resolved, since it already has the context. Does not interrupt the other two active development tracks. No additional spending or deployment authorized.

A full local regression runs the serialization and FFmpeg timing suites before starting the parallel Vitest workers. Both retain their original performance ceilings. A single result includes both phases. Wait for the regression to finish before launching a Next build or other performance-sensitive acceptance on the same executor. Raw Vitest JSON stays in disposable storage and is removed after it is read.
