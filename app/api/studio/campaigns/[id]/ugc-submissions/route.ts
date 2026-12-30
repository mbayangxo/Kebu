import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import {
  listUgcSubmissionsForCampaign,
} from "@/lib/studio/ugc-submissions";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Submissions visible to the signed-in owner or submitter through RLS. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const result = await listUgcSubmissionsForCampaign(auth.supabase, id);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ items: result.items });
}
