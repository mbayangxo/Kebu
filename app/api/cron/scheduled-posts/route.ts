import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireCronSecret } from "@/lib/api-guard";
import { recordPlatformCronRun } from "@/lib/platform/cron-runs";
import { attemptPlatformDelivery, summarizePlatformResults, type PlatformAttemptResult, type ScheduledPostPlatform } from "@/lib/studio/scheduled-posts";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Cron — NOT yet activated in vercel.json (flagged as a separate decision, same as
 * the cart-abandonment precedent). Claims every scheduled_posts row whose scheduled_at
 * has passed (atomically — claim_due_scheduled_posts, FOR UPDATE SKIP LOCKED, so two
 * overlapping runs never double-send one post), then attempts delivery per platform.
 *
 * Honest: no Instagram/Facebook/TikTok developer-app credential exists anywhere in
 * this app, so every attempt records a real "no_connected_account" outcome — never a
 * fabricated "posted". See lib/studio/scheduled-posts.ts#attemptPlatformDelivery for
 * the one call site a future real integration replaces.
 */
export async function GET(req: NextRequest) {
  const denied = requireCronSecret(req);
  if (denied) return denied;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
  }
  const supabase = createClient(supabaseUrl, serviceKey);
  const startedAt = new Date();

  let claimed: { id: string; caption: string; platforms: ScheduledPostPlatform[] }[] = [];
  try {
    const { data, error } = await supabase.rpc("claim_due_scheduled_posts", { p_limit: 25 });
    if (error) throw new Error(sanitizeApiError(error.message));
    claimed = (data ?? []) as typeof claimed;
  } catch (err) {
    const message = sanitizeApiError(
      err instanceof Error ? err.message : undefined,
      "Could not claim due scheduled posts.",
    );
    await recordPlatformCronRun(supabase, { jobName: "scheduled-posts", status: "error", startedAt, errorMessage: message });
    return NextResponse.json({ error: message }, { status: 500 });
  }

  if (!claimed.length) {
    await recordPlatformCronRun(supabase, { jobName: "scheduled-posts", status: "ok", startedAt, summary: { attempted: 0 } });
    return NextResponse.json({ ok: true, attempted: 0 });
  }

  let posted = 0;
  let partiallyPosted = 0;
  let failed = 0;
  let errored = 0;

  for (const post of claimed) {
    try {
      const platformResults: Record<string, PlatformAttemptResult> = {};
      for (const platform of post.platforms) {
        platformResults[platform] = attemptPlatformDelivery(platform, { caption: post.caption, mediaUrl: null });
      }
      const status = summarizePlatformResults(platformResults);
      if (status === "posted") posted += 1;
      else if (status === "partially_posted") partiallyPosted += 1;
      else failed += 1;

      const errorSummary =
        status === "posted"
          ? null
          : Object.entries(platformResults)
              .filter(([, r]) => r.status !== "posted")
              .map(([platform, r]) => `${platform}: ${r.error ?? r.status}`)
              .join(" · ");

      await supabase
        .from("scheduled_posts")
        .update({
          status,
          platform_results: platformResults,
          last_attempt_at: new Date().toISOString(),
          error: errorSummary,
        })
        .eq("id", post.id);
    } catch {
      errored += 1;
      try {
        await supabase
          .from("scheduled_posts")
          .update({ status: "failed", last_attempt_at: new Date().toISOString(), error: "Delivery attempt crashed unexpectedly." })
          .eq("id", post.id);
      } catch {
        /* best effort — the cron run summary below still records this as errored */
      }
    }
  }

  await recordPlatformCronRun(supabase, {
    jobName: "scheduled-posts",
    status: errored ? "partial" : "ok",
    startedAt,
    summary: { attempted: claimed.length, posted, partiallyPosted, failed, errored },
  });

  return NextResponse.json({ ok: true, attempted: claimed.length, posted, partiallyPosted, failed, errored });
}
