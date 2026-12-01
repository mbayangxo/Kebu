import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/opportunity/admin";
import { assertAdminCookie, assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { attemptAutomatedShopPayout } from "@/lib/shop/automated-payouts";

export const dynamic = "force-dynamic";

/**
 * Attempt a real, automated disbursement (Paystack Transfers) for this payout.
 * Disabled by default — see lib/shop/automated-payouts.ts and the
 * JOKO_AUTOMATED_PAYOUTS_ENABLED env var. With it off (the production default
 * today), this always returns 503 and changes nothing; ops use mark-paid instead.
 * This route is new and entirely separate from mark-paid/mark-failed, which this
 * change does not modify.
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
  const result = await attemptAutomatedShopPayout(supabase, id, null);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  return NextResponse.json({ ok: true, status: result.status, viaRealDisbursement: result.viaRealDisbursement, note: result.note });
}
