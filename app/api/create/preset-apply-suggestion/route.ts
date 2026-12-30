import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { yandeConfigured } from "@/lib/yande/gateway";
import { suggestYandeCreativeEdit } from "@/lib/yande/creative-tools";
import "@/lib/yande/creative-tools-registry";

export const dynamic = "force-dynamic";

const presetSummary = z.object({ id: z.string().min(1).max(100), name: z.string().min(1).max(80), sourceType: z.string().min(1).max(40) });
const payload = z.object({
  instruction: z.string().trim().min(1).max(300),
  presets: z.array(presetSummary).max(200),
});

/**
 * Yandé's conversational-mutation slice for picking WHICH of a person's own real saved
 * presets to apply (`lib/yande/creative-preset-select.ts`) — a third capability shape (selection,
 * not a value patch or a creation). Stateless and read-only on its own: it never reads or writes
 * `/api/create/presets`' real storage, since the client already has its own real list from that
 * route and sends only {id, name, sourceType} here, never full payloads. The response names which
 * real id (if any) was chosen; the client resolves it against its own already-fetched list and
 * applies it through the exact same `applyCreativePresetOps` a manual selection already uses.
 * Signed-in and rate-limited only, since there is no specific project's data to check access
 * against here — picking a preset by id is meaningless without the client already holding it.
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

  try {
    const result = await suggestYandeCreativeEdit({
      capability: "preset_apply",
      userId: user.id,
      state: { presets: parsed.data.presets, chosenId: null },
      instruction: parsed.data.instruction,
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 422 });
    return NextResponse.json({ chosenId: result.state.chosenId });
  } catch {
    return NextResponse.json({ error: "Yande couldn't choose a preset right now. Try again in a moment." }, { status: 502 });
  }
}
