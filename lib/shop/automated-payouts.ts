/**
 * Automated Shop seller payouts — real Paystack Transfers, feature-flagged OFF.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * PRODUCTION SAFETY — READ BEFORE CHANGING THE DEFAULT
 *
 * This entire code path is gated by JOKO_AUTOMATED_PAYOUTS_ENABLED. That variable
 * defaults to OFF (anything other than the exact string "true" is treated as off).
 * While it is off:
 *   - attemptAutomatedShopPayout() below returns immediately, before touching the
 *     database or the network, with a clear "disabled" error.
 *   - The existing manual flow (markShopPayoutPaid / markShopPayoutFailed, driven
 *     by app/api/admin/shop-payouts/[id]/mark-paid and mark-failed) is completely
 *     untouched and remains the real, production fallback.
 *   - No code in this repository sets JOKO_AUTOMATED_PAYOUTS_ENABLED=true, and no
 *     production environment variable was added or changed by this change.
 * Turning this on in production additionally requires a REAL production Paystack
 * secret key (PAYSTACK_SECRET_KEY) with transfer capability enabled on the Paystack
 * dashboard. Both of those are separate, later, human decisions — this change makes
 * neither of them.
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Scope honesty: this automates ONLY the 'bank_transfer' method via Paystack
 * Transfers, for a saved linked_payout_accounts row that has a bank_code on file.
 * 'wave' and 'orange_money' payouts are explicitly NOT touched by this file — those
 * remain on the documented hold in lib/payments/payout-adapter.ts and
 * docs/product/KEBU-JOKKO-PAYOUTS.md ("no environment-variable bypass"), which this
 * change does not lift and was not asked to lift. Stripe is not wired for payouts
 * at all: sending to an arbitrary external bank account on Stripe requires a fully
 * onboarded Stripe Connect account for the seller (Express/Custom), which this
 * codebase has no onboarding flow for — building that would mean inventing an
 * onboarding UX, not "a payout API call", so it is left out rather than faked.
 *
 * Remaining known gap vs. the full rigor docs/product/KEBU-JOKKO-PAYOUTS.md sets
 * for automated disbursement in this app (durable outbox + leased reconciliation
 * worker, cross-process distributed claim beyond a single-row CAS, concurrent-session
 * test harness): this implementation has one atomic DB claim (requested->processing)
 * and an idempotent provider reference, which prevents the common double-send cases,
 * but does not run a background reconciliation worker for a transfer left ambiguous
 * (network drop mid-call). Those are left 'processing' for a human to check against
 * the Paystack dashboard — see the ambiguous branch below — not silently resolved
 * either way. This is a smaller, honestly-scoped slice, not the complete contract
 * that document describes; do not treat enabling the flag as satisfying it.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { paystackAmount, paystackCurrency } from "@/lib/payments/paystack-adapter";
import {
  createPaystackTransferRecipient,
  initiatePaystackTransfer,
  paystackTransfersConfigured,
} from "@/lib/payments/paystack-transfer-adapter";
import {
  cachePaystackRecipientCode,
  claimShopPayoutForProcessing,
  getLinkedPayoutAccountById,
  getShopPayoutById,
  markShopPayoutFailed,
  markShopPayoutPaid,
  recordShopPayoutProcessingReference,
} from "@/lib/shop/seller-payouts";

export function automatedShopPayoutsEnabled(): boolean {
  return (process.env.JOKO_AUTOMATED_PAYOUTS_ENABLED ?? "").trim().toLowerCase() === "true";
}

export type AttemptAutomatedShopPayoutResult =
  | { ok: true; status: "paid" | "processing"; viaRealDisbursement: boolean; note?: string }
  | { ok: false; status: number; error: string };

/**
 * Attempt a real Paystack transfer for a pending Shop payout request. Only ever
 * called from app/api/admin/shop-payouts/[id]/process (new route — the existing
 * mark-paid/mark-failed routes do not call this). Never marks a payout paid unless
 * Paystack's own response says the transfer succeeded, and never marks it failed on
 * an ambiguous (network/timeout) outcome — see the comments inline below.
 */
export async function attemptAutomatedShopPayout(
  admin: SupabaseClient,
  payoutId: string,
  adminUserId: string | null,
): Promise<AttemptAutomatedShopPayoutResult> {
  if (!automatedShopPayoutsEnabled()) {
    return {
      ok: false,
      status: 503,
      error:
        "Automated payouts are disabled (JOKO_AUTOMATED_PAYOUTS_ENABLED is not \"true\"). Use the manual mark-paid flow.",
    };
  }

  const payoutResult = await getShopPayoutById(admin, payoutId);
  if (!payoutResult.ok) return payoutResult;
  const payout = payoutResult.request;

  // Idempotent re-call: an admin double-clicking "process" after it already
  // succeeded must not error or re-attempt a transfer.
  if (payout.status === "paid") return { ok: true, status: "paid", viaRealDisbursement: false };

  if (payout.status !== "requested") {
    return {
      ok: false,
      status: 409,
      error: `This payout is already '${payout.status}'. Reconcile its existing state before attempting another transfer.`,
    };
  }

  if (payout.method !== "bank_transfer") {
    return {
      ok: false,
      status: 503,
      error: `Automated transfer is not available for '${payout.method}' payouts — Paystack cannot move money into a Wave/Orange Money wallet. Use the manual mark-paid flow.`,
    };
  }

  if (!payout.linked_payout_account_id) {
    return { ok: false, status: 400, error: "This payout has no saved bank account linked to it. Use the manual mark-paid flow." };
  }

  const accountResult = await getLinkedPayoutAccountById(admin, payout.linked_payout_account_id);
  if (!accountResult.ok) return accountResult;
  const account = accountResult.account;

  if (!account.bank_code) {
    return {
      ok: false,
      status: 400,
      error: "This saved bank account has no Paystack bank code on file. Add one to the saved account, or use the manual mark-paid flow.",
    };
  }

  if (!paystackTransfersConfigured()) {
    return { ok: false, status: 503, error: "Paystack not configured (PAYSTACK_SECRET_KEY)." };
  }

  // Convert the XOF-denominated payout into Paystack's configured transfer
  // currency, using the exact same FX convention the checkout adapter already
  // uses (lib/payments/paystack-adapter.ts) — never a silent 1:1.
  const currency = paystackCurrency();
  const converted = paystackAmount(payout.amount_xof, currency);
  if (!converted.ok) {
    return { ok: false, status: 503, error: converted.error };
  }

  // Atomic claim BEFORE any provider call: prevents two concurrent "process"
  // clicks (or a race with a manual mark-paid) from both attempting to send money
  // for the same request.
  const claim = await claimShopPayoutForProcessing(admin, payoutId);
  if (!claim.ok) return claim;

  let recipientCode = account.paystack_recipient_code;
  if (!recipientCode) {
    const recipient = await createPaystackTransferRecipient({
      accountHolderName: account.account_holder_name,
      accountNumber: account.account_number,
      bankCode: account.bank_code,
      currency,
    });
    if (!recipient.ok) {
      // Recipient creation is a pre-flight step, not the transfer itself — no money
      // moved, so a clean failure here is always a safe, definite 'failed'.
      if (!recipient.ambiguous) {
        await markShopPayoutFailed(admin, payoutId, adminUserId, `Paystack could not create a transfer recipient: ${recipient.error}`);
        return { ok: false, status: 502, error: recipient.error };
      }
      // Ambiguous: leave 'processing' (already claimed) for manual follow-up rather than guessing.
      return {
        ok: false,
        status: 504,
        error: `Could not confirm whether Paystack created the transfer recipient (${recipient.error}). Left as processing for manual reconciliation.`,
      };
    }
    recipientCode = recipient.recipientCode;
    await cachePaystackRecipientCode(admin, account.id, recipientCode);
  }

  const transfer = await initiatePaystackTransfer({
    amountMinor: converted.amount,
    currency,
    recipientCode,
    reason: "Kebu Shop seller payout",
    // Deterministic per-payout reference: a retry of the SAME payout reuses the
    // SAME reference, so Paystack's own duplicate-reference rejection is the
    // signal that an earlier attempt may have already gone through (handled as
    // ambiguous below), not a fresh, unrelated transfer.
    reference: `shop-payout-${payoutId}`,
  });

  if (!transfer.ok) {
    if (!transfer.ambiguous) {
      // A real, definite rejection from Paystack (invalid account, provider-side
      // reject, etc.) — never silently appear to have succeeded. Funds are
      // automatically released back to the seller's available balance because
      // shop_seller_balance only counts 'requested' | 'processing' | 'paid'
      // (migration 20261103180000) — 'failed' is excluded.
      await markShopPayoutFailed(admin, payoutId, adminUserId, `Paystack transfer failed: ${transfer.error}`);
      return { ok: false, status: 502, error: transfer.error };
    }
    // Ambiguous (network drop / duplicate-reference / provider 5xx): do NOT mark
    // failed — that could silently refund a seller whose money actually went out.
    // Leave 'processing' (already claimed above) for a human to reconcile against
    // Paystack's dashboard or the GET /transfer/verify/:reference endpoint
    // (lib/payments/paystack-transfer-adapter.ts#verifyPaystackTransfer) before
    // calling mark-paid or mark-failed by hand.
    return {
      ok: false,
      status: 504,
      error: `Could not confirm the Paystack transfer outcome (${transfer.error}). Left as processing for manual reconciliation — check Paystack before marking paid or failed by hand.`,
    };
  }

  if (transfer.status === "success") {
    await markShopPayoutPaid(admin, payoutId, adminUserId, "Automated transfer via Paystack.", transfer.providerReference);
    return { ok: true, status: "paid", viaRealDisbursement: true };
  }

  // "pending" or "otp" — Paystack accepted the transfer but has not confirmed
  // settlement. Record the reference and leave it 'processing'; never report this
  // as paid without a provider-confirmed success.
  await recordShopPayoutProcessingReference(admin, payoutId, transfer.providerReference);
  return {
    ok: true,
    status: "processing",
    viaRealDisbursement: true,
    note: "Paystack accepted the transfer but has not confirmed settlement yet. Check the Paystack dashboard or transfer status before treating this as paid.",
  };
}
