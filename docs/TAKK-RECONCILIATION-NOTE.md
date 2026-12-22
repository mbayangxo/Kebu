# TAKK architectural reconciliation — correcting a naming/identity mismatch

**Status: OPEN decision needed before `work/kebu-creative-integration-candidate` merges.** Nothing has been merged or deployed as a result of this mismatch — it exists only on an unmerged branch. This note exists so it is corrected deliberately before that branch lands, not discovered after.

## The mismatch, found and confirmed by reading both repositories directly

TAKK (`mbayangxo/TAKK`) is a real, separate, independently-developed hosting/infrastructure platform — its own README states plainly that it is "a private development implementation, not a production-certified hosting, inference or marketplace service," with a real `/v1/deploy/*`, `/v1/cloud/*`, `/v1/domains/*` API surface, real local tests, and zero live hosted deployments to date (see `docs/TAKK_CURRENT_COMPLETION_REGISTER.md` in that repo for the honest, self-reported state).

Kebu's own repository has files at `infra/takk/*` (`media.mjs`, `usage.mjs`, `deliver.mjs`, `report.mjs`, plus a systemd service/timer) that exist **only on the unmerged branch `work/kebu-creative-integration-candidate`** (commits `d6367150`, `eb12e31e`, `af7c7762`) — they do not exist on `main`, `work/prod-merge-dec15`, or `work/kebu-completion-audit-oct13`.

Reading these files directly: **they are not an integration with the real TAKK product at all.** They are a self-contained local HTTP video-origin server with its own local SQLite usage-metering. They use "TAKK" only as a naming convention (`TAKK_ALERT_URL`, `TAKK_STAGE` env vars for a Kebu-internal staging webhook alert) and never call any of TAKK's actual API endpoints.

**The risk the founder flagged is real**: if `work/kebu-creative-integration-candidate` merges as-is, Kebu would ship a self-built video-hosting layer wearing TAKK's name — exactly the "Kebu must not create a competing hosting system" problem, and exactly the kind of identity confusion the founder's own instructions warn against across ALKEBULAN's three companies.

Kebu's own prior audit trail already independently reached the same conclusion before this review: `docs/audits/KEBU_OFFLINE_AND_TAKK_2026-11-18.md` on `main` states "TAKK is separate, unverified, treat prior TAKK claims as unconfirmed" — this note doesn't contradict that finding, it extends it with the specific unmerged-branch evidence.

## What correcting this actually requires — scoped, not yet done

This note records the decision needed; it does not attempt the engineering fix itself (real TAKK API integration is multi-batch work, and TAKK itself admits it has no live hosted deployment yet to integrate against — see the TAKK audit above). Before `work/kebu-creative-integration-candidate` merges, one of these needs to happen:

1. **Rename, don't integrate (short-term, safe).** Rename `infra/takk/*` and its env vars to something that doesn't imply a TAKK relationship (e.g. `infra/video-origin/*`, `KEBU_VIDEO_ALERT_URL`) — this is a same-day, mechanical, low-risk fix that removes the identity confusion without pretending a real TAKK integration exists yet.
2. **Build the real integration (longer-term, blocked on TAKK itself).** Once TAKK has an actual live hosted deployment capable of serving real traffic (it does not yet — see the hosting-readiness audit: HTTPS/TLS, domain routing, telemetry, backups, rollback, and execution-level tenant isolation are all RED/YELLOW, local-sandbox-only), Kebu's video-delivery path could genuinely call TAKK's `/v1/deploy/*` family instead of running its own origin server. This is not realistic until TAKK's own hosting-readiness gaps close.

## Recommendation

Do option 1 (rename) as a prerequisite before merging `work/kebu-creative-integration-candidate` — it is cheap, removes the actual risk the founder named, and does not block anything else. Option 2 should wait until TAKK's own hosting-readiness audit (see `docs/audits/` for the full GREEN/YELLOW/RED breakdown) shows it is actually capable of serving a real Kebu-generated website, which it currently is not.

_Recorded 2026-12-22, from a direct read of both `mbayangxo/TAKK` and the unmerged `work/kebu-creative-integration-candidate` branch. No file was modified in either repository to produce this note._
