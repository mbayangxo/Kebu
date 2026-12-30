import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { yandeConfigured } from "@/lib/yande/gateway";
import { suggestYandeCreativeEdit } from "@/lib/yande/creative-tools";
import "@/lib/yande/creative-tools-registry";

export const dynamic = "force-dynamic";

const profileSummary = z.object({ id: z.string().min(1).max(100), name: z.string().min(1).max(200) });
const payload = z.object({
  instruction: z.string().trim().min(1).max(300),
  profiles: z.array(profileSummary).max(200),
});

/**
 * Yandé's conversational-mutation slice for picking WHICH of a person's own real saved Brand
 * Brain profiles to apply (`lib/yande/brand-brain-select.ts`) — sibling of
 * ../preset-apply-suggestion, same selection shape. Stateless and read-only on its own: it never
 * reads or writes the real Brand Brain storage, since the client already has its own real list
 * from `/api/studio/brand-brain` and sends only {id, name} here, never full profiles. The
 * response names which real id (if any) was chosen; the client resolves it against its own
 * already-fetched list and applies it through the exact same `brandBrainApplication`/`apply()`
 * path a manual selection already uses — including that function's own real freshness re-check
 * against the live server before committing. Signed-in and rate-limited only.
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
      capability: "brand_brain_apply",
      userId: user.id,
      state: { profiles: parsed.data.profiles, chosenId: null },
      instruction: parsed.data.instruction,
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 422 });
    return NextResponse.json({ chosenId: result.state.chosenId });
  } catch {
    return NextResponse.json({ error: "Yande couldn't choose a profile right now. Try again in a moment." }, { status: 502 });
  }
}
