import { NextResponse, type NextRequest } from "next/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { aiRateLimit } from "@/lib/api-guard";
import {
  generateStudioMoodboardWithAi,
  studioMoodboardBriefSchema,
} from "@/lib/studio/ai-moodboard";
import { assertAiGenerationAllowance } from "@/lib/billing/ai-metering";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

/**
 * Prompt -> one editable moodboard (Studio D: "moodboards and creative
 * concepts" — confirmed genuinely missing, docs/KEBU_COMPLETION_REGISTRY.md
 * §25/§26).
 *
 * Writes a real `create_designs` row with `design_type: "moodboard"` — the
 * exact table/shape the deck and campaign generators already write to, so
 * it opens in the ordinary Studio editor with no new storage or editor
 * code. Metered under the existing `studio_generate` action, same
 * reasoning as the deck and video generators.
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

  const parsed = studioMoodboardBriefSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Describe the moodboard in a short sentence (min 8 characters)." },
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

  const generated = await generateStudioMoodboardWithAi(parsed.data, user.id);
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
      design_type: "moodboard",
      title: generated.title,
      canvas: generated.canvas,
    })
    .select("id, title, design_type, canvas, created_at, updated_at")
    .single();

  if (insertError || !design) {
    return NextResponse.json(
      { error: sanitizeApiError(insertError?.message, "Could not save the generated moodboard.") },
      { status: 500 },
    );
  }

  return NextResponse.json({
    design,
    usedAi: generated.usedAi,
    fallback: Boolean(generated.fallback),
  });
}
