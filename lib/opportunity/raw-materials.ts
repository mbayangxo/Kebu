/**
 * Aggregates Kebu's real, researched "raw materials per country" and
 * "exploitable business ideas" content for the Opportunity OS Raw Materials
 * tab. Every list here was already written into the repo (named companies,
 * market gaps, real extraction stats) but nothing imported it before this
 * file — see docs/IMPLEMENTATION_STATUS.md and the Nov 29 2026 audit.
 *
 * This module only reads and cross-references the existing data files. It
 * never invents a number, a company, or a business idea — country filtering
 * is a straight equality/substring match on the `country` fields these files
 * already carry.
 */
import { COUNTRY_DEEP_PROFILES, type CountryDeepProfile } from "@/lib/data/country-deep-profiles";
import { MARKET_GAPS, type MarketGap } from "@/lib/data/build-opportunities";
import { COUNTRY_TRADE_PROFILES, type CountryTradeProfile } from "@/lib/data/import-export-gaps";
import { SECTOR_PROFILES, type SectorProfile } from "@/lib/data/sector-intelligence";
import { PROCUREMENT_EXAMPLES, type ProcurementExample } from "@/lib/data/procurement-examples";
import { COUNTRY_INTELLIGENCE, type BusinessGuide } from "@/lib/data/country-intelligence";
import {
  SUPPLY_CHAIN_SCAMS,
  EXPLOITATION_BY_SECTOR,
  type SupplyChainScam,
} from "@/lib/data/global-exploitation";
import {
  BRAND_COMPARISONS,
  CREATIVE_PRODUCTS,
  WASTE_OPPORTUNITIES,
  EXTRACTION_STATS,
  DISTRIBUTION_PLAYBOOKS,
  type BrandComparison,
  type CreativeProduct,
  type WasteOpportunity,
} from "@/lib/data/brand-intelligence";

// Continent-wide reference content (not tied to one country) — re-exported so
// the page has one import source for everything in this feature.
export { EXTRACTION_STATS, DISTRIBUTION_PLAYBOOKS };
export { EXPLOITATION_BY_SECTOR };

/** The only country↔ISO-code pairs `country-intelligence.ts` actually covers. */
const BUSINESS_GUIDE_CODES: Record<string, string> = {
  Senegal: "SN",
  Ghana: "GH",
  Nigeria: "NG",
  Rwanda: "RW",
  Kenya: "KE",
};

function norm(s: string): string {
  return s.toLowerCase().trim();
}

/** Every country named anywhere across the raw-materials datasets, sorted. */
export function listRawMaterialsCountries(): { country: string; hasDeepProfile: boolean }[] {
  const set = new Map<string, boolean>();
  for (const p of COUNTRY_DEEP_PROFILES) set.set(p.country, true);
  for (const g of MARKET_GAPS) if (!set.has(g.country)) set.set(g.country, false);
  for (const t of COUNTRY_TRADE_PROFILES) if (!set.has(t.country)) set.set(t.country, false);
  for (const name of Object.keys(BUSINESS_GUIDE_CODES)) if (!set.has(name)) set.set(name, false);
  for (const p of PROCUREMENT_EXAMPLES) if (!set.has(p.country)) set.set(p.country, false);
  return [...set.entries()]
    .map(([country, hasDeepProfile]) => ({ country, hasDeepProfile }))
    .sort((a, b) => a.country.localeCompare(b.country));
}

export type CountryRawMaterialsBundle = {
  country: string;
  deepProfile: CountryDeepProfile | null;
  marketGaps: MarketGap[];
  tradeProfile: CountryTradeProfile | null;
  businessGuide: BusinessGuide | null;
  procurementExamples: ProcurementExample[];
  relevantSectors: SectorProfile[];
  extractionStories: SupplyChainScam[];
  brandComparisons: BrandComparison[];
  creativeProducts: CreativeProduct[];
  wasteOpportunities: WasteOpportunity[];
};

/** Everything the datasets say about one African country — real content only, honestly empty where there's none. */
export function getCountryRawMaterials(country: string): CountryRawMaterialsBundle {
  const n = norm(country);
  const code = BUSINESS_GUIDE_CODES[country];
  return {
    country,
    deepProfile: COUNTRY_DEEP_PROFILES.find((p) => norm(p.country) === n) ?? null,
    marketGaps: MARKET_GAPS.filter((g) => norm(g.country) === n),
    tradeProfile: COUNTRY_TRADE_PROFILES.find((t) => norm(t.country) === n) ?? null,
    businessGuide: code ? COUNTRY_INTELLIGENCE[code] ?? null : null,
    procurementExamples: PROCUREMENT_EXAMPLES.filter((p) => norm(p.country) === n),
    relevantSectors: SECTOR_PROFILES.filter((s) => s.countries_most_relevant.some((c) => norm(c) === n)),
    extractionStories: SUPPLY_CHAIN_SCAMS.filter((s) => s.african_countries_exploited.some((c) => norm(c) === n)),
    brandComparisons: BRAND_COMPARISONS.filter((b) => b.african_countries.some((c) => norm(c) === n)),
    creativeProducts: CREATIVE_PRODUCTS.filter((c) => c.countries.some((x) => norm(x) === n)),
    wasteOpportunities: WASTE_OPPORTUNITIES.filter((w) => w.countries.some((x) => norm(x) === n)),
  };
}

export type SearchHit = {
  country: string;
  kind: "resource" | "market_gap" | "sector" | "creative_product" | "waste_opportunity";
  title: string;
  detail: string;
};

/** Plain-text search across every real resource/business-idea name and gap description. No ranking magic — substring match, same honesty bar as the rest of this module. */
export function searchRawMaterials(query: string): SearchHit[] {
  const q = norm(query);
  if (!q) return [];
  const hits: SearchHit[] = [];

  for (const profile of COUNTRY_DEEP_PROFILES) {
    for (const r of profile.resources) {
      const haystack = `${r.name} ${r.what_it_is} ${r.the_gap} ${r.businesses.map((b) => b.name).join(" ")}`;
      if (norm(haystack).includes(q)) {
        hits.push({ country: profile.country, kind: "resource", title: r.name, detail: r.the_gap });
      }
    }
  }

  for (const gap of MARKET_GAPS) {
    const haystack = `${gap.imported} ${gap.local_advantage} ${gap.product_ideas.join(" ")}`;
    if (norm(haystack).includes(q)) {
      hits.push({ country: gap.country, kind: "market_gap", title: gap.imported, detail: gap.product_ideas.join(", ") });
    }
  }

  for (const sector of SECTOR_PROFILES) {
    if (norm(`${sector.sector} ${sector.tagline} ${sector.the_insight}`).includes(q)) {
      for (const country of sector.countries_most_relevant) {
        hits.push({ country, kind: "sector", title: sector.sector, detail: sector.tagline });
      }
    }
  }

  for (const cp of CREATIVE_PRODUCTS) {
    if (norm(`${cp.raw_material} ${cp.obvious_product}`).includes(q)) {
      for (const country of cp.countries) {
        hits.push({ country, kind: "creative_product", title: cp.raw_material, detail: cp.obvious_product });
      }
    }
  }

  for (const w of WASTE_OPPORTUNITIES) {
    if (norm(`${w.waste_stream} ${w.source}`).includes(q)) {
      for (const country of w.countries) {
        hits.push({ country, kind: "waste_opportunity", title: w.waste_stream, detail: w.african_context });
      }
    }
  }

  return hits;
}
