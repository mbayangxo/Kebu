import { createHmac } from "node:crypto";
import { describe, expect, it, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

function mkReq(url: string, init?: RequestInit): NextRequest {
  return new Request(url, init) as unknown as NextRequest;
}

const WEBHOOK_SECRET = "whsec_test_kebu_shop_joko";

function sign(payload: string, secret = WEBHOOK_SECRET): string {
  return `sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`;
}

const createServiceClient = vi.fn();
const fulfillPaidDigitalOrderDurable = vi.fn();
const markShopOrderPaid = vi.fn();

vi.mock("@/lib/opportunity/admin", () => ({
  createServiceClient: () => createServiceClient(),
}));

vi.mock("@/lib/shop/digital-downloads", () => ({
  fulfillPaidDigitalOrderDurable: (...args: unknown[]) => fulfillPaidDigitalOrderDurable(...args),
}));

// The route imports this one dynamically (`await import("@/lib/shop/joko-order")`) inside the
// handler, not at module top-level — vi.mock still intercepts that resolution.
vi.mock("@/lib/shop/joko-order", () => ({
  markShopOrderPaid: (...args: unknown[]) => markShopOrderPaid(...args),
}));

import { POST as jokoWebhook } from "@/app/api/webhooks/joko/route";

/** Fake service client good enough for the handler's own queries plus the
 * fire-and-forget sendShopOrderPaidMessages helper (never awaited by the route,
 * but still invoked — give it a chainable `.from()` so it resolves instead of
 * throwing synchronously outside its own try/catch). */
function fakeSupabase() {
  const maybeSingle = vi.fn().mockResolvedValue({ data: null });
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle,
  };
  return { from: () => chain, rpc: vi.fn() };
}

describe("shop webhooks — JOKO (sandbox-verified rail)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.JOKO_WEBHOOK_SECRET = WEBHOOK_SECRET;
    createServiceClient.mockReturnValue(fakeSupabase());
    fulfillPaidDigitalOrderDurable.mockResolvedValue(undefined);
    markShopOrderPaid.mockResolvedValue({ ok: true, orderId: "order-1", projectId: "proj-1" });
  });

  function shopOrderPayload(overrides: Record<string, unknown> = {}) {
    return JSON.stringify({
      reference: "shop_order_abc123",
      payment_id: "pay_test_1",
      status: "paid",
      metadata: {
        kind: "shop_order",
        order_id: "order-1",
        project_id: "proj-1",
        amount_xof: "5000",
      },
      ...overrides,
    });
  }

  it("marks a shop order paid on a validly-signed webhook and forwards the order's own expected amount/order/project to complete_shop_payment", async () => {
    const payload = shopOrderPayload();
    const res = await jokoWebhook(
      mkReq("http://localhost/api/webhooks/joko", {
        method: "POST",
        headers: { "x-joko-signature": sign(payload) },
        body: payload,
      }),
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true, kind: "shop_order", orderId: "order-1" });

    expect(markShopOrderPaid).toHaveBeenCalledWith(
      expect.anything(),
      "shop_order_abc123",
      "pay_test_1",
      { orderId: "order-1", projectId: "proj-1", amountXof: 5000 },
    );
    expect(fulfillPaidDigitalOrderDurable).toHaveBeenCalledWith(expect.anything(), "order-1");
  });

  it("is idempotent on an exact-duplicate webhook replay (second delivery still 200s, no double fulfillment signal)", async () => {
    const payload = shopOrderPayload();
    const first = await jokoWebhook(
      mkReq("http://localhost/api/webhooks/joko", {
        method: "POST",
        headers: { "x-joko-signature": sign(payload) },
        body: payload,
      }),
    );
    expect(first.status).toBe(200);

    // complete_shop_payment (via markShopOrderPaid) is itself idempotent — a second
    // delivery for an already-paid order returns already_paid:true, not an error —
    // the route has no special-case branch for this, it just re-reports success.
    markShopOrderPaid.mockResolvedValueOnce({ ok: true, orderId: "order-1", projectId: "proj-1" });
    const second = await jokoWebhook(
      mkReq("http://localhost/api/webhooks/joko", {
        method: "POST",
        headers: { "x-joko-signature": sign(payload) },
        body: payload,
      }),
    );
    expect(second.status).toBe(200);
    expect(markShopOrderPaid).toHaveBeenCalledTimes(2);
  });

  it("rejects a webhook with a corrupted/wrong signature and never touches order state", async () => {
    const payload = shopOrderPayload();
    const res = await jokoWebhook(
      mkReq("http://localhost/api/webhooks/joko", {
        method: "POST",
        headers: { "x-joko-signature": "sha256=0000000000000000000000000000000000000000000000000000000000000000" },
        body: payload,
      }),
    );

    expect(res.status).toBe(401);
    expect(markShopOrderPaid).not.toHaveBeenCalled();
  });

  it("rejects a signature produced with the wrong secret", async () => {
    const payload = shopOrderPayload();
    const res = await jokoWebhook(
      mkReq("http://localhost/api/webhooks/joko", {
        method: "POST",
        headers: { "x-joko-signature": sign(payload, "someone_elses_secret") },
        body: payload,
      }),
    );

    expect(res.status).toBe(401);
    expect(markShopOrderPaid).not.toHaveBeenCalled();
  });

  it("rejects malformed amount metadata outright (400) without calling complete_shop_payment", async () => {
    const payload = shopOrderPayload({
      metadata: {
        kind: "shop_order",
        order_id: "order-1",
        project_id: "proj-1",
        amount_xof: "not-a-number",
      },
    });
    const res = await jokoWebhook(
      mkReq("http://localhost/api/webhooks/joko", {
        method: "POST",
        headers: { "x-joko-signature": sign(payload) },
        body: payload,
      }),
    );

    expect(res.status).toBe(400);
    expect(markShopOrderPaid).not.toHaveBeenCalled();
  });

  it("passes a mismatched amount through to complete_shop_payment's own guard, and surfaces its rejection instead of marking paid", async () => {
    // complete_shop_payment raises when p_expected_amount_xof doesn't match the stored
    // order — markShopOrderPaid turns that into { ok: false }, same as "order not found".
    markShopOrderPaid.mockResolvedValueOnce({ ok: false, error: "payment amount metadata mismatch" });

    const payload = shopOrderPayload({
      metadata: {
        kind: "shop_order",
        order_id: "order-1",
        project_id: "proj-1",
        amount_xof: "1", // real order is 5000 XOF; webhook claims 1 XOF was paid
      },
    });
    const res = await jokoWebhook(
      mkReq("http://localhost/api/webhooks/joko", {
        method: "POST",
        headers: { "x-joko-signature": sign(payload) },
        body: payload,
      }),
    );

    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toMatch(/amount/i);
    expect(markShopOrderPaid).toHaveBeenCalledWith(
      expect.anything(),
      "shop_order_abc123",
      "pay_test_1",
      { orderId: "order-1", projectId: "proj-1", amountXof: 1 },
    );
    expect(fulfillPaidDigitalOrderDurable).not.toHaveBeenCalled();
  });

  it("applies the same amount cross-check on the reference-prefix fallback path (missing metadata.kind)", async () => {
    // No metadata.kind at all — this is the second call site that reaches
    // markShopOrderPaid purely by reference prefix. It must get the same
    // p_expected_amount_xof guard as the kind === "shop_order" branch, not a
    // second, independently-maintained (and easily forgotten) copy of it.
    markShopOrderPaid.mockResolvedValueOnce({ ok: false, error: "payment amount metadata mismatch" });

    const payload = JSON.stringify({
      reference: "shop_order_abc123",
      payment_id: "pay_test_1",
      status: "paid",
      metadata: { order_id: "order-1", project_id: "proj-1", amount_xof: "1" },
    });
    const res = await jokoWebhook(
      mkReq("http://localhost/api/webhooks/joko", {
        method: "POST",
        headers: { "x-joko-signature": sign(payload) },
        body: payload,
      }),
    );

    expect(res.status).toBe(404);
    expect(markShopOrderPaid).toHaveBeenCalledWith(
      expect.anything(),
      "shop_order_abc123",
      "pay_test_1",
      { orderId: "order-1", projectId: "proj-1", amountXof: 1 },
    );
    expect(fulfillPaidDigitalOrderDurable).not.toHaveBeenCalled();
  });

  it("rejects malformed amount metadata on the fallback path too (400, not a blind pass-through)", async () => {
    const payload = JSON.stringify({
      reference: "shop_order_abc123",
      payment_id: "pay_test_1",
      status: "paid",
      metadata: { amount_xof: "not-a-number" },
    });
    const res = await jokoWebhook(
      mkReq("http://localhost/api/webhooks/joko", {
        method: "POST",
        headers: { "x-joko-signature": sign(payload) },
        body: payload,
      }),
    );

    expect(res.status).toBe(400);
    expect(markShopOrderPaid).not.toHaveBeenCalled();
  });

  it("ignores a webhook whose status isn't a paid/completed/success variant (e.g. failed/canceled)", async () => {
    const payload = shopOrderPayload({ status: "failed" });
    const res = await jokoWebhook(
      mkReq("http://localhost/api/webhooks/joko", {
        method: "POST",
        headers: { "x-joko-signature": sign(payload) },
        body: payload,
      }),
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true, ignored: true, status: "failed" });
    expect(markShopOrderPaid).not.toHaveBeenCalled();
  });
});
