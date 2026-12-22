import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { duplicateDesignTitle } from "@/lib/studio/create-presets";
import { CAMPAIGN_SELECT, rowToCampaign } from "@/lib/studio/campaign-project";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Duplicate a Creative Director campaign into a new owned campaign in the
 * current Kebu space (same "Make a copy" convention as designs and video
 * projects). Copies the brief/mood/brand kit and the design/video
 * references as-is (duplicating the plan, not the referenced assets
 * themselves — matches Canva/Notion-style duplicate semantics and keeps the
 * dependency-cleanup trigger on studio_campaign_projects.design_ids /
 * .video_project_ids correct for the copy too).
 *
 * Resets status to "draft" and clears meta: a duplicate is a fresh plan, not
 * a launched/archived campaign's real-world state, and the original's
 * "needsAssetRefresh" bookkeeping in meta belongs to the original, not the
 * copy. Visibility follows the already-correct business_members RLS
 * (20260920095000_studio_campaign_workspace_rls.sql) via the same
 * business_id-scoped query every other route on this table already uses.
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
    .from("studio_campaign_projects")
    .select(CAMPAIGN_SELECT)
    .eq("id", id);
  sourceQuery = workspace.activeBusinessId
    ? sourceQuery.eq("business_id", workspace.activeBusinessId)
    : sourceQuery.is("business_id", null);
  const { data, error } = await sourceQuery.maybeSingle();

  if (error || !data) {
    return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
  }

  const source = rowToCampaign(data as Record<string, unknown>);

  const { data: row, error: insertErr } = await supabase
    .from("studio_campaign_projects")
    .insert({
      owner_id: user.id,
      business_id: workspace.activeBusinessId,
      brand_kit_id: source.brand_kit_id,
      title: duplicateDesignTitle(source.title),
      brief: source.brief,
      goal: source.goal,
      status: "draft",
      mood: source.mood,
      design_ids: source.design_ids,
      video_project_ids: source.video_project_ids,
      meta: {},
    })
    .select(CAMPAIGN_SELECT)
    .single();

  if (insertErr || !row) {
    return NextResponse.json({ error: "Could not duplicate campaign." }, { status: 500 });
  }

  return NextResponse.json({ campaign: rowToCampaign(row as Record<string, unknown>) });
}
