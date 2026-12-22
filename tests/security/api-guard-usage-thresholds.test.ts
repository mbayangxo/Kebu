import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * First live consumer of lib/platform/usage-thresholds.ts's decideRequestAction:
 * lib/api-guard.ts's aiRateLimit now tightens its per-IP ceiling when the
 * (real, in-process) AI request volume this instance has handled crosses a
 * configured PLATFORM_AI_LOAD_CEILING. Each test gets a fresh module instance
 * (vi.resetModules) so the module-level window counter/bucket map never leaks
 * between cases — the same idiom tests/create/resolve-custom-domain.test.ts uses
 * for its own module-level cache.
 */

const originalCeiling = process.env.PLATFORM_AI_LOAD_CEILING;

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  if (originalCeiling === undefined) delete process.env.PLATFORM_AI_LOAD_CEILING;
  else process.env.PLATFORM_AI_LOAD_CEILING = originalCeiling;
});

function aiRequest(ip: string) {
  return new Request("https://kebu.example/api/ai", {
    headers: { "x-forwarded-for": ip },
  }) as unknown as import("next/server").NextRequest;
}

describe("platformAiUsagePercent (pure)", () => {
  it("is always 0 when no ceiling is configured — fail open, never a fabricated restriction", async () => {
    const { platformAiUsagePercent } = await import("@/lib/api-guard");
    expect(platformAiUsagePercent(1000, null)).toBe(0);
    expect(platformAiUsagePercent(1000, 0)).toBe(0);
    expect(platformAiUsagePercent(1000, -5)).toBe(0);
  });

  it("is a plain ratio against a real configured ceiling", async () => {
    const { platformAiUsagePercent } = await import("@/lib/api-guard");
    expect(platformAiUsagePercent(50, 100)).toBe(50);
    expect(platformAiUsagePercent(95, 100)).toBe(95);
    expect(platformAiUsagePercent(150, 100)).toBe(150);
  });
});

describe("effectiveAiLimit (pure) — delegates the graduated decision to decideRequestAction", () => {
  it("keeps the base limit below the 70% caution threshold", async () => {
    const { effectiveAiLimit } = await import("@/lib/api-guard");
    expect(effectiveAiLimit(30, 0)).toEqual({ limit: 30, throttled: false });
    expect(effectiveAiLimit(30, 60)).toEqual({ limit: 30, throttled: false });
  });

  it("tightens (never zeroes) the limit at/above 70% — ai_generation is throttled, never blocked", async () => {
    const { effectiveAiLimit } = await import("@/lib/api-guard");
    expect(effectiveAiLimit(30, 75)).toEqual({ limit: 10, throttled: true }); // ceil(30/3)
    expect(effectiveAiLimit(30, 97)).toEqual({ limit: 10, throttled: true });
    expect(effectiveAiLimit(1, 97).limit).toBeGreaterThanOrEqual(1); // never rounds to 0
  });
});

describe("aiRateLimit — live-wired platform load throttling", () => {
  it("without a configured ceiling, behaves exactly as before (30/min/IP, no throttle header)", async () => {
    delete process.env.PLATFORM_AI_LOAD_CEILING;
    const { aiRateLimit } = await import("@/lib/api-guard");
    for (let i = 0; i < 30; i++) {
      expect(aiRateLimit(aiRequest("203.0.113.9"))).toBeNull();
    }
    const blocked = aiRateLimit(aiRequest("203.0.113.9"));
    expect(blocked?.status).toBe(429);
    expect(blocked?.headers.get("X-Kebu-Usage-Throttled")).toBeNull();
  });

  it("with a low configured ceiling, a different IP gets tightened to the throttled limit once instance-wide AI volume crosses 70%", async () => {
    process.env.PLATFORM_AI_LOAD_CEILING = "10"; // this instance's whole-minute AI ceiling
    const { aiRateLimit } = await import("@/lib/api-guard");

    // Drive instance-wide AI volume past the 70% caution threshold (7 of 10) using
    // several distinct IPs so no single IP's own 30/min bucket is the limiting factor.
    for (let i = 0; i < 7; i++) {
      expect(aiRateLimit(aiRequest(`198.51.100.${i}`))).toBeNull();
    }

    // A brand-new IP now gets the tightened ceiling (ceil(30/3) = 10), not the full 30.
    const freshIp = "198.51.100.200";
    for (let i = 0; i < 10; i++) {
      expect(aiRateLimit(aiRequest(freshIp))).toBeNull();
    }
    const blocked = aiRateLimit(aiRequest(freshIp));
    expect(blocked?.status).toBe(429);
    expect(blocked?.headers.get("X-Kebu-Usage-Throttled")).toBe("1");
  });
});
