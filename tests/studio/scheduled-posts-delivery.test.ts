import { describe, expect, test } from "vitest";
import {
  attemptPlatformDelivery,
  summarizePlatformResults,
  createScheduledPostSchema,
  scheduledPostPlatformsSchema,
} from "@/lib/studio/scheduled-posts";

describe("Studio scheduled posts — honest delivery boundary", () => {
  test("every platform reports no_connected_account — never a fabricated posted", () => {
    for (const platform of ["instagram", "facebook", "tiktok"] as const) {
      const result = attemptPlatformDelivery(platform, { caption: "Hello", mediaUrl: null });
      expect(result.status).toBe("no_connected_account");
      expect(result.error).toMatch(/no connected/i);
    }
  });

  test("summarizePlatformResults never reports posted/partially_posted when nothing actually posted", () => {
    const results = {
      instagram: { status: "no_connected_account" as const, attemptedAt: "2026-01-01T00:00:00Z" },
      facebook: { status: "no_connected_account" as const, attemptedAt: "2026-01-01T00:00:00Z" },
    };
    expect(summarizePlatformResults(results)).toBe("failed");
  });

  test("summarizePlatformResults reports partially_posted only when at least one real success exists", () => {
    const results = {
      instagram: { status: "posted" as const, attemptedAt: "2026-01-01T00:00:00Z" },
      facebook: { status: "no_connected_account" as const, attemptedAt: "2026-01-01T00:00:00Z" },
    };
    expect(summarizePlatformResults(results)).toBe("partially_posted");
  });

  test("createScheduledPostSchema requires exactly one asset", () => {
    const future = new Date(Date.now() + 3600_000).toISOString();
    expect(
      createScheduledPostSchema.safeParse({
        studioDesignId: "11111111-1111-4111-8111-111111111111",
        studioVideoProjectId: "22222222-2222-4222-8222-222222222222",
        platforms: ["instagram"],
        scheduledAt: future,
      }).success,
    ).toBe(false);
    expect(
      createScheduledPostSchema.safeParse({
        platforms: ["instagram"],
        scheduledAt: future,
      }).success,
    ).toBe(false);
    expect(
      createScheduledPostSchema.safeParse({
        studioDesignId: "11111111-1111-4111-8111-111111111111",
        platforms: ["instagram"],
        scheduledAt: future,
      }).success,
    ).toBe(true);
  });

  test("createScheduledPostSchema rejects a past scheduled time", () => {
    const past = new Date(Date.now() - 3600_000).toISOString();
    expect(
      createScheduledPostSchema.safeParse({
        studioDesignId: "11111111-1111-4111-8111-111111111111",
        platforms: ["instagram"],
        scheduledAt: past,
      }).success,
    ).toBe(false);
  });

  test("scheduledPostPlatformsSchema rejects an unsupported platform", () => {
    expect(scheduledPostPlatformsSchema.safeParse(["twitter"]).success).toBe(false);
    expect(scheduledPostPlatformsSchema.safeParse(["instagram", "instagram"]).success && scheduledPostPlatformsSchema.parse(["instagram", "instagram"])).toEqual(["instagram"]);
  });
});
