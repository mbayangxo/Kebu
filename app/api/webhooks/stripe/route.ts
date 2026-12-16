import { NextRequest, NextResponse } from "next/server";
import { receiptAppBase, sendOrderReceipt } from "@/lib/shop/order-receipt";
import type Stripe from "stripe";
import { createServiceClient } from "@/lib/opportunity/admin";
import { fulfillPaidDigitalOrderDurable } from "@/lib/shop/digital-downloads";
import { stripeConfigured, verifyStripeEvent } from "@/lib/payments/stripe-adapter";
import { markKebuPurchasePaid } from "@/lib/payments/mark-purchase-paid";

export const dynamic = "force-dynamic";

type CheckoutMetadata = {
  kebu_reference?: string;
  order_id?: string;
  project_id?: string;
  amount_xof?: string;
};

/** Stripe checkout.session.completed → shop order Money: paid. Browser cannot set paid. */
export async function POST(req: NextRequest) {
  if (!stripeConfigured()) {
    return NextResponse.json({ error: "Stripe is not configured." }, { status: 503 });
  }

  const rawBody = await req.text();
  const signature = req.headers.get("stripe-signature");
  const event = verifyStripeEvent(rawBody, signature);
  if (!event) {
    return NextResponse.json({ error: "Invalid Stripe signature." }, { status: 401 });
  }

  // Only a fully-paid Checkout Session counts. async_payment_succeeded covers
  // delayed payment methods (e.g. some bank debits); synchronous card payments
  // land on checkout.session.completed with payment_status "paid" directly.
  if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded") {
    return NextResponse.json({ ok: true, ignored: true, event: event.type });
  }

  const session = event.data.object as Stripe.Checkout.Session;
  if (session.payment_status !== "paid") {
    return NextResponse.json({ ok: true, ignored: true, event: event.type });
  }

  const metadata = (session.metadata ?? {}) as CheckoutMetadata;
  const reference = metadata.kebu_reference?.trim() || session.client_reference_id?.trim() || "";
  if (!reference) {
    return NextResponse.json({ error: "Missing reference." }, { status: 400 });
  }

  const admin = createServiceClient();
  if (!admin) {
    return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
  }

  const expectedAmount = metadata.amount_xof ? Number(metadata.amount_xof) : null;
  if (expectedAmount != null && (!Number.isInteger(expectedAmount) || expectedAmount <= 0)) {
    return NextResponse.json({ error: "Invalid payment metadata." }, { status: 400 });
  }

  const paymentIntentId =
    typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? session.id;

  const { data: completed, error } = await admin.rpc("complete_shop_payment", {
    p_reference: reference,
    p_provider: "stripe",
    p_payment_id: paymentIntentId ?? null,
    p_expected_order_id: metadata.order_id ?? null,
    p_expected_project_id: metadata.project_id ?? null,
    p_expected_amount_xof: expectedAmount,
  });
  const paid = Array.isArray(completed) ? completed[0] : completed;
  if (error || !paid?.order_id || !paid?.project_id) {
    // Not a Shop order — try the Creative Assets / template marketplaces before giving up.
    const marketplace = await markKebuPurchasePaid(admin, {
      reference,
      paymentId: paymentIntentId ?? null,
      provider: "stripe",
    });
    if (marketplace.ok && marketplace.kind !== "shop_order") {
      console.info(JSON.stringify({ event: "kebu.purchase_paid_stripe", kind: marketplace.kind, reference }));
      return NextResponse.json({ ok: true, kind: marketplace.kind });
    }
    console.warn(JSON.stringify({ event: "shop.payment_completion_failed", reference, error: error?.message ?? "not_found" }));
    return NextResponse.json({ error: "Payment could not be matched to an active checkout." }, { status: 404 });
  }

  console.info(
    JSON.stringify({
      event: "shop.order_paid_stripe",
      orderId: paid.order_id,
      projectId: paid.project_id,
      reference,
      alreadyPaid: Boolean(paid.already_paid),
    }),
  );
  await fulfillPaidDigitalOrderDurable(admin, paid.order_id);
  await sendOrderReceipt(admin, { orderId: paid.order_id, kind: "payment_confirmed", appBase: receiptAppBase() });
  return NextResponse.json({ ok: true, kind: "shop_order", orderId: paid.order_id });
}
