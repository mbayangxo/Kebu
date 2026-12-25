import { describe, expect, it } from "vitest";
import {
  clickThroughRate,
  conversionRate,
  compareVariants,
  variantMetricsInputSchema,
} from "@/lib/studio/ad-variant-metrics";

describe("clickThroughRate / conversionRate", () => {
  it("computes real ratios from entered numbers", () => {
    expect(clickThroughRate({ impressions: 1000, clicks: 40 })).toBeCloseTo(0.04);
    expect(conversionRate({ clicks: 40, conversions: 4 })).toBeCloseTo(0.1);
  });

  it("returns null (not 0) for a variant with no impressions/clicks recorded yet — nothing to compare, not a zero result", () => {
    expect(clickThroughRate({ impressions: 0, clicks: 0 })).toBeNull();
    expect(conversionRate({ clicks: 0, conversions: 0 })).toBeNull();
  });
});

describe("compareVariants", () => {
  it("ranks variants by CTR, highest first, and picks the real best performer", () => {
    const rows = [
      { design_id: "a", impressions: 1000, clicks: 20, conversions: 1 },
      { design_id: "b", impressions: 1000, clicks: 80, conversions: 10 },
      { design_id: "c", impressions: 500, clicks: 15, conversions: 2 },
    ];
    const { ranked, bestDesignId } = compareVariants(rows);
    expect(bestDesignId).toBe("b");
    expect(ranked.map((r) => r.designId)).toEqual(["b", "c", "a"]);
    expect(ranked[0]!.ctr).toBeCloseTo(0.08);
  });

  it("never picks a no-data variant as best, and sorts no-data variants last regardless of CTR math", () => {
    const rows = [
      { design_id: "with-data", impressions: 100, clicks: 1, conversions: 0 },
      { design_id: "no-data", impressions: 0, clicks: 0, conversions: 0 },
    ];
    const { ranked, bestDesignId } = compareVariants(rows);
    expect(bestDesignId).toBe("with-data");
    expect(ranked[0]!.designId).toBe("with-data");
    expect(ranked[1]!.hasData).toBe(false);
    expect(ranked[1]!.ctr).toBeNull();
  });

  it("returns null bestDesignId when no variant has any real data yet", () => {
    const rows = [
      { design_id: "a", impressions: 0, clicks: 0, conversions: 0 },
      { design_id: "b", impressions: 0, clicks: 0, conversions: 0 },
    ];
    expect(compareVariants(rows).bestDesignId).toBeNull();
  });
});

describe("variantMetricsInputSchema", () => {
  it("accepts real, internally-consistent numbers", () => {
    expect(variantMetricsInputSchema.safeParse({ impressions: 1000, clicks: 40, conversions: 4, note: "Ran on Meta" }).success).toBe(true);
  });

  it("rejects clicks exceeding impressions, and conversions exceeding clicks — a real typo-catcher, not a guess", () => {
    expect(variantMetricsInputSchema.safeParse({ impressions: 10, clicks: 20, conversions: 0, note: "" }).success).toBe(false);
    expect(variantMetricsInputSchema.safeParse({ impressions: 100, clicks: 5, conversions: 10, note: "" }).success).toBe(false);
  });

  it("defaults to all-zero, honestly 'no data yet' rather than requiring every field", () => {
    const parsed = variantMetricsInputSchema.safeParse({});
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toMatchObject({ impressions: 0, clicks: 0, conversions: 0, note: "" });
  });
});
