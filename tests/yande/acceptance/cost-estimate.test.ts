import { afterEach, describe, expect, it } from "vitest";
import { clearConfiguredPricing, configureModelPricing, estimateCost, getConfiguredPricing } from "@/lib/yande/acceptance/cost-estimate";

afterEach(() => clearConfiguredPricing());

describe("estimateCost", () => {
  it("honestly refuses to price a model with no configured rate — never a fabricated number", () => {
    const result = estimateCost("claude-sonnet-5-5", { estimatedInputTokens: 1000, estimatedOutputTokens: 500 });
    expect(result.priced).toBe(false);
    if (!result.priced) expect(result.reason).toMatch(/no pricing configured/i);
  });

  it("computes a real estimate once pricing is explicitly configured", () => {
    configureModelPricing("claude-sonnet-5-5", { inputPerMillionUsd: 3, outputPerMillionUsd: 15 });
    const result = estimateCost("claude-sonnet-5-5", { estimatedInputTokens: 1_000_000, estimatedOutputTokens: 1_000_000 });
    expect(result.priced).toBe(true);
    if (result.priced) {
      expect(result.inputUsd).toBeCloseTo(3, 6);
      expect(result.outputUsd).toBeCloseTo(15, 6);
      expect(result.estimatedUsd).toBeCloseTo(18, 6);
    }
  });

  it("rejects a negative configured price", () => {
    expect(() => configureModelPricing("x", { inputPerMillionUsd: -1, outputPerMillionUsd: 1 })).toThrow();
  });

  it("getConfiguredPricing reflects what was set, and null before anything is", () => {
    expect(getConfiguredPricing("claude-sonnet-5-5")).toBeNull();
    configureModelPricing("claude-sonnet-5-5", { inputPerMillionUsd: 3, outputPerMillionUsd: 15 });
    expect(getConfiguredPricing("claude-sonnet-5-5")).toEqual({ inputPerMillionUsd: 3, outputPerMillionUsd: 15 });
  });

  it("a different, unconfigured model stays unpriced even after another model is configured", () => {
    configureModelPricing("model-a", { inputPerMillionUsd: 1, outputPerMillionUsd: 1 });
    const result = estimateCost("model-b", { estimatedInputTokens: 100, estimatedOutputTokens: 100 });
    expect(result.priced).toBe(false);
  });
});
