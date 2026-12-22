import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * The Builder's Site Assets panel, extended to also show the shared Kebu
 * Studio upload library (studio_uploads) for this project's own owner/
 * business — not a separate, project-scoped website_assets row. This is
 * the "shared asset library ... one library across both" gap flagged
 * YELLOW in docs/STUDIO-IMMERSIVE-CHECKLIST.md and the founder's named
 * "Connected creative workspaces" priority: before this, a photo uploaded
 * in Studio was invisible from the Builder and vice versa, even for the
 * exact same business.
 *
 * Scoped by the PROJECT's own business_id/owner_id (via the same access
 * check as the existing website_assets route), not the current viewer's
 * personal workspace — a teammate opening a shared business site sees that
 * business's Studio library, matching every other business-scoped resource
 * in this app.
 */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    select: "id, owner_id, business_id",
    action: "assets-list-studio-library",
  });

  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const db = dbForProjectAccess(supabase, access.via);
  const businessId = access.project.business_id ?? null;

  let query = db
    .from("studio_uploads")
    .select("id, url, kind, file_name, mime, created_at")
    .in("kind", ["image", "video", "audio"])
    .order("created_at", { ascending: false })
    .limit(48);
  query = businessId
    ? query.eq("business_id", businessId)
    : query.is("business_id", null).eq("owner_id", access.project.owner_id);

  const { data: assets, error } = await query;

  if (error) {
    return NextResponse.json(
      {
        error: error.message.includes("does not exist")
          ? "Studio uploads table missing. Apply migration 073."
          : "Could not load the Studio library.",
        detail: sanitizeApiError(error.message),
      },
      { status: 500 },
    );
  }

  return NextResponse.json({ assets: assets ?? [] });
}
