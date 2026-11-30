import type { SupabaseClient } from "@supabase/supabase-js";

export type JokoWalletLedgerResult = {
  balanceCauris: number;
  applied: boolean;
  alreadyApplied: boolean;
};

/** Real, row-locked read — never a cached or estimated balance. */
export async function getJokoWalletBalance(db: SupabaseClient, ownerId: string): Promise<number> {
  const { data } = await db.from("joko_wallets").select("balance_cauris").eq("owner_id", ownerId).maybeSingle();
  return Number(data?.balance_cauris ?? 0);
}

/**
 * Apply a signed Cauris amount to a buyer's wallet through the atomic,
 * row-locked RPC — the only path allowed to move this balance (see
 * migration 20261129121000_joko_wallet.sql). Service-role client required.
 */
export async function applyJokoWalletLedger(
  admin: SupabaseClient,
  opts: { ownerId: string; amountCauris: number; reason: string; orderId?: string | null; idempotencyKey?: string | null },
): Promise<{ ok: true; result: JokoWalletLedgerResult } | { ok: false; error: string }> {
  const { data, error } = await admin.rpc("joko_wallet_apply_ledger", {
    p_owner_id: opts.ownerId,
    p_amount_cauris: opts.amountCauris,
    p_reason: opts.reason,
    p_order_id: opts.orderId ?? null,
    p_idempotency_key: opts.idempotencyKey ?? null,
  });
  if (error) return { ok: false, error: error.message };
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return { ok: false, error: "Wallet ledger did not return a result." };
  return {
    ok: true,
    result: {
      balanceCauris: Number(row.balance_cauris ?? 0),
      applied: Boolean(row.applied),
      alreadyApplied: Boolean(row.already_applied),
    },
  };
}
