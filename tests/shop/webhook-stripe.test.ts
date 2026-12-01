import { describe, expect, it, vi, beforeEach } from "vitest";
import Stripe from "stripe";
import type { NextRequest } from "next/server";

function mkReq(url: string, init?: RequestInit): NextRequest {
  return new Request(url, init) as unknown as NextRequest;
}

const createServiceClient = vi.fn();
const fulfillPaidDigitalOrderDurable = vi.fn();
const completeShopPayment = vi.fn();
const markKebuPurchasePaid = vi.fn();

vi.mock("@/lib/opportunity/admin", () => ({
  createServiceClient: () => createServiceClient(),
}));

vi.mock("@/lib/shop/digital-downloads", () => ({
  fulfillPaidDigitalOrderDurable: (...args: unknown[]) => fulfillPaidDigitalOrderDurable(...args),
}));

vi.mock("@/lib/payments/mark-purchase-paid", () => ({
  markKebuPurchasePaid: (...args: unknown[]) => markKebuPurchasePaid(...args),
}));

import { POST as stripeWebhook } from "@/app/api/webhooks/stripe/route";

const WEBHOOK_SECRET = "whsec_test_kebu_shop_stripe";

/**
 * Build a real, Stripe-SDK-signed webhook request body + signature header —
 * the same mechanism Stripe itself uses to sign deliveries — rather than
 * hand-rolling an HMAC. This is a unit test (no live network call to
 * Stripe), but the signature verification path (constructEvent) is 100%
 * real: an invalid signature really is rejected, a valid one really is
 * accepted.
 */
function signedCheckoutCompletedPayload(session: Record<string, unknown>) {
  const payload = JSON.stringify({
    id: "evt_test_1",
    object: "event",
    type: "checkout.session.completed",
    livemode: false,
    data: { object: session },
  });
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  return { payload, header };
}

describe("shop webhooks — Stripe (second card rail)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = "sk_test_kebu";
    process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    createServiceClient.mockReturnValue({ rpc: completeShopPayment });
    fulfillPaidDigitalOrderDurable.mockResolvedValue(undefined);
    completeShopPayment.mockResolvedValue({
      data: [{ order_id: "order-1", project_id: "proj-1", already_paid: false }],
      error: null,
    });
  });

  it("marks order paid on a validly-signed checkout.session.completed", async () => {
    const { payload, header } = signedCheckoutCompletedPayload({
      id: "cs_test_1",
      payment_status: "paid",
      client_reference_id: "shop_stripe_order1",
      payment_intent: "pi_test_123",
      metadata: {
        kebu_reference: "shop_stripe_order1",
        order_id: "order-1",
        project_id: "proj-1",
        amount_xof: "5000",
      },
    });

    const res = await stripeWebhook(
      mkReq("http://localhost/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": header },
        body: payload,
      }),
    );

    expect(res.status).toBe(200);
    expect(completeShopPayment).toHaveBeenCalledWith(
      "complete_shop_payment",
      expect.objectContaining({
        p_reference: "shop_stripe_order1",
        p_provider: "stripe",
        p_payment_id: "pi_test_123",
        p_expected_order_id: "order-1",
        p_expected_project_id: "proj-1",
        p_expected_amount_xof: 5000,
      }),
    );
    expect(fulfillPaidDigitalOrderDurable).toHaveBeenCalledWith(
      expect.objectContaining({ rpc: completeShopPayment }),
      "order-1",
    );
  });

  it("falls through to a Creative Asset / template marketplace purchase when the reference isn't a Shop order", async () => {
    completeShopPayment.mockResolvedValue({ data: null, error: { message: "not found" } });
    markKebuPurchasePaid.mockResolvedValue({
      ok: true,
      kind: "creative_asset_purchase",
      libraryId: "lib-1",
      assetId: "asset-1",
    });

    const { payload, header } = signedCheckoutCompletedPayload({
      id: "cs_test_2",
      payment_status: "paid",
      client_reference_id: "kebu-ca-ref-1",
      payment_intent: "pi_test_999",
      metadata: { kebu_reference: "kebu-ca-ref-1" },
    });

    const res = await stripeWebhook(
      mkReq("http://localhost/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": header },
        body: payload,
      }),
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true, kind: "creative_asset_purchase" });
    expect(markKebuPurchasePaid).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ reference: "kebu-ca-ref-1", provider: "stripe" }),
    );
    expect(fulfillPaidDigitalOrderDurable).not.toHaveBeenCalled();
  });

  it("rejects an invalid Stripe signature", async () => {
    const payload = JSON.stringify({
      id: "evt_bad",
      type: "checkout.session.completed",
      data: { object: { payment_status: "paid", client_reference_id: "x" } },
    });

    const res = await stripeWebhook(
      mkReq("http://localhost/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": "t=1,v1=not_a_real_signature" },
        body: payload,
      }),
    );

    expect(res.status).toBe(401);
    expect(completeShopPayment).not.toHaveBeenCalled();
  });

  it("rejects a signature produced with the wrong secret", async () => {
    const payload = JSON.stringify({
      id: "evt_wrong_secret",
      type: "checkout.session.completed",
      data: { object: { payment_status: "paid", client_reference_id: "x" } },
    });
    const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_someone_elses_secret" });

    const res = await stripeWebhook(
      mkReq("http://localhost/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": header },
        body: payload,
      }),
    );

    expect(res.status).toBe(401);
    expect(completeShopPayment).not.toHaveBeenCalled();
  });

  it("ignores a session that isn't paid yet", async () => {
    const { payload, header } = signedCheckoutCompletedPayload({
      id: "cs_test_3",
      payment_status: "unpaid",
      client_reference_id: "shop_stripe_order2",
      metadata: { kebu_reference: "shop_stripe_order2" },
    });

    const res = await stripeWebhook(
      mkReq("http://localhost/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": header },
        body: payload,
      }),
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ignored).toBe(true);
    expect(completeShopPayment).not.toHaveBeenCalled();
  });

  it("returns 503 honestly when Stripe isn't configured", async () => {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;

    const res = await stripeWebhook(
      mkReq("http://localhost/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": "irrelevant" },
        body: "{}",
      }),
    );

    expect(res.status).toBe(503);
    expect(completeShopPayment).not.toHaveBeenCalled();
  });
});
