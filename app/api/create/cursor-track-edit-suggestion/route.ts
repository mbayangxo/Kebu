import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { nativeCursorTrackSchema } from "@/lib/creative-core";
import { buildCursorTrackEditSystemPrompt, cursorTrackEditPatchSchema } from "@/lib/yande/cursor-track-edit";
import { yandeConfigured, yandeStructured } from "@/lib/yande/gateway";

export const dynamic = "force-dynamic";

const payload = z.object({
  instruction: z.string().trim().min(1).max(300),
  track: nativeCursorTrackSchema.optional(),
});

/**
 * Yande's conversational-mutation slice for the Builder's native cursor-tracking ("eyes")
 * capability — the exact analogue of /api/create/parallax-edit-suggestion for the sibling
 * capability. Turns one plain-language instruction ("make it track the cursor more strongly, in
 * a smaller radius") into a small, bounded patch for the already-selected element's
 * cursor-tracking settings the client sends. Stateless and read-only on its own — it touches no
 * project, no DB row; the client applies the returned patch through the exact same
 * `setCursorTrack` op (and the exact same `nativeCursorTrackSchema` re-validation) every other
 * visual-editor cursor-tracking edit already uses. Signed-in and rate-limited only, since there
 * is no specific project's data to check access against here.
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

  const systemPrompt = buildCursorTrackEditSystemPrompt(parsed.data.track, parsed.data.instruction);

  try {
    const { output } = await yandeStructured({
      feature: "cursor_track_edit_suggestion",
      userId: user.id,
      systemPrompt,
      schema: cursorTrackEditPatchSchema,
      data: { instruction: parsed.data.instruction, track: parsed.data.track },
      maxTokens: 300,
    });
    return NextResponse.json({ patch: output });
  } catch {
    return NextResponse.json({ error: "Yande couldn't suggest that cursor-tracking change right now. Try again in a moment." }, { status: 502 });
  }
}
