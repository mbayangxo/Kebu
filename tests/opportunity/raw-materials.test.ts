import { describe, expect, it } from "vitest";
import {
  listRawMaterialsCountries,
  getCountryRawMaterials,
  searchRawMaterials,
} from "@/lib/opportunity/raw-materials";

describe("Opportunity OS raw materials + business ideas aggregator — real data only", () => {
  it("lists every real country named across the datasets, each only once", () => {
    const countries = listRawMaterialsCountries();
    expect(countries.length).toBeGreaterThan(5);
    const names = countries.map((c) => c.country);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain("Senegal");
    expect(names).toContain("Ghana");
  });

  it("flags which countries have a full deep profile vs. lighter coverage", () => {
    const countries = listRawMaterialsCountries();
    expect(countries.find((c) => c.country === "Senegal")?.hasDeepProfile).toBe(true);
    // Morocco has trade-gap data but no COUNTRY_DEEP_PROFILES entry.
    expect(countries.find((c) => c.country === "Morocco")?.hasDeepProfile).toBe(false);
  });

  it("Senegal bundle pulls real resources, market gaps, trade profile and business guide", () => {
    const bundle = getCountryRawMaterials("Senegal");
    expect(bundle.deepProfile?.country).toBe("Senegal");
    expect(bundle.deepProfile!.resources.length).toBeGreaterThan(0);
    expect(bundle.marketGaps.length).toBeGreaterThan(0);
    expect(bundle.marketGaps.every((g) => g.country === "Senegal")).toBe(true);
    expect(bundle.tradeProfile?.country).toBe("Senegal");
    expect(bundle.businessGuide).not.toBeNull();
    expect(bundle.businessGuide!.easeOfBusiness.score).toBeGreaterThan(0);
  });

  it("is case-insensitive on country name", () => {
    const a = getCountryRawMaterials("senegal");
    const b = getCountryRawMaterials("Senegal");
    expect(a.deepProfile).toEqual(b.deepProfile);
  });

  it("a country with no deep profile honestly returns null/empty rather than fabricated content", () => {
    const bundle = getCountryRawMaterials("Zanzibar"); // not in any dataset
    expect(bundle.deepProfile).toBeNull();
    expect(bundle.marketGaps).toEqual([]);
    expect(bundle.tradeProfile).toBeNull();
    expect(bundle.businessGuide).toBeNull();
    expect(bundle.procurementExamples).toEqual([]);
    expect(bundle.relevantSectors).toEqual([]);
  });

  it("cross-references extraction stories / brand comparisons / waste opportunities by real country membership", () => {
    const bundle = getCountryRawMaterials("Ghana");
    expect(bundle.extractionStories.some((s) => s.id === "chinese-textiles")).toBe(true);
    expect(bundle.brandComparisons.some((b) => b.raw_material === "Cocoa beans")).toBe(true);
    for (const story of bundle.extractionStories) {
      expect(story.african_countries_exploited).toContain("Ghana");
    }
  });

  it("search finds real content by keyword without fabricating results", () => {
    const hits = searchRawMaterials("cocoa");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((h) => h.country === "Ghana" || h.country === "Côte d'Ivoire")).toBe(true);
  });

  it("search returns nothing for a nonsense query — no fabricated matches", () => {
    expect(searchRawMaterials("zzzznonexistentqueryxyz123")).toEqual([]);
  });

  it("search is empty for an empty query", () => {
    expect(searchRawMaterials("   ")).toEqual([]);
  });
});
