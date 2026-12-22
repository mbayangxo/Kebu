/**
 * Regression tests for lib/payments/paystack-transfer-adapter.ts.
 *
 * These are NOT live calls against Paystack's sandbox — this environment has no
 * Paystack test API key, and Claude could not reach Paystack's full API reference
 * to byte-for-byte confirm every field (see the honesty comment at the top of the
 * adapter file). Instead `fetch` is replaced with a local test double whose
 * response bodies mirror Paystack's documented shapes
 * (`{status, message, data: {...}}`, recipient_code / transfer_code / reference /
 * status fields) as closely as could be verified. A human should still smoke-test
 * this against a real Paystack TEST secret key before relying on it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ENV_KEYS = ["PAYSTACK_SECRET_KEY"] as const;
let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = {};
  for (const k of ENV_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  vi.unstubAllGlobals();
});

describe("paystack transfer adapter — configuration honesty", () => {
  it("is not configured with no secret key", async () => {
    const { paystackTransfersConfigured } = await import("@/lib/payments/paystack-transfer-adapter");
    expect(paystackTransfersConfigured()).toBe(false);
  });

  it("refuses to call Paystack when not configured", async () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const { createPaystackTransferRecipient } = await import("@/lib/payments/paystack-transfer-adapter");
    const result = await createPaystackTransferRecipient({
      accountHolderName: "Aminata Diallo",
      accountNumber: "0123456789",
      bankCode: "058",
      currency: "NGN",
    });
    expect(result).toMatchObject({ ok: false });
    expect(network).not.toHaveBeenCalled();
  });
});

describe("paystack transfer adapter — createPaystackTransferRecipient", () => {
  beforeEach(() => {
    process.env.PAYSTACK_SECRET_KEY = "sk_test_fixture";
  });

  it("returns the recipient_code on a documented-shape success response", async () => {
    const network = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: true,
          message: "Transfer recipient created successfully",
          data: { recipient_code: "RCP_test123", type: "nuban", active: true },
        }),
        { status: 201 },
      ),
    );
    vi.stubGlobal("fetch", network);

    const { createPaystackTransferRecipient } = await import("@/lib/payments/paystack-transfer-adapter");
    const result = await createPaystackTransferRecipient({
      accountHolderName: "Aminata Diallo",
      accountNumber: "0123456789",
      bankCode: "058",
      currency: "NGN",
    });

    expect(result).toMatchObject({ ok: true, recipientCode: "RCP_test123" });
    expect(network).toHaveBeenCalledTimes(1);
    const [url, init] = network.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.paystack.co/transferrecipient");
    expect(init.method).toBe("POST");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ type: "nuban", account_number: "0123456789", bank_code: "058", currency: "NGN" });
  });

  it("surfaces a definite provider rejection (invalid account) as not ambiguous", async () => {
    const network = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: false, message: "Could not resolve account name." }), { status: 422 }),
    );
    vi.stubGlobal("fetch", network);

    const { createPaystackTransferRecipient } = await import("@/lib/payments/paystack-transfer-adapter");
    const result = await createPaystackTransferRecipient({
      accountHolderName: "Aminata Diallo",
      accountNumber: "0000000000",
      bankCode: "999",
      currency: "NGN",
    });

    expect(result).toMatchObject({ ok: false, ambiguous: false });
    if (!result.ok) expect(result.error).toMatch(/resolve account/i);
  });
});

describe("paystack transfer adapter — initiatePaystackTransfer", () => {
  beforeEach(() => {
    process.env.PAYSTACK_SECRET_KEY = "sk_test_fixture";
  });

  it("reports a definite 'success' transfer (sandbox usually finalizes synchronously without OTP)", async () => {
    const network = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: true,
          message: "Transfer successful",
          data: { transfer_code: "TRF_abc123", reference: "shop-payout-fixture", status: "success" },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", network);

    const { initiatePaystackTransfer } = await import("@/lib/payments/paystack-transfer-adapter");
    const result = await initiatePaystackTransfer({
      amountMinor: 50000,
      currency: "NGN",
      recipientCode: "RCP_test123",
      reason: "Kebu Shop seller payout",
      reference: "shop-payout-fixture",
    });

    expect(result).toMatchObject({ ok: true, status: "success", transferCode: "TRF_abc123", providerReference: "shop-payout-fixture" });
  });

  it("reports an insufficient-balance rejection as a definite (non-ambiguous) failure", async () => {
    const network = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ status: false, message: "Your balance is not enough to fulfil this request." }),
        { status: 400 },
      ),
    );
    vi.stubGlobal("fetch", network);

    const { initiatePaystackTransfer } = await import("@/lib/payments/paystack-transfer-adapter");
    const result = await initiatePaystackTransfer({
      amountMinor: 50000,
      currency: "NGN",
      recipientCode: "RCP_test123",
      reason: "Kebu Shop seller payout",
      reference: "shop-payout-fixture",
    });

    expect(result).toMatchObject({ ok: false, ambiguous: false });
    if (!result.ok) expect(result.error).toMatch(/balance/i);
  });

  it("treats a network-level failure as ambiguous, never a definite failure", async () => {
    const network = vi.fn().mockRejectedValue(new Error("fetch failed: ECONNRESET"));
    vi.stubGlobal("fetch", network);

    const { initiatePaystackTransfer } = await import("@/lib/payments/paystack-transfer-adapter");
    const result = await initiatePaystackTransfer({
      amountMinor: 50000,
      currency: "NGN",
      recipientCode: "RCP_test123",
      reason: "Kebu Shop seller payout",
      reference: "shop-payout-fixture",
    });

    expect(result).toMatchObject({ ok: false, ambiguous: true });
  });

  it("treats a duplicate-reference rejection as ambiguous (may already have been sent)", async () => {
    const network = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: false, message: "Duplicate reference used." }), { status: 400 }),
    );
    vi.stubGlobal("fetch", network);

    const { initiatePaystackTransfer } = await import("@/lib/payments/paystack-transfer-adapter");
    const result = await initiatePaystackTransfer({
      amountMinor: 50000,
      currency: "NGN",
      recipientCode: "RCP_test123",
      reason: "Kebu Shop seller payout",
      reference: "shop-payout-fixture",
    });

    expect(result).toMatchObject({ ok: false, ambiguous: true });
  });

  it("refuses a non-positive amount before ever calling Paystack", async () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const { initiatePaystackTransfer } = await import("@/lib/payments/paystack-transfer-adapter");
    const result = await initiatePaystackTransfer({
      amountMinor: 0,
      currency: "NGN",
      recipientCode: "RCP_test123",
      reason: "x",
      reference: "shop-payout-fixture",
    });
    expect(result).toMatchObject({ ok: false, ambiguous: false });
    expect(network).not.toHaveBeenCalled();
  });
});
