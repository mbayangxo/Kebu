/**
 * Exchange private software offers — real payment + access grant.
 *
 * 20261129060000 shipped the offer/decision term sheet with the explicit
 * caveat "acceptance never grants access or initiates a charge." This file
 * closes that gap, reusing the exact rails the rest of Kebu already uses for
 * first-party money movement:
 *
 * - Checkout: lib/payments/kebu-checkout.ts — the SAME multi-provider
 *   checkout starter Studio Creative Assets and the aesthetics/template
 *   marketplace already use (lib/payments/registry.ts: Paystack for the
 *   African markets its merchant registration covers, Stripe as the
 *   additive second card rail elsewhere — see stripe-adapter.ts's own law).
 * - Confirmation: lib/payments/mark-purchase-paid.ts — the SAME dispatcher
 *   every PSP webhook already calls; a provider confirming payment is the
 *   ONLY thing that ever flips access on, exactly like complete_shop_payment
 *   and markCreativeAssetPurchasePaid before it. The browser never can.
 *
 * $0 / free offers never touch a payment provider at all (requirement: a
 * free offer must mean "no charge was ever attempted", not "charged 0").
 */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { startKebuCheckout, type KebuCheckoutMethod } from "@/lib/payments/kebu-checkout";
import { paystackConfigured, stripeConfigured } from "@/lib/payments/registry";

export type SoftwareOfferDecision = "accepted" | "declined" | "withdrawn";

export type SoftwareOfferDecideResult =
  | { ok: true; paymentUrl?: string }
  | { ok: false; error: string };

type PaidOfferRow = {
  id: string;
  seller: string;
  buyer: string;
  product: string;
  monthly_xof: number;
  is_free: boolean;
  state: string;
};

/**
 * Which real card rail a new paid acceptance should use. Mirrors
 * stripe-adapter.ts's own documented law: Paystack is the primary African-
 * market card rail; Stripe is the additive second rail for merchants
 * Paystack's own registration does not cover. Neither rail is ever chosen
 * if it isn't actually configured (sandbox keys in dev/test, never a
 * production key without both being set).
 */
export function resolveSoftwareOfferCardRail(): "card" | "stripe" | null {
  if (paystackConfigured()) return "card";
  if (stripeConfigured()) return "stripe";
  return null;
}

/**
 * Decide an offer: accept / decline / withdraw. Declines and withdrawals are
 * unchanged pure-SQL decisions. Acceptance branches on the offer's own
 * is_free flag — a free offer grants access the instant it's accepted
 * (exchange_decide_software does this atomically, no PSP ever contacted); a
 * paid offer starts a real Kebu Checkout session instead and grants nothing
 * yet — access only turns on once the webhook confirms the charge.
 */
export async function decideSoftwareOffer(opts: {
  /** The acting user's own RLS-scoped client — every authorization check runs through it. */
  supabase: SupabaseClient;
  /** Service-role client, used only to roll back a claim whose checkout failed to start. */
  admin: SupabaseClient;
  companyId: string;
  offerId: string;
  decision: SoftwareOfferDecision;
  appUrl: string;
  customerEmail?: string | null;
}): Promise<SoftwareOfferDecideResult> {
  if (opts.decision !== "accepted") {
    const { error } = await opts.supabase.rpc("exchange_decide_software", {
      company: opts.companyId,
      offer: opts.offerId,
      decision: opts.decision,
    });
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  const { data: offer, error: offerErr } = await opts.supabase
    .from("exchange_software_offers")
    .select("id, seller, buyer, product, monthly_xof, is_free, state")
    .eq("id", opts.offerId)
    .maybeSingle();
  if (offerErr) return { ok: false, error: offerErr.message };
  if (!offer) return { ok: false, error: "Offer not found." };

  if (offer.is_free) {
    const { error } = await opts.supabase.rpc("exchange_decide_software", {
      company: opts.companyId,
      offer: opts.offerId,
      decision: "accepted",
    });
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  return acceptPaidSoftwareOffer({ ...opts, offer: offer as PaidOfferRow });
}

async function acceptPaidSoftwareOffer(opts: {
  supabase: SupabaseClient;
  admin: SupabaseClient;
  companyId: string;
  offer: PaidOfferRow;
  appUrl: string;
  customerEmail?: string | null;
}): Promise<SoftwareOfferDecideResult> {
  const method: KebuCheckoutMethod | null = resolveSoftwareOfferCardRail();
  if (!method) {
    return { ok: false, error: "No live card payment rail is configured on this server. Try again later." };
  }

  const reference = `exsw-${opts.offer.id.slice(0, 8)}-${randomUUID()}`;

  // Atomic claim: moves the offer to accepted/awaiting_payment, or (a real
  // retry path) re-claims a previously declined payment — never touches
  // access_granted_at. See migration 20261201130000.
  const { error: claimErr } = await opts.supabase.rpc("exchange_accept_paid_software_offer", {
    company: opts.companyId,
    offer: opts.offer.id,
    reference,
  });
  if (claimErr) return { ok: false, error: claimErr.message };

  const appUrl = opts.appUrl.replace(/\/$/, "");
  const checkout = await startKebuCheckout({
    method,
    reference,
    amountMinor: opts.offer.monthly_xof,
    currency: "XOF",
    description: `Kebu Exchange software — ${opts.offer.product}`.slice(0, 120),
    customerEmail: opts.customerEmail ?? undefined,
    returnUrl: `${appUrl}/business/${opts.companyId}/software?result=saved`,
    cancelUrl: `${appUrl}/business/${opts.companyId}/software?result=cancelled`,
    webhookBaseUrl: appUrl,
    metadata: {
      kind: "exchange_software_offer",
      offer_id: opts.offer.id,
      seller_business_id: opts.offer.seller,
      buyer_business_id: opts.offer.buyer,
    },
  });

  if (!checkout.ok) {
    // Release the claim so the buyer can retry rather than being stuck in
    // 'awaiting_payment' forever for a checkout that never actually started.
    // Service-role only — exchange_software_offers has no authenticated
    // write policy; this mirrors acquireCreativeAsset's own failure path
    // (lib/studio/creative-assets-marketplace.ts).
    await opts.admin
      .from("exchange_software_offers")
      .update({ state: "offered", payment_status: "unpaid", provider_reference: null, decided_at: null, decided_by: null })
      .eq("id", opts.offer.id)
      .eq("provider_reference", reference)
      .eq("payment_status", "awaiting_payment");
    return { ok: false, error: checkout.error };
  }

  // Record which rail actually started (the ledger falls back to this if a
  // webhook somehow fires without it, and it's useful for support/debugging).
  await opts.admin
    .from("exchange_software_offers")
    .update({ payment_provider: method, provider_payment_id: checkout.providerPaymentId ?? null })
    .eq("id", opts.offer.id)
    .eq("provider_reference", reference);

  return { ok: true, paymentUrl: checkout.paymentUrl };
}

/** Called by the shared PSP webhook dispatcher (lib/payments/mark-purchase-paid.ts). */
export async function markSoftwareOfferPaid(
  admin: SupabaseClient,
  reference: string,
  paymentId: string | null,
  provider?: string | null,
): Promise<{ ok: true; offerId: string; alreadyPaid: boolean } | { ok: false; error: string }> {
  const { data, error } = await admin.rpc("exchange_mark_software_offer_paid", {
    p_reference: reference,
    p_payment_id: paymentId,
    p_provider: provider ?? null,
  });
  if (error) return { ok: false, error: error.message };
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return { ok: false, error: "Software offer payment could not be matched." };
  return { ok: true, offerId: row.offer_id, alreadyPaid: Boolean(row.already_paid) };
}

/** Called by a webhook when a PSP reports the charge failed/was declined — never grants access. */
export async function markSoftwareOfferFailed(
  admin: SupabaseClient,
  reference: string,
  reason?: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await admin.rpc("exchange_mark_software_offer_failed", {
    p_reference: reference,
    p_reason: reason ?? null,
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export type SoftwareLedgerEvent = {
  id: string;
  offer_id: string;
  event_type: "paid" | "failed";
  amount_xof: number;
  provider: string;
  provider_reference: string;
  meta: { reason?: string | null; product?: string | null } | null;
  created_at: string;
};

/**
 * Real payment history for a business's software offers (paid + failed
 * events), read through the caller's own RLS-scoped client. The ledger is
 * append-only and only written by exchange_mark_software_offer_paid/failed
 * (20261201130000); `founders_read_software_ledger` grants founders and
 * cofounders of either side (seller or buyer) direct read access — this is
 * the only place that policy is actually exercised from the app.
 */
export async function listSoftwarePaymentLedger(
  supabase: SupabaseClient,
  businessId: string,
  limit = 50,
): Promise<{ ok: true; events: SoftwareLedgerEvent[] } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("exchange_software_payment_ledger")
    .select("id,offer_id,event_type,amount_xof,provider,provider_reference,meta,created_at")
    .or(`seller.eq.${businessId},buyer.eq.${businessId}`)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return { ok: false, error: error.message };
  return { ok: true, events: (data ?? []) as SoftwareLedgerEvent[] };
}
