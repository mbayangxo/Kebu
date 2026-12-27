import { NextRequest, NextResponse } from "next/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { aiRateLimit } from "@/lib/api-guard";
import {
  generateStudioPresentationWithAi,
  studioPresentationBriefSchema,
} from "@/lib/studio/ai-presentation";
import { assertAiGenerationAllowance } from "@/lib/billing/ai-metering";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

/**
 * Prompt -> one editable, multi-slide Studio deck.
 *
 * Reuses the exact `create_designs` / `studio_generation_runs` tables the
 * campaign generator (`/api/studio/generate`) already writes to — a deck is
 * just a `create_designs` row whose `design_type` is `pitch_deck_slide` and
 * whose `canvas.pages` holds one real page per slide, so it opens in the
 * ordinary Studio editor with no new storage and no new editor code.
 *
 * Metered under the existing `studio_generate` AI action (same category as
 * the campaign generator) rather than a new action, since
 * `account_ai_usage_events` and `reserve_account_ai_generation` both
 * hard-check the action against a fixed list — adding a dedicated
 * `studio_presentation_generate` category is a real but separate migration,
 * not required for this slice to be honestly metered.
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

  const parsed = studioPresentationBriefSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Describe the presentation in a short sentence (min 8 characters)." },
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

  const generated = await generateStudioPresentationWithAi(parsed.data, user.id);
  if (!generated.ok) {
    return NextResponse.json(
      {
        error: `${generated.error}${process.env.ANTHROPIC_API_KEY ? " One AI attempt was reserved; retrying may use another allowance." : ""}`,
      },
      { status: 400 },
    );
  }

  const { data: design, error: insertError } = await supabase
    .from("create_designs")
    .insert({
      owner_id: user.id,
      business_id: null as string | null,
      design_type: "pitch_deck_slide",
      title: generated.title,
      canvas: generated.canvas,
    })
    .select("id, title, design_type, canvas, created_at, updated_at")
    .single();

  if (insertError || !design) {
    return NextResponse.json(
      { error: sanitizeApiError(insertError?.message, "Could not save the generated presentation.") },
      { status: 500 },
    );
  }

  const { data: run, error: runError } = await supabase
    .from("studio_generation_runs")
    .insert({
      owner_id: user.id,
      prompt: parsed.data.prompt,
      business_name: parsed.data.businessName ?? "",
      used_ai: generated.usedAi,
      fallback: Boolean(generated.fallback),
      design_ids: [design.id as string],
      meta: {
        kind: "presentation",
        slideCount: design.canvas?.pages?.length ?? 0,
        requestedSlideCount: parsed.data.slideCount,
        brand: {
          primaryColor: parsed.data.primaryColor ?? null,
          accentColor: parsed.data.accentColor ?? null,
          backgroundColor: parsed.data.backgroundColor ?? null,
        },
      },
    })
    .select("id, prompt, business_name, used_ai, fallback, design_ids, created_at")
    .single();

  if (runError) {
    return NextResponse.json({
      design,
      run: null,
      usedAi: generated.usedAi,
      fallback: Boolean(generated.fallback),
      historyWarning: runError.message?.includes("does not exist")
        ? "Presentation saved. Apply migration 070 to keep generation history."
        : "Presentation saved but history row failed.",
    });
  }

  return NextResponse.json({
    design,
    run,
    usedAi: generated.usedAi,
    fallback: Boolean(generated.fallback),
  });
}
