import { NextResponse } from "next/server";
import { z } from "zod";
import { createServiceClient } from "@/lib/opportunity/admin";
import { assertAdminCookie, assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";

export const dynamic = "force-dynamic";

const KNOWN_WALLET_REFUND_MESSAGES = [
  "Refund exceeds remaining purchase",
  "Refund cannot be represented in Cauris",
  "Missing settled wallet purchase",
  "Conflicting request",
];

/** Maps a raw RPC error message to one of a few fixed, safe-to-show strings, or undefined
 *  when it isn't one of them — never returns anything other than one of the literals above. */
function knownWalletRefundMessage(message?: string): string | undefined {
  return KNOWN_WALLET_REFUND_MESSAGES.find((known) => known === message);
}

const bodySchema = z.object({
  providerRefundReference: z.string().trim().min(3).max(128),
  reason: z.string().trim().max(500).optional(),
});

/**
 * Record a real refund an admin already issued through the provider by hand —
 * same bookkeeping-only shape as every other money-movement action in this
 * codebase (payouts, fulfillment status). No provider refund API is called
 * here; none exists for any rail in this codebase. Full-order refunds only.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await assertAdminCookie(req))) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;

  const admin = createServiceClient();
  if (!admin) {
    return NextResponse.json({ error: "Service client not configured." }, { status: 503 });
  }

  const { id } = await params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "A provider refund reference is required." }, { status: 400 });
  }
  if (typeof body === "object" && body && "wallet" in body) {
    const wallet = z.object({
      wallet:z.literal(true),requestId:z.string().uuid(),
      amountXof:z.number().int().positive().max(2147483647), reason:z.string().trim().min(1).max(500),
    }).strict().safeParse(body);
    if (!wallet.success || !z.string().uuid().safeParse(id).success) {
      return NextResponse.json({error:"Check the order, amount and reason."},{status:400});
    }
    const {data,error}=await admin.rpc("refund_shop_wallet",{
      p_order:id,p_request:wallet.data.requestId,p_amount:wallet.data.amountXof,p_reason:wallet.data.reason,
    });
    if (error || !data) {
      const known = knownWalletRefundMessage(error?.message);
      return NextResponse.json({error:known ?? "Refund not confirmed. Retry with the same request."},{status:known?409:503});
    }
    return NextResponse.json({ok:true,receipt:data});
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const { data, error } = await admin.rpc("record_shop_refund", {
    p_order_id: id,
    p_reason: `Provider refund ${parsed.data.providerRefundReference}${parsed.data.reason ? ` · ${parsed.data.reason}` : ""}`,
  });
  if (error) return NextResponse.json({ error: "Could not reconcile the refund." }, { status: 500 });

  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.ok) {
    return NextResponse.json({ error: row?.error ?? "Could not record refund." }, { status: 400 });
  }

  return NextResponse.json({ ok: true, refundedXof: Number(row.refunded_xof ?? 0) });
}
