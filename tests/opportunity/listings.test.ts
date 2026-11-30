import { describe, expect, it } from "vitest";
import { rowToOpportunity, opportunityToDbRow, listOpportunityListings } from "@/lib/opportunity/listings";
import type { Opportunity } from "@/lib/types";

/** Minimal chainable Supabase query-builder stand-in — records every filter call, then resolves like the real client. */
function fakeOpportunitiesQuery(rows: Record<string, unknown>[]) {
  const calls: { method: string; args: unknown[] }[] = [];
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "order", "limit", "eq", "in", "ilike"]) {
    builder[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    };
  }
  builder.then = (resolve: (v: { data: unknown; error: null }) => unknown) =>
    Promise.resolve(resolve({ data: rows, error: null }));
  return { supabase: { from: () => builder }, calls };
}

const sample: Opportunity = {
  id: "opp-test-001",
  title: "Test Grant",
  country: "Senegal",
  type: "Grant",
  sectors: ["Agriculture"],
  diaspora_allowed: true,
  currency: "USD",
  source_url: "https://example.org/grant",
  source_name: "Example Ministry",
  verified_status: "verified",
  verified_at: "2026-01-15",
  volatility: "medium",
  summary: "A test grant for youth agribusiness.",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("opportunity listings", () => {
  it("maps db row metadata to trust fields", () => {
    const row = opportunityToDbRow(sample);
    expect(row.metadata).toMatchObject({
      verified_at: "2026-01-15",
      volatility: "medium",
    });

    const back = rowToOpportunity({
      ...(row as Record<string, unknown>),
      metadata: row.metadata as Record<string, unknown>,
    } as Parameters<typeof rowToOpportunity>[0]);

    expect(back.verified_at).toBe("2026-01-15");
    expect(back.volatility).toBe("medium");
    expect(back.title).toBe("Test Grant");
  });

  it("round-trips city/town and ingestion provenance through the db row shape", () => {
    const withLocation: Opportunity = {
      ...sample,
      id: "opp-test-002",
      city: "Dakar",
      town: "Médina",
      ingestion_source: "daily_ingest",
    };
    const row = opportunityToDbRow(withLocation);
    expect(row.city).toBe("Dakar");
    expect(row.town).toBe("Médina");
    expect(row.ingestion_source).toBe("daily_ingest");
    expect(typeof row.ingested_at).toBe("string");

    const back = rowToOpportunity({
      ...(row as Record<string, unknown>),
      metadata: row.metadata as Record<string, unknown>,
    } as Parameters<typeof rowToOpportunity>[0]);
    expect(back.city).toBe("Dakar");
    expect(back.town).toBe("Médina");
    expect(back.ingestion_source).toBe("daily_ingest");
  });

  it("a manually-seeded row with no city/town stays honestly empty, not fabricated", () => {
    const row = opportunityToDbRow(sample);
    expect(row.city).toBeNull();
    expect(row.town).toBeNull();
    expect(row.ingestion_source).toBe("manual_seed");
    expect(row.ingested_at).toBeNull();
  });

  it("listOpportunityListings applies country, city and town as real query filters", async () => {
    const { supabase, calls } = fakeOpportunitiesQuery([]);
    await listOpportunityListings(supabase as never, { country: "Senegal", city: "Dakar", town: "Médina" });

    const methods = calls.map((c) => c.method);
    expect(methods).toContain("in"); // country (+ Pan-Africa/All Africa) uses .in
    expect(calls.find((c) => c.method === "in")?.args[0]).toBe("country");
    expect(calls.find((c) => c.method === "in")?.args[1]).toEqual(["Senegal", "Pan-Africa", "All Africa"]);

    const ilikeCalls = calls.filter((c) => c.method === "ilike");
    expect(ilikeCalls).toEqual([
      { method: "ilike", args: ["city", "%Dakar%"] },
      { method: "ilike", args: ["town", "%Médina%"] },
    ]);
  });

  it("listOpportunityListings omits city/town filters when not provided", async () => {
    const { supabase, calls } = fakeOpportunitiesQuery([]);
    await listOpportunityListings(supabase as never, { country: "Ghana" });
    expect(calls.some((c) => c.method === "ilike")).toBe(false);
  });

  it("curated seed export is non-empty", async () => {
    const { CURATED_OPPORTUNITY_SEED } = await import("@/lib/opportunity/curated-listings");
    expect(CURATED_OPPORTUNITY_SEED.length).toBeGreaterThanOrEqual(3);
    for (const opp of CURATED_OPPORTUNITY_SEED) {
      expect(opp.source_url).toMatch(/^https?:\/\//);
      expect(opp.source_name.length).toBeGreaterThan(0);
    }
  });
});
