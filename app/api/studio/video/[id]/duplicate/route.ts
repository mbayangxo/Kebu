import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { duplicateDesignTitle } from "@/lib/studio/create-presets";
import { parseStudioComposition } from "@/lib/studio/composition";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Duplicate a Studio video project into a new owned project in the current
 * Kebu space (Canva-style Make a copy — same convention as
 * app/api/create/designs/[id]/duplicate/route.ts). Visibility is governed
 * entirely by the real RLS on studio_video_projects
 * (20260920093000_studio_video_workspace_rls.sql): any active member of the
 * project's business, or its personal owner, can already read it — scoping
 * this query the same way as GET/PATCH/DELETE on this table is enough,
 * there is no separate per-row collaborator model here.
 */
export async function POST(req: Request, { params }: Params) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id } = await params;
  const workspace = await loadActiveWorkspaceScope(supabase, user.id);

  let sourceQuery = supabase
    .from("studio_video_projects")
    .select("title, width, height, frame_rate, edit_mode, composition, business_id, source_design_id")
    .eq("id", id);
  sourceQuery = workspace.activeBusinessId
    ? sourceQuery.eq("business_id", workspace.activeBusinessId)
    : sourceQuery.is("business_id", null);
  const { data: source, error } = await sourceQuery.maybeSingle();

  if (error || !source) {
    return NextResponse.json(
      {
        error: error?.message?.includes("does not exist")
          ? "Video projects missing. Apply migration 075."
          : "Project not found.",
      },
      { status: error?.message?.includes("does not exist") ? 503 : 404 },
    );
  }

  let composition;
  try {
    composition = parseStudioComposition(source.composition);
  } catch {
    return NextResponse.json({ error: "Project composition is corrupt." }, { status: 500 });
  }

  const { data: project, error: insertErr } = await supabase
    .from("studio_video_projects")
    .insert({
      owner_id: user.id,
      business_id: workspace.activeBusinessId,
      title: duplicateDesignTitle(String(source.title ?? "Untitled video")),
      width: source.width,
      height: source.height,
      frame_rate: source.frame_rate,
      edit_mode: source.edit_mode,
      composition,
      source_design_id: source.source_design_id ?? null,
    })
    .select("id, title, width, height, frame_rate, edit_mode, business_id, source_design_id, updated_at")
    .single();

  if (insertErr || !project) {
    return NextResponse.json({ error: sanitizeApiError(insertErr?.message, "Could not duplicate.") }, { status: 500 });
  }

  return NextResponse.json({ project });
}
