import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { buildCanvasEditSystemPrompt, canvasEditPatchSchema } from "@/lib/yande/canvas-edit";
import { yandeConfigured, yandeStructured } from "@/lib/yande/gateway";
import { isAiEnabledForCaller } from "@/lib/yande/ai-independence";

export const dynamic = "force-dynamic";

const layerSchema = z.object({
  type: z.string().trim().min(1).max(40),
  name: z.string().trim().max(80).default("Layer"),
  text: z.string().max(500).optional(),
  fontSize: z.number().min(8).max(200).optional(),
  color: z.string().trim().max(40).optional(),
  fill: z.string().trim().max(40).optional(),
  opacity: z.number().min(0).max(1).default(1),
  rotation: z.number().min(-360).max(360).default(0),
  textAlign: z.enum(["left", "center", "right"]).optional(),
});

const payload = z.object({
  instruction: z.string().trim().min(1).max(300),
  layer: layerSchema,
});

/**
 * Yande's first conversational-mutation slice: turn one plain-language
 * instruction into a small, bounded patch for the already-selected
 * Studio canvas layer the client sends. Stateless and read-only on its
 * own — it touches no design, no DB row, no storage; the client applies
 * the returned patch through the exact same commit path (patchLayerInPage
 * → the editor's own onChangeDoc/persist) every other edit already uses.
 * Signed-in and rate-limited only, since there is no specific design's
 * data to check access against here.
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

  const systemPrompt = buildCanvasEditSystemPrompt(parsed.data.layer, parsed.data.instruction);

  try {
    const { output } = await yandeStructured({
      feature: "canvas_edit_suggestion",
      userId: user.id,
      systemPrompt,
      schema: canvasEditPatchSchema,
      data: { instruction: parsed.data.instruction, layer: parsed.data.layer },
      maxTokens: 300,
    });
    return NextResponse.json({ patch: output });
  } catch {
    return NextResponse.json({ error: "Yande couldn't suggest that edit right now. Try again in a moment." }, { status: 502 });
  }
}
