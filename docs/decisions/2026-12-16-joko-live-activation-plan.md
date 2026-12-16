# Plan: connecting Kebu to real, live JOKO (proposal only — not implemented)

**Status:** Proposal for founder review. Nothing in this document has been activated.
**Written from:** task #43 ("Verify real JOKO checkout-to-webhook round trip"), run against
JOKO's sandbox (`https://joko-sandbox.vercel.app`) wired into Kebu's QA Preview only.
**Scope of this document:** what flipping Kebu from sandbox/test JOKO to real, live JOKO
would require. It does not set any production env var, does not change any flag, and does
not activate anything. See the accompanying session report for what was and wasn't verified
in QA, and for two real bugs found and fixed (with regression tests) along the way.

## 1. Current state (as of this writing)

- **Code:** `app/api/webhooks/joko/route.ts` + `lib/joko/payments.ts` + `lib/shop/joko-order.ts`
  already implement the full Partner API contract (`amount_xof` + `customer.phone` checkout,
  `x-joko-signature: sha256=<hex>` HMAC webhook verification, `complete_shop_payment`'s
  `p_expected_order_id`/`p_expected_project_id`/`p_expected_amount_xof` guards). As of the two
  commits on `work/kebu-completion-audit-oct13` from this task, **both** shop_order webhook
  call sites (the `metadata.kind === "shop_order"` path and the reference-prefix fallback)
  now cross-check the webhook's claimed amount against what Kebu actually recorded for the
  order, instead of blindly marking it paid. No further code change is known to be required
  for the JOKO payment rail itself.
- **Production env:** `JOKO_API_BASE_URL`, `JOKO_API_SECRET`, `JOKO_WEBHOOK_SECRET` already
  exist on the `kebu` Vercel project with `target: ["production"]` (pre-dating this task;
  this task never read or wrote them). Per
  `docs/decisions/2026-09-08-joko-partner-api-align.md`, live pay was explicitly **BLOCKED**
  pending "one sandbox checkout → webhook marks `shop_orders.payment_status = paid`" — i.e.
  exactly the round trip this task was asked to prove, but on JOKO's **sandbox**, not JOKO's
  real production backend. Whatever is in those three production variables today should be
  treated as unverified until the steps below are actually done against JOKO's real backend.
- **QA env:** `work/kebu-completion-audit-oct13`'s Preview (Kebu-QA) now points at JOKO's
  sandbox (`joko-sandbox.vercel.app`), scoped `target: ["preview"]` +
  `gitBranch: "work/kebu-completion-audit-oct13"` only. This sandbox refuses real money by
  design and runs on its own separate Supabase project — it cannot be "accidentally" promoted
  to production by copying env vars, since its base URL is the sandbox's own domain.

## 2. What changes, and on which target

| Variable | Sandbox (QA, done) | Real live JOKO (proposed) | Target |
|---|---|---|---|
| `JOKO_API_BASE_URL` | `https://joko-sandbox.vercel.app/api` | JOKO's real production API base URL (e.g. `https://<joko-production-host>/api`) | `production` only |
| `JOKO_API_SECRET` | sandbox's `JOKO_API_KEY` | JOKO production's own `JOKO_API_KEY` (a **different, real-money** credential) | `production` only |
| `JOKO_WEBHOOK_SECRET` | sandbox's `JOKO_WEBHOOK_SECRET` | JOKO production's own webhook signing secret | `production` only |

Nothing here touches `target: ["preview"]` or any `gitBranch`-scoped variable — those stay
pointed at the sandbox so QA Preview keeps testing against fake money indefinitely. The three
variables above already exist on `target: ["production"]` (see §1); going live means
**replacing their values**, not creating new variables. **No preview variable should ever be
copied onto `production`, or vice versa** — the two are deliberately different hosts with
different secrets, and that separation is what keeps a QA mistake from touching real money.

## 3. What Kebu would need from JOKO's real production team (not yet in hand)

1. **A real Partner API key** (`JOKO_API_KEY` equivalent) issued for Kebu specifically,
   scoped to live payments — not the sandbox team's test key.
2. **A real webhook signing secret** for that same live partner registration.
3. **Confirmation of JOKO's real production API base URL** and that it implements the same
   contract already coded against: `POST {base}/v1/checkout/sessions` with
   `amount_xof`/`customer.phone`/`metadata`, returning `payment_url`/`payment_id`; webhook
   delivery to Kebu's `webhook_url` with `x-joko-signature: sha256=<hmac>` over the raw body.
   Any divergence (different field names, different signature scheme, different status
   strings than `"paid"`/`"completed"`/`"success"`) needs a code change before going live —
   this plan assumes the sandbox's contract, which the sandbox's own builders confirmed
   matches JOKO's real backend, but that should be confirmed again directly with JOKO's
   production team before flipping the switch, not assumed from the sandbbox alone.
4. **Explicit confirmation from JOKO** that Kebu's Partner registration is live-money-capable
   (not still in whatever JOKO's own equivalent of "test mode" is) and that settlement/payout
   to Kebu's sellers is configured on JOKO's side for Kebu's real `JOKO_DEFAULT_PARTNER_ID`.
5. **A real support/escalation contact** at JOKO for live payment incidents (chargebacks,
   webhook delivery failures, disputed amounts) — not the sandbox team.

## 4. Verification before flipping it on

In order, each a hard gate on the next:

1. **Re-run this same test matrix against JOKO's real backend in whatever non-production
   capacity JOKO offers for pre-launch verification** (a JOKO-side staging/test account that
   moves real money in a controlled, refundable way, if JOKO has one) — not Kebu-QA's sandbox
   wiring, which only proves Kebu's *code* is correct, not that JOKO's *live* backend matches
   the contract exactly.
2. **One real, small, deliberately tiny live transaction** (e.g. 100–500 XOF) through
   Kebu's real storefront, with a founder or authorized team member as the buyer, confirming:
   payment completes on JOKO's side, Kebu's webhook receives and accepts it, the order shows
   paid in Kebu's real UI, and the money actually settles to the seller's real JOKO wallet per
   JOKO's normal payout schedule.
3. **Confirm the amount/order/project cross-check (§1) behaves correctly on a real mismatch**
   — this is hard to provoke deliberately with real money, so this gate is really "confirm the
   code path and its regression tests are in place" (done, see session report) rather than a
   live repro.
4. **Confirm idempotency on a real duplicate webhook delivery** — JOKO's own retry behavior
   (the same "retries inside the same request/response cycle" quirk seen in sandbox) means a
   real duplicate delivery WILL happen in production eventually; confirm once, deliberately,
   that Kebu's `complete_shop_payment` RPC's existing row-lock + already-paid short-circuit
   handles it (already covered by `tests/shop/webhook-joko.test.ts` and the atomic RPC's own
   design — no new code expected here, but worth a live confirmation).
5. **Confirm monitoring**: a webhook failure in production (signature reject, DB error, JOKO
   API error) should be visible to the team in near-real-time, not discovered by a customer
   complaint. Check whatever Kebu currently has for this (Vercel runtime error alerts, a
   dashboard, a Slack/Mbolo alert) actually covers `/api/webhooks/joko` before go-live, or
   add that coverage as part of this activation, not after.
6. **Confirm Kebu-QA's own Supabase connectivity issue (see session report) is unrelated** —
   this task found `app/api/webhooks/joko/route.ts`'s `complete_shop_payment` RPC call, and
   unrelated code (`lib/create/site-visibility-access.ts`'s `loadSiteVisibility`), both fail
   with a raw `TypeError: fetch failed` against Kebu-QA's Supabase project
   (`skqnxyaeimvbyrmdfzvk`) from the live deployed Preview — most consistent with that
   project being paused or otherwise unreachable from Vercel, not a JOKO-specific or
   amount-validation-fix-specific issue. This is QA-only (Kebu-QA's own isolated Supabase
   project, unrelated to JOKO's sandbox and unrelated to Kebu's production database) and does
   **not** block live JOKO by itself, but it does mean **this task's live, data-backed
   verification (a real order actually reaching "paid" in Kebu-QA's UI) could not be completed
   this time** — only the webhook's signature/format/amount-validation logic was confirmed
   live; the full happy path was confirmed by code review + passing unit/integration tests,
   not by an actual paid order in a running QA environment. Resolve this (resume/inspect the
   Kebu-QA Supabase project) and re-run test matrix item 1 (happy path) and item 7
   (inventory/order history/receipt) end-to-end before treating JOKO-on-Kebu as fully proven,
   independent of whether/when live JOKO itself is activated.

## 5. Rollback plan if something goes wrong after going live

1. **Immediate:** revert the three `production`-targeted env vars
   (`JOKO_API_BASE_URL`/`JOKO_API_SECRET`/`JOKO_WEBHOOK_SECRET`) to their pre-change values (or
   unset them) via Vercel — this takes effect on the next deployment, so pair it with a redeploy
   or a rollback to the last known-good production deployment. JOKO checkout then returns
   `"JOKO is not configured on this server"` (the existing, honest `jokoCheckoutAvailable()`
   failure path already in `lib/joko/payments.ts` — no customer-facing crash, just JOKO
   disappears as a payment option) rather than silently misbehaving.
2. **If a webhook was already accepted incorrectly** (e.g. a signature/amount bug slipped
   through verification): use `update_order_status`-equivalent admin tooling or a direct,
   reviewed database correction to reverse the specific order(s) affected — never a blanket
   data change. Identify affected orders via `shop_payment_ledger_events` (provider = `'joko'`)
   for the incident window.
3. **If real money moved incorrectly** (a mismatched amount was actually marked paid before a
   fix, or a payout went to the wrong party): this is a JOKO-side financial correction, not a
   Kebu code fix — escalate to JOKO's live support contact (§3.5) immediately, in parallel with
   the Kebu-side rollback above. Do not attempt to "fix" real money movement by writing to
   Kebu's own ledger tables; that corrects Kebu's bookkeeping, not the actual funds.
4. **Communication:** notify affected sellers/buyers only once the actual state is known (don't
   speculate in a customer-facing message before confirming what happened).
5. **Post-incident:** add a regression test for whatever specific case caused the incident,
   the same pattern already used in `tests/shop/webhook-joko.test.ts` for this task's two
   fixes, before re-enabling.

## 6. Explicitly not part of this plan

- No production env var was set, changed, or read by this task beyond what §1 already
  describes as pre-existing.
- No flag was flipped. No live JOKO credential was requested or obtained.
- This document does not claim JOKO's real production backend matches the sandbox's contract
  — that must be confirmed directly with JOKO's production team (§3.3) before relying on it.
