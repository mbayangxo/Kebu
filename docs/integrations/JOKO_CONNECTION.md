# Kebu ↔ JOKO connection spec (shop checkout)

**Status:** Kebu side implemented; end-to-end not yet verified. Do not claim
"shop pay on JOKO live" until the test in §6 passes (see
`docs/decisions/2026-09-08-joko-partner-api-align.md`).
**Written:** 2026-12-16, from the code on `claude/joko-checkout-prep`.
**Sources of truth:** `lib/joko/payments.ts`, `lib/shop/joko-order.ts`,
`app/api/webhooks/joko/route.ts`, `lib/shop/live-payment-rails.ts`.

## 1. Environments

| Environment | JOKO side | Kebu side | Kebu database |
|---|---|---|---|
| Test | Vercel project `joko-sandbox` (`prj_re8sa5BtMgn67dQNQd9SzXjRPBIn`), `https://joko-sandbox.vercel.app` | Vercel project `kebu` (`prj_P4Ou2No89MPIp1KdmnJHepJ818ED`), **Preview** deployments | Kebu-qa |
| Live | Not deployed yet | Vercel project `kebu`, **Production** | Kebu production |

Team for both: `mbayangxos-projects` (`team_DuHLYw71m5ATHKdtGSur1Diw`).
Never point Kebu Production at the JOKO sandbox: buyers would receive paid
orders for test money.

## 2. Shared settings

Set on the Kebu project, matching the JOKO project's values. Enter them in the
Vercel dashboard; never paste them into chats, commits or tickets.

| Kebu env var | Value | JOKO side |
|---|---|---|
| `JOKO_API_BASE_URL` | `https://<joko-host>/api` (sandbox: `https://joko-sandbox.vercel.app/api`) | — |
| `JOKO_API_SECRET` | partner key | `JOKO_API_KEY` |
| `JOKO_WEBHOOK_SECRET` | shared HMAC secret | `JOKO_WEBHOOK_SECRET` |

Kebu treats JOKO as **connected** only when both `JOKO_API_BASE_URL` and
`JOKO_API_SECRET` are non-empty after trimming. When not connected, shops do
not show JOKO at checkout and both checkout routes refuse `paymentPreference:
"joko"` with `409 { code: "joko_unavailable" }` before saving anything.

## 3. Kebu → JOKO: start a checkout

`POST {JOKO_API_BASE_URL}/v1/checkout/sessions`

Headers: `Authorization: Bearer <JOKO_API_SECRET>`, `Content-Type: application/json`

Body (shop order; fields absent when empty):

```json
{
  "reference": "shop_order_<first 24 hex chars of the order id>",
  "description": "Shop order: <product name>",
  "amount_xof": 100,
  "currency": "XOF",
  "customer": { "phone": "+2217…", "email": "buyer@…" },
  "return_url": "<KEBU>/sites/order-thanks?order=<orderId>&psp=joko",
  "cancel_url": "<KEBU>/sites/order-cancel?order=<orderId>&psp=joko",
  "webhook_url": "<KEBU>/api/webhooks/joko",
  "metadata": {
    "partner": "kebu",
    "kind": "shop_order",
    "order_id": "<uuid>",
    "project_id": "<uuid>",
    "amount_xof": "100",
    "amount_cauris": "<number>",
    "currency": "CAURIS"
  }
}
```

`<KEBU>` is `NEXT_PUBLIC_APP_URL`, else `https://$VERCEL_URL`. On a Preview
deployment this is the preview's own URL, so the webhook reaches the same
deployment that created the checkout.

Success response, any 2xx, must include:
- a payment link in `payment_url` (or `checkout_url` / `url`), and
- an id in `payment_id` (or `id`).

Optional: `amount_xof`, `mode` (e.g. `"sandbox"`). Kebu then stores
`payment_status = awaiting_payment`, `joko_reference`, `joko_payment_id`.
On a non-2xx response Kebu shows `error` or `message` from the body.

## 4. JOKO → Kebu: payment completed (webhook)

`POST <webhook_url from §3>`

Headers: `x-joko-signature: sha256=<hex>` (`x-webhook-signature` is also
accepted). `<hex>` is HMAC-SHA256 of the **exact raw request body** using
`JOKO_WEBHOOK_SECRET`.

Body, minimum Kebu reads for a shop order:

```json
{
  "status": "paid",
  "reference": "shop_order_…",
  "payment_id": "…",
  "metadata": { "kind": "shop_order", "order_id": "<uuid>" }
}
```

- `status` must be `paid`, `completed` or `success`. Anything else gets
  `200 { ignored: true }`, with no change.
- `metadata.kind = "shop_order"` routes to the shop handler. If `kind` is
  missing, a `reference` starting `shop_order_` is used instead.
- Kebu marks the order paid through the row-locked `complete_shop_payment`
  database function (matched on `joko_reference`), then fulfils digital
  products and sends buyer/merchant messages.

Kebu responses:

| Status | Meaning | Should JOKO retry? |
|---|---|---|
| 200 `{ ok: true, kind: "shop_order", orderId }` | Order is paid | No |
| 200 `{ ignored: true }` | Not a completed status | No |
| 401 | Signature mismatch: secrets differ or body was altered | No; fix the secret |
| 400 | Body is not JSON | No |
| 404 | No order with that reference | No |
| 503 | Kebu database unavailable | Yes |

**JOKO retry design (known issue, from the JOKO chat):** JOKO currently retries
inside the same request that marks the payment paid, so a failing receiver can
exceed Vercel's 30 s limit. Before launch, JOKO should send webhooks from a
queue or cron with backoff, and record each delivery attempt.

## 5. Other endpoints Kebu calls (not needed for the shop test)

- `POST /v1/payments/charge`: recurring/autopay charges (`createJokoAutopayCharge`).
- `POST /v1/messages/send`: buyer/merchant texts after payment (`sendJokoPartnerMessage`).
- Webhook `metadata.kind` values Kebu also handles: `site_subscription`,
  `template_purchase`, `aesthetic_purchase`, `creative_asset_purchase`,
  `pos_shop_order`, and `type: "payout"` for wallet payouts.

## 6. End-to-end test (Preview + Kebu-qa only)

1. Add the three §2 values to Vercel `kebu` → Settings → Environment
   Variables, environment **Preview** only.
2. Redeploy the preview branch (`claude/joko-checkout-prep` or its successor).
3. On Kebu-qa, create a test shop with one product priced in XOF, with
   "Offer Joko" switched on, and publish it.
4. As a buyer, place an order with JOKO, giving name, phone and email.
   Expect a `paymentUrl` in the response, and on the order
   `payment_status = awaiting_payment` and a `joko_reference`.
5. Open the payment link, complete it in the sandbox ("mark paid").
6. Expect the Kebu webhook to answer `200 { ok: true, kind: "shop_order" }`
   and the order to show `payment_status = paid`, with one ledger row only.
7. Send the same webhook again. The order must stay paid once (no double
   stock or ledger).
8. Record the evidence: order id, JOKO reference, webhook response, and the
   database rows before and after.

Only after this passes on Preview: deploy real JOKO, set the real values on
Kebu **Production**, and repeat steps 3–8 on a live site with a hidden test
item.
