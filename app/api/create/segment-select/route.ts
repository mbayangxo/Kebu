import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { selectSegmentationMode } from "@/lib/yande/segment-select";
import { yandeConfigured } from "@/lib/yande/gateway";

export const dynamic = "force-dynamic";

const payload = z.object({
  instruction: z.string().trim().min(1).max(300),
  hasCandidatePoint: z.boolean(),
  mainSubjectIsPerson: z.boolean(),
});

/**
 * Yandé's D32 tool-access entry point for the Segmentation and Matting Engine (ledger D36).
 * Stateless, read-only on its own — it touches no project, no photo, no DB row; it only decides
 * which real segmentation tool (/api/create/segment, mode "portrait"/"point", or
 * /api/create/segment/salient) a plain-language instruction calls for. Signed-in and rate-limited
 * only, same discipline as /api/create/parallax-edit-suggestion.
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
    const selection = await selectSegmentationMode({ userId: user.id, ...parsed.data });
    return NextResponse.json({ selection });
  } catch {
    return NextResponse.json({ error: "Yande could not choose a segmentation tool for that instruction." }, { status: 502 });
  }
}
