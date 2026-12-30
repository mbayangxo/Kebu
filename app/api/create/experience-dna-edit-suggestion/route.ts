import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { experienceDnaSchema } from "@/lib/create/experience-dna";
import { yandeConfigured } from "@/lib/yande/gateway";
import { suggestYandeCreativeEdit } from "@/lib/yande/creative-tools";
import "@/lib/yande/creative-tools-registry";

export const dynamic = "force-dynamic";

const payload = z.object({
  instruction: z.string().trim().min(1).max(300),
  dna: experienceDnaSchema,
});

/**
 * Yandé's conversational-mutation slice for a site's "Experience DNA" brief
 * (`lib/yande/experience-dna-edit.ts`) — sibling of ../parallax-edit-suggestion and
 * ../motion-edit-suggestion, same shape: stateless and read-only on its own. This route never
 * touches the real `project_experience_dna` row — the client sends its own already-loaded
 * in-memory draft, and the response's merged-and-revalidated draft is applied through the
 * exact same `change()` function every manual edit on `ExperienceDnaControls` already uses.
 * Nothing is persisted until the person's own, separate, already-authorized "Save site
 * direction" click — completely unchanged by this route's existence. Signed-in and
 * rate-limited only, since this route needs no specific project's data to check access against:
 * it only reasons about the draft object the client already holds.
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
    const result = await suggestYandeCreativeEdit({ capability: "experience_dna", userId: user.id, state: parsed.data.dna, instruction: parsed.data.instruction });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 422 });
    return NextResponse.json({ dna: result.state });
  } catch {
    return NextResponse.json({ error: "Yande couldn't suggest that change right now. Try again in a moment." }, { status: 502 });
  }
}
