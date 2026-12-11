import { NextResponse } from "next/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { createScheduledPostSchema } from "@/lib/studio/scheduled-posts";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

/** This workspace's scheduled Studio posts (most recent first). */
export async function GET(req: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const workspace = await loadActiveWorkspaceScope(supabase, user.id);
  const url = new URL(req.url);
  const campaignId = url.searchParams.get("campaignId");

  let query = supabase
    .from("scheduled_posts")
    .select(
      "id, studio_design_id, studio_video_project_id, campaign_id, caption, platforms, scheduled_at, status, platform_results, last_attempt_at, error, created_at",
    )
    .order("scheduled_at", { ascending: false })
    .limit(100);
  query = workspace.activeBusinessId ? query.eq("business_id", workspace.activeBusinessId) : query.is("business_id", null);
  if (campaignId) query = query.eq("campaign_id", campaignId);

  const { data, error } = await query;
  if (error) {
    return NextResponse.json(
      { error: error.message.includes("does not exist") ? "Content scheduling missing. Apply the latest migration." : sanitizeApiError(error.message) },
      { status: error.message.includes("does not exist") ? 503 : 500 },
    );
  }

  return NextResponse.json({
    items: (data ?? []).map((row) => ({
      id: row.id,
      studioDesignId: row.studio_design_id,
      studioVideoProjectId: row.studio_video_project_id,
      campaignId: row.campaign_id,
      caption: row.caption,
      platforms: row.platforms,
      scheduledAt: row.scheduled_at,
      status: row.status,
      platformResults: row.platform_results,
      lastAttemptAt: row.last_attempt_at,
      error: row.error,
      createdAt: row.created_at,
    })),
  });
}

/** Queue a real Studio design or video project to be posted at a real future time. */
export async function POST(req: Request) {
  const limited = builderRateLimit(req);
  if (limited) return limited;
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const workspace = await loadActiveWorkspaceScope(supabase, user.id);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = createScheduledPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid scheduled post." }, { status: 400 });
  }

  // The referenced asset must belong to this same workspace — never let a caller
  // schedule a post for a design/video it cannot otherwise edit.
  if (parsed.data.studioDesignId) {
    let assetQuery = supabase.from("create_designs").select("id").eq("id", parsed.data.studioDesignId);
    assetQuery = workspace.activeBusinessId ? assetQuery.eq("business_id", workspace.activeBusinessId) : assetQuery.is("business_id", null).eq("owner_id", user.id);
    const { data: asset } = await assetQuery.maybeSingle();
    if (!asset) return NextResponse.json({ error: "Design not found in this Kebu space." }, { status: 404 });
  } else if (parsed.data.studioVideoProjectId) {
    let assetQuery = supabase.from("studio_video_projects").select("id").eq("id", parsed.data.studioVideoProjectId);
    assetQuery = workspace.activeBusinessId ? assetQuery.eq("business_id", workspace.activeBusinessId) : assetQuery.is("business_id", null).eq("owner_id", user.id);
    const { data: asset } = await assetQuery.maybeSingle();
    if (!asset) return NextResponse.json({ error: "Video project not found in this Kebu space." }, { status: 404 });
  }

  if (parsed.data.campaignId) {
    let campaignQuery = supabase.from("studio_campaign_projects").select("id").eq("id", parsed.data.campaignId);
    campaignQuery = workspace.activeBusinessId ? campaignQuery.eq("business_id", workspace.activeBusinessId) : campaignQuery.is("business_id", null).eq("owner_id", user.id);
    const { data: campaign, error: campaignErr } = await campaignQuery.maybeSingle();
    if (campaignErr && !campaignErr.message.includes("does not exist")) {
      return NextResponse.json({ error: "Could not verify this campaign." }, { status: 500 });
    }
    if (!campaignErr && !campaign) {
      return NextResponse.json({ error: "Campaign not found in this Kebu space." }, { status: 404 });
    }
  }

  const { data, error } = await supabase
    .from("scheduled_posts")
    .insert({
      owner_id: user.id,
      business_id: workspace.activeBusinessId,
      studio_design_id: parsed.data.studioDesignId ?? null,
      studio_video_project_id: parsed.data.studioVideoProjectId ?? null,
      campaign_id: parsed.data.campaignId ?? null,
      caption: parsed.data.caption,
      platforms: parsed.data.platforms,
      scheduled_at: parsed.data.scheduledAt,
      created_by: user.id,
    })
    .select("id, status, scheduled_at")
    .single();

  if (error) {
    return NextResponse.json(
      { error: error.message.includes("does not exist") ? "Content scheduling missing. Apply the latest migration." : sanitizeApiError(error.message) },
      { status: error.message.includes("does not exist") ? 503 : 400 },
    );
  }

  return NextResponse.json({ post: { id: data.id, status: data.status, scheduledAt: data.scheduled_at } }, { status: 201 });
}
