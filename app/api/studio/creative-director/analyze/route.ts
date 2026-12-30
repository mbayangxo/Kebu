import { z } from "zod";
import { builderRateLimit } from "@/lib/api-guard";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { BRAND_BRAIN_SELECT, brandBrainFromRow, compileBrandBrain } from "@/lib/create/brand-brain";
import { yandeConfigured, yandeStructured } from "@/lib/yande/gateway";
import { isAiEnabledForCaller } from "@/lib/yande/ai-independence";
import { buildInspirationBoardAnalysisPrompt, inspirationAnalysisSchema, taarReferenceSchema } from "@/lib/studio/taar-import";

const json = (data: object, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
async function read(req: Request): Promise<unknown> { try { return await req.json(); } catch { return null; } }

const payload = z.object({
  items: z.array(taarReferenceSchema).min(1).max(40),
  /** Ground the comparison in one of the caller's own real Brand Kits, if they have one. */
  brandKitId: z.uuid().nullable().optional(),
});

/**
 * Yandé analyzes a real inspiration board (TAAR imports and/or direct
 * uploads) — aesthetic characteristics, technique, a comparison against the
 * creator's real Brand Brain when one exists — and proposes a genuinely
 * original creative direction. "Do not simply reproduce reference designs"
 * is enforced in the prompt, not left to the model's discretion.
 */
export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  if (!yandeConfigured()) return json({ error: "Yande is not connected to an AI provider in this environment." }, 503);
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const parsed = payload.safeParse(await read(req));
  if (!parsed.success) return json({ error: "Provide at least one real reference or asset item." }, 400);

  const ai = await isAiEnabledForCaller({ supabase: auth.supabase, userId: auth.user.id, requireConfirmedPreference: true });
  if (!ai.enabled) return json({ error: "Confirm AI is enabled in Account settings to use Yandé." }, 403);

  let brandBrainConstraints: ReturnType<typeof compileBrandBrain>["constraints"] | null = null;
  if (parsed.data.brandKitId) {
    const { data } = await auth.supabase.from("business_brand_kits").select(BRAND_BRAIN_SELECT).eq("id", parsed.data.brandKitId).eq("owner_id", auth.user.id).maybeSingle();
    if (data) {
      try { brandBrainConstraints = compileBrandBrain(brandBrainFromRow(data as Record<string, unknown>).profile).constraints; } catch { /* a malformed saved profile never blocks analysis */ }
    }
  }

  const systemPrompt = buildInspirationBoardAnalysisPrompt({ itemCount: parsed.data.items.length, hasBrandBrain: brandBrainConstraints !== null });
  try {
    const { output } = await yandeStructured({
      feature: "studio_creative_director_inspiration_analysis",
      userId: auth.user.id,
      systemPrompt,
      schema: inspirationAnalysisSchema,
      data: { items: parsed.data.items, brandBrain: brandBrainConstraints },
      maxTokens: 2000,
    });
    return json({ analysis: output });
  } catch {
    return json({ error: "Yandé couldn't analyze this board right now. Try again in a moment." }, 502);
  }
}
