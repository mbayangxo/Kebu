import { describe, it, expect } from "vitest";
import {
  usageLevelFor,
  decideRequestAction,
  usagePercentFor,
  worstUsagePercent,
  isRequestAllowed,
  type RequestCategory,
} from "@/lib/platform/usage-thresholds";

describe("usageLevelFor", () => {
  it("buckets exactly at the owner-specified thresholds", () => {
    expect(usageLevelFor(0)).toBe("normal");
    expect(usageLevelFor(49.9)).toBe("normal");
    expect(usageLevelFor(50)).toBe("notice");
    expect(usageLevelFor(69.9)).toBe("notice");
    expect(usageLevelFor(70)).toBe("caution");
    expect(usageLevelFor(84.9)).toBe("caution");
    expect(usageLevelFor(85)).toBe("elevated");
    expect(usageLevelFor(94.9)).toBe("elevated");
    expect(usageLevelFor(95)).toBe("critical");
    expect(usageLevelFor(150)).toBe("critical");
  });

  it("clamps negative/invalid input to normal, never throws", () => {
    expect(usageLevelFor(-10)).toBe("normal");
    expect(usageLevelFor(NaN)).toBe("normal");
  });
});

describe("decideRequestAction — hard invariant: essential traffic is never restricted", () => {
  it("always allows essential at every usage level, including runaway values", () => {
    for (const pct of [0, 49, 50, 70, 85, 95, 100, 150, 200, -5, NaN]) {
      const decision = decideRequestAction(pct, "essential");
      expect(decision.action).toBe("allow");
    }
  });
});

describe("decideRequestAction — graduated restriction of non-essential categories", () => {
  it("below 50% (normal): everything allowed", () => {
    const categories: RequestCategory[] = ["core_product", "ai_generation", "background_job", "optional_polling"];
    for (const c of categories) {
      expect(decideRequestAction(30, c).action).toBe("allow");
    }
  });

  it("50-70% (notice): no restriction yet", () => {
    const categories: RequestCategory[] = ["core_product", "ai_generation", "background_job", "optional_polling"];
    for (const c of categories) {
      expect(decideRequestAction(60, c).action).toBe("allow");
    }
  });

  it("70-85% (caution): only AI generation is throttled", () => {
    expect(decideRequestAction(75, "ai_generation").action).toBe("throttle");
    expect(decideRequestAction(75, "core_product").action).toBe("allow");
    expect(decideRequestAction(75, "background_job").action).toBe("allow");
    expect(decideRequestAction(75, "optional_polling").action).toBe("allow");
  });

  it("85-95% (elevated): non-critical background jobs deferred; AI still throttled; core + polling allowed", () => {
    expect(decideRequestAction(90, "background_job").action).toBe("defer");
    expect(decideRequestAction(90, "ai_generation").action).toBe("throttle");
    expect(decideRequestAction(90, "core_product").action).toBe("allow");
    expect(decideRequestAction(90, "optional_polling").action).toBe("allow");
  });

  it("95%+ (critical): optional polling blocked outright; background still deferred (not blocked); core still allowed", () => {
    expect(decideRequestAction(97, "optional_polling").action).toBe("block");
    expect(decideRequestAction(97, "background_job").action).toBe("defer");
    expect(decideRequestAction(97, "ai_generation").action).toBe("throttle");
    expect(decideRequestAction(97, "core_product").action).toBe("allow");
  });

  it("never returns 'block' for core_product or ai_generation at any tested level", () => {
    for (const pct of [10, 55, 75, 90, 99, 150]) {
      expect(decideRequestAction(pct, "core_product").action).not.toBe("block");
      expect(decideRequestAction(pct, "ai_generation").action).not.toBe("block");
    }
  });
});

describe("isRequestAllowed", () => {
  it("treats throttle as allowed-through (degraded, not refused) and block as refused", () => {
    expect(isRequestAllowed(75, "ai_generation")).toBe(true); // throttled, still allowed
    expect(isRequestAllowed(97, "optional_polling")).toBe(false); // blocked
    expect(isRequestAllowed(97, "essential")).toBe(true);
  });
});

describe("usagePercentFor / worstUsagePercent", () => {
  it("computes a simple percentage and guards zero/invalid quota", () => {
    expect(usagePercentFor({ metric: "x", used: 50, quota: 100 })).toBe(50);
    expect(usagePercentFor({ metric: "x", used: 10, quota: 0 })).toBe(0);
    expect(usagePercentFor({ metric: "x", used: 10, quota: -1 })).toBe(0);
  });

  it("worstUsagePercent takes the binding (highest) constraint across metrics", () => {
    const samples = [
      { metric: "functions", used: 40, quota: 100 },
      { metric: "bandwidth", used: 92, quota: 100 },
      { metric: "db_size", used: 10, quota: 100 },
    ];
    expect(worstUsagePercent(samples)).toBe(92);
  });

  it("empty sample list is 0%, not an error", () => {
    expect(worstUsagePercent([])).toBe(0);
  });
});
