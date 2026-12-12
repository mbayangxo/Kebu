import { afterEach, expect, it, vi } from "vitest";
import { paymentSecret } from "@/lib/payments/sandbox-credentials";
import { stripeConfigured, stripeAdapter } from "@/lib/payments/stripe-adapter";
import { paystackConfigured, paystackAdapter } from "@/lib/payments/paystack-adapter";
import { paystackTransfersConfigured } from "@/lib/payments/paystack-transfer-adapter";

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("rejects real provider keys before a preview can initiate a card payment or transfer", async () => {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_fixture");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_fixture");
  vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_live_fixture");
  const fetchCall = vi.spyOn(globalThis, "fetch");
  const input = { webhookUrl: "https://example.com/hook", amountMinor: 500, currency: "USD", reference: "sample", description: "Sample", customerEmail: "buyer@example.com", returnUrl: "https://example.com/return", cancelUrl: "https://example.com/cancel" };
  expect(stripeConfigured()).toBe(false);
  expect(paystackConfigured()).toBe(false);
  expect(paystackTransfersConfigured()).toBe(false);
  expect(await stripeAdapter.createCheckout(input)).toMatchObject({ ok: false, configured: false });
  expect(await paystackAdapter.createCheckout(input)).toMatchObject({ ok: false, configured: false });
  expect(fetchCall).not.toHaveBeenCalled();
});

it("accepts the appropriate sandbox keys on preview, custom staging, and portable QA", () => {
  for (const env of [{ VERCEL_ENV: "preview" }, { VERCEL_TARGET_ENV: "staging" }, { KEBU_PAYMENT_MODE: "test" }]) {
    expect(paymentSecret("rk_test_fixture", "stripe", { NODE_ENV: "test", ...env })).toBe("rk_test_fixture");
    expect(paymentSecret("sk_test_fixture", "paystack", { NODE_ENV: "test", ...env })).toBe("sk_test_fixture");
    expect(paymentSecret("rk_test_fixture", "paystack", { NODE_ENV: "test", ...env })).toBeNull();
    expect(paymentSecret("sk_live_fixture", "stripe", { NODE_ENV: "test", ...env })).toBeNull();
  }
  expect(paymentSecret("sk_live_fixture", "stripe", { NODE_ENV: "production", VERCEL_ENV: "production" })).toBe("sk_live_fixture");
});
