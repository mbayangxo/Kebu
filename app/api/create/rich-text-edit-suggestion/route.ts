import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { richRunsSchema } from "@/lib/creative-core";
import { yandeConfigured } from "@/lib/yande/gateway";
import { suggestYandeCreativeEdit } from "@/lib/yande/creative-tools";
import "@/lib/yande/creative-tools-registry";

export const dynamic = "force-dynamic";

const payload = z.object({
  instruction: z.string().trim().min(1).max(300),
  text: z.string().max(5000),
  runs: richRunsSchema.optional(),
});

/**
 * Yandé's conversational-mutation slice for Kebu Code's native rich-text FORMATTING
 * (`lib/yande/rich-text-edit.ts`) — sibling of ../parallax-edit-suggestion and
 * ../motion-edit-suggestion, same shape: stateless and read-only on its own (no project, no DB
 * row — the client sends the already-selected element's real current text and formatting runs;
 * the response's `runs` are already merged, re-validated, and — critically — guaranteed to join
 * back to the EXACT same text the client sent, never a rewritten one). The client applies the
 * result through the exact same `fields()`/`primitivePropertyOperations` path every other
 * visual-editor format click already uses. Signed-in and rate-limited only.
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
  // The runs sent must actually join back to the real text sent alongside them — the same
  // real-text invariant applyRichTextEditPatch itself enforces, checked here too before this
  // untrusted client input is ever handed to the model as "the real current state."
  if (parsed.data.runs && parsed.data.runs.map(r => r.text).join("") !== parsed.data.text) {
    return NextResponse.json({ error: "The sent formatting doesn't match the sent text." }, { status: 400 });
  }

  try {
    const result = await suggestYandeCreativeEdit({
      capability: "rich_text",
      userId: user.id,
      state: { text: parsed.data.text, runs: parsed.data.runs },
      instruction: parsed.data.instruction,
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 422 });
    return NextResponse.json({ runs: result.state.runs });
  } catch {
    return NextResponse.json({ error: "Yande couldn't suggest that formatting right now. Try again in a moment." }, { status: 502 });
  }
}
