import type { SupabaseClient } from "@supabase/supabase-js";
import { createJokoCheckout } from "@/lib/joko/payments";
import { jokoCheckoutAvailable } from "@/lib/create/site-commerce";
import { xofToCauris } from "@/lib/shop/cauris";

export { jokoCheckoutAvailable };

/**
 * Start a JOKO hosted checkout for an in-person POS sale — the customer
 * scans the resulting payment link (shown as a QR code on the register) and
 * pays from their own phone. Deliberately NOT lib/shop/joko-order.ts's
 * startShopOrderJokoCheckout: that tags metadata.kind "shop_order", which the
 * webhook completes through complete_shop_payment → commit_shop_checkout —
 * a path that raises for any cart-origin order (see the note in
 * supabase/migrations/20261129130200_kebu_pos_catalog_and_checkout.sql).
 * This POS-specific wrapper tags "pos_shop_order" instead, so the webhook
 * branch added for POS (app/api/webhooks/joko/route.ts) completes it with
 * pos_complete_joko_sale, which does not depend on that reservation table.
 */
export async function startPosJokoCheckout(opts: {
  admin: SupabaseClient;
  orderId: string;
  businessId: string;
  projectId: string;
  amountXof: number;
  productName: string;
  customerPhone?: string | null;
  appUrl: string;
}): Promise<
  | { ok: true; paymentUrl: string; reference: string }
  | { ok: false; error: string; configured: boolean }
> {
  if (!jokoCheckoutAvailable()) {
    return {
      ok: false,
      configured: false,
      error: "JOKO is not configured on this server (JOKO_API_BASE_URL + JOKO_API_SECRET).",
    };
  }

  const reference = `pos_order_${opts.orderId.replace(/-/g, "").slice(0, 24)}`;
  const cauris = xofToCauris(opts.amountXof);
  const base = opts.appUrl.replace(/\/$/, "");

  const checkout = await createJokoCheckout({
    reference,
    amountXof: opts.amountXof,
    description: `Kebu POS sale: ${opts.productName}`.slice(0, 120),
    customerPhone: opts.customerPhone ?? undefined,
    returnUrl: `${base}/pos/${opts.businessId}?order=${opts.orderId}&psp=joko`,
    cancelUrl: `${base}/pos/${opts.businessId}?order=${opts.orderId}&psp=joko&cancelled=1`,
    webhookUrl: `${base}/api/webhooks/joko`,
    metadata: {
      kind: "pos_shop_order",
      order_id: opts.orderId,
      business_id: opts.businessId,
      project_id: opts.projectId,
      amount_xof: String(opts.amountXof),
      amount_cauris: String(cauris.cauris),
      currency: "CAURIS",
    },
  });

  if (!checkout.ok) {
    return { ok: false, configured: checkout.configured, error: checkout.error };
  }

  const { error } = await opts.admin
    .from("shop_orders")
    .update({
      payment_status: "awaiting_payment",
      joko_reference: reference,
      joko_payment_id: checkout.paymentId ?? null,
      amount_xof: opts.amountXof,
      updated_at: new Date().toISOString(),
    })
    .eq("id", opts.orderId);

  if (error) {
    return { ok: false, configured: true, error: `JOKO session started but order update failed: ${error.message}` };
  }

  return { ok: true, paymentUrl: checkout.paymentUrl, reference };
}
