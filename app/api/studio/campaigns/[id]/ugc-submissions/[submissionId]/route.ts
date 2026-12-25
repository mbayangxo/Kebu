import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { reviewUgcSubmission } from "@/lib/studio/ugc-submissions";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; submissionId: string }> };

const reviewSchema = z.object({
  action: z.enum(["approve", "reject"]),
  rejectionReason: z.string().trim().max(500).optional(),
});

/** The campaign owner approves or rejects one submission. Ownership is checked inside
 * reviewUgcSubmission() explicitly (not only left to RLS) so this returns a clear 403/404. */
export async function PATCH(req: Request, { params }: Params) {
  const originError = assertSameOriginMutation(req);
  if (originError) return originError;
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id, submissionId } = await params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = reviewSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid review." }, { status: 400 });

  const result = await reviewUgcSubmission(auth.supabase, auth.user.id, submissionId, parsed.data.action, parsed.data.rejectionReason, id);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ item: result.item });
}
