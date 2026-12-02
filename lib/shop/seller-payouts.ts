import type { SupabaseClient } from "@supabase/supabase-js";

/** Rails whose money actually lands in a Kebu-controlled account (lib/payments/registry.ts). */
export const SHOP_KEBU_CONTROLLED_RAILS = ["paystack", "wave", "orange_money", "paypal", "joko"] as const;

export const SHOP_PAYOUT_METHODS = [
  "wave",
  "orange_money",
  "bank_transfer",
  "manual",
  "agent_cash_pickup",
  /** Cash out through JOKO's own, already-built wallet + physical agent network — see lib/shop/joko-wallet-payout.ts. */
  "joko_wallet",
] as const;
export type ShopPayoutMethod = (typeof SHOP_PAYOUT_METHODS)[number];

/** Methods a merchant can save a reusable destination account for (not agent pickup — no account). */
export const LINKED_PAYOUT_ACCOUNT_METHODS = ["wave", "orange_money", "bank_transfer", "joko_wallet"] as const;
export type LinkedPayoutAccountMethod = (typeof LINKED_PAYOUT_ACCOUNT_METHODS)[number];

export type LinkedPayoutAccountRow = {
  id: string;
  project_id: string;
  created_by: string | null;
  method: LinkedPayoutAccountMethod;
  account_holder_name: string;
  account_number: string;
  provider_label: string | null;
  /** Paystack bank code — only present when a seller supplied one. Required for automated Paystack Transfers; see migration 20261201002000. */
  bank_code: string | null;
  /** Cached Paystack transfer-recipient code — set the first time an automated transfer runs for this account. */
  paystack_recipient_code: string | null;
  is_default: boolean;
  created_at: string;
  archived_at: string | null;
};

export type ShopSellerBalance = {
  collectedXof: number;
  /** Refunds already deducted from availableXof — see migration 20261104040000. */
  refundedXof: number;
  /** Joko Fulfillment commission already deducted from availableXof — see migration 20261104030000. */
  fulfillmentCommissionXof: number;
  requestedOrPaidXof: number;
  availableXof: number;
};

export type ShopPayoutRequestRow = {
  id: string;
  project_id: string;
  requested_by: string | null;
  amount_xof: number;
  method: ShopPayoutMethod;
  destination_phone: string;
  destination_account_name: string;
  linked_payout_account_id: string | null;
  /** Only set for method = 'agent_cash_pickup'. Format "JK-XXXXXXXX". */
  redemption_code: string | null;
  code_expires_at: string | null;
  status: "requested" | "processing" | "paid" | "failed" | "cancelled";
  provider_reference: string | null;
  failure_reason: string | null;
  note: string | null;
  requested_at: string;
  processed_at: string | null;
  processed_by: string | null;
};

function tableMissing(message: string | undefined): boolean {
  return Boolean(message?.includes("does not exist") || message?.includes("schema cache"));
}

/**
 * Read-only balance snapshot for a Shop project — always computed fresh from the payment
 * ledger + payout history (see migration 20261103180000), never from a cached column.
 */
export async function getShopSellerBalance(
  db: SupabaseClient,
  projectId: string,
): Promise<{ ok: true; balance: ShopSellerBalance } | { ok: false; status: number; error: string }> {
  const { data, error } = await db.rpc("shop_seller_balance", { p_project_id: projectId });
  if (error) {
    if (tableMissing(error.message)) {
      return { ok: false, status: 503, error: "Payout ledger not available yet — apply the latest migration." };
    }
    return { ok: false, status: 500, error: error.message };
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    return {
      ok: true,
      balance: { collectedXof: 0, refundedXof: 0, fulfillmentCommissionXof: 0, requestedOrPaidXof: 0, availableXof: 0 },
    };
  }
  return {
    ok: true,
    balance: {
      collectedXof: Number(row.collected_xof ?? 0),
      refundedXof: Number(row.refunded_xof ?? 0),
      fulfillmentCommissionXof: Number(row.fulfillment_commission_xof ?? 0),
      requestedOrPaidXof: Number(row.requested_or_paid_xof ?? 0),
      availableXof: Number(row.available_xof ?? 0),
    },
  };
}

export async function listShopPayoutRequests(
  db: SupabaseClient,
  projectId: string,
): Promise<{ ok: true; items: ShopPayoutRequestRow[] } | { ok: false; status: number; error: string }> {
  const { data, error } = await db
    .from("shop_payout_requests")
    .select("*")
    .eq("project_id", projectId)
    .order("requested_at", { ascending: false })
    .limit(100);
  if (error) {
    if (tableMissing(error.message)) return { ok: true, items: [] };
    return { ok: false, status: 500, error: error.message };
  }
  return { ok: true, items: (data ?? []) as ShopPayoutRequestRow[] };
}

/**
 * Request a payout of a Shop seller's available Kebu balance. Must be called with a
 * service-role client, after the caller has already verified project access (same
 * trust boundary as complete_shop_payment) — this function trusts p_project_id /
 * p_requested_by because the RPC itself is service_role-only (see migration).
 */
export async function requestShopPayout(
  admin: SupabaseClient,
  opts: {
    projectId: string;
    requestedBy: string;
    amountXof: number;
    method: ShopPayoutMethod;
    /** Required for every method except 'agent_cash_pickup' (no destination account). */
    destinationPhone?: string | null;
    destinationAccountName: string;
    linkedPayoutAccountId?: string | null;
  },
): Promise<{ ok: true; request: ShopPayoutRequestRow } | { ok: false; status: number; error: string }> {
  const { data, error } = await admin.rpc("request_shop_payout", {
    p_project_id: opts.projectId,
    p_requested_by: opts.requestedBy,
    p_amount_xof: Math.round(opts.amountXof),
    p_method: opts.method,
    p_destination_phone: opts.destinationPhone ?? null,
    p_destination_account_name: opts.destinationAccountName,
    p_linked_payout_account_id: opts.linkedPayoutAccountId ?? null,
  });
  if (error) {
    if (tableMissing(error.message)) {
      return { ok: false, status: 503, error: "Payout ledger not available yet — apply the latest migration." };
    }
    if (/exceeds available balance/i.test(error.message)) {
      return { ok: false, status: 400, error: error.message.replace(/^.*?:\s*/, "") };
    }
    return { ok: false, status: 400, error: error.message };
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return { ok: false, status: 500, error: "Payout request could not be created." };
  return { ok: true, request: row as ShopPayoutRequestRow };
}

// --- Linked (saved, reusable) payout accounts ---

export async function listLinkedPayoutAccounts(
  db: SupabaseClient,
  projectId: string,
): Promise<{ ok: true; items: LinkedPayoutAccountRow[] } | { ok: false; status: number; error: string }> {
  const { data, error } = await db
    .from("linked_payout_accounts")
    .select("*")
    .eq("project_id", projectId)
    .is("archived_at", null)
    .order("created_at", { ascending: false });
  if (error) {
    if (tableMissing(error.message)) return { ok: true, items: [] };
    return { ok: false, status: 500, error: error.message };
  }
  return { ok: true, items: (data ?? []) as LinkedPayoutAccountRow[] };
}

export async function createLinkedPayoutAccount(
  db: SupabaseClient,
  opts: {
    projectId: string;
    createdBy: string;
    method: LinkedPayoutAccountMethod;
    accountHolderName: string;
    accountNumber: string;
    providerLabel?: string | null;
    /** Paystack bank code — optional; only required to enable automated Paystack transfer for this account. */
    bankCode?: string | null;
  },
): Promise<{ ok: true; account: LinkedPayoutAccountRow } | { ok: false; status: number; error: string }> {
  const { data, error } = await db
    .from("linked_payout_accounts")
    .insert({
      project_id: opts.projectId,
      created_by: opts.createdBy,
      method: opts.method,
      account_holder_name: opts.accountHolderName.trim().slice(0, 120),
      account_number: opts.accountNumber.trim().slice(0, 34),
      provider_label: opts.providerLabel?.trim().slice(0, 80) || null,
      bank_code: opts.bankCode?.trim().slice(0, 20) || null,
    })
    .select("*")
    .single();
  if (error) {
    if (tableMissing(error.message)) {
      return { ok: false, status: 503, error: "Linked payout accounts not available yet — apply the latest migration." };
    }
    return { ok: false, status: 400, error: error.message };
  }
  return { ok: true, account: data as LinkedPayoutAccountRow };
}

export async function archiveLinkedPayoutAccount(
  db: SupabaseClient,
  projectId: string,
  accountId: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const { data, error } = await db
    .from("linked_payout_accounts")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", accountId)
    .eq("project_id", projectId)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, status: 500, error: error.message };
  if (!data) return { ok: false, status: 404, error: "Saved account not found." };
  return { ok: true };
}

/** Service-role read of one saved account by id — used by the automated-transfer path, which runs under the admin client with no requesting user session. */
export async function getLinkedPayoutAccountById(
  admin: SupabaseClient,
  accountId: string,
): Promise<{ ok: true; account: LinkedPayoutAccountRow } | { ok: false; status: number; error: string }> {
  const { data, error } = await admin
    .from("linked_payout_accounts")
    .select("*")
    .eq("id", accountId)
    .is("archived_at", null)
    .maybeSingle();
  if (error) {
    if (tableMissing(error.message)) return { ok: false, status: 503, error: "Linked payout accounts not available yet — apply the latest migration." };
    return { ok: false, status: 500, error: error.message };
  }
  if (!data) return { ok: false, status: 404, error: "Saved payout account not found." };
  return { ok: true, account: data as LinkedPayoutAccountRow };
}

/** Cache a Paystack transfer-recipient code on a saved account so it's created once, reused on every later automated payout. */
export async function cachePaystackRecipientCode(
  admin: SupabaseClient,
  accountId: string,
  recipientCode: string,
): Promise<void> {
  await admin.from("linked_payout_accounts").update({ paystack_recipient_code: recipientCode }).eq("id", accountId);
}

// --- Agent cash-out redemption (honest boundary: an operator confirms the physical
// hand-off today — no real agent-terminal network exists yet) ---

export async function redeemShopAgentCashout(
  admin: SupabaseClient,
  opts: { code: string; redeemedBy: string | null; note?: string | null },
): Promise<{ ok: true; request: ShopPayoutRequestRow } | { ok: false; status: number; error: string }> {
  const { data, error } = await admin.rpc("redeem_shop_agent_cashout", {
    p_code: opts.code.trim(),
    p_redeemed_by: opts.redeemedBy,
    p_note: opts.note?.trim() || null,
  });
  if (error) {
    if (tableMissing(error.message)) {
      return { ok: false, status: 503, error: "Agent cash-out not available yet — apply the latest migration." };
    }
    if (/not found/i.test(error.message)) return { ok: false, status: 404, error: "Redemption code not found." };
    if (/already/i.test(error.message)) return { ok: false, status: 409, error: error.message.replace(/^.*?:\s*/, "") };
    return { ok: false, status: 400, error: error.message };
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return { ok: false, status: 500, error: "Redemption could not be recorded." };
  return { ok: true, request: row as ShopPayoutRequestRow };
}

// --- Admin (service-role client; caller must already have verified admin access) ---

export async function listPendingShopPayouts(
  admin: SupabaseClient,
): Promise<
  | { ok: true; items: (ShopPayoutRequestRow & { projectTitle: string | null })[] }
  | { ok: false; status: number; error: string }
> {
  const { data, error } = await admin
    .from("shop_payout_requests")
    .select("*, projects(title)")
    .in("status", ["requested", "processing"])
    .order("requested_at", { ascending: true });
  if (error) return { ok: false, status: 500, error: error.message };
  const items = (data ?? []).map((row) => {
    const r = row as ShopPayoutRequestRow & { projects?: { title?: string } | { title?: string }[] | null };
    const p = r.projects;
    const title = Array.isArray(p) ? p[0]?.title : p?.title;
    return { ...r, projectTitle: title ?? null };
  });
  return { ok: true, items };
}

/**
 * Honest manual path: an admin actually sent the money (Wave/Orange Money/bank)
 * outside the app and records it here. `providerReference` is optional and only
 * ever passed by the automated transfer path (lib/shop/automated-payouts.ts) to
 * record the real Paystack transfer_code/reference alongside the same status
 * transition — the manual flow never passes it, so its behavior is unchanged.
 */
export async function markShopPayoutPaid(
  admin: SupabaseClient,
  payoutId: string,
  adminUserId: string | null,
  note?: string,
  providerReference?: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const update: Record<string, unknown> = {
    status: "paid",
    processed_at: new Date().toISOString(),
    processed_by: adminUserId,
    note: note?.trim().slice(0, 500) || null,
  };
  if (providerReference) update.provider_reference = providerReference.trim().slice(0, 200);
  const { data, error } = await admin
    .from("shop_payout_requests")
    .update(update)
    .eq("id", payoutId)
    .in("status", ["requested", "processing"])
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, status: 500, error: error.message };
  if (!data) return { ok: false, status: 409, error: "Payout already processed or not found." };
  return { ok: true };
}

/** Read one payout request by id — admin/service-role only, no project ownership check (same trust boundary as listPendingShopPayouts). */
export async function getShopPayoutById(
  admin: SupabaseClient,
  payoutId: string,
): Promise<{ ok: true; request: ShopPayoutRequestRow } | { ok: false; status: number; error: string }> {
  const { data, error } = await admin.from("shop_payout_requests").select("*").eq("id", payoutId).maybeSingle();
  if (error) return { ok: false, status: 500, error: error.message };
  if (!data) return { ok: false, status: 404, error: "Payout not found." };
  return { ok: true, request: data as ShopPayoutRequestRow };
}

/**
 * Look up a payout request by its provider_reference — used by the JOKO payout
 * webhook (app/api/webhooks/joko/route.ts) to match an inbound
 * `{"type":"payout"}` delivery back to the right row, since JOKO's webhook body
 * carries ITS OWN reference/payout_id, not Kebu's shop_payout_requests.id. Same
 * trust boundary as getShopPayoutById (service-role only, no ownership check —
 * the caller is the signature-verified webhook route itself).
 */
export async function getShopPayoutByProviderReference(
  admin: SupabaseClient,
  providerReference: string,
): Promise<{ ok: true; request: ShopPayoutRequestRow } | { ok: false; status: number; error: string }> {
  const { data, error } = await admin
    .from("shop_payout_requests")
    .select("*")
    .eq("provider_reference", providerReference)
    .maybeSingle();
  if (error) return { ok: false, status: 500, error: error.message };
  if (!data) return { ok: false, status: 404, error: "Payout not found for this provider reference." };
  return { ok: true, request: data as ShopPayoutRequestRow };
}

/**
 * Atomically claim a payout for processing: 'requested' -> 'processing'. A single
 * conditional UPDATE is one Postgres statement, so two concurrent automated-payout
 * attempts (or an automated attempt racing a manual mark-paid click) can never both
 * win this claim — exactly one caller gets back a row.
 */
export async function claimShopPayoutForProcessing(
  admin: SupabaseClient,
  payoutId: string,
): Promise<{ ok: true; request: ShopPayoutRequestRow } | { ok: false; status: number; error: string }> {
  const { data, error } = await admin
    .from("shop_payout_requests")
    .update({ status: "processing" })
    .eq("id", payoutId)
    .eq("status", "requested")
    .select("*")
    .maybeSingle();
  if (error) return { ok: false, status: 500, error: error.message };
  if (!data) return { ok: false, status: 409, error: "Payout is not in a claimable state (already processing, paid, failed, or not found)." };
  return { ok: true, request: data as ShopPayoutRequestRow };
}

/**
 * Record that a provider (Paystack or JOKO) accepted a transfer/payout but has not
 * yet confirmed completion — the payout stays 'processing' with the provider
 * reference attached, for a human to confirm (via the provider's dashboard, a
 * later webhook, or a mark-paid/mark-failed call) rather than being silently
 * reported as paid.
 */
export async function recordShopPayoutProcessingReference(
  admin: SupabaseClient,
  payoutId: string,
  providerReference: string,
): Promise<void> {
  await admin
    .from("shop_payout_requests")
    .update({ provider_reference: providerReference.trim().slice(0, 200) })
    .eq("id", payoutId)
    .eq("status", "processing");
}

export async function markShopPayoutFailed(
  admin: SupabaseClient,
  payoutId: string,
  adminUserId: string | null,
  reason: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const { data, error } = await admin
    .from("shop_payout_requests")
    .update({
      status: "failed",
      processed_at: new Date().toISOString(),
      processed_by: adminUserId,
      failure_reason: reason.trim().slice(0, 500),
    })
    .eq("id", payoutId)
    .in("status", ["requested", "processing"])
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, status: 500, error: error.message };
  if (!data) return { ok: false, status: 409, error: "Payout already processed or not found." };
  return { ok: true };
}
