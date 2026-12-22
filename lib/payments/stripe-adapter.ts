/**
 * Stripe — hosted Checkout for merchants Paystack cannot serve (e.g. a real
 * New York / US storefront). Paystack's own merchant registration covers
 * Nigeria, Ghana, South Africa and Kenya; Stripe is the second, additive
 * card rail for everyone else. Same law as every other live adapter in this
 * codebase: paid only after a verified webhook — never from the browser.
 */

import Stripe from "stripe";
import { paymentSecret, paymentsRequireSandbox } from "./sandbox-credentials";
import type { PaymentAdapter, PaymentAdapterCheckoutInput, PaymentAdapterCheckoutResult } from "./adapters";

function stripeSecretKey(): string | null {
  return paymentSecret(process.env.STRIPE_SECRET_KEY, "stripe");
}

function stripeWebhookSecret(): string | null {
  return process.env.STRIPE_WEBHOOK_SECRET?.trim() || null;
}

/**
 * True only when both the secret key and the webhook secret are set.
 * A Checkout Session created without a working webhook could never be
 * confirmed paid — the order would sit in awaiting_payment forever even
 * though Stripe took the customer's money. So "configured" means "capable
 * of completing the whole round trip", not just "can create a session".
 */
export function stripeConfigured(): boolean {
  return Boolean(stripeSecretKey() && stripeWebhookSecret());
}

let cachedClient: { key: string; client: Stripe } | null = null;

/** One Stripe client per secret key, lazily constructed (never at import time). */
export function getStripeClient(secretKey: string): Stripe {
  if (cachedClient && cachedClient.key === secretKey) return cachedClient.client;
  const client = new Stripe(secretKey);
  cachedClient = { key: secretKey, client };
  return client;
}

function stripeCurrency(): string {
  return (process.env.STRIPE_CURRENCY ?? "USD").trim().toUpperCase() || "USD";
}

/**
 * Map a shop's XOF catalog amount into Stripe minor units (cents) of the
 * configured Stripe currency. Mirrors paystack-adapter's paystackAmount:
 * refuses a silent 1:1 default — an explicit FX rate is required whenever
 * the catalog currency and the card currency differ.
 */
function stripeAmount(
  amountXof: number,
  currency: string,
): { ok: true; amount: number } | { ok: false; error: string } {
  if (currency === "XOF" || currency === "XAF") {
    return { ok: true, amount: Math.max(1, Math.round(amountXof)) };
  }
  const raw =
    process.env.STRIPE_XOF_PER_USD?.trim() ||
    process.env.PAYSTACK_XOF_PER_USD?.trim() ||
    process.env.JOKO_XOF_PER_USD?.trim();
  if (currency === "USD") {
    const per = Number(raw);
    if (!Number.isFinite(per) || per <= 0) {
      return {
        ok: false,
        error: "Set a positive STRIPE_XOF_PER_USD before converting an XOF price to USD.",
      };
    }
    const amount = Math.round((amountXof / per) * 100);
    return Number.isSafeInteger(amount) && amount > 0
      ? { ok: true, amount }
      : { ok: false, error: "Price cannot be represented safely in the card currency." };
  }
  const perUnit = process.env.STRIPE_XOF_PER_UNIT?.trim();
  if (!perUnit) {
    return {
      ok: false,
      error: `Stripe currency is ${currency} but STRIPE_XOF_PER_UNIT is unset. Set XOF per 1 ${currency}, or use STRIPE_CURRENCY=USD.`,
    };
  }
  const per = Number(perUnit);
  if (!Number.isFinite(per) || per <= 0) {
    return { ok: false, error: "STRIPE_XOF_PER_UNIT must be a positive number." };
  }
  const amount = Math.round((amountXof / per) * 100);
  return Number.isSafeInteger(amount) && amount > 0
    ? { ok: true, amount }
    : { ok: false, error: "Price cannot be represented safely in the card currency." };
}

export const stripeAdapter: PaymentAdapter = {
  id: "stripe",
  isConfigured: stripeConfigured,
  async createCheckout(input: PaymentAdapterCheckoutInput): Promise<PaymentAdapterCheckoutResult> {
    const secret = stripeSecretKey();
    if (!secret || !stripeWebhookSecret()) {
      return { ok: false, configured: false, error: "Stripe not configured (STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET)." };
    }
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
      return { ok: false, configured: true, error: "Payment amount must be a positive integer." };
    }
    const currency = stripeCurrency();
    const sourceCurrency = input.currency.trim().toUpperCase();
    const converted =
      sourceCurrency === currency
        ? { ok: true as const, amount: input.amountMinor }
        : sourceCurrency === "XOF"
          ? stripeAmount(input.amountMinor, currency)
          : { ok: false as const, error: `Checkout currency ${sourceCurrency} cannot be charged as ${currency}; configure a matching Stripe currency.` };
    if (!converted.ok) {
      return { ok: false, configured: true, error: converted.error };
    }
    const email = input.customerEmail?.trim();
    if (!email) {
      return { ok: false, configured: true, error: "Customer email required for Stripe checkout." };
    }

    const stripe = getStripeClient(secret);
    try {
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        client_reference_id: input.reference.slice(0, 200),
        customer_email: email,
        success_url: input.returnUrl,
        cancel_url: input.cancelUrl,
        // Automatic tax calculation — the real reason to use Stripe Checkout
        // (not a raw PaymentIntent) for a US storefront: Stripe computes and
        // collects the correct state/local sales tax on the hosted page.
        automatic_tax: { enabled: true },
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: currency.toLowerCase(),
              unit_amount: converted.amount,
              product_data: {
                name: input.description.slice(0, 120),
              },
            },
          },
        ],
        metadata: {
          ...(input.metadata ?? {}),
          kebu_reference: input.reference,
        },
      });

      if (!session.url) {
        return { ok: false, configured: true, error: "Stripe did not return a Checkout URL." };
      }

      return {
        ok: true,
        checkoutUrl: session.url,
        providerPaymentId: session.id,
      };
    } catch (err) {
      const message = err instanceof Stripe.errors.StripeError ? err.message : "Stripe checkout could not be created.";
      return { ok: false, configured: true, error: message };
    }
  },
};

/**
 * Real Stripe signature verification via the SDK's constructEvent — never a
 * hand-rolled HMAC comparison. Returns the verified event, or null when the
 * signature is missing/invalid/the body doesn't match (constructEvent throws
 * on any of those).
 */
export function verifyStripeEvent(rawBody: string, signature: string | null): Stripe.Event | null {
  const secret = stripeSecretKey();
  const webhookSecret = stripeWebhookSecret();
  if (!secret || !webhookSecret || !signature) return null;
  try {
    const event = getStripeClient(secret).webhooks.constructEvent(rawBody, signature, webhookSecret);
    return paymentsRequireSandbox() && event.livemode !== false ? null : event;
  } catch {
    return null;
  }
}

/** Exposed for tests only — lets a test reset the memoized client between cases. */
export function _resetStripeClientCacheForTests(): void {
  cachedClient = null;
}
