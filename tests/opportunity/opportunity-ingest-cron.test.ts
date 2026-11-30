import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const upsert = vi.fn().mockResolvedValue({ error: null });
const from = vi.fn((_table: string) => ({ upsert }));
const insert = vi.fn().mockResolvedValue({ error: null });

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({
    from: (table: string) => {
      if (table === "platform_cron_runs") return { insert };
      return from(table);
    },
  })),
}));

import { GET } from "@/app/api/cron/opportunity-ingest/route";
import { selectDailyIngestCandidates } from "@/lib/opportunity/daily-ingest";

const ORIGINAL_ENV = { ...process.env };

function request(authorization?: string): NextRequest {
  return new NextRequest("https://kebu.test/api/cron/opportunity-ingest", {
    headers: authorization ? { authorization } : undefined,
  });
}

beforeEach(() => {
  process.env = { ...ORIGINAL_ENV };
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";
  delete process.env.CRON_SECRET;
  upsert.mockClear();
  from.mockClear();
  insert.mockClear();
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.restoreAllMocks();
});

describe("opportunity-ingest cron", () => {
  it("503s when Supabase is not configured", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    const res = await GET(request());
    expect(res.status).toBe(503);
  });

  it("rejects an unauthorized caller when CRON_SECRET is configured", async () => {
    process.env.CRON_SECRET = "a".repeat(32);
    const res = await GET(request("Bearer wrong-secret"));
    expect(res.status).toBe(401);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("upserts every selected real candidate in batches, stamped daily_ingest, and logs the run", async () => {
    process.env.CRON_SECRET = "a".repeat(32);
    const res = await GET(request(`Bearer ${"a".repeat(32)}`));
    expect(res.status).toBe(200);
    const body = await res.json();

    const expectedCount = selectDailyIngestCandidates().length;
    expect(body.candidates).toBe(expectedCount);
    expect(body.upserted).toBe(expectedCount);
    expect(body.ok).toBe(true);

    expect(from).toHaveBeenCalledWith("opportunities");
    expect(upsert).toHaveBeenCalled();
    const allUpsertedRows = upsert.mock.calls.flatMap((call) => call[0] as Record<string, unknown>[]);
    expect(allUpsertedRows.length).toBe(expectedCount);
    for (const row of allUpsertedRows) {
      expect(row.ingestion_source).toBe("daily_ingest");
      expect(row.city).toBeNull();
      expect(row.town).toBeNull();
    }
    // Each upsert call used { onConflict: "id" } — idempotent re-runs, no duplicate rows.
    for (const call of upsert.mock.calls) {
      expect(call[1]).toEqual({ onConflict: "id" });
    }

    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0][0]).toMatchObject({ job_name: "opportunity-ingest", status: "ok" });
  });
});
