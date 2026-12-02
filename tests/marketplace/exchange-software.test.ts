import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const startKebuCheckout = vi.fn();
const paystackConfigured = vi.fn();
const stripeConfigured = vi.fn();

vi.mock("@/lib/payments/kebu-checkout", () => ({
  startKebuCheckout: (...args: unknown[]) => startKebuCheckout(...args),
}));
vi.mock("@/lib/payments/registry", () => ({
  paystackConfigured: () => paystackConfigured(),
  stripeConfigured: () => stripeConfigured(),
}));

import { decideSoftwareOffer, resolveSoftwareOfferCardRail } from "@/lib/marketplace/exchange-software";

function chain(result: { data?: unknown; error?: unknown } = { data: null, error: null }) {
  const builder: Record<string, unknown> = {};
  const self = () => builder;
  builder.select = vi.fn(self);
  builder.eq = vi.fn(self);
  builder.maybeSingle = vi.fn().mockResolvedValue(result);
  builder.update = vi.fn(self);
  return builder;
}

describe("resolveSoftwareOfferCardRail — mirrors the documented Paystack-primary, Stripe-additive law", () => {
  beforeEach(() => { paystackConfigured.mockReset(); stripeConfigured.mockReset(); });

  it("prefers Paystack (card) when it's configured, even if Stripe also is", () => {
    paystackConfigured.mockReturnValue(true);
    stripeConfigured.mockReturnValue(true);
    expect(resolveSoftwareOfferCardRail()).toBe("card");
  });

  it("falls back to Stripe only when Paystack is not configured", () => {
    paystackConfigured.mockReturnValue(false);
    stripeConfigured.mockReturnValue(true);
    expect(resolveSoftwareOfferCardRail()).toBe("stripe");
  });

  it("returns null when neither card rail is configured", () => {
    paystackConfigured.mockReturnValue(false);
    stripeConfigured.mockReturnValue(false);
    expect(resolveSoftwareOfferCardRail()).toBeNull();
  });
});

describe("decideSoftwareOffer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    paystackConfigured.mockReturnValue(true);
    stripeConfigured.mockReturnValue(false);
  });
  afterEach(() => vi.clearAllMocks());

  it("declines pass straight through to exchange_decide_software with zero payment-provider calls", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const supabase = { rpc, from: vi.fn() } as never;
    const result = await decideSoftwareOffer({
      supabase, admin: {} as never, companyId: "biz-buyer", offerId: "offer-1",
      decision: "declined", appUrl: "https://kebu.test",
    });
    expect(result).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("exchange_decide_software", { company: "biz-buyer", offer: "offer-1", decision: "declined" });
    expect(startKebuCheckout).not.toHaveBeenCalled();
  });

  it("a free offer's acceptance grants access via exchange_decide_software alone — no checkout, no PSP call", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn(() => chain({ data: { id: "offer-1", seller: "s", buyer: "biz-buyer", product: "Free App", monthly_xof: 0, is_free: true, state: "offered" }, error: null }));
    const supabase = { rpc, from } as never;
    const result = await decideSoftwareOffer({
      supabase, admin: {} as never, companyId: "biz-buyer", offerId: "offer-1",
      decision: "accepted", appUrl: "https://kebu.test",
    });
    expect(result).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("exchange_decide_software", { company: "biz-buyer", offer: "offer-1", decision: "accepted" });
    expect(startKebuCheckout).not.toHaveBeenCalled();
  });

  it("a paid offer's acceptance claims the offer then starts a real Paystack (card) checkout", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn(() => chain({ data: { id: "offer-1", seller: "s", buyer: "biz-buyer", product: "Paid App", monthly_xof: 5000, is_free: false, state: "offered" }, error: null }));
    const supabase = { rpc, from } as never;
    startKebuCheckout.mockResolvedValue({ ok: true, paymentUrl: "https://paystack.test/pay/abc", provider: "card", providerPaymentId: "ps_1" });

    const result = await decideSoftwareOffer({
      supabase, admin: { from: vi.fn(() => chain()) } as never, companyId: "biz-buyer", offerId: "offer-1",
      decision: "accepted", appUrl: "https://kebu.test", customerEmail: "buyer@example.test",
    });

    expect(result).toEqual({ ok: true, paymentUrl: "https://paystack.test/pay/abc" });
    expect(rpc).toHaveBeenCalledWith("exchange_accept_paid_software_offer", expect.objectContaining({ company: "biz-buyer", offer: "offer-1" }));
    expect(startKebuCheckout).toHaveBeenCalledTimes(1);
    expect(startKebuCheckout).toHaveBeenCalledWith(expect.objectContaining({ method: "card", amountMinor: 5000, currency: "XOF" }));
  });

  it("uses Stripe for a paid offer when Paystack is not configured", async () => {
    paystackConfigured.mockReturnValue(false);
    stripeConfigured.mockReturnValue(true);
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn(() => chain({ data: { id: "offer-1", seller: "s", buyer: "biz-buyer", product: "Paid App", monthly_xof: 5000, is_free: false, state: "offered" }, error: null }));
    const supabase = { rpc, from } as never;
    startKebuCheckout.mockResolvedValue({ ok: true, paymentUrl: "https://stripe.test/pay/abc", provider: "stripe", providerPaymentId: "cs_1" });

    const result = await decideSoftwareOffer({
      supabase, admin: { from: vi.fn(() => chain()) } as never, companyId: "biz-buyer", offerId: "offer-1",
      decision: "accepted", appUrl: "https://kebu.test", customerEmail: "buyer@example.test",
    });

    expect(result).toEqual({ ok: true, paymentUrl: "https://stripe.test/pay/abc" });
    expect(startKebuCheckout).toHaveBeenCalledWith(expect.objectContaining({ method: "stripe" }));
  });

  it("refuses a paid offer's acceptance without ever claiming it or calling a provider when no card rail is configured", async () => {
    paystackConfigured.mockReturnValue(false);
    stripeConfigured.mockReturnValue(false);
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn(() => chain({ data: { id: "offer-1", seller: "s", buyer: "biz-buyer", product: "Paid App", monthly_xof: 5000, is_free: false, state: "offered" }, error: null }));
    const supabase = { rpc, from } as never;

    const result = await decideSoftwareOffer({
      supabase, admin: {} as never, companyId: "biz-buyer", offerId: "offer-1",
      decision: "accepted", appUrl: "https://kebu.test",
    });

    expect(result.ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
    expect(startKebuCheckout).not.toHaveBeenCalled();
  });

  it("releases the claim (reverts to offered) when the checkout session fails to start — never leaves it stuck unpaid", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn(() => chain({ data: { id: "offer-1", seller: "s", buyer: "biz-buyer", product: "Paid App", monthly_xof: 5000, is_free: false, state: "offered" }, error: null }));
    const supabase = { rpc, from } as never;
    startKebuCheckout.mockResolvedValue({ ok: false, error: "Paystack rejected the request.", configured: true });

    const adminUpdate = vi.fn(() => chain());
    const admin = { from: adminUpdate } as never;

    const result = await decideSoftwareOffer({
      supabase, admin, companyId: "biz-buyer", offerId: "offer-1",
      decision: "accepted", appUrl: "https://kebu.test", customerEmail: "buyer@example.test",
    });

    expect(result).toEqual({ ok: false, error: "Paystack rejected the request." });
    expect(adminUpdate).toHaveBeenCalledWith("exchange_software_offers");
  });
});
