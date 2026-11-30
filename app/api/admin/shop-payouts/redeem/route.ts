import { NextResponse } from "next/server";
import { z } from "zod";
import { createServiceClient } from "@/lib/opportunity/admin";
import { assertAdminCookie, assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { redeemShopAgentCashout } from "@/lib/shop/seller-payouts";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  code: z.string().trim().min(4).max(20),
  note: z.string().trim().max(500).optional(),
});

/**
 * Confirm a real "cash out at a Joko agent" redemption code — today, this is Kebu
 * Record (ops) standing in for the physical agent terminal network, which does not
 * exist yet (same honest boundary as docs/decisions/2026-09-08-joko-partner-api-align.md).
 * The code itself, its uniqueness/expiry and the balance it reserves are all real.
 */
export async function POST(req: Request) {
  if (!(await assertAdminCookie(req))) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;

  const supabase = createServiceClient();
  if (!supabase) {
    return NextResponse.json({ error: "Service client not configured." }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter the redemption code shown by the merchant." }, { status: 400 });
  }

  const result = await redeemShopAgentCashout(supabase, {
    code: parsed.data.code,
    redeemedBy: null,
    note: parsed.data.note,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  return NextResponse.json({
    request: {
      id: result.request.id,
      projectId: result.request.project_id,
      amountXof: result.request.amount_xof,
      status: result.request.status,
      failureReason: result.request.failure_reason,
    },
  });
}
