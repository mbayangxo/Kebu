import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { BRAND_KIT_SELECT, type BrandKitRow } from "@/lib/studio/brand-kit";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Which Brand Kit applies to this video project, and its resolved
 * palette for the editor to show as quick reference — not a rewrite of
 * any clip's own styling (see supabase/rollouts/studio-video-brand-kit.sql
 * for the full scope decision). Writing `brand_kit_id` rides on
 * `studio_video_projects`' own, already-applied UPDATE policy (project
 * owner or a founder/administrator in its business) — this route adds no
 * separate write gate of its own, it just validates the chosen kit is
 * actually one this project may reference before saving the id.
 */
async function loadProject(
  supabase: Parameters<typeof loadActiveWorkspaceScope>[0],
  workspaceBusinessId: string | null,
  projectId: string,
) {
  let query = supabase
    .from("studio_video_projects")
    .select("id, owner_id, business_id, brand_kit_id")
    .eq("id", projectId);
  query = workspaceBusinessId ? query.eq("business_id", workspaceBusinessId) : query.is("business_id", null);
  return query.maybeSingle();
}

async function loadKitPalette(
  supabase: Parameters<typeof loadActiveWorkspaceScope>[0],
  brandKitId: string,
): Promise<BrandKitRow | null> {
  const { data } = await supabase.from("business_brand_kits").select(BRAND_KIT_SELECT).eq("id", brandKitId).maybeSingle();
  return (data as BrandKitRow | null) ?? null;
}

export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id } = await params;
  const workspace = await loadActiveWorkspaceScope(supabase, user.id);

  const { data: project, error } = await loadProject(supabase, workspace.activeBusinessId, id);
  if (error || !project) {
    return NextResponse.json(
      { error: error?.message?.includes("does not exist") ? "Apply migration 075." : "Project not found." },
      { status: error?.message?.includes("does not exist") ? 503 : 404 },
    );
  }

  const kit = project.brand_kit_id ? await loadKitPalette(supabase, project.brand_kit_id) : null;

  return NextResponse.json({ brandKitId: project.brand_kit_id, kit });
}

const applySchema = z.object({ brandKitId: z.string().uuid().nullable() });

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

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = applySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "A brand kit id (or null to remove it) is required." }, { status: 400 });
  }

  const { data: project, error: projectError } = await loadProject(supabase, workspace.activeBusinessId, id);
  if (projectError || !project) {
    return NextResponse.json(
      { error: projectError?.message?.includes("does not exist") ? "Apply migration 075." : "Project not found." },
      { status: projectError?.message?.includes("does not exist") ? 503 : 404 },
    );
  }

  let kit: BrandKitRow | null = null;
  if (parsed.data.brandKitId) {
    kit = await loadKitPalette(supabase, parsed.data.brandKitId);
    // The kit must belong to the same Kebu space as the video project —
    // a business-scoped video can only reference that same business's own
    // kit, and a personal video only its owner's own personal kit.
    const kitBelongs = kit && (project.business_id ? kit.business_id === project.business_id : kit.business_id === null && kit.owner_id === user.id);
    if (!kitBelongs) {
      return NextResponse.json({ error: "That brand kit does not belong to this Kebu space." }, { status: 409 });
    }
  }

  let updateQuery = supabase
    .from("studio_video_projects")
    .update({ brand_kit_id: parsed.data.brandKitId })
    .eq("id", id);
  updateQuery = workspace.activeBusinessId ? updateQuery.eq("business_id", workspace.activeBusinessId) : updateQuery.is("business_id", null);
  const { data: updated, error } = await updateQuery.select("id, brand_kit_id").maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: error.message?.includes("does not exist") ? "Apply the Video Studio Brand Kit rollout." : "Could not apply the brand kit." },
      { status: 500 },
    );
  }
  if (!updated) {
    // RLS silently filtered the row — the caller is a plain member of
    // this business, not the project's owner or a founder/administrator.
    return NextResponse.json({ error: "Only this project's owner, or a founder/administrator of this business, can change its brand kit." }, { status: 403 });
  }

  return NextResponse.json({ brandKitId: updated.brand_kit_id, kit });
}
