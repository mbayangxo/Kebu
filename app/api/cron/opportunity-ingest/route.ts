import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireCronSecret } from "@/lib/api-guard";
import { recordPlatformCronRun } from "@/lib/platform/cron-runs";
import { buildDailyIngestRows, selectDailyIngestCandidates } from "@/lib/opportunity/daily-ingest";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Cron — intended to run once per day. NOT yet scheduled in vercel.json;
 * activating the schedule is a separate decision for the founder (same
 * precedent as the cart-abandonment cron).
 *
 * Adds real grants/scholarships/competitions to the live `opportunities`
 * table. The source is the curated, researched `lib/data/sample-opportunities.ts`
 * dataset (212 real programs with real source URLs/organizations) — see
 * `selectDailyIngestCandidates` for the exact selection rule. This is NOT a
 * live web scraper: no external grant registry is reachable from this
 * environment, and nothing here invents a program, deadline, or amount.
 * Re-running is idempotent (upsert on id) and safe to call daily — it keeps
 * every matching curated program present and refreshes `ingested_at`.
 */
export async function GET(req: NextRequest) {
  const denied = requireCronSecret(req);
  if (denied) return denied;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey || supabaseUrl.includes("placeholder")) {
    return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const startedAt = new Date();

  const candidates = selectDailyIngestCandidates();
  const rows = buildDailyIngestRows(candidates);

  let upserted = 0;
  const errors: string[] = [];

  try {
    const BATCH = 50;
    for (let i = 0; i < rows.length; i += BATCH) {
      const batch = rows.slice(i, i + BATCH);
      const { error } = await supabase.from("opportunities").upsert(batch, { onConflict: "id" });
      if (error) errors.push(sanitizeApiError(error.message));
      else upserted += batch.length;
    }

    await recordPlatformCronRun(supabase, {
      jobName: "opportunity-ingest",
      status: errors.length > 0 ? (upserted > 0 ? "partial" : "error") : "ok",
      startedAt,
      summary: { candidates: candidates.length, upserted, errorCount: errors.length },
      errorMessage: errors[0] ?? null,
    });
  } catch (err) {
    const message = sanitizeApiError(
      err instanceof Error ? err.message : String(err),
      "Opportunity ingest cron failed.",
    );
    await recordPlatformCronRun(supabase, {
      jobName: "opportunity-ingest",
      status: "error",
      startedAt,
      summary: { candidates: candidates.length, upserted },
      errorMessage: message,
    });
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }

  return NextResponse.json({
    ok: errors.length === 0,
    candidates: candidates.length,
    upserted,
    errors,
    note:
      "Source: lib/data/sample-opportunities.ts (curated, real programs with source URLs). Not a live external scraper.",
  });
}
