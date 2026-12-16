import { createJokoCheckout } from "@/lib/joko/payments";
import { jokoCheckoutAvailable } from "@/lib/create/site-commerce";
import { xofToCauris } from "@/lib/shop/cauris";
import type { SupabaseClient } from "@supabase/supabase-js";

export { jokoCheckoutAvailable };

/**
 * Re-exported for existing server-side callers. Client components must import
 * this straight from "@/lib/shop/cauris" instead of from this module — this
 * file also pulls in lib/joko/payments.ts (node:crypto), which cannot be
 * bundled for the browser. See tests/shop/client-cart-no-server-only-imports.test.ts.
 */
export { parseXofFromLabel } from "@/lib/shop/cauris";

/**
 * Rough XOF → USD cents for legacy Joko / hosting paths that still post USD.
 * Shop Partner checkout uses amount_xof directly — prefer that.
 * ~600 XOF ≈ 1 USD (configurable via JOKO_XOF_PER_USD).
 */
export function xofToUsdCents(amountXof: number): number {
  const rate = Number(process.env.JOKO_XOF_PER_USD ?? "600");
  const per = Number.isFinite(rate) && rate > 0 ? rate : 600;
  return Math.max(1, Math.round(amountXof / per) * 100);
}

export async function startShopOrderJokoCheckout(opts: {
  admin: SupabaseClient;
  orderId: string;
  projectId: string;
  amountXof: number;
  productName: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  appUrl: string;
  returnUrl?: string;
  cancelUrl?: string;
}): Promise<
  | { ok: true; paymentUrl: string; reference: string; paymentId: string | null }
  | { ok: false; error: string; configured: boolean }
> {
  if (!jokoCheckoutAvailable()) {
    return {
      ok: false,
      configured: false,
      error: "JOKO is not configured on this server (JOKO_API_BASE_URL + JOKO_API_SECRET).",
    };
  }

  const reference = `shop_order_${opts.orderId.replace(/-/g, "").slice(0, 24)}`;
  const cauris = xofToCauris(opts.amountXof);
  const base = opts.appUrl.replace(/\/$/, "");

  // Partner API prefers amount_xof + customer.phone (USD cents only as legacy bridge).
  const checkout = await createJokoCheckout({
    reference,
    amountXof: opts.amountXof,
    description: `Shop order: ${opts.productName}`.slice(0, 120),
    customerPhone: opts.customerPhone ?? undefined,
    customerEmail: opts.customerEmail ?? undefined,
    returnUrl: opts.returnUrl ?? `${base}/sites/order-thanks?order=${opts.orderId}&psp=joko`,
    cancelUrl: opts.cancelUrl ?? `${base}/sites/order-cancel?order=${opts.orderId}&psp=joko`,
    webhookUrl: `${base}/api/webhooks/joko`,
    metadata: {
      kind: "shop_order",
      order_id: opts.orderId,
      project_id: opts.projectId,
      amount_xof: String(opts.amountXof),
      amount_cauris: String(cauris.cauris),
      currency: "CAURIS",
    },
  });

  if (!checkout.ok) {
    return { ok: false, configured: checkout.configured, error: checkout.error };
  }

  const paymentId = checkout.paymentId ?? null;
  const { error } = await opts.admin
    .from("shop_orders")
    .update({
      payment_status: "awaiting_payment",
      joko_reference: reference,
      joko_payment_id: paymentId,
      amount_xof: opts.amountXof,
      updated_at: new Date().toISOString(),
    })
    .eq("id", opts.orderId);

  if (error) {
    return { ok: false, configured: true, error: `JOKO session started but order update failed: ${error.message}` };
  }

  return { ok: true, paymentUrl: checkout.paymentUrl, reference, paymentId };
}

/**
 * Mark a JOKO-paid shop order paid. Routes through the same atomic, row-locked
 * `complete_shop_payment` RPC that Wave/Paystack use (matching by joko_reference) —
 * closes a real race condition in the previous check-then-update version, where two
 * concurrent webhook deliveries for the same payment could both pass the "not yet paid"
 * read before either wrote, double-committing stock and double-inserting a ledger row.
 *
 * `expected` mirrors the Paystack/Stripe webhooks (app/api/webhooks/{paystack,stripe}/route.ts):
 * the checkout's own metadata.{order_id,project_id,amount_xof}, echoed back by the PSP on its
 * webhook, are passed through to complete_shop_payment's p_expected_* guards and checked against
 * what Kebu actually stored for that order at checkout time — not trusted on their own. Without
 * this, a webhook (forged, replayed, or a provider bug) claiming any amount for a known
 * joko_reference would be marked paid with no amount check at all.
 */
export async function markShopOrderPaid(
  admin: SupabaseClient,
  reference: string,
  paymentId: string | null,
  expected?: { orderId?: string | null; projectId?: string | null; amountXof?: number | null },
): Promise<{ ok: true; orderId: string; projectId: string } | { ok: false; error: string }> {
  const { data, error } = await admin.rpc("complete_shop_payment", {
    p_reference: reference,
    p_provider: "joko",
    p_payment_id: paymentId,
    p_expected_order_id: expected?.orderId ?? null,
    p_expected_project_id: expected?.projectId ?? null,
    p_expected_amount_xof: expected?.amountXof ?? null,
  });
  if (error) return { ok: false, error: error.message };
  const receipt = Array.isArray(data) ? data[0] : data;
  if (!receipt || !receipt.order_id || !receipt.project_id) {
    return { ok: false, error: "Order not found." };
  }
  return { ok: true, orderId: receipt.order_id, projectId: receipt.project_id };
}
