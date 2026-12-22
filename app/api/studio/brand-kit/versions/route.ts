import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";

export const dynamic = "force-dynamic";

const querySchema = z.object({ brandKitId: z.string().uuid() });

/**
 * Version history / audit log for one Brand Kit (who changed what, when).
 * Authorization is RLS-only here — the SELECT policy on
 * business_brand_kit_versions mirrors the kit's own read policy exactly
 * (private.can_read_business_brand_kit), so this route can simply query and
 * let an unauthorized caller get back zero rows, the same shape every other
 * read endpoint in this codebase already uses.
 */
export async function GET(req: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase } = auth;

  const url = new URL(req.url);
  const parsed = querySchema.safeParse({ brandKitId: url.searchParams.get("brandKitId") });
  if (!parsed.success) {
    return NextResponse.json({ error: "A brand kit id is required." }, { status: 400 });
  }

  const { data: versions, error } = await supabase
    .from("business_brand_kit_versions")
    .select("id, action, changed_by, changed_fields, restored_from_version_id, created_at")
    .eq("brand_kit_id", parsed.data.brandKitId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json(
      { error: error.message?.includes("does not exist") ? "Apply the Brand Kit permissions rollout." : "Could not load the version history." },
      { status: 500 },
    );
  }

  return NextResponse.json({ versions: versions ?? [] });
}
