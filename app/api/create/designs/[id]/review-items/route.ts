import { NextResponse } from "next/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { createReviewItem, createReviewItemInputSchema, listReviewItemsForDesign } from "@/lib/studio/creative-review";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Creative Review Room (roadmap §12) — the review queue for one Studio design. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id: designId } = await params;
  const result = await listReviewItemsForDesign(auth.supabase, designId);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ items: result.items });
}

export async function POST(req: Request, { params }: Params) {
  const originError = assertSameOriginMutation(req);
  if (originError) return originError;
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id: designId } = await params;

  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const parsed = createReviewItemInputSchema.safeParse({ ...(body as Record<string, unknown>), designId });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid review item.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const result = await createReviewItem(auth.supabase, auth.user.id, parsed.data);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ item: result.item }, { status: 201 });
}
