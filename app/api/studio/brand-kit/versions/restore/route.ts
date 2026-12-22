import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { BRAND_KIT_SELECT } from "@/lib/studio/brand-kit";

export const dynamic = "force-dynamic";

const restoreSchema = z.object({ versionId: z.string().uuid() });

/**
 * Authorization lives in the RPC itself
 * (public.restore_business_brand_kit_version, supabase/rollouts/business-brand-kit-permissions.sql):
 * it is SECURITY DEFINER, so it re-checks the same write-permission rule
 * RLS would apply before touching anything — this route does not duplicate
 * that check, it only translates the RPC's own refusal into a clean 403.
 */
export async function POST(req: Request) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;
  const limited = builderRateLimit(req);
  if (limited) return limited;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase } = auth;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = restoreSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "A version id is required." }, { status: 400 });
  }

  const { data: kit, error } = await supabase
    .rpc("restore_business_brand_kit_version", { p_version_id: parsed.data.versionId })
    .select(BRAND_KIT_SELECT)
    .single();

  if (error) {
    if (error.message?.includes("not authorized")) {
      return NextResponse.json({ error: "You are not authorized to edit this brand kit." }, { status: 403 });
    }
    if (error.message?.includes("does not exist")) {
      return NextResponse.json({ error: "Apply the Brand Kit permissions rollout." }, { status: 500 });
    }
    if (error.message?.includes("not found") || error.message?.includes("no longer exists")) {
      return NextResponse.json({ error: "Version not found." }, { status: 404 });
    }
    return NextResponse.json({ error: "Could not restore this version." }, { status: 500 });
  }
  if (!kit) {
    return NextResponse.json({ error: "Could not restore this version." }, { status: 500 });
  }

  return NextResponse.json({ kit });
}
