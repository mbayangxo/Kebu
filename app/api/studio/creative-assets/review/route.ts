import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { listPendingCreativeAssetReviews } from "@/lib/studio/creative-assets-marketplace";

export const dynamic = "force-dynamic";

/**
 * The quality-review queue. Authorization lives in the database
 * (private.is_creative_asset_reviewer, checked inside the RPC this calls), not here —
 * a non-reviewer gets an empty queue rather than a 403, matching how
 * list_pending_creative_asset_reviews() filters rather than rejects.
 */
export async function GET() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;

  const result = await listPendingCreativeAssetReviews(auth.supabase);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  return NextResponse.json({
    items: result.items.map((i) => ({
      id: i.id,
      slug: i.slug,
      kind: i.kind,
      name: i.name,
      description: i.description,
      fileUrl: i.file_url,
      previewUrl: i.preview_url,
      licenseNote: i.license_note,
      createdAt: i.created_at,
    })),
  });
}
