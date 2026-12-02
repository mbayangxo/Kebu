import { jokoApiBase } from "@/lib/joko/payments";

/**
 * JOKO Partner API — Mode 3 payouts (see mbayangxo/JOKO docs/JOKO-PARTNER-API.md,
 * "POST /v1/payouts"). This is Kebu's outbound disbursement rail into JOKO's own,
 * already-built wallet + physical agent cash-out network (confirmed real in the
 * JOKO repo: src/screens/AgentWithdrawQrScreen.js, lib/agent-payout-service.js,
 * lib/cron/agent-payout-processor.js) — Kebu never builds or operates an agent
 * network of its own. Kebu hands JOKO a phone number + amount; JOKO's own
 * settlement wallet (`PARTNER_SETTLEMENT_USER_ID`) is debited and a real Julaya
 * cash-out (or a credit the seller withdraws from their own JOKO wallet at a real
 * JOKO agent) is executed on JOKO's side.
 *
 * Same conventions as lib/joko/payments.ts (checkout): bearer JOKO_API_SECRET
 * against JOKO_API_BASE_URL, and webhooks are verified with the SAME
 * verifyJokoWebhookSignature() already used for checkout webhooks — JOKO signs
 * every partner webhook (checkout or payout) with the one JOKO_WEBHOOK_SECRET.
 *
 * Honesty: a 2xx response to POST /v1/payouts (even with `execute: true`) only
 * means JOKO *accepted* the payout. Reading JOKO's own
 * lib/partner-payouts-service.js confirms this is genuinely asynchronous in live
 * mode (settlement-wallet debit + real Julaya cash-out happen after the HTTP
 * response), and the real cash-out is confirmed only by the signed webhook
 * (`{"type":"payout","status":"paid"}`) — exactly the same "pending"/"otp" vs.
 * "success" distinction lib/payments/paystack-transfer-adapter.ts already makes
 * for the Paystack bank-transfer rail. This module never reports a payout as paid
 * from the synchronous create response; see lib/shop/joko-wallet-payout.ts.
 */

function jokoSecret(): string | null {
  return process.env.JOKO_API_SECRET?.trim() || null;
}

export function jokoPayoutsConfigured(): boolean {
  return Boolean(jokoApiBase() && jokoSecret());
}

export type JokoPayoutRecord = {
  id: string;
  reference: string;
  /** JOKO's own payout.status (pending | processing | completed | failed, per lib/partner-payouts-service.js). */
  status: string;
  amountXof: number;
  phone: string;
  method?: string | null;
  failureReason?: string | null;
};

export type JokoPayoutOutcome =
  | { ok: true; payout: JokoPayoutRecord }
  | { ok: false; error: string; ambiguous: boolean; status: number };

async function jokoPayoutRequest(
  path: string,
  init: { method: "GET" | "POST"; body?: unknown },
): Promise<JokoPayoutOutcome> {
  const base = jokoApiBase();
  const secret = jokoSecret();
  if (!base || !secret) {
    return {
      ok: false,
      error: "JOKO payouts are not configured on this server (JOKO_API_BASE_URL + JOKO_API_SECRET).",
      ambiguous: false,
      status: 503,
    };
  }

  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    // Network-level failure (timeout, DNS, connection reset): genuinely unknown
    // whether JOKO received/executed this — never a definite rejection. Same rule
    // as lib/payments/paystack-transfer-adapter.ts's network-catch branch.
    return {
      ok: false,
      error: "Could not reach JOKO (network error) — outcome unknown.",
      ambiguous: true,
      status: 504,
    };
  }

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    reference?: string;
    status?: string;
    amount_xof?: number;
    phone?: string;
    method?: string;
    failure_reason?: string | null;
    error?: string;
    message?: string;
    code?: string;
  };

  if (!res.ok) {
    // JOKO answered with a real HTTP error. A 5xx is JOKO's own server failing to
    // answer (closer to "unknown" than "rejected", e.g. a settlement-wallet outage
    // mid-cash-out — see the 503/502 paths in lib/partner-payouts-service.js);
    // anything else (400/401/402/404/409) is a genuine, definite rejection (bad
    // phone, insufficient settlement funds, a reused reference with a different
    // amount/phone, etc).
    const ambiguous = res.status >= 500;
    return {
      ok: false,
      error: data.error || data.message || `JOKO payout request failed (HTTP ${res.status}).`,
      ambiguous,
      status: res.status,
    };
  }

  if (!data.id || !data.reference || !data.status) {
    return { ok: false, error: "JOKO did not return a complete payout record.", ambiguous: true, status: 502 };
  }

  return {
    ok: true,
    payout: {
      id: data.id,
      reference: data.reference,
      status: data.status,
      amountXof: Number(data.amount_xof ?? 0),
      phone: String(data.phone ?? ""),
      method: data.method ?? null,
      failureReason: data.failure_reason ?? null,
    },
  };
}

export type CreateJokoPayoutInput = {
  /** Idempotency key — JOKO dedupes create on (partnerId, reference); reuse the SAME value on retry. */
  reference: string;
  amountXof: number;
  /** E.164, e.g. "+22177xxxxxxx". */
  phone: string;
  method?: "wave" | "orange_money" | "free_money" | "auto" | string;
  description: string;
  webhookUrl: string;
  metadata?: Record<string, string>;
};

/**
 * POST /v1/payouts with execute:true — asks JOKO to debit its settlement wallet and
 * run a real cash-out (or credit the seller's own JOKO wallet, redeemable at a real
 * JOKO agent) for amountXof to `phone`. Kebu always passes execute:true; see the
 * Partner API doc's Mode 3. The returned status is NEVER trusted as final — only
 * the signed webhook (or a later getJokoPayoutStatus call, for manual
 * reconciliation) is.
 */
export async function createJokoPayout(input: CreateJokoPayoutInput): Promise<JokoPayoutOutcome> {
  if (!Number.isFinite(input.amountXof) || input.amountXof <= 0) {
    return { ok: false, error: "Payout amount must be a positive number of XOF.", ambiguous: false, status: 400 };
  }
  if (!input.phone.trim()) {
    return { ok: false, error: "A JOKO-linked phone number is required.", ambiguous: false, status: 400 };
  }

  return jokoPayoutRequest("/v1/payouts", {
    method: "POST",
    body: {
      reference: input.reference,
      amount_xof: Math.round(input.amountXof),
      currency: "XOF",
      phone: input.phone.trim(),
      method: input.method ?? "auto",
      description: input.description.slice(0, 200),
      webhook_url: input.webhookUrl,
      execute: true,
      metadata: { partner: "kebu", kind: "payout", ...(input.metadata ?? {}) },
    },
  });
}

/**
 * GET /v1/payouts/:reference — manual reconciliation only. Never auto-polled by the
 * orchestration path (lib/shop/joko-wallet-payout.ts); an operator calls this (or
 * checks JOKO's own dashboard) when a payout is stuck 'processing' with no webhook,
 * exactly like verifyPaystackTransfer in lib/payments/paystack-transfer-adapter.ts.
 */
export async function getJokoPayoutStatus(reference: string): Promise<JokoPayoutOutcome> {
  return jokoPayoutRequest(`/v1/payouts/${encodeURIComponent(reference)}`, { method: "GET" });
}
