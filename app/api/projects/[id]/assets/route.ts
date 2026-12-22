import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** List uploaded site assets for the project media library. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    select: "id, owner_id",
    action: "assets-list",
  });

  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const db = dbForProjectAccess(supabase, access.via);

  const { data: assets, error } = await db
    .from("website_assets")
    .select("id, url, kind, alt, created_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(48);

  if (error) {
    return NextResponse.json(
      {
        error: error.message.includes("does not exist")
          ? "Assets table missing. Apply migration 008."
          : "Could not load assets.",
        detail: sanitizeApiError(error.message),
      },
      { status: 500 },
    );
  }

  return NextResponse.json({ assets: assets ?? [] });
}
