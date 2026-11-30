import Stripe from "stripe";
import { z } from "zod";

export const retailPaymentSource = "yanmay_retail_qa";

export function retailPaymentConfig(tenant: string) {
  const key = process.env.YANMAY_STRIPE_TEST_SECRET_KEY;
  const webhookSecret = process.env.YANMAY_STRIPE_WEBHOOK_SECRET;
  const origin = process.env.YANMAY_CHECKOUT_ORIGIN;
  const qaDatabase = process.env.YANMAY_QA_SUPABASE_URL;
  if (!key?.startsWith("sk_test_") || !webhookSecret || !origin || !qaDatabase ||
      qaDatabase !== process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY ||
      !z.uuid().safeParse(tenant).success || tenant !== process.env.YANMAY_QA_BUSINESS_ID) return null;
  const url = URL.parse(origin);
  if (!url || url.protocol !== "https:" || url.origin !== origin) return null;
  return { key, webhookSecret, origin };
}

export function getRetailPayment(event: Stripe.Event) {
  if (event.livemode || event.type !== "checkout.session.completed") return null;
  const session = event.data.object;
  if (session.livemode || session.mode !== "payment" || session.payment_status !== "paid" ||
      session.currency !== "usd" || session.metadata?.source !== retailPaymentSource) return null;
  const match = z.object({
    checkout: z.uuid(),
    tenant: z.uuid(),
    cents: z.number().int().positive(),
    reference: z.string().regex(/^pi_[a-zA-Z0-9]+$/),
  }).safeParse({
    checkout: session.client_reference_id,
    tenant: session.metadata.tenant,
    cents: session.amount_total,
    reference: session.payment_intent,
  });
  return match.success ? match.data : null;
}
