/**
 * Regression for the 2026-12-13 bug sweep: the wallet-refund branch of
 * app/api/admin/shop-orders/[id]/refund/route.ts mapped a raw RPC error
 * message to one of a few known, safe-to-show strings with
 * `messages.find(message => message === error?.message)`. That is safe by
 * construction (the result can only ever be one of the four literals, or
 * the generic fallback — never the raw message), but its reversed
 * `literal === error.message` shape wasn't the idiom
 * tests/security/error-sanitization.test.ts recognizes as safe, so it was
 * flagged as a potential raw-message leak.
 *
 * The fix extracted the lookup into a local `knownWalletRefundMessage()`
 * helper — the same shape as the already-allowlisted `missingTableMessage()`
 * helper in app/api/businesses/route.ts — which this test covers directly:
 * a known RPC error maps to that exact literal with 409, anything else
 * (including undefined/missing error) falls back to the generic message
 * with 503, and the raw message is never echoed back to the client.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const assertAdminCookie = vi.hoisted(() => vi.fn());
const assertSameOriginMutation = vi.hoisted(() => vi.fn(() => null));
vi.mock("@/lib/admin/assert-admin-cookie", () => ({ assertAdminCookie, assertSameOriginMutation }));
const createServiceClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/opportunity/admin", () => ({ createServiceClient }));

import { POST } from "@/app/api/admin/shop-orders/[id]/refund/route";

const ORDER_ID = "11111111-1111-4111-8111-111111111111";
const REQUEST_ID = "22222222-2222-4222-8222-222222222222";

function walletBody() {
  return { wallet: true, requestId: REQUEST_ID, amountXof: 5000, reason: "Customer requested refund" };
}

function makeRequest(body: unknown) {
  return new Request(`http://localhost/api/admin/shop-orders/${ORDER_ID}/refund`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function mockAdmin(rpcResult: { data: unknown; error: unknown }) {
  const rpc = vi.fn().mockResolvedValue(rpcResult);
  createServiceClient.mockReturnValue({ rpc });
  return rpc;
}

beforeEach(() => {
  vi.clearAllMocks();
  assertAdminCookie.mockResolvedValue(true);
  assertSameOriginMutation.mockReturnValue(null);
});

describe("POST /api/admin/shop-orders/[id]/refund — wallet branch known-message mapping", () => {
  it("maps each known RPC error to its exact literal with 409", async () => {
    const known = [
      "Refund exceeds remaining purchase",
      "Refund cannot be represented in Cauris",
      "Missing settled wallet purchase",
      "Conflicting request",
    ];
    for (const message of known) {
      mockAdmin({ data: null, error: { message } });
      const res = await POST(makeRequest(walletBody()), { params: Promise.resolve({ id: ORDER_ID }) });
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.error).toBe(message);
    }
  });

  it("never echoes an unrecognized raw RPC error message to the client", async () => {
    mockAdmin({ data: null, error: { message: "duplicate key value violates unique constraint internal_refunds_pkey at db.internal.example" } });
    const res = await POST(makeRequest(walletBody()), { params: Promise.resolve({ id: ORDER_ID }) });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toBe("Refund not confirmed. Retry with the same request.");
    expect(body.error).not.toMatch(/duplicate key|constraint|db\.internal/);
  });

  it("falls back to the generic message when the RPC reports no error but also no data", async () => {
    mockAdmin({ data: null, error: null });
    const res = await POST(makeRequest(walletBody()), { params: Promise.resolve({ id: ORDER_ID }) });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toBe("Refund not confirmed. Retry with the same request.");
  });

  it("returns the receipt on success", async () => {
    mockAdmin({ data: { receipt_id: "r1" }, error: null });
    const res = await POST(makeRequest(walletBody()), { params: Promise.resolve({ id: ORDER_ID }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true, receipt: { receipt_id: "r1" } });
  });
});
