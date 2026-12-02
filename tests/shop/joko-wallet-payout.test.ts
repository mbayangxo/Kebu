/**
 * Regression tests for lib/shop/joko-wallet-payout.ts — the feature-flagged
 * automated JOKO Partner API wallet payout path (the second payout rail,
 * alongside tests/shop/automated-shop-payouts.test.ts's Paystack rail).
 *
 * Covers exactly the contracts this change must satisfy:
 *   1. Feature flag OFF -> untouched: no DB write, no network call, clear
 *      "disabled" error.
 *   2. JOKO accepting the payout request (POST /v1/payouts) leaves it
 *      'processing' — it is NEVER marked 'paid' from that response.
 *   3. Only markShopWalletPayoutPaid (driven by the signed webhook) marks it
 *      'paid', and only once (idempotent re-delivery).
 *   4. A definite provider rejection marks it 'failed' and NEVER 'paid'.
 *   5. An ambiguous outcome (network drop / JOKO 5xx) marks neither 'paid' nor
 *      'failed' — left 'processing' for manual reconciliation.
 *   6. Feature flag off -> zero calls made, mirroring the Paystack rail's test.
 *
 * Same mocking pattern as tests/shop/automated-shop-payouts.test.ts: the DB layer
 * (lib/shop/seller-payouts.ts) and the provider adapter (lib/joko/payouts.ts) are
 * both vi.mock'd, so this file tests orchestration logic only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

const getShopPayoutById = vi.fn();
const claimShopPayoutForProcessing = vi.fn();
const getLinkedPayoutAccountById = vi.fn();
const getShopPayoutByProviderReference = vi.fn();
const markShopPayoutPaid = vi.fn();
const markShopPayoutFailed = vi.fn();
const recordShopPayoutProcessingReference = vi.fn();

vi.mock("@/lib/shop/seller-payouts", () => ({
  getShopPayoutById: (...a: unknown[]) => getShopPayoutById(...a),
  claimShopPayoutForProcessing: (...a: unknown[]) => claimShopPayoutForProcessing(...a),
  getLinkedPayoutAccountById: (...a: unknown[]) => getLinkedPayoutAccountById(...a),
  getShopPayoutByProviderReference: (...a: unknown[]) => getShopPayoutByProviderReference(...a),
  markShopPayoutPaid: (...a: unknown[]) => markShopPayoutPaid(...a),
  markShopPayoutFailed: (...a: unknown[]) => markShopPayoutFailed(...a),
  recordShopPayoutProcessingReference: (...a: unknown[]) => recordShopPayoutProcessingReference(...a),
}));

const jokoPayoutsConfigured = vi.fn();
const createJokoPayout = vi.fn();

vi.mock("@/lib/joko/payouts", () => ({
  jokoPayoutsConfigured: () => jokoPayoutsConfigured(),
  createJokoPayout: (...a: unknown[]) => createJokoPayout(...a),
}));

const db = {} as SupabaseClient;
const APP_URL = "https://kebu.africa";

const basePayout = {
  id: "payout-1",
  project_id: "proj-1",
  requested_by: "user-1",
  amount_xof: 100_000,
  method: "joko_wallet" as const,
  destination_phone: "+221771234567",
  destination_account_name: "Aminata Diallo",
  linked_payout_account_id: "acct-1",
  redemption_code: null,
  code_expires_at: null,
  status: "requested" as const,
  provider_reference: null,
  failure_reason: null,
  note: null,
  requested_at: "2026-12-02T00:00:00.000Z",
  processed_at: null,
  processed_by: null,
};

const baseAccount = {
  id: "acct-1",
  project_id: "proj-1",
  created_by: "user-1",
  method: "joko_wallet" as const,
  account_holder_name: "Aminata Diallo",
  account_number: "+221771234567",
  provider_label: null,
  bank_code: null,
  paystack_recipient_code: null,
  is_default: false,
  created_at: "2026-11-01T00:00:00.000Z",
  archived_at: null,
};

let envSaved: Record<string, string | undefined>;
const ENV_KEYS = ["JOKO_WALLET_PAYOUTS_ENABLED"] as const;

beforeEach(() => {
  vi.clearAllMocks();
  envSaved = {};
  for (const k of ENV_KEYS) {
    envSaved[k] = process.env[k];
    delete process.env[k];
  }
  getShopPayoutById.mockResolvedValue({ ok: true, request: { ...basePayout } });
  claimShopPayoutForProcessing.mockResolvedValue({ ok: true, request: { ...basePayout, status: "processing" } });
  getLinkedPayoutAccountById.mockResolvedValue({ ok: true, account: { ...baseAccount } });
  jokoPayoutsConfigured.mockReturnValue(true);
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (envSaved[k] === undefined) delete process.env[k];
    else process.env[k] = envSaved[k];
  }
});

describe("attemptJokoWalletPayout — feature flag off (default)", () => {
  it("refuses immediately, touches neither the database nor JOKO", async () => {
    const { attemptJokoWalletPayout, jokoWalletPayoutsEnabled } = await import("@/lib/shop/joko-wallet-payout");
    expect(jokoWalletPayoutsEnabled()).toBe(false);

    const result = await attemptJokoWalletPayout(db, "payout-1", null, APP_URL);

    expect(result).toMatchObject({ ok: false, status: 503 });
    if (!result.ok) expect(result.error).toMatch(/disabled/i);
    expect(getShopPayoutById).not.toHaveBeenCalled();
    expect(claimShopPayoutForProcessing).not.toHaveBeenCalled();
    expect(createJokoPayout).not.toHaveBeenCalled();
    expect(markShopPayoutPaid).not.toHaveBeenCalled();
    expect(markShopPayoutFailed).not.toHaveBeenCalled();
  });

  it("also refuses when the flag is set to something other than the exact string 'true'", async () => {
    process.env.JOKO_WALLET_PAYOUTS_ENABLED = "1";
    const { attemptJokoWalletPayout } = await import("@/lib/shop/joko-wallet-payout");
    const result = await attemptJokoWalletPayout(db, "payout-1", null, APP_URL);
    expect(result).toMatchObject({ ok: false, status: 503 });
    expect(claimShopPayoutForProcessing).not.toHaveBeenCalled();
  });

  it("does not disable the Paystack rail's flag or vice versa (independent flags)", async () => {
    process.env.JOKO_AUTOMATED_PAYOUTS_ENABLED = "true"; // the OTHER rail's flag
    const { attemptJokoWalletPayout } = await import("@/lib/shop/joko-wallet-payout");
    const result = await attemptJokoWalletPayout(db, "payout-1", null, APP_URL);
    expect(result).toMatchObject({ ok: false, status: 503 }); // still off — different flag
    delete process.env.JOKO_AUTOMATED_PAYOUTS_ENABLED;
  });
});

describe("attemptJokoWalletPayout — flag on, JOKO accepts", () => {
  beforeEach(() => {
    process.env.JOKO_WALLET_PAYOUTS_ENABLED = "true";
  });

  it("claims the payout, calls JOKO, and leaves it 'processing' — never 'paid' — from the synchronous response", async () => {
    createJokoPayout.mockResolvedValue({
      ok: true,
      payout: { id: "po_1", reference: "shop-wallet-payout-payout-1", status: "pending", amountXof: 100_000, phone: "+221771234567" },
    });

    const { attemptJokoWalletPayout } = await import("@/lib/shop/joko-wallet-payout");
    const result = await attemptJokoWalletPayout(db, "payout-1", "admin-1", APP_URL);

    expect(result).toMatchObject({ ok: true, status: "processing", viaRealDisbursement: true });
    expect(claimShopPayoutForProcessing).toHaveBeenCalledWith(db, "payout-1");
    expect(createJokoPayout).toHaveBeenCalledWith(
      expect.objectContaining({
        reference: "shop-wallet-payout-payout-1",
        amountXof: 100_000,
        phone: "+221771234567",
        webhookUrl: "https://kebu.africa/api/webhooks/joko",
      }),
    );
    expect(recordShopPayoutProcessingReference).toHaveBeenCalledWith(db, "payout-1", "shop-wallet-payout-payout-1");
    expect(markShopPayoutPaid).not.toHaveBeenCalled();
    expect(markShopPayoutFailed).not.toHaveBeenCalled();
  });

  it("normalizes a bare local phone number to E.164 before calling JOKO", async () => {
    getLinkedPayoutAccountById.mockResolvedValue({
      ok: true,
      account: { ...baseAccount, account_number: "771234567" },
    });
    createJokoPayout.mockResolvedValue({
      ok: true,
      payout: { id: "po_2", reference: "shop-wallet-payout-payout-1", status: "pending", amountXof: 100_000, phone: "+771234567" },
    });

    const { attemptJokoWalletPayout } = await import("@/lib/shop/joko-wallet-payout");
    await attemptJokoWalletPayout(db, "payout-1", "admin-1", APP_URL);

    expect(createJokoPayout).toHaveBeenCalledWith(expect.objectContaining({ phone: "+771234567" }));
  });
});

describe("attemptJokoWalletPayout — flag on, definite provider rejection", () => {
  beforeEach(() => {
    process.env.JOKO_WALLET_PAYOUTS_ENABLED = "true";
  });

  it("marks the payout failed and never paid when JOKO definitively rejects it", async () => {
    createJokoPayout.mockResolvedValue({
      ok: false,
      error: "Settlement wallet insufficient funds",
      ambiguous: false,
      status: 402,
    });

    const { attemptJokoWalletPayout } = await import("@/lib/shop/joko-wallet-payout");
    const result = await attemptJokoWalletPayout(db, "payout-1", "admin-1", APP_URL);

    expect(result).toMatchObject({ ok: false, status: 502 });
    expect(markShopPayoutFailed).toHaveBeenCalledTimes(1);
    const [, payoutId, , reason] = markShopPayoutFailed.mock.calls[0] as [unknown, string, unknown, string];
    expect(payoutId).toBe("payout-1");
    expect(reason).toMatch(/insufficient/i);
    expect(markShopPayoutPaid).not.toHaveBeenCalled();
    expect(recordShopPayoutProcessingReference).not.toHaveBeenCalled();
  });
});

describe("attemptJokoWalletPayout — flag on, ambiguous outcome", () => {
  beforeEach(() => {
    process.env.JOKO_WALLET_PAYOUTS_ENABLED = "true";
  });

  it("never marks paid or failed on a network-level ambiguous outcome — leaves it processing for manual reconciliation", async () => {
    createJokoPayout.mockResolvedValue({
      ok: false,
      error: "Could not reach JOKO (network error) — outcome unknown.",
      ambiguous: true,
      status: 504,
    });

    const { attemptJokoWalletPayout } = await import("@/lib/shop/joko-wallet-payout");
    const result = await attemptJokoWalletPayout(db, "payout-1", "admin-1", APP_URL);

    expect(result).toMatchObject({ ok: false, status: 504 });
    expect(markShopPayoutPaid).not.toHaveBeenCalled();
    expect(markShopPayoutFailed).not.toHaveBeenCalled();
  });

  it("never marks paid or failed on a JOKO 5xx (e.g. settlement wallet / rail outage)", async () => {
    createJokoPayout.mockResolvedValue({
      ok: false,
      error: "Payout rail failed",
      ambiguous: true,
      status: 502,
    });

    const { attemptJokoWalletPayout } = await import("@/lib/shop/joko-wallet-payout");
    const result = await attemptJokoWalletPayout(db, "payout-1", "admin-1", APP_URL);

    expect(result).toMatchObject({ ok: false, status: 504 });
    expect(markShopPayoutPaid).not.toHaveBeenCalled();
    expect(markShopPayoutFailed).not.toHaveBeenCalled();
  });
});

describe("attemptJokoWalletPayout — preconditions refuse before any provider call", () => {
  beforeEach(() => {
    process.env.JOKO_WALLET_PAYOUTS_ENABLED = "true";
  });

  it("refuses a non-joko_wallet method (e.g. bank_transfer) without touching JOKO or the Paystack rail", async () => {
    getShopPayoutById.mockResolvedValue({ ok: true, request: { ...basePayout, method: "bank_transfer" } });
    const { attemptJokoWalletPayout } = await import("@/lib/shop/joko-wallet-payout");
    const result = await attemptJokoWalletPayout(db, "payout-1", "admin-1", APP_URL);
    expect(result).toMatchObject({ ok: false, status: 503 });
    expect(claimShopPayoutForProcessing).not.toHaveBeenCalled();
  });

  it("refuses when the saved account is not a joko_wallet account", async () => {
    getLinkedPayoutAccountById.mockResolvedValue({ ok: true, account: { ...baseAccount, method: "wave" } });
    const { attemptJokoWalletPayout } = await import("@/lib/shop/joko-wallet-payout");
    const result = await attemptJokoWalletPayout(db, "payout-1", "admin-1", APP_URL);
    expect(result).toMatchObject({ ok: false, status: 400 });
    expect(claimShopPayoutForProcessing).not.toHaveBeenCalled();
  });

  it("refuses when the saved account has no phone number on file", async () => {
    getLinkedPayoutAccountById.mockResolvedValue({ ok: true, account: { ...baseAccount, account_number: "" } });
    const { attemptJokoWalletPayout } = await import("@/lib/shop/joko-wallet-payout");
    const result = await attemptJokoWalletPayout(db, "payout-1", "admin-1", APP_URL);
    expect(result).toMatchObject({ ok: false, status: 400 });
    expect(claimShopPayoutForProcessing).not.toHaveBeenCalled();
  });

  it("refuses when JOKO is not configured", async () => {
    jokoPayoutsConfigured.mockReturnValue(false);
    const { attemptJokoWalletPayout } = await import("@/lib/shop/joko-wallet-payout");
    const result = await attemptJokoWalletPayout(db, "payout-1", "admin-1", APP_URL);
    expect(result).toMatchObject({ ok: false, status: 503 });
    expect(claimShopPayoutForProcessing).not.toHaveBeenCalled();
  });

  it("is idempotent: re-calling on an already-paid payout returns ok without re-attempting a payout", async () => {
    getShopPayoutById.mockResolvedValue({ ok: true, request: { ...basePayout, status: "paid" } });
    const { attemptJokoWalletPayout } = await import("@/lib/shop/joko-wallet-payout");
    const result = await attemptJokoWalletPayout(db, "payout-1", "admin-1", APP_URL);
    expect(result).toMatchObject({ ok: true, status: "paid", viaRealDisbursement: false });
    expect(claimShopPayoutForProcessing).not.toHaveBeenCalled();
    expect(createJokoPayout).not.toHaveBeenCalled();
  });

  it("refuses to re-process a payout already left 'processing' by a previous attempt", async () => {
    getShopPayoutById.mockResolvedValue({ ok: true, request: { ...basePayout, status: "processing" } });
    const { attemptJokoWalletPayout } = await import("@/lib/shop/joko-wallet-payout");
    const result = await attemptJokoWalletPayout(db, "payout-1", "admin-1", APP_URL);
    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(claimShopPayoutForProcessing).not.toHaveBeenCalled();
  });
});

describe("markShopWalletPayoutPaid — the ONLY path that marks a joko_wallet payout paid", () => {
  it("marks paid when the webhook confirms a 'processing' payout", async () => {
    getShopPayoutByProviderReference.mockResolvedValue({
      ok: true,
      request: { ...basePayout, status: "processing", provider_reference: "shop-wallet-payout-payout-1" },
    });
    markShopPayoutPaid.mockResolvedValue({ ok: true });

    const { markShopWalletPayoutPaid } = await import("@/lib/shop/joko-wallet-payout");
    const result = await markShopWalletPayoutPaid(db, "shop-wallet-payout-payout-1", "po_1");

    expect(result).toMatchObject({ ok: true, payoutId: "payout-1" });
    expect(markShopPayoutPaid).toHaveBeenCalledWith(
      db,
      "payout-1",
      null,
      expect.any(String),
      "po_1",
    );
  });

  it("is idempotent: a repeat webhook delivery for an already-paid payout is a harmless no-op", async () => {
    getShopPayoutByProviderReference.mockResolvedValue({
      ok: true,
      request: { ...basePayout, status: "paid", provider_reference: "shop-wallet-payout-payout-1" },
    });

    const { markShopWalletPayoutPaid } = await import("@/lib/shop/joko-wallet-payout");
    const result = await markShopWalletPayoutPaid(db, "shop-wallet-payout-payout-1", "po_1");

    expect(result).toMatchObject({ ok: true, payoutId: "payout-1" });
    expect(markShopPayoutPaid).not.toHaveBeenCalled();
  });

  it("refuses when no payout matches this provider reference (unknown webhook)", async () => {
    getShopPayoutByProviderReference.mockResolvedValue({ ok: false, status: 404, error: "Payout not found for this provider reference." });

    const { markShopWalletPayoutPaid } = await import("@/lib/shop/joko-wallet-payout");
    const result = await markShopWalletPayoutPaid(db, "shop-wallet-payout-does-not-exist", "po_x");

    expect(result).toMatchObject({ ok: false, status: 404 });
    expect(markShopPayoutPaid).not.toHaveBeenCalled();
  });

  it("refuses to mark paid a payout already 'failed' (webhook arrived after a definite rejection) rather than silently resurrecting it", async () => {
    getShopPayoutByProviderReference.mockResolvedValue({
      ok: true,
      request: { ...basePayout, status: "failed", provider_reference: "shop-wallet-payout-payout-1" },
    });

    const { markShopWalletPayoutPaid } = await import("@/lib/shop/joko-wallet-payout");
    const result = await markShopWalletPayoutPaid(db, "shop-wallet-payout-payout-1", "po_1");

    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(markShopPayoutPaid).not.toHaveBeenCalled();
  });
});
