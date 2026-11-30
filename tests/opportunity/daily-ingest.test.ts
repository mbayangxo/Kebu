import { describe, expect, it } from "vitest";
import { selectDailyIngestCandidates, buildDailyIngestRows } from "@/lib/opportunity/daily-ingest";
import { SAMPLE_OPPORTUNITIES } from "@/lib/data/sample-opportunities";

describe("daily opportunity ingest — selection from real curated data", () => {
  it("selects every real Grant-type program from the curated dataset", () => {
    const grantCount = SAMPLE_OPPORTUNITIES.filter((o) => o.type === "Grant").length;
    expect(grantCount).toBeGreaterThanOrEqual(30); // guards against the file shrinking silently

    const candidates = selectDailyIngestCandidates();
    const selectedGrants = candidates.filter((o) => o.type === "Grant");
    expect(selectedGrants.length).toBe(grantCount);
  });

  it("also pulls competition/scholarship-tagged programs outside the Grant type", () => {
    const candidates = selectDailyIngestCandidates();
    const nonGrant = candidates.filter((o) => o.type !== "Grant");
    expect(nonGrant.length).toBeGreaterThan(0);
    for (const opp of nonGrant) {
      const tags = (opp.tags ?? []).map((t) => t.toLowerCase());
      const isTaggedCompetitionOrScholarship = tags.includes("competition") || tags.includes("scholarship");
      const isNamedScholarship = opp.type === "Fellowship" && /scholar/i.test(opp.title);
      expect(isTaggedCompetitionOrScholarship || isNamedScholarship).toBe(true);
    }
  });

  it("never fabricates a program — every candidate has a real source URL and organization", () => {
    const candidates = selectDailyIngestCandidates();
    expect(candidates.length).toBeGreaterThan(30);
    for (const opp of candidates) {
      expect(opp.source_url).toMatch(/^https?:\/\//);
      expect(opp.source_name.trim().length).toBeGreaterThan(0);
      expect(opp.title.trim().length).toBeGreaterThan(0);
    }
  });

  it("is deterministic and stable across repeated calls (safe for a daily re-run)", () => {
    const first = selectDailyIngestCandidates().map((o) => o.id);
    const second = selectDailyIngestCandidates().map((o) => o.id);
    expect(second).toEqual(first);
  });

  it("does not invent city/town data the source never provided", () => {
    const candidates = selectDailyIngestCandidates();
    for (const opp of candidates) {
      expect(opp.city).toBeUndefined();
      expect(opp.town).toBeUndefined();
    }
  });

  it("builds upsert rows stamped with daily_ingest provenance, honest null city/town", () => {
    const candidates = selectDailyIngestCandidates().slice(0, 5);
    const rows = buildDailyIngestRows(candidates);
    expect(rows.length).toBe(5);
    for (const row of rows) {
      expect(row.ingestion_source).toBe("daily_ingest");
      expect(typeof row.ingested_at).toBe("string");
      expect(row.city).toBeNull();
      expect(row.town).toBeNull();
      expect(row.id).toBeTruthy();
    }
  });
});
