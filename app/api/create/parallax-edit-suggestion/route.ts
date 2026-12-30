import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { nativeParallaxSchema } from "@/lib/creative-core";
import { buildParallaxEditSystemPrompt, parallaxEditPatchSchema } from "@/lib/yande/parallax-edit";
import { yandeConfigured, yandeStructured } from "@/lib/yande/gateway";
import { isAiEnabledForCaller } from "@/lib/yande/ai-independence";

export const dynamic = "force-dynamic";

const payload = z.object({
  instruction: z.string().trim().min(1).max(300),
  parallax: nativeParallaxSchema.optional(),
});

/**
 * Yande's conversational-mutation slice for the Builder's native parallax capability — the
 * Builder analogue of /api/studio/canvas-edit-suggestion. Turns one plain-language instruction
 * ("make the background drift up slower and pin it for a bit") into a small, bounded patch for
 * the already-selected element's parallax settings the client sends. Stateless and read-only on
 * its own — it touches no project, no DB row; the client applies the returned patch through the
 * exact same `setParallax` op (and the exact same `nativeParallaxSchema` re-validation) every
 * other visual-editor parallax edit already uses. Signed-in and rate-limited only, since there is
 * no specific project's data to check access against here.
 */
export async function POST(req: Request) {
  const limited = builderRateLimit(req);
  if (limited) return limited;
  if (!yandeConfigured()) {
    return NextResponse.json({ error: "Yande is not connected to an AI provider in this environment." }, { status: 503 });
  }

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  const aiStatus = await isAiEnabledForCaller({ supabase, userId: user.id });
  if (!aiStatus.enabled) {
    return NextResponse.json({ error: "AI is turned off for your account." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = payload.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const systemPrompt = buildParallaxEditSystemPrompt(parsed.data.parallax, parsed.data.instruction);

  try {
    const { output } = await yandeStructured({
      feature: "parallax_edit_suggestion",
      userId: user.id,
      systemPrompt,
      schema: parallaxEditPatchSchema,
      data: { instruction: parsed.data.instruction, parallax: parsed.data.parallax },
      maxTokens: 300,
    });
    return NextResponse.json({ patch: output });
  } catch {
    return NextResponse.json({ error: "Yande couldn't suggest that parallax change right now. Try again in a moment." }, { status: 502 });
  }
}
