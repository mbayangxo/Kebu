import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { canvasLayerSchema } from "@/lib/studio/canvas-document";
import { yandeConfigured } from "@/lib/yande/gateway";
import { suggestYandeCreativeEdit } from "@/lib/yande/creative-tools";
import "@/lib/yande/creative-tools-registry";
import { isAiEnabledForCaller } from "@/lib/yande/ai-independence";

export const dynamic = "force-dynamic";

const payload = z.object({
  instruction: z.string().trim().min(1).max(300),
  // The real, full layer schema — not a hand-rolled narrow subset — so the
  // server can merge-and-revalidate Yandé's suggestion against the exact
  // same schema the visual editor already enforces (see
  // docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md §1 for the asymmetry this
  // closes). The prompt itself still only mentions the small, bounded set
  // of fields Yandé may change (buildCanvasEditSystemPrompt reads only
  // those) — sending the full layer does not widen what Yandé is asked to
  // touch, only what the server can correctly validate.
  layer: canvasLayerSchema,
});

/**
 * Yande's first conversational-mutation slice: turn one plain-language
 * instruction into a small, bounded patch for the already-selected
 * Studio canvas layer the client sends. Stateless and read-only on its
 * own — it touches no design, no DB row, no storage; the client applies
 * the returned, already-merged-and-validated layer through the exact same
 * commit path (patchLayerInPage → the editor's own onChangeDoc/persist)
 * every other edit already uses. Signed-in and rate-limited only, since
 * there is no specific design's data to check access against here.
 *
 * Routes through the shared Yandé creative-tool interface
 * (lib/yande/creative-tools.ts, ledger D32 / queue #15) instead of calling
 * the AI gateway directly — this route's own job is now only its HTTP
 * contract; the prompt-building, structured-output call, and merge-and-
 * revalidate step are the one shared mechanism every registered
 * capability now uses. The recorded AI-usage feature tag
 * ("canvas_edit_suggestion") is unchanged.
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

  const aiStatus = await isAiEnabledForCaller({ supabase, userId: user.id, requireConfirmedPreference: true });
  if (!aiStatus.enabled) {
    return NextResponse.json({ error: "Check your account’s AI setting before requesting a suggestion." }, { status: 403 });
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

  try {
    const result = await suggestYandeCreativeEdit({ capability: "canvas", userId: user.id, state: parsed.data.layer, instruction: parsed.data.instruction });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 422 });
    return NextResponse.json({ layer: result.state });
  } catch {
    return NextResponse.json({ error: "Yande couldn't suggest that edit right now. Try again in a moment." }, { status: 502 });
  }
}
