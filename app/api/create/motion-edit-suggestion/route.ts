import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { nativeMotionSchema } from "@/lib/creative-core";
import { yandeConfigured } from "@/lib/yande/gateway";
import { suggestYandeCreativeEdit } from "@/lib/yande/creative-tools";
import "@/lib/yande/creative-tools-registry";

export const dynamic = "force-dynamic";

const payload = z.object({
  instruction: z.string().trim().min(1).max(300),
  motion: nativeMotionSchema.optional(),
});

/**
 * Yandé's conversational-mutation slice for Kebu Code's native entrance/ambient animation
 * (`lib/yande/motion-edit.ts`) — sibling of ../parallax-edit-suggestion/route.ts, same shape:
 * stateless and read-only on its own (no project, no DB row — the client sends the
 * already-selected element's current motion settings and applies the returned, already-
 * merged-and-validated result through the exact same `setMotion` op every other visual-editor
 * motion edit already uses). Signed-in and rate-limited only.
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
    const result = await suggestYandeCreativeEdit({ capability: "motion", userId: user.id, state: parsed.data.motion, instruction: parsed.data.instruction });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 422 });
    return NextResponse.json({ motion: result.state });
  } catch {
    return NextResponse.json({ error: "Yande couldn't suggest that animation change right now. Try again in a moment." }, { status: 502 });
  }
}
