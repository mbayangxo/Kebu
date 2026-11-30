import Stripe from "stripe";
import { createServiceClient } from "@/lib/opportunity/admin";
import { getRetailPayment, retailPaymentConfig } from "@/lib/yanmay/hosted-payment";

export async function POST(request: Request) {
  const tenant = process.env.YANMAY_QA_BUSINESS_ID ?? "";
  const config = retailPaymentConfig(tenant);
  const db = createServiceClient();
  if (!config || !db) return new Response("Unavailable", { status: 503 });
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("Missing signature", { status: 400 });

  let event: Stripe.Event;
  try {
    event = new Stripe(config.key).webhooks.constructEvent(await request.text(), signature, config.webhookSecret);
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }

  const payment = getRetailPayment(event);
  if (!payment || payment.tenant !== tenant) return new Response(null, { status: 204 });
  const { error, data } = await db.rpc("retail_record_stripe_payment", {
    tenant, checkout: payment.checkout, reference: payment.reference, cents: payment.cents,
  });
  if (error) return new Response("Settlement unavailable", { status: 503 });
  if (!data) return new Response("Settlement conflict", { status: 409 });
  return new Response(null, { status: 204 });
}
