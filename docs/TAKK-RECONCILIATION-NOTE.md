# TAKK architectural reconciliation — correcting a naming/identity mismatch

**Status: DONE.** Fixed directly on `work/kebu-creative-integration-candidate` at commit `e2a73703` (2026-12-23), per the founder's explicit instruction to reconcile this now rather than merge it unresolved. Nothing was ever merged or deployed with the mismatch live.

## The mismatch, found and confirmed by reading both repositories directly

TAKK (`mbayangxo/TAKK`) is a real, separate, independently-developed hosting/infrastructure platform — its own README states plainly that it is "a private development implementation, not a production-certified hosting, inference or marketplace service," with a real `/v1/deploy/*`, `/v1/cloud/*`, `/v1/domains/*` API surface, real local tests, and zero live hosted deployments to date (see `docs/TAKK_CURRENT_COMPLETION_REGISTER.md` in that repo for the honest, self-reported state).

Kebu's own repository has files at `infra/takk/*` (`media.mjs`, `usage.mjs`, `deliver.mjs`, `report.mjs`, plus a systemd service/timer) that exist **only on the unmerged branch `work/kebu-creative-integration-candidate`** (commits `d6367150`, `eb12e31e`, `af7c7762`) — they do not exist on `main`, `work/prod-merge-dec15`, or `work/kebu-completion-audit-oct13`.

Reading these files directly: **they are not an integration with the real TAKK product at all.** They are a self-contained local HTTP video-origin server with its own local SQLite usage-metering. They use "TAKK" only as a naming convention (`TAKK_ALERT_URL`, `TAKK_STAGE` env vars for a Kebu-internal staging webhook alert) and never call any of TAKK's actual API endpoints.

**The risk the founder flagged is real**: if `work/kebu-creative-integration-candidate` merges as-is, Kebu would ship a self-built video-hosting layer wearing TAKK's name — exactly the "Kebu must not create a competing hosting system" problem, and exactly the kind of identity confusion the founder's own instructions warn against across ALKEBULAN's three companies.

Kebu's own prior audit trail already independently reached the same conclusion before this review: `docs/audits/KEBU_OFFLINE_AND_TAKK_2026-11-18.md` on `main` states "TAKK is separate, unverified, treat prior TAKK claims as unconfirmed" — this note doesn't contradict that finding, it extends it with the specific unmerged-branch evidence.

## What was actually fixed, commit `e2a73703`

1. **Renamed, not integrated.** `infra/takk/*` → `infra/media-origin/*`, `scripts/package-takk-runtime.mjs` → `scripts/package-standalone-runtime.mjs`, `scripts/takk-private-https.mjs`/`scripts/test-takk-private-https.mjs` → `scripts/qa-private-https-gateway.mjs`/`scripts/test-qa-private-https-gateway.mjs`. Every `TAKK_*` env var (`TAKK_STAGE`, `TAKK_ALERT_URL`, `KEBU_TAKK_QA_BACKEND_ORIGIN`, and the 7 TLS/gateway vars in the private-HTTPS script) renamed to `MEDIA_ORIGIN_*`/`QA_*` equivalents. Systemd units and their internal paths/descriptions renamed to match. A repo-wide grep after the rename confirmed no remaining reference to the old paths or env var names anywhere outside this history.
2. **Added the adapter-interface shape, not just a rename.** New `infra/media-origin/provider.mjs` defines an explicit `MediaOriginProvider` contract (`serve`, `ledger`) and a `createMediaOriginProvider(which)` factory. It labels the existing SQLite-backed implementation `TEMPORARY_LOCAL_FALLBACK` and documents the real TAKK endpoints (`/v1/deploy/*`, `/v1/cloud/*`, `/v1/domains/*`) a future `takk` adapter would call once TAKK's own hosting-readiness audit shows it capable. Asking the factory for `'takk'` today throws explicitly rather than silently serving the local fallback — so a future real rollout can never be mistaken for already having happened.
3. **Verified, not just renamed.** All three local test files (`media.test.mjs`, `usage.test.mjs`, `test-qa-private-https-gateway.mjs`) pass against the renamed/re-pointed files; `tsc --noEmit` and `eslint` on every changed file are clean.

Real TAKK API integration (calling TAKK's actual `/v1/deploy/*` family instead of running Kebu's own local origin server) remains blocked on TAKK's own hosting-readiness gaps (HTTPS/TLS, domain routing, telemetry, backups, rollback, tenant isolation — all RED/YELLOW, local-sandbox-only per the hosting-readiness audit) and is not attempted here. `provider.mjs` exists so that integration has a clear, pre-named place to land without another rename.

_Recorded 2026-12-22 (mismatch found), fixed 2026-12-23 (commit `e2a73703` on `work/kebu-creative-integration-candidate`)._
