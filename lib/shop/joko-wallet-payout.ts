/**
 * Automated Shop seller payouts — real JOKO Partner API wallet/agent-network
 * payout, feature-flagged OFF.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * PRODUCTION SAFETY — READ BEFORE CHANGING THE DEFAULT
 *
 * This entire code path is gated by JOKO_WALLET_PAYOUTS_ENABLED. That variable
 * defaults to OFF (anything other than the exact string "true" is treated as off).
 * While it is off:
 *   - attemptJokoWalletPayout() below returns immediately, before touching the
 *     database or the network, with a clear "disabled" error.
 *   - The existing manual flow (markShopPayoutPaid / markShopPayoutFailed, driven
 *     by app/api/admin/shop-payouts/[id]/mark-paid and mark-failed) is completely
 *     untouched and remains a real, production fallback for this rail too.
 *   - No code in this repository sets JOKO_WALLET_PAYOUTS_ENABLED=true, and no
 *     production environment variable was added or changed by this change.
 * Turning this on in production additionally requires a REAL production JOKO
 * Partner API key (JOKO_API_SECRET) and webhook secret (JOKO_WEBHOOK_SECRET)
 * against a real hosted JOKO server with Partner schema applied. Those are
 * separate, later, human decisions — this change makes none of them.
 *
 * Deliberately a SEPARATE flag from JOKO_AUTOMATED_PAYOUTS_ENABLED (the Paystack
 * bank-transfer rail in lib/shop/automated-payouts.ts): the two rails depend on
 * different external providers with independent operational readiness (a real
 * Paystack secret key vs. a real hosted JOKO Partner deployment + webhook
 * secret), so an operator can turn either one on without implicitly also
 * exposing the other, unrelated provider to real money movement.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Scope honesty: this automates ONLY the 'joko_wallet' method, for a saved
 * linked_payout_accounts row of method 'joko_wallet' whose account_number holds
 * the seller's JOKO-linked phone number — the SAME column wave/orange_money
 * payouts already store a phone number in (lib/shop/seller-payouts.ts), reused
 * here rather than inventing a new column. 'bank_transfer' is untouched by this
 * file; that rail is lib/shop/automated-payouts.ts (Paystack). 'wave' and
 * 'orange_money' payouts remain on the documented hold in
 * lib/payments/payout-adapter.ts / docs/product/KEBU-JOKKO-PAYOUTS.md — that
 * hold exists because no verified Wave/Orange Money payout contract was
 * confirmed; it does NOT apply here, because JOKO's own documented Partner API
 * (docs/JOKO-PARTNER-API.md in mbayangxo/JOKO, cross-checked against its real
 * source — lib/partner-payouts-service.js, lib/partner-handlers.js) is a
 * verified `POST /v1/payouts` contract this file calls exactly as documented.
 *
 * Honesty discipline matches lib/shop/automated-payouts.ts exactly, with one
 * deliberate difference: Paystack's synchronous transfer response can itself say
 * "success" (same-provider transfers settle inline), so that file marks paid
 * directly from the response. Reading JOKO's own
 * lib/partner-payouts-service.js shows the real cash-out is asynchronous even
 * when `execute: true` is sent — so this file NEVER marks a payout paid from the
 * POST /v1/payouts response. Only the signed webhook
 * (`{"type":"payout","status":"paid"}`, verified by the SAME
 * verifyJokoWebhookSignature() checkout webhooks already use) does that — see
 * markShopWalletPayoutPaid() below, called from app/api/webhooks/joko/route.ts.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { createJokoPayout, jokoPayoutsConfigured } from "@/lib/joko/payouts";
import {
  claimShopPayoutForProcessing,
  getLinkedPayoutAccountById,
  getShopPayoutById,
  getShopPayoutByProviderReference,
  markShopPayoutFailed,
  markShopPayoutPaid,
  recordShopPayoutProcessingReference,
} from "@/lib/shop/seller-payouts";

export function jokoWalletPayoutsEnabled(): boolean {
  return (process.env.JOKO_WALLET_PAYOUTS_ENABLED ?? "").trim().toLowerCase() === "true";
}

/** Deterministic, idempotent JOKO payout reference for a given Kebu payout request. */
export function jokoWalletPayoutReference(payoutId: string): string {
  return `shop-wallet-payout-${payoutId}`;
}

function toE164(rawPhone: string): string {
  const trimmed = rawPhone.trim();
  if (trimmed.startsWith("+")) return trimmed;
  return `+${trimmed.replace(/\D/g, "")}`;
}

export type AttemptJokoWalletPayoutResult =
  | { ok: true; status: "paid"; viaRealDisbursement: false; note?: string }
  | { ok: true; status: "processing"; viaRealDisbursement: true; note: string }
  | { ok: false; status: number; error: string };

/**
 * Attempt a real JOKO Partner-API payout for a pending Shop payout request. Only
 * ever called from app/api/admin/shop-payouts/[id]/process (shared with the
 * Paystack rail — dispatches by payout.method). Never marks paid here; only the
 * webhook (markShopWalletPayoutPaid, below) does that. Never marks failed on an
 * ambiguous (network/5xx) outcome — see the comments inline.
 */
export async function attemptJokoWalletPayout(
  admin: SupabaseClient,
  payoutId: string,
  adminUserId: string | null,
  appUrl: string,
): Promise<AttemptJokoWalletPayoutResult> {
  if (!jokoWalletPayoutsEnabled()) {
    return {
      ok: false,
      status: 503,
      error:
        "JOKO wallet payouts are disabled (JOKO_WALLET_PAYOUTS_ENABLED is not \"true\"). Use the manual mark-paid flow.",
    };
  }

  const payoutResult = await getShopPayoutById(admin, payoutId);
  if (!payoutResult.ok) return payoutResult;
  const payout = payoutResult.request;

  // Idempotent re-call: an admin double-clicking "process" after the webhook
  // already confirmed payment must not error or re-attempt a payout.
  if (payout.status === "paid") return { ok: true, status: "paid", viaRealDisbursement: false };

  if (payout.status !== "requested") {
    return {
      ok: false,
      status: 409,
      error: `This payout is already '${payout.status}'. Reconcile its existing state before attempting another payout.`,
    };
  }

  if (payout.method !== "joko_wallet") {
    return {
      ok: false,
      status: 503,
      error: `JOKO wallet payout is not available for '${payout.method}' payouts. Use the manual mark-paid flow, or the Paystack bank-transfer rail for 'bank_transfer'.`,
    };
  }

  if (!payout.linked_payout_account_id) {
    return {
      ok: false,
      status: 400,
      error: "This payout has no saved JOKO-linked phone number. Use the manual mark-paid flow.",
    };
  }

  const accountResult = await getLinkedPayoutAccountById(admin, payout.linked_payout_account_id);
  if (!accountResult.ok) return accountResult;
  const account = accountResult.account;

  if (account.method !== "joko_wallet") {
    return {
      ok: false,
      status: 400,
      error: "The saved account linked to this payout is not a JOKO wallet account.",
    };
  }

  const phone = account.account_number.trim();
  if (!phone) {
    return { ok: false, status: 400, error: "The saved JOKO wallet account has no phone number on file." };
  }

  if (!jokoPayoutsConfigured()) {
    return { ok: false, status: 503, error: "JOKO is not configured (JOKO_API_BASE_URL + JOKO_API_SECRET)." };
  }

  // Atomic claim BEFORE any provider call: prevents two concurrent "process"
  // clicks (or a race with a manual mark-paid) from both attempting to send money
  // for the same request.
  const claim = await claimShopPayoutForProcessing(admin, payoutId);
  if (!claim.ok) return claim;

  const base = appUrl.replace(/\/$/, "");
  const result = await createJokoPayout({
    // Deterministic per-payout reference: a retry of the SAME payout reuses the
    // SAME reference, so JOKO's own duplicate-reference idempotency
    // (lib/partner-payouts-service.js#createPartnerPayout) is the signal that an
    // earlier attempt may already have been accepted, not a fresh, unrelated
    // payout.
    reference: jokoWalletPayoutReference(payoutId),
    amountXof: payout.amount_xof,
    phone: toE164(phone),
    description: "Kebu Shop seller payout",
    webhookUrl: `${base}/api/webhooks/joko`,
    metadata: { shop_payout_id: payoutId },
  });

  if (!result.ok) {
    if (!result.ambiguous) {
      // A real, definite rejection from JOKO (bad phone, insufficient settlement
      // funds, a reused reference with mismatched amount/phone, etc) — never
      // silently appear to have succeeded. Funds are automatically released back
      // to the seller's available balance because shop_seller_balance only counts
      // 'requested' | 'processing' | 'paid' (migration 20261103180000) — 'failed'
      // is excluded.
      await markShopPayoutFailed(admin, payoutId, adminUserId, `JOKO rejected the payout: ${result.error}`);
      return { ok: false, status: 502, error: result.error };
    }
    // Ambiguous (network drop / JOKO 5xx): do NOT mark failed — that could
    // silently refund a seller whose money actually moved. Leave 'processing'
    // (already claimed above) for a human to reconcile against JOKO's dashboard
    // or getJokoPayoutStatus (lib/joko/payouts.ts) before calling mark-paid or
    // mark-failed by hand.
    return {
      ok: false,
      status: 504,
      error: `Could not confirm whether JOKO accepted the payout (${result.error}). Left as processing for manual reconciliation — check JOKO before marking paid or failed by hand.`,
    };
  }

  // JOKO accepted the payout request. NEVER report paid here — even a
  // synchronous "completed" echo in JOKO's sandbox is not trusted; only the
  // signed webhook (markShopWalletPayoutPaid, below) marks this paid. Record the
  // reference now so that webhook can find this row.
  await recordShopPayoutProcessingReference(admin, payoutId, result.payout.reference);
  return {
    ok: true,
    status: "processing",
    viaRealDisbursement: true,
    note: "JOKO accepted the payout but has not confirmed the cash-out yet. It is marked paid only once JOKO's webhook confirms it.",
  };
}

/**
 * Apply a JOKO payout webhook delivery (`{"type":"payout","status":"paid"}`,
 * HMAC-verified by the caller — see app/api/webhooks/joko/route.ts, which uses
 * the SAME verifyJokoWebhookSignature() as checkout webhooks). Looks the payout
 * up by the provider_reference recorded in attemptJokoWalletPayout above (JOKO's
 * own `reference` field, which is NOT the same value as Kebu's
 * shop_payout_requests.id). Idempotent: JOKO retries webhook delivery up to 5
 * times (docs/JOKO-PARTNER-API.md) — a repeat delivery for an already-paid
 * payout is a harmless no-op, never a second payment/ledger write.
 */
export async function markShopWalletPayoutPaid(
  admin: SupabaseClient,
  providerReference: string,
  providerPaymentId: string | null,
): Promise<{ ok: true; payoutId: string } | { ok: false; status: number; error: string }> {
  const lookup = await getShopPayoutByProviderReference(admin, providerReference);
  if (!lookup.ok) return lookup;
  const payout = lookup.request;

  if (payout.status === "paid") return { ok: true, payoutId: payout.id };

  if (payout.status !== "processing" && payout.status !== "requested") {
    return {
      ok: false,
      status: 409,
      error: `Payout is '${payout.status}' — a webhook cannot mark it paid from this state.`,
    };
  }

  const result = await markShopPayoutPaid(
    admin,
    payout.id,
    null,
    "JOKO wallet payout confirmed by webhook.",
    providerPaymentId ?? providerReference,
  );
  if (!result.ok) return result;
  return { ok: true, payoutId: payout.id };
}
