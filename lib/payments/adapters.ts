/**
 * Payment adapters — how merchants connect banks / PayPal / JOKO / Wave / Orange Money.
 *
 * Law: never mark an order paid until a verified webhook (or honest manual confirm).
 * UI preferences in site-commerce ≠ live capture.
 *
 * Layers:
 * 1. Preference + instructions — WhatsApp, COD, MM / card / PayPal fallbacks.
 * 2. Live adapters (env-gated): joko · paypal · paystack(card) · stripe · wave · orange_money.
 *    Paid only after verified webhook (or PayPal server capture). Browser never sets paid.
 *    Paystack covers card checkout for the African markets its own merchant
 *    registration serves (Nigeria, Ghana, South Africa, Kenya). Stripe is the
 *    additive second card rail for merchants Paystack cannot register in
 *    (e.g. a US storefront) — not a replacement for Paystack.
 * 3. Merchant connect (per-shop OAuth / encrypted keys) = later slice.
 *
 * Path: place_order / cart → awaiting_payment → adapter URL → webhook/capture → paid.
 */

export type PaymentProviderId =
  | "manual_instructions"
  | "joko"
  | "paypal"
  | "wave"
  | "orange_money"
  | "card"
  | "stripe"
  | "cod"
  | "whatsapp";

export type PaymentAdapterCheckoutInput = {
  reference: string;
  /** Positive integer ISO currency minor units (USD cents, whole XOF/JPY). */
  amountMinor: number;
  currency: string;
  description: string;
  customerPhone?: string;
  customerEmail?: string;
  returnUrl: string;
  cancelUrl: string;
  webhookUrl: string;
  metadata?: Record<string, string>;
};

export type PaymentAdapterCheckoutResult =
  | { ok: true; checkoutUrl: string; providerPaymentId: string; settlement?: { amountMinor: number; currency: "XOF" } }
  | { ok: false; error: string; configured: boolean };

/** Shared shape every PSP must implement when we wire live capture. */
export type PaymentAdapter = {
  id: PaymentProviderId;
  /** True when env / merchant connect is ready for live charges. */
  isConfigured: () => boolean;
  createCheckout: (input: PaymentAdapterCheckoutInput) => Promise<PaymentAdapterCheckoutResult>;
};
