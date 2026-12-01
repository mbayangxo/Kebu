import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

const sessionsCreate = vi.fn();

vi.mock("stripe", () => {
  class FakeStripeError extends Error {}
  class FakeStripe {
    checkout = { sessions: { create: (...args: unknown[]) => sessionsCreate(...args) } };
    webhooks = {
      constructEvent: vi.fn(),
    };
    static errors = { StripeError: FakeStripeError };
  }
  return { default: FakeStripe };
});

describe("stripe adapter — configuration honesty", () => {
  const envKeys = ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_CURRENCY", "STRIPE_XOF_PER_USD", "STRIPE_XOF_PER_UNIT"] as const;
  let saved: Record<string, string | undefined>;

  beforeEach(() => {
    saved = {};
    for (const k of envKeys) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
    sessionsCreate.mockReset();
  });

  afterEach(() => {
    for (const k of envKeys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it("is not configured with no env vars set", async () => {
    const { stripeConfigured } = await import("@/lib/payments/stripe-adapter");
    expect(stripeConfigured()).toBe(false);
  });

  it("is not configured with only the secret key (no webhook secret) — never half-wired", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    const { stripeConfigured } = await import("@/lib/payments/stripe-adapter");
    expect(stripeConfigured()).toBe(false);
  });

  it("is configured once both keys are set", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_x";
    const { stripeConfigured } = await import("@/lib/payments/stripe-adapter");
    expect(stripeConfigured()).toBe(true);
  });

  it("createCheckout refuses when not configured, without calling Stripe", async () => {
    const { stripeAdapter } = await import("@/lib/payments/stripe-adapter");
    const result = await stripeAdapter.createCheckout({
      reference: "shop_stripe_test",
      amountMinor: 5000,
      currency: "XOF",
      description: "test",
      customerEmail: "a@b.co",
      returnUrl: "https://example.com/ok",
      cancelUrl: "https://example.com/cancel",
      webhookUrl: "https://example.com/hook",
    });
    expect(result.ok).toBe(false);
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("refuses an XOF->USD conversion without STRIPE_XOF_PER_USD — no silent 1:1", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_x";
    const { stripeAdapter } = await import("@/lib/payments/stripe-adapter");
    const result = await stripeAdapter.createCheckout({
      reference: "shop_stripe_test2",
      amountMinor: 5000,
      currency: "XOF",
      description: "test",
      customerEmail: "a@b.co",
      returnUrl: "https://example.com/ok",
      cancelUrl: "https://example.com/cancel",
      webhookUrl: "https://example.com/hook",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/STRIPE_XOF_PER_USD/);
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it("requires a customer email", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_x";
    process.env.STRIPE_XOF_PER_USD = "600";
    const { stripeAdapter } = await import("@/lib/payments/stripe-adapter");
    const result = await stripeAdapter.createCheckout({
      reference: "shop_stripe_test3",
      amountMinor: 5000,
      currency: "XOF",
      description: "test",
      returnUrl: "https://example.com/ok",
      cancelUrl: "https://example.com/cancel",
      webhookUrl: "https://example.com/hook",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/email/i);
  });

  it("converts XOF to USD cents and creates a real Checkout Session with automatic_tax enabled", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_x";
    process.env.STRIPE_XOF_PER_USD = "600"; // 600 XOF per USD
    sessionsCreate.mockResolvedValue({ id: "cs_test_abc", url: "https://checkout.stripe.com/pay/cs_test_abc" });

    const { stripeAdapter } = await import("@/lib/payments/stripe-adapter");
    const result = await stripeAdapter.createCheckout({
      reference: "shop_stripe_order1",
      amountMinor: 6000, // 6000 XOF -> 10 USD -> 1000 cents
      currency: "XOF",
      description: "Shop: Test product",
      customerEmail: "buyer@example.com",
      returnUrl: "https://example.com/ok",
      cancelUrl: "https://example.com/cancel",
      webhookUrl: "https://example.com/hook",
      metadata: { order_id: "order-1", project_id: "proj-1", amount_xof: "6000" },
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.checkoutUrl).toBe("https://checkout.stripe.com/pay/cs_test_abc");
      expect(result.providerPaymentId).toBe("cs_test_abc");
    }
    expect(sessionsCreate).toHaveBeenCalledTimes(1);
    const callArgs = sessionsCreate.mock.calls[0][0];
    expect(callArgs.mode).toBe("payment");
    expect(callArgs.customer_email).toBe("buyer@example.com");
    expect(callArgs.automatic_tax).toEqual({ enabled: true });
    expect(callArgs.line_items[0].price_data.unit_amount).toBe(1000);
    expect(callArgs.line_items[0].price_data.currency).toBe("usd");
    expect(callArgs.metadata.kebu_reference).toBe("shop_stripe_order1");
    expect(callArgs.metadata.order_id).toBe("order-1");
  });
});

describe("stripe adapter — real signature verification (constructEvent, not hand-rolled HMAC)", () => {
  it("verifyStripeEvent returns null without configured secrets", async () => {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    const { verifyStripeEvent } = await import("@/lib/payments/stripe-adapter");
    expect(verifyStripeEvent("{}", "sig")).toBeNull();
  });
});
