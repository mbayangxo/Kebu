import { NextResponse, type NextRequest } from "next/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { aiRateLimit } from "@/lib/api-guard";
import {
  generateStudioMagazineWithAi,
  studioMagazineBriefSchema,
} from "@/lib/studio/ai-magazine";
import { assertAiGenerationAllowance } from "@/lib/billing/ai-metering";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

/**
 * Prompt -> one editable, multi-page magazine or catalog (Studio D's last
 * open category — docs/KEBU_COMPLETION_REGISTRY.md §25/§27).
 *
 * Catalog mode's product list (name/price/photo) is supplied directly in
 * the request body by the caller — this route does no product lookup of
 * its own, so it inherits whatever authorization already governed the
 * owner's own product listing UI, rather than re-implementing a second
 * ownership check against project_products here.
 *
 * Writes a real `create_designs` row with `design_type: "magazine"` — the
 * same table every other generator this session writes to. Metered under
 * the existing `studio_generate` action, same reasoning as the deck,
 * video and moodboard generators.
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

  const parsed = studioMagazineBriefSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the magazine brief." },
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

  const generated = await generateStudioMagazineWithAi(parsed.data, user.id);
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
      design_type: "magazine",
      title: generated.title,
      canvas: generated.canvas,
    })
    .select("id, title, design_type, canvas, created_at, updated_at")
    .single();

  if (insertError || !design) {
    return NextResponse.json(
      { error: sanitizeApiError(insertError?.message, "Could not save the generated magazine.") },
      { status: 500 },
    );
  }

  return NextResponse.json({
    design,
    usedAi: generated.usedAi,
    fallback: Boolean(generated.fallback),
  });
}
