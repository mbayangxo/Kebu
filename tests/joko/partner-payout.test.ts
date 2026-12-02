/**
 * Regression tests for lib/joko/payouts.ts — the JOKO Partner API payout adapter
 * (Mode 3, POST /v1/payouts).
 *
 * This sandbox cannot reach a real hosted JOKO server, so `fetch` is replaced with
 * a local test double whose response bodies mirror JOKO's own documented/real
 * shapes (mbayangxo/JOKO docs/JOKO-PARTNER-API.md + lib/partner-payouts-service.js
 * `payoutShape()`) — the SAME stubbing pattern already used for the Paystack
 * transfer adapter (tests/shop/paystack-transfer-adapter.test.ts): `vi.stubGlobal`
 * on `fetch`, returning a real `Response` with a JSON body.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ENV_KEYS = ["JOKO_API_BASE_URL", "JOKO_API_SECRET"] as const;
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

describe("joko payout adapter — configuration honesty", () => {
  it("is not configured with no base url / secret", async () => {
    const { jokoPayoutsConfigured } = await import("@/lib/joko/payouts");
    expect(jokoPayoutsConfigured()).toBe(false);
  });

  it("refuses to call JOKO when not configured", async () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const { createJokoPayout } = await import("@/lib/joko/payouts");
    const result = await createJokoPayout({
      reference: "shop-wallet-payout-abc",
      amountXof: 10_000,
      phone: "+221771234567",
      description: "Kebu Shop seller payout",
      webhookUrl: "https://kebu.africa/api/webhooks/joko",
    });
    expect(result).toMatchObject({ ok: false, ambiguous: false });
    expect(network).not.toHaveBeenCalled();
  });
});

describe("joko payout adapter — createJokoPayout", () => {
  beforeEach(() => {
    process.env.JOKO_API_BASE_URL = "https://keit.example/api";
    process.env.JOKO_API_SECRET = "joko_test_secret";
  });

  it("posts the documented Mode 3 body and always sets execute:true", async () => {
    const network = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: "po_abc123",
          reference: "shop-wallet-payout-payout-1",
          status: "pending",
          amount_xof: 100_000,
          currency: "XOF",
          phone: "+221771234567",
          method: "auto",
          mode: "sandbox",
        }),
        { status: 201 },
      ),
    );
    vi.stubGlobal("fetch", network);

    const { createJokoPayout } = await import("@/lib/joko/payouts");
    const result = await createJokoPayout({
      reference: "shop-wallet-payout-payout-1",
      amountXof: 100_000,
      phone: "+221771234567",
      description: "Kebu Shop seller payout",
      webhookUrl: "https://kebu.africa/api/webhooks/joko",
      metadata: { shop_payout_id: "payout-1" },
    });

    expect(result).toMatchObject({
      ok: true,
      payout: { id: "po_abc123", reference: "shop-wallet-payout-payout-1", status: "pending", amountXof: 100_000 },
    });
    expect(network).toHaveBeenCalledTimes(1);
    const [url, init] = network.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://keit.example/api/v1/payouts");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer joko_test_secret");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({
      reference: "shop-wallet-payout-payout-1",
      amount_xof: 100_000,
      phone: "+221771234567",
      execute: true,
      webhook_url: "https://kebu.africa/api/webhooks/joko",
    });
    expect(body.metadata).toMatchObject({ partner: "kebu", kind: "payout", shop_payout_id: "payout-1" });
  });

  it("never reports the synchronous response as paid, even if JOKO echoes a completed/paid-like status", async () => {
    // Sandbox mode (lib/partner-payouts-service.js#completePartnerPayout) can
    // genuinely complete synchronously — this adapter still must only hand back
    // JOKO's raw status for the caller to treat as non-final; the "never mark
    // paid from this response" discipline lives in lib/shop/joko-wallet-payout.ts,
    // not here, but this proves the adapter doesn't itself normalize/launder the
    // status into some "paid" sentinel.
    const network = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: "po_sandboxed",
          reference: "shop-wallet-payout-payout-2",
          status: "completed",
          amount_xof: 5_000,
          phone: "+221771234567",
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", network);

    const { createJokoPayout } = await import("@/lib/joko/payouts");
    const result = await createJokoPayout({
      reference: "shop-wallet-payout-payout-2",
      amountXof: 5_000,
      phone: "+221771234567",
      description: "Kebu Shop seller payout",
      webhookUrl: "https://kebu.africa/api/webhooks/joko",
    });

    expect(result).toMatchObject({ ok: true, payout: { status: "completed" } });
  });

  it("rejects a non-positive amount before any network call", async () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const { createJokoPayout } = await import("@/lib/joko/payouts");
    const result = await createJokoPayout({
      reference: "ref",
      amountXof: 0,
      phone: "+221771234567",
      description: "x",
      webhookUrl: "https://kebu.africa/api/webhooks/joko",
    });
    expect(result).toMatchObject({ ok: false, ambiguous: false });
    expect(network).not.toHaveBeenCalled();
  });

  it("surfaces a definite provider rejection (e.g. insufficient settlement funds) as not ambiguous", async () => {
    const network = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "Settlement wallet insufficient funds", code: "insufficient" }), {
        status: 402,
      }),
    );
    vi.stubGlobal("fetch", network);

    const { createJokoPayout } = await import("@/lib/joko/payouts");
    const result = await createJokoPayout({
      reference: "ref",
      amountXof: 1_000_000,
      phone: "+221771234567",
      description: "x",
      webhookUrl: "https://kebu.africa/api/webhooks/joko",
    });

    expect(result).toMatchObject({ ok: false, ambiguous: false, status: 402 });
    if (!result.ok) expect(result.error).toMatch(/insufficient/i);
  });

  it("treats a JOKO 5xx as ambiguous, not a definite rejection", async () => {
    const network = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "Payout rail failed", code: "rail_failed" }), { status: 502 }),
    );
    vi.stubGlobal("fetch", network);

    const { createJokoPayout } = await import("@/lib/joko/payouts");
    const result = await createJokoPayout({
      reference: "ref",
      amountXof: 1_000,
      phone: "+221771234567",
      description: "x",
      webhookUrl: "https://kebu.africa/api/webhooks/joko",
    });

    expect(result).toMatchObject({ ok: false, ambiguous: true });
  });

  it("treats a network-level failure as ambiguous", async () => {
    const network = vi.fn().mockRejectedValue(new Error("fetch failed"));
    vi.stubGlobal("fetch", network);

    const { createJokoPayout } = await import("@/lib/joko/payouts");
    const result = await createJokoPayout({
      reference: "ref",
      amountXof: 1_000,
      phone: "+221771234567",
      description: "x",
      webhookUrl: "https://kebu.africa/api/webhooks/joko",
    });

    expect(result).toMatchObject({ ok: false, ambiguous: true });
  });
});

describe("joko payout adapter — getJokoPayoutStatus", () => {
  beforeEach(() => {
    process.env.JOKO_API_BASE_URL = "https://keit.example/api";
    process.env.JOKO_API_SECRET = "joko_test_secret";
  });

  it("GETs /v1/payouts/:reference for manual reconciliation", async () => {
    const network = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ id: "po_x", reference: "shop-wallet-payout-payout-3", status: "failed", amount_xof: 1, phone: "+221771234567" }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", network);

    const { getJokoPayoutStatus } = await import("@/lib/joko/payouts");
    const result = await getJokoPayoutStatus("shop-wallet-payout-payout-3");

    expect(result).toMatchObject({ ok: true, payout: { status: "failed" } });
    const [url, init] = network.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://keit.example/api/v1/payouts/shop-wallet-payout-payout-3");
    expect(init.method).toBe("GET");
  });
});
