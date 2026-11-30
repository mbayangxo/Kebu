import { SAMPLE_OPPORTUNITIES } from "@/lib/data/sample-opportunities";
import type { Opportunity } from "@/lib/types";
import { opportunityToDbRow } from "@/lib/opportunity/listings";

/**
 * Selects the real, sourced grants/scholarships/competitions out of the
 * curated `sample-opportunities.ts` dataset (212 researched programs, each
 * with a real `source_url`/`source_name`) for the daily ingest cron.
 *
 * Deliberately narrow and auditable — no fabricated entries, no invented
 * deadlines/amounts/organizations:
 *   - type === "Grant" (the dataset's grant programs), or
 *   - tagged "Competition" or "Scholarship" regardless of type, or
 *   - type === "Fellowship" whose title names it a scholarship.
 *
 * None of the dataset's entries carry city/town-level detail (every program
 * here is national, regional or continental) — `city`/`town` are left
 * genuinely empty rather than invented. Country-level filtering is real.
 */
export function selectDailyIngestCandidates(source: Opportunity[] = SAMPLE_OPPORTUNITIES): Opportunity[] {
  return source.filter((opp) => {
    if (opp.type === "Grant") return true;
    const tags = (opp.tags ?? []).map((t) => t.toLowerCase());
    if (tags.includes("competition") || tags.includes("scholarship")) return true;
    if (opp.type === "Fellowship" && /scholar/i.test(opp.title)) return true;
    return false;
  });
}

export type IngestRow = Record<string, unknown> & { id: unknown; ingestion_source: string; ingested_at: string };

/** Builds the upsert payload for the daily ingest job — real rows, stamped with provenance. */
export function buildDailyIngestRows(candidates: Opportunity[] = selectDailyIngestCandidates()): IngestRow[] {
  const now = new Date().toISOString();
  return candidates.map((opp) => {
    const row = opportunityToDbRow({ ...opp, ingestion_source: "daily_ingest" });
    return { ...row, ingested_at: now } as IngestRow;
  });
}
