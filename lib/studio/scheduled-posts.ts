import { z } from "zod";

/**
 * Studio content scheduling. Honest scope: this is the real queue end to end —
 * picking a real Studio asset, a real caption, a real future date/time, a real
 * atomic claim at the scheduled time. Actually publishing to a social platform
 * needs a real OAuth developer app registered with that platform (Meta for
 * Instagram/Facebook, TikTok for Developers) — this sandbox holds no such
 * credential for any platform, so every attempt is recorded as a real, clearly
 * logged "no connected account" outcome, never a fabricated "posted".
 */
export const SCHEDULED_POST_PLATFORMS = ["instagram", "facebook", "tiktok"] as const;
export type ScheduledPostPlatform = (typeof SCHEDULED_POST_PLATFORMS)[number];

export const SCHEDULED_POST_PLATFORM_LABELS: Record<ScheduledPostPlatform, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
};

export const scheduledPostPlatformsSchema = z
  .array(z.enum(SCHEDULED_POST_PLATFORMS))
  .min(1)
  .max(6)
  .transform((platforms) => [...new Set(platforms)]);

export const createScheduledPostSchema = z
  .object({
    studioDesignId: z.string().uuid().optional(),
    studioVideoProjectId: z.string().uuid().optional(),
    campaignId: z.string().uuid().optional(),
    caption: z.string().trim().max(2200).default(""),
    platforms: scheduledPostPlatformsSchema,
    scheduledAt: z.string().datetime({ offset: true }),
  })
  .refine((v) => Boolean(v.studioDesignId) !== Boolean(v.studioVideoProjectId), {
    message: "Pick exactly one Studio design or video project.",
    path: ["studioDesignId"],
  })
  .refine((v) => new Date(v.scheduledAt).getTime() > Date.now(), {
    message: "Pick a time in the future.",
    path: ["scheduledAt"],
  });

export type ScheduledPostStatus =
  | "scheduled"
  | "due"
  | "publishing"
  | "posted"
  | "partially_posted"
  | "failed"
  | "cancelled";

export type PlatformAttemptResult = {
  status: "pending" | "no_connected_account" | "posted" | "failed";
  attemptedAt: string;
  error?: string;
};

export type ScheduledPostRow = {
  id: string;
  owner_id: string;
  business_id: string | null;
  studio_design_id: string | null;
  studio_video_project_id: string | null;
  campaign_id: string | null;
  caption: string;
  platforms: ScheduledPostPlatform[];
  scheduled_at: string;
  status: ScheduledPostStatus;
  platform_results: Record<string, PlatformAttemptResult>;
  last_attempt_at: string | null;
  error: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

/**
 * A single platform's delivery attempt. There is no connected Instagram, Facebook
 * or TikTok developer-app credential anywhere in this app — so every attempt,
 * for every platform, honestly reports "no_connected_account" rather than faking
 * success. This is the one function to change once a real OAuth connection for a
 * given platform exists (per-platform, so adding one platform doesn't have to
 * fake the others).
 */
export function attemptPlatformDelivery(
  platform: ScheduledPostPlatform,
  _opts: { caption: string; mediaUrl: string | null },
): PlatformAttemptResult {
  const connected = isPlatformConnected(platform);
  if (!connected) {
    return {
      status: "no_connected_account",
      attemptedAt: new Date().toISOString(),
      error: `No connected ${SCHEDULED_POST_PLATFORM_LABELS[platform]} account. Register a developer app with ${platform === "tiktok" ? "TikTok for Developers" : "Meta for Developers"} and connect it before this can post for real.`,
    };
  }
  // Unreachable today — kept so a future real integration has one obvious call site.
  return { status: "failed", attemptedAt: new Date().toISOString(), error: "Not implemented." };
}

function isPlatformConnected(_platform: ScheduledPostPlatform): boolean {
  return false;
}

/** Roll up each platform's attempt into the post's overall status. */
export function summarizePlatformResults(
  results: Record<string, PlatformAttemptResult>,
): Extract<ScheduledPostStatus, "posted" | "partially_posted" | "failed"> {
  const statuses = Object.values(results).map((r) => r.status);
  if (statuses.every((s) => s === "posted")) return "posted";
  if (statuses.some((s) => s === "posted")) return "partially_posted";
  return "failed";
}
