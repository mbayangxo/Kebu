# JOKO security remediation handoff

**Status: OPEN. Do not activate live/production financial operations on JOKO until every item below is independently re-verified as fixed in production.**

This is a handoff, not a fix — it exists in the Kebu repository because this is where the founder's own instruction asked for it to be recorded, but every finding below is about **JOKO's own codebase and production system** (`mbayangxo/JOKO`), not Kebu's. This session has read-only access to JOKO's repository and no access to JOKO's production infrastructure, so nothing here has been — or could be — fixed from this side. These findings need JOKO's own dedicated security remediation workstream.

## How this was found

A read-only architectural review of `mbayangxo/JOKO` (tasked with checking that Kebu correctly calls JOKO's Partner API rather than reimplementing payment logic — see "Kebu → JOKO boundary" below, which is clean) surfaced pre-existing, already-documented findings inside JOKO's own repository while reading its branches for context. Nothing here was discovered by probing JOKO's production systems; it was found by reading JOKO's own prior audit documents and incident write-ups, which were already present on JOKO branches `claude/jokko-forensic-audit-rprqia` and `hotfix/p0a-tontine-containment`.

## Finding 1 — Live wallet-drain vulnerability in JOKO's tontine feature (highest severity)

- **What**: A creator could add any handle to a tontine group with no consent from that person, and drain that member's wallet on the group's release/payout step.
- **Evidence it is real, not theoretical**: JOKO's own incident document (`docs/incidents/2026-10-p0-tontine-drain-live/README.md` on the `claude/jokko-forensic-audit-rprqia` branch) describes reproducing this for real against the **deployed production commit `7d262de`**, moving 40,000–60,000 ₭ in test reproductions.
- **Containment status — UNCONFIRMED**: A fail-closed containment patch exists at commit `b0318b5d` on branch `hotfix/p0a-tontine-containment`. As of this review:
  - That branch is **not merged** into JOKO's own default branch (`claude/k21-phase-1-scope-wnk8gf`, tip `19ac203` at time of review).
  - JOKO's own incident document states that **production Vercel access was repeatedly blocked (403) during the investigation**, so even whether the patch was ever deployed to production could not be confirmed from source.
- **Action needed (JOKO team, not Kebu)**: Confirm whether `b0318b5d` (or an equivalent fix) is live in JOKO production today. If not, this is an active, exploitable, real-money vulnerability and should block any plan to activate live JOKO payments for Kebu merchants until resolved and independently re-verified.

## Finding 2 — 15 further P0/P1 financial-integrity findings (JOKO's own audit, unverified remediation)

The same forensic-audit document on JOKO's `claude/jokko-forensic-audit-rprqia` branch enumerates 15 additional findings at P0/P1 severity. One specifically named during this review:

- **P0-13**: partner payouts that burned funds and failed without issuing a refund — a "double burn" pattern (funds destroyed on both the original attempt and a retry, with no refund reconciliation).

A separate document on the same branch, `docs/JOKKO-J9-REPORT.md`, states a **production delivery-dispute P0 remains OPEN** as of that report.

**None of these 15 findings' current remediation status was independently re-verified** during this review — this handoff is reporting what JOKO's own audit trail already says, not re-auditing JOKO's current production state. A dedicated pass through all 15 (ideally by whoever owns JOKO's security remediation) should confirm current status for each before any live-payment activation decision.

## Kebu → JOKO boundary — confirmed clean, no action needed

For contrast, since this review's primary task was checking this: Kebu's own checkout/webhook code (`lib/joko/payments.ts`, `app/api/webhooks/joko/route.ts`) was independently confirmed to be a correct, clean client of JOKO's documented Partner API contract — `POST /v1/checkout/sessions`, HMAC-SHA256 webhook signature verification matching JOKO's own documented scheme exactly. No parallel/competing payment implementation was found anywhere in Kebu's source. Kebu's own refund route only *records* a refund an admin already issued by hand through JOKO — it never moves money itself, which matches the fact that JOKO's own Partner API has no partner-initiated refund endpoint at all (refunds are JOKO-internal, admin-only).

## Recommendation for the founder

1. Do not authorize live/production JOKO payment activation for any Kebu merchant until Finding 1's actual production deployment status is confirmed by someone with real access to JOKO's production Vercel project and database — not inferable from source alone.
2. Treat Finding 2's 15 items as requiring their own dedicated re-verification pass before any live-money decision, independent of Kebu's own readiness.
3. The JOKO sandbox (used for Kebu-QA preview testing) is unaffected by any of this — these findings are about JOKO's *production* tontine/payout paths, not the sandboxed Partner API checkout flow Kebu's own code calls.

_Recorded 2026-12-22, from a read-only review of `mbayangxo/JOKO`. No JOKO code, credentials, or production system was touched or modified in producing this handoff._
