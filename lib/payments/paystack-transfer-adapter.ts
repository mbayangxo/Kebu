/**
 * Paystack Transfers — real outbound money movement (Kebu's own Paystack balance
 * to a seller's own bank account), as distinct from paystack-adapter.ts, which only
 * ever moves money IN (customer → Kebu). This file is the entire surface where that
 * provider call happens, by design: every field/endpoint below is isolated here so
 * it can be checked against live Paystack documentation/sandbox in one place rather
 * than guessed-and-buried inside the payout orchestration logic.
 *
 * Endpoint shapes are modeled from Paystack's publicly documented Transfers API
 * (POST /transferrecipient, POST /transfer, GET /transfer/verify/:reference) as
 * known at the time this was written. This was cross-checked against Paystack's
 * own docs pages during this change (paystack.com/docs/transfers/*,
 * paystack.com/docs/api/transfer*), but Claude could not load the full field-by-field
 * reference table (the docs site blocked the fetch) — so a human must still smoke-test
 * this against a real Paystack TEST secret key before any production use. Every
 * caller of this module is gated by JOKO_AUTOMATED_PAYOUTS_ENABLED (default off) and
 * never runs in production until a person explicitly turns that on — see
 * lib/shop/automated-payouts.ts.
 *
 * Only ever called with PAYSTACK_SECRET_KEY — the SAME env var the existing card
 * checkout adapter (lib/payments/paystack-adapter.ts) uses. No new credential is
 * introduced. In dev/test that key is unset or a Paystack *test* key (sk_test_…);
 * this file never hits anything but whatever key the environment owner configured.
 */

import { paymentSecret } from "./sandbox-credentials";

const PAYSTACK_BASE_URL = "https://api.paystack.co";

function paystackSecretKey(): string | null {
  return paymentSecret(process.env.PAYSTACK_SECRET_KEY, "paystack");
}

export function paystackTransfersConfigured(): boolean {
  return Boolean(paystackSecretKey());
}

type PaystackApiEnvelope<T> = { status?: boolean; message?: string; data?: T };

async function paystackRequest<T>(
  path: string,
  init: { method: "GET" | "POST"; body?: unknown },
): Promise<
  | { ok: true; data: T }
  | { ok: false; error: string; ambiguous: boolean }
> {
  const secret = paystackSecretKey();
  if (!secret) return { ok: false, error: "Paystack not configured (PAYSTACK_SECRET_KEY).", ambiguous: false };

  let res: Response;
  try {
    res = await fetch(`${PAYSTACK_BASE_URL}${path}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    // Network-level failure (timeout, DNS, connection reset): we genuinely do not
    // know whether Paystack received and acted on the request. This is the exact
    // "provider accepts then connection drops" case docs/product/KEBU-JOKKO-PAYOUTS.md
    // warns about — it must never be treated as a definite failure.
    return { ok: false, error: "Could not reach Paystack (network error) — outcome unknown.", ambiguous: true };
  }

  const body = (await res.json().catch(() => ({}))) as PaystackApiEnvelope<T>;

  if (!res.ok || body.status !== true) {
    // Paystack responded — this is a real, definite answer from the provider, not
    // an ambiguous timeout. 5xx from Paystack itself is the one exception: their
    // own server failing to answer is closer to "unknown" than "rejected".
    const ambiguous = res.status >= 500;
    return { ok: false, error: body.message || `Paystack request failed (HTTP ${res.status}).`, ambiguous };
  }

  if (body.data === undefined) {
    return { ok: false, error: "Paystack returned no data for this request.", ambiguous: true };
  }

  return { ok: true, data: body.data };
}

export type CreateTransferRecipientInput = {
  accountHolderName: string;
  accountNumber: string;
  bankCode: string;
  /** Paystack transfer currency, e.g. "NGN" / "GHS" / "ZAR" / "KES". */
  currency: string;
};

export type CreateTransferRecipientResult =
  | { ok: true; recipientCode: string }
  | { ok: false; error: string; ambiguous: boolean };

/**
 * POST /transferrecipient — type "nuban" covers every Paystack-supported market's
 * bank-account recipients (Nigeria NUBAN, Ghana/South Africa/Kenya bank accounts all
 * use this recipient type with a market-specific bank_code).
 */
export async function createPaystackTransferRecipient(
  input: CreateTransferRecipientInput,
): Promise<CreateTransferRecipientResult> {
  const result = await paystackRequest<{ recipient_code?: string }>("/transferrecipient", {
    method: "POST",
    body: {
      type: "nuban",
      name: input.accountHolderName,
      account_number: input.accountNumber,
      bank_code: input.bankCode,
      currency: input.currency,
    },
  });
  if (!result.ok) return result;
  if (!result.data.recipient_code) {
    return { ok: false, error: "Paystack did not return a recipient_code.", ambiguous: true };
  }
  return { ok: true, recipientCode: result.data.recipient_code };
}

export type InitiateTransferInput = {
  /** Positive integer minor units in `currency` (e.g. kobo for NGN, pesewas for GHS). */
  amountMinor: number;
  currency: string;
  recipientCode: string;
  reason: string;
  /** Idempotency key. Reusing the same reference on retry lets verifyPaystackTransfer reconcile instead of double-sending. */
  reference: string;
};

export type InitiateTransferResult =
  | { ok: true; status: "success" | "pending" | "otp"; transferCode: string; providerReference: string }
  | { ok: false; error: string; ambiguous: boolean };

/**
 * POST /transfer with source="balance" — moves money from Kebu's own Paystack
 * balance to the recipient. Paystack's documented behavior: the HTTP call itself
 * only confirms the transfer was *accepted*, not that it settled — "pending" and
 * "otp" (a transfer-approval OTP is enabled on the account) both mean "ask again
 * later", never "paid". Only a "success" status here (or a later verify/webhook
 * confirmation) means money actually moved.
 */
export async function initiatePaystackTransfer(input: InitiateTransferInput): Promise<InitiateTransferResult> {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    return { ok: false, error: "Transfer amount must be a positive integer.", ambiguous: false };
  }

  const result = await paystackRequest<{ transfer_code?: string; reference?: string; status?: string }>("/transfer", {
    method: "POST",
    body: {
      source: "balance",
      amount: input.amountMinor,
      currency: input.currency,
      recipient: input.recipientCode,
      reason: input.reason.slice(0, 200),
      reference: input.reference.slice(0, 100),
    },
  });

  if (!result.ok) {
    // A duplicate-reference rejection means we may have already sent this transfer
    // on a previous attempt (crash/timeout before we recorded the result) — that is
    // ambiguous, not a clean rejection, and the caller must reconcile via
    // verifyPaystackTransfer before deciding anything.
    const duplicateReference = /duplicate|already exists/i.test(result.error);
    return { ok: false, error: result.error, ambiguous: result.ambiguous || duplicateReference };
  }

  const status = result.data.status;
  if (status !== "success" && status !== "pending" && status !== "otp") {
    return { ok: false, error: `Paystack returned an unrecognized transfer status: ${String(status)}.`, ambiguous: true };
  }
  if (!result.data.transfer_code) {
    return { ok: false, error: "Paystack did not return a transfer_code.", ambiguous: true };
  }

  return {
    ok: true,
    status,
    transferCode: result.data.transfer_code,
    providerReference: result.data.reference || input.reference,
  };
}

export type VerifyTransferResult =
  | { ok: true; status: "success" | "pending" | "failed" | "reversed" | "otp"; transferCode: string }
  | { ok: false; error: string; ambiguous: boolean };

/**
 * GET /transfer/verify/:reference — the reconciliation step for anything left
 * ambiguous by initiatePaystackTransfer (network drop, duplicate-reference
 * rejection, provider 5xx). Always re-check the real provider state before ever
 * concluding paid or failed for an ambiguous attempt.
 */
export async function verifyPaystackTransfer(reference: string): Promise<VerifyTransferResult> {
  const result = await paystackRequest<{ transfer_code?: string; status?: string }>(
    `/transfer/verify/${encodeURIComponent(reference)}`,
    { method: "GET" },
  );
  if (!result.ok) return result;
  const status = result.data.status;
  if (status !== "success" && status !== "pending" && status !== "failed" && status !== "reversed" && status !== "otp") {
    return { ok: false, error: `Paystack returned an unrecognized transfer status: ${String(status)}.`, ambiguous: true };
  }
  if (!result.data.transfer_code) {
    return { ok: false, error: "Paystack did not return a transfer_code for this reference.", ambiguous: true };
  }
  return { ok: true, status, transferCode: result.data.transfer_code };
}
