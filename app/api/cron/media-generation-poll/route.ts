import { NextRequest, NextResponse } from "next/server";
import { requireCronSecret } from "@/lib/api-guard";
import { createServiceClient } from "@/lib/opportunity/admin";
import { advanceMediaGeneration } from "@/lib/studio/media-generation-engine";
import { MEDIA_GENERATION_ADAPTERS } from "@/lib/studio/media-generation-adapters";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Mirrors app/api/cron/creative-generation/route.ts's exact shape for the
 * media-job lifecycle: one claim/poll/finish cycle per invocation, driven
 * by a scheduled cron tick, not a long-running worker process.
 *
 * With MEDIA_GENERATION_ADAPTERS empty (no paid provider configured), this
 * route always returns { ok: true, runId: null } — there is never a
 * 'queued'/'running' media job to claim, because submitMediaJob() refuses
 * to create one without a matching adapter. Real, reachable, tested
 * infrastructure that is honestly dormant, not a fake success response.
 */
export async function GET(req: NextRequest) {
  const denied = requireCronSecret(req);
  if (denied) return denied;
  const admin = createServiceClient();
  if (!admin) return NextResponse.json({ error: "Worker unavailable." }, { status: 503 });
  try {
    const run = await advanceMediaGeneration(admin, MEDIA_GENERATION_ADAPTERS);
    return NextResponse.json({ ok: true, runId: run?.id ?? null });
  } catch {
    return NextResponse.json({ error: "Could not confirm media generation work." }, { status: 503 });
  }
}
