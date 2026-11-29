import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";

const identifiers = z.object({ id: z.uuid(), productId: z.uuid() });
const adjustment = z.object({
  delta: z.number().int().min(-1_000_000).max(1_000_000).refine((value) => value !== 0),
  requestId: z.uuid(),
});

export async function POST(request: NextRequest, { params }: {
  params: Promise<{ id: string; productId: string }>;
}) {
  const csrf = assertSameOriginMutation(request);
  if (csrf) return csrf;
  const limited = builderRateLimit(request);
  if (limited) return limited;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;

  const keys = identifiers.safeParse(await params);
  const input = adjustment.safeParse(await request.json().catch(() => null));
  if (!keys.success || !input.success) {
    return NextResponse.json({ error: "Invalid stock adjustment." }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc("adjust_shop_stock", {
    p_project_id: keys.data.id,
    p_product_id: keys.data.productId,
    p_delta: input.data.delta,
    p_request_id: input.data.requestId,
  });
  if (!error) return NextResponse.json({ stockQty: data });
  const status = { PT400: 400, PT404: 404, PT409: 409 }[error.code];
  return NextResponse.json({ error: status ? error.message : "Could not adjust stock." }, { status: status ?? 500 });
}
