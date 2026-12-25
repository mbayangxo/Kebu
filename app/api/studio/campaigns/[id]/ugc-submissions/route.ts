import { NextResponse } from "next/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import {
  createUgcSubmission,
  listUgcSubmissionsForCampaign,
  ugcSubmissionInputSchema,
} from "@/lib/studio/ugc-submissions";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * UGC submission intake (roadmap §4, honestly-disclosed item 4). Any logged-in Kebu user can
 * submit real content, with real required consent, against a campaign they don't own — see
 * lib/studio/ugc-submissions.ts's module doc for the deliberate "no anonymous upload" scope
 * boundary. GET is the campaign owner's own review queue (RLS: owner_id = auth.uid()).
 */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const result = await listUgcSubmissionsForCampaign(auth.supabase, id);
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
  const { id } = await params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = ugcSubmissionInputSchema.safeParse({ ...(body as Record<string, unknown>), campaignId: id });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid submission.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const result = await createUgcSubmission(auth.supabase, auth.user.id, parsed.data);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ item: result.item });
}
