import { NextResponse, type NextRequest } from "next/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { aiRateLimit } from "@/lib/api-guard";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import {
  generateStudioVideoWithAi,
  studioVideoBriefSchema,
} from "@/lib/studio/ai-video";
import { VIDEO_ASPECT_PRESETS } from "@/lib/studio/composition";
import { assertAiGenerationAllowance } from "@/lib/billing/ai-metering";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

/**
 * Prompt -> one editable, multi-scene Studio video project (H5).
 *
 * Writes a real `studio_video_projects` row — the exact table and shape
 * `/api/studio/video` already writes — with `edit_mode: "storyboard"` and a
 * real multi-track composition (background + caption clips per scene, no
 * fabricated footage). Opens in the ordinary Studio video editor. Metered
 * under the existing `studio_generate` AI action for the same reason the
 * presentation generator is: `account_ai_usage_events` hard-checks the
 * action against a fixed SQL list, and adding a dedicated category is a
 * real, separate, un-started migration.
 */
export async function POST(req: NextRequest) {
  const originError = assertSameOriginMutation(req);
  if (originError) return originError;
  const limited = aiRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const parsed = studioVideoBriefSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Describe the video in a short sentence (min 8 characters)." },
      { status: 400 },
    );
  }

  const meter = await assertAiGenerationAllowance(
    supabase,
    user.id,
    process.env.ANTHROPIC_API_KEY?.trim() ? { action: "studio_generate" } : undefined,
  );
  if (!meter.ok) {
    return NextResponse.json(
      {
        error: meter.error,
        upgradeHint: meter.upgradeHint,
        aiUsage: meter.meter
          ? { used: meter.meter.used, limit: meter.meter.limit, remaining: meter.meter.remaining }
          : undefined,
      },
      { status: meter.status },
    );
  }

  const generated = await generateStudioVideoWithAi(parsed.data, user.id);
  if (!generated.ok) {
    return NextResponse.json(
      {
        error: `${generated.error}${process.env.ANTHROPIC_API_KEY ? " One AI attempt was reserved; retrying may use another allowance." : ""}`,
      },
      { status: 400 },
    );
  }

  const workspace = await loadActiveWorkspaceScope(supabase, user.id);
  const preset = VIDEO_ASPECT_PRESETS.find((p) => p.id === parsed.data.aspect) ?? VIDEO_ASPECT_PRESETS[0]!;

  const { data: project, error: insertError } = await supabase
    .from("studio_video_projects")
    .insert({
      owner_id: user.id,
      title: generated.title,
      width: generated.composition.width ?? preset.width,
      height: generated.composition.height ?? preset.height,
      frame_rate: generated.composition.frameRate,
      edit_mode: generated.composition.editMode,
      composition: generated.composition,
      business_id: workspace.activeBusinessId,
      source_design_id: null,
    })
    .select("id, title, width, height, frame_rate, edit_mode, business_id, created_at, updated_at")
    .single();

  if (insertError || !project) {
    return NextResponse.json(
      { error: sanitizeApiError(insertError?.message, "Could not save the generated video project.") },
      { status: 500 },
    );
  }

  return NextResponse.json({
    project,
    usedAi: generated.usedAi,
    fallback: Boolean(generated.fallback),
  });
}
