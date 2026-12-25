import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { interactionActionSchema } from "@/lib/creative-core";
import { yandeConfigured } from "@/lib/yande/gateway";
import { suggestYandeCreativeEdit } from "@/lib/yande/creative-tools";
import type { InteractionActionEditState } from "@/lib/yande/interaction-action-edit";
import "@/lib/yande/creative-tools-registry";

export const dynamic = "force-dynamic";

const payload = z.object({
  instruction: z.string().trim().min(1).max(300),
  interactionAction: interactionActionSchema.optional(),
  // Real elements this click action could target, exactly as the manual
  // editor's own dropdown already lists them (see
  // app/components/create/kcd/interaction-action-controls.tsx) — grounding
  // Yandé's suggestion in real page content, never an invented id.
  availableTargets: z.array(z.object({ id: z.string().trim().min(1).max(100), type: z.string().trim().min(1).max(40) })).max(200),
});

/**
 * Yandé's conversational-mutation slice for the Builder's native click-
 * interaction-action capability — the first genuinely NEW capability wired
 * through the shared Yandé creative-tool interface (lib/yande/creative-tools.ts,
 * ledger D32 / queue #15), after parallax and canvas layer (both of which
 * already existed). Turns one plain-language instruction ("make clicking
 * this scroll to the contact section") into a small, bounded patch for the
 * already-selected element's click action, grounded in the real elements
 * on the page it could target. Stateless and read-only on its own — it
 * touches no project, no DB row; the client applies the returned,
 * already-merged-and-validated action through the exact same
 * `setInteractionAction` op every other visual-editor edit already uses.
 * Signed-in and rate-limited only, since there is no specific project's
 * data to check access against here (same as parallax/canvas-edit).
 */
export async function POST(req: Request) {
  const limited = builderRateLimit(req);
  if (limited) return limited;
  if (!yandeConfigured()) {
    return NextResponse.json({ error: "Yande is not connected to an AI provider in this environment." }, { status: 503 });
  }

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { user } = auth;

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

  const state: InteractionActionEditState = { current: parsed.data.interactionAction, availableTargets: parsed.data.availableTargets };
  try {
    const result = await suggestYandeCreativeEdit({ capability: "interaction_action", userId: user.id, state, instruction: parsed.data.instruction });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 422 });
    return NextResponse.json({ interactionAction: result.state.current });
  } catch {
    return NextResponse.json({ error: "Yande couldn't suggest that change right now. Try again in a moment." }, { status: 502 });
  }
}
