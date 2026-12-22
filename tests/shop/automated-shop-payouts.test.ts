/**
 * Regression tests for lib/shop/automated-payouts.ts — the feature-flagged
 * automated Paystack-transfer payout path.
 *
 * Covers exactly the three contracts this change must satisfy:
 *   1. Feature flag OFF -> the manual flow is untouched: no DB write, no network
 *      call, a clear disabled error.
 *   2. A successful provider transfer marks the payout 'paid' (and only then).
 *   3. A definite provider failure marks the payout 'failed' and NEVER 'paid'.
 * Plus the ambiguous-outcome case (network drop / duplicate reference), which
 * must leave the payout in neither 'paid' nor 'failed' state for honest manual
 * reconciliation — see docs/product/KEBU-JOKKO-PAYOUTS.md's "unknown/reconciling"
 * requirement, which this slice deliberately follows even though it does not
 * implement that document's full reconciliation-worker contract.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

const getShopPayoutById = vi.fn();
const claimShopPayoutForProcessing = vi.fn();
const getLinkedPayoutAccountById = vi.fn();
const cachePaystackRecipientCode = vi.fn();
const markShopPayoutPaid = vi.fn();
const markShopPayoutFailed = vi.fn();
const recordShopPayoutProcessingReference = vi.fn();

vi.mock("@/lib/shop/seller-payouts", () => ({
  getShopPayoutById: (...a: unknown[]) => getShopPayoutById(...a),
  claimShopPayoutForProcessing: (...a: unknown[]) => claimShopPayoutForProcessing(...a),
  getLinkedPayoutAccountById: (...a: unknown[]) => getLinkedPayoutAccountById(...a),
  cachePaystackRecipientCode: (...a: unknown[]) => cachePaystackRecipientCode(...a),
  markShopPayoutPaid: (...a: unknown[]) => markShopPayoutPaid(...a),
  markShopPayoutFailed: (...a: unknown[]) => markShopPayoutFailed(...a),
  recordShopPayoutProcessingReference: (...a: unknown[]) => recordShopPayoutProcessingReference(...a),
}));

const paystackTransfersConfigured = vi.fn();
const createPaystackTransferRecipient = vi.fn();
const initiatePaystackTransfer = vi.fn();

vi.mock("@/lib/payments/paystack-transfer-adapter", () => ({
  paystackTransfersConfigured: () => paystackTransfersConfigured(),
  createPaystackTransferRecipient: (...a: unknown[]) => createPaystackTransferRecipient(...a),
  initiatePaystackTransfer: (...a: unknown[]) => initiatePaystackTransfer(...a),
}));

const db = {} as SupabaseClient;

const basePayout = {
  id: "payout-1",
  project_id: "proj-1",
  requested_by: "user-1",
  amount_xof: 100_000,
  method: "bank_transfer" as const,
  destination_phone: "N/A",
  destination_account_name: "Aminata Diallo",
  linked_payout_account_id: "acct-1",
  redemption_code: null,
  code_expires_at: null,
  status: "requested" as const,
  provider_reference: null,
  failure_reason: null,
  note: null,
  requested_at: "2026-12-01T00:00:00.000Z",
  processed_at: null,
  processed_by: null,
};

const baseAccount = {
  id: "acct-1",
  project_id: "proj-1",
  created_by: "user-1",
  method: "bank_transfer" as const,
  account_holder_name: "Aminata Diallo",
  account_number: "0123456789",
  provider_label: "GTBank",
  bank_code: "058",
  paystack_recipient_code: null,
  is_default: false,
  created_at: "2026-11-01T00:00:00.000Z",
  archived_at: null,
};

let envSaved: Record<string, string | undefined>;
const ENV_KEYS = ["JOKO_AUTOMATED_PAYOUTS_ENABLED", "PAYSTACK_CURRENCY", "PAYSTACK_SECRET_KEY"] as const;

beforeEach(() => {
  vi.clearAllMocks();
  envSaved = {};
  for (const k of ENV_KEYS) {
    envSaved[k] = process.env[k];
    delete process.env[k];
  }
  process.env.PAYSTACK_CURRENCY = "XOF"; // avoids needing a separate FX env var in these tests
  getShopPayoutById.mockResolvedValue({ ok: true, request: { ...basePayout } });
  claimShopPayoutForProcessing.mockResolvedValue({ ok: true, request: { ...basePayout, status: "processing" } });
  getLinkedPayoutAccountById.mockResolvedValue({ ok: true, account: { ...baseAccount } });
  paystackTransfersConfigured.mockReturnValue(true);
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (envSaved[k] === undefined) delete process.env[k];
    else process.env[k] = envSaved[k];
  }
});

describe("attemptAutomatedShopPayout — feature flag off (default)", () => {
  it("refuses immediately, touches neither the database nor Paystack", async () => {
    // JOKO_AUTOMATED_PAYOUTS_ENABLED is deleted in beforeEach — this is the default.
    const { attemptAutomatedShopPayout, automatedShopPayoutsEnabled } = await import("@/lib/shop/automated-payouts");
    expect(automatedShopPayoutsEnabled()).toBe(false);

    const result = await attemptAutomatedShopPayout(db, "payout-1", null);

    expect(result).toMatchObject({ ok: false, status: 503 });
    if (!result.ok) expect(result.error).toMatch(/disabled/i);
    expect(getShopPayoutById).not.toHaveBeenCalled();
    expect(claimShopPayoutForProcessing).not.toHaveBeenCalled();
    expect(createPaystackTransferRecipient).not.toHaveBeenCalled();
    expect(initiatePaystackTransfer).not.toHaveBeenCalled();
    expect(markShopPayoutPaid).not.toHaveBeenCalled();
    expect(markShopPayoutFailed).not.toHaveBeenCalled();
  });

  it("also refuses when the flag is set to something other than the exact string 'true'", async () => {
    process.env.JOKO_AUTOMATED_PAYOUTS_ENABLED = "1";
    const { attemptAutomatedShopPayout } = await import("@/lib/shop/automated-payouts");
    const result = await attemptAutomatedShopPayout(db, "payout-1", null);
    expect(result).toMatchObject({ ok: false, status: 503 });
    expect(claimShopPayoutForProcessing).not.toHaveBeenCalled();
  });
});

describe("attemptAutomatedShopPayout — flag on, successful transfer", () => {
  beforeEach(() => {
    process.env.JOKO_AUTOMATED_PAYOUTS_ENABLED = "true";
  });

  it("creates a recipient, initiates the transfer, and marks the payout paid with the real provider reference", async () => {
    createPaystackTransferRecipient.mockResolvedValue({ ok: true, recipientCode: "RCP_test123" });
    initiatePaystackTransfer.mockResolvedValue({
      ok: true,
      status: "success",
      transferCode: "TRF_abc123",
      providerReference: "shop-payout-payout-1",
    });

    const { attemptAutomatedShopPayout } = await import("@/lib/shop/automated-payouts");
    const result = await attemptAutomatedShopPayout(db, "payout-1", "admin-1");

    expect(result).toMatchObject({ ok: true, status: "paid", viaRealDisbursement: true });
    expect(claimShopPayoutForProcessing).toHaveBeenCalledWith(db, "payout-1");
    expect(cachePaystackRecipientCode).toHaveBeenCalledWith(db, "acct-1", "RCP_test123");
    expect(markShopPayoutPaid).toHaveBeenCalledWith(db, "payout-1", "admin-1", expect.any(String), "shop-payout-payout-1");
    expect(markShopPayoutFailed).not.toHaveBeenCalled();
  });

  it("reuses an already-cached Paystack recipient code instead of creating a new one", async () => {
    getLinkedPayoutAccountById.mockResolvedValue({
      ok: true,
      account: { ...baseAccount, paystack_recipient_code: "RCP_cached" },
    });
    initiatePaystackTransfer.mockResolvedValue({
      ok: true,
      status: "success",
      transferCode: "TRF_x",
      providerReference: "shop-payout-payout-1",
    });

    const { attemptAutomatedShopPayout } = await import("@/lib/shop/automated-payouts");
    await attemptAutomatedShopPayout(db, "payout-1", "admin-1");

    expect(createPaystackTransferRecipient).not.toHaveBeenCalled();
    expect(initiatePaystackTransfer).toHaveBeenCalledWith(expect.objectContaining({ recipientCode: "RCP_cached" }));
  });
});

describe("attemptAutomatedShopPayout — flag on, definite provider failure", () => {
  beforeEach(() => {
    process.env.JOKO_AUTOMATED_PAYOUTS_ENABLED = "true";
    createPaystackTransferRecipient.mockResolvedValue({ ok: true, recipientCode: "RCP_test123" });
  });

  it("marks the payout failed and never paid when Paystack definitively rejects the transfer", async () => {
    initiatePaystackTransfer.mockResolvedValue({
      ok: false,
      error: "Your balance is not enough to fulfil this request.",
      ambiguous: false,
    });

    const { attemptAutomatedShopPayout } = await import("@/lib/shop/automated-payouts");
    const result = await attemptAutomatedShopPayout(db, "payout-1", "admin-1");

    expect(result).toMatchObject({ ok: false, status: 502 });
    expect(markShopPayoutFailed).toHaveBeenCalledTimes(1);
    const [, payoutId, , reason] = markShopPayoutFailed.mock.calls[0] as [unknown, string, unknown, string];
    expect(payoutId).toBe("payout-1");
    expect(reason).toMatch(/balance/i);
    expect(markShopPayoutPaid).not.toHaveBeenCalled();
  });

  it("marks the payout failed when recipient creation is definitively rejected (invalid account), without ever calling transfer", async () => {
    createPaystackTransferRecipient.mockResolvedValue({ ok: false, error: "Could not resolve account name.", ambiguous: false });

    const { attemptAutomatedShopPayout } = await import("@/lib/shop/automated-payouts");
    const result = await attemptAutomatedShopPayout(db, "payout-1", "admin-1");

    expect(result).toMatchObject({ ok: false, status: 502 });
    expect(markShopPayoutFailed).toHaveBeenCalledTimes(1);
    expect(initiatePaystackTransfer).not.toHaveBeenCalled();
    expect(markShopPayoutPaid).not.toHaveBeenCalled();
  });
});

describe("attemptAutomatedShopPayout — flag on, ambiguous outcome", () => {
  beforeEach(() => {
    process.env.JOKO_AUTOMATED_PAYOUTS_ENABLED = "true";
    createPaystackTransferRecipient.mockResolvedValue({ ok: true, recipientCode: "RCP_test123" });
  });

  it("never marks paid or failed on a network-level ambiguous outcome — leaves it processing for manual reconciliation", async () => {
    initiatePaystackTransfer.mockResolvedValue({
      ok: false,
      error: "Could not reach Paystack (network error) — outcome unknown.",
      ambiguous: true,
    });

    const { attemptAutomatedShopPayout } = await import("@/lib/shop/automated-payouts");
    const result = await attemptAutomatedShopPayout(db, "payout-1", "admin-1");

    expect(result).toMatchObject({ ok: false, status: 504 });
    expect(markShopPayoutPaid).not.toHaveBeenCalled();
    expect(markShopPayoutFailed).not.toHaveBeenCalled();
  });

  it("leaves it processing (records the reference, does not mark paid) on a Paystack 'pending'/OTP response", async () => {
    initiatePaystackTransfer.mockResolvedValue({
      ok: true,
      status: "pending",
      transferCode: "TRF_pending",
      providerReference: "shop-payout-payout-1",
    });

    const { attemptAutomatedShopPayout } = await import("@/lib/shop/automated-payouts");
    const result = await attemptAutomatedShopPayout(db, "payout-1", "admin-1");

    expect(result).toMatchObject({ ok: true, status: "processing", viaRealDisbursement: true });
    expect(recordShopPayoutProcessingReference).toHaveBeenCalledWith(db, "payout-1", "shop-payout-payout-1");
    expect(markShopPayoutPaid).not.toHaveBeenCalled();
    expect(markShopPayoutFailed).not.toHaveBeenCalled();
  });
});

describe("attemptAutomatedShopPayout — preconditions refuse before any provider call", () => {
  beforeEach(() => {
    process.env.JOKO_AUTOMATED_PAYOUTS_ENABLED = "true";
  });

  it("refuses a non-bank_transfer method (e.g. wave) without touching Paystack or the Wave/Orange hold", async () => {
    getShopPayoutById.mockResolvedValue({ ok: true, request: { ...basePayout, method: "wave" } });
    const { attemptAutomatedShopPayout } = await import("@/lib/shop/automated-payouts");
    const result = await attemptAutomatedShopPayout(db, "payout-1", "admin-1");
    expect(result).toMatchObject({ ok: false, status: 503 });
    expect(claimShopPayoutForProcessing).not.toHaveBeenCalled();
  });

  it("refuses when the saved account has no bank_code on file", async () => {
    getLinkedPayoutAccountById.mockResolvedValue({ ok: true, account: { ...baseAccount, bank_code: null } });
    const { attemptAutomatedShopPayout } = await import("@/lib/shop/automated-payouts");
    const result = await attemptAutomatedShopPayout(db, "payout-1", "admin-1");
    expect(result).toMatchObject({ ok: false, status: 400 });
    expect(claimShopPayoutForProcessing).not.toHaveBeenCalled();
  });

  it("refuses when Paystack is not configured", async () => {
    paystackTransfersConfigured.mockReturnValue(false);
    const { attemptAutomatedShopPayout } = await import("@/lib/shop/automated-payouts");
    const result = await attemptAutomatedShopPayout(db, "payout-1", "admin-1");
    expect(result).toMatchObject({ ok: false, status: 503 });
    expect(claimShopPayoutForProcessing).not.toHaveBeenCalled();
  });

  it("is idempotent: re-calling on an already-paid payout returns ok without re-attempting a transfer", async () => {
    getShopPayoutById.mockResolvedValue({ ok: true, request: { ...basePayout, status: "paid" } });
    const { attemptAutomatedShopPayout } = await import("@/lib/shop/automated-payouts");
    const result = await attemptAutomatedShopPayout(db, "payout-1", "admin-1");
    expect(result).toMatchObject({ ok: true, status: "paid", viaRealDisbursement: false });
    expect(claimShopPayoutForProcessing).not.toHaveBeenCalled();
    expect(initiatePaystackTransfer).not.toHaveBeenCalled();
  });

  it("refuses to re-process a payout already left 'processing' by a previous attempt", async () => {
    getShopPayoutById.mockResolvedValue({ ok: true, request: { ...basePayout, status: "processing" } });
    const { attemptAutomatedShopPayout } = await import("@/lib/shop/automated-payouts");
    const result = await attemptAutomatedShopPayout(db, "payout-1", "admin-1");
    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(claimShopPayoutForProcessing).not.toHaveBeenCalled();
  });
});
