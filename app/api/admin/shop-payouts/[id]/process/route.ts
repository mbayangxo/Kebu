import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/opportunity/admin";
import { assertAdminCookie, assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { attemptAutomatedShopPayout } from "@/lib/shop/automated-payouts";
import { attemptJokoWalletPayout } from "@/lib/shop/joko-wallet-payout";
import { getShopPayoutById } from "@/lib/shop/seller-payouts";

export const dynamic = "force-dynamic";

/**
 * Attempt a real, automated disbursement for this payout — dispatches to whichever
 * rail matches the payout's own saved method:
 *   - 'bank_transfer' -> Paystack Transfers (lib/shop/automated-payouts.ts,
 *     JOKO_AUTOMATED_PAYOUTS_ENABLED).
 *   - 'joko_wallet'   -> JOKO Partner API payouts (lib/shop/joko-wallet-payout.ts,
 *     JOKO_WALLET_PAYOUTS_ENABLED).
 * Both default OFF — with either flag off (the production default today), the
 * matching branch always returns 503 and changes nothing; ops use mark-paid
 * instead. This route is separate from, and does not modify, mark-paid/mark-failed.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await assertAdminCookie(req))) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;

  const supabase = createServiceClient();
  if (!supabase) {
    return NextResponse.json({ error: "Service client not configured." }, { status: 503 });
  }

  const { id } = await params;

  const payoutResult = await getShopPayoutById(supabase, id);
  if (!payoutResult.ok) return NextResponse.json({ error: payoutResult.error }, { status: payoutResult.status });

  const result =
    payoutResult.request.method === "joko_wallet"
      ? await attemptJokoWalletPayout(
          supabase,
          id,
          null,
          (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, ""),
        )
      : await attemptAutomatedShopPayout(supabase, id, null);

  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  return NextResponse.json({ ok: true, status: result.status, viaRealDisbursement: result.viaRealDisbursement, note: result.note });
}
