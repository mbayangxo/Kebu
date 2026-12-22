/**
 * `employer_review_events` (migration 20261116015814) is an immutable audit
 * trail that `liguey_review_employer` has always written on every admin
 * decision, but nothing anywhere ever read it back — admins could only see
 * the *current* `business_employer_verifications` snapshot, never what
 * changed or why. This covers the fix: the admin route now also returns the
 * event history, grouped by business, for the Kebu Record UI to display.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
const assertAdminCookie = vi.hoisted(() => vi.fn());
const assertSameOriginMutation = vi.hoisted(() => vi.fn(() => null));
vi.mock("@/lib/admin/assert-admin-cookie", () => ({ assertAdminCookie, assertSameOriginMutation }));
const createServiceClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/opportunity/admin", () => ({ createServiceClient }));
import { GET } from "@/app/api/admin/employer-reviews/route";

const businessId = "22222222-2222-4222-8222-222222222222";
const reviewRow = { business_id: businessId, country_code: "SN", registry_authority: "Registry", registration_number: "REG-1", registry_url: "https://registry.example.test/1", recruiter_name: "Recruiter", office_address: "", status: "approved", updated_at: "2026-11-20T00:00:00Z" };
const historyRows = [
  { id: "e2", business_id: businessId, decision: "approved", note: "Second real check, re-approved.", registry_checked: true, recruiter_checked: true, office_checked: false, created_at: "2026-11-20T00:00:00Z" },
  { id: "e1", business_id: businessId, decision: "rejected", note: "First submission failed registry lookup.", registry_checked: false, recruiter_checked: false, office_checked: false, created_at: "2026-11-01T00:00:00Z" },
];

function setup(opts: { reviewsError?: unknown; historyError?: unknown; history?: unknown[] } = {}) {
  const reportsLimit = vi.fn().mockResolvedValue({ data: [], error: null });
  const reviewsLimit = vi.fn().mockResolvedValue({ data: opts.reviewsError ? null : [reviewRow], error: opts.reviewsError ?? null });
  const historyLimit = vi.fn().mockResolvedValue({ data: opts.historyError ? null : (opts.history ?? historyRows), error: opts.historyError ?? null });
  const from = vi.fn((table: string) => {
    if (table === "liguey_safety_reports") return { select: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: reportsLimit };
    if (table === "business_employer_verifications") return { select: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: reviewsLimit };
    if (table === "employer_review_events") return { select: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: historyLimit };
    throw new Error("unexpected table " + table);
  });
  createServiceClient.mockReturnValue({ from });
  return { from };
}

beforeEach(() => {
  vi.clearAllMocks();
  assertAdminCookie.mockResolvedValue(true);
});

describe("Admin employer-reviews route — review history", () => {
  it("401s without a valid Kebu Record session", async () => {
    assertAdminCookie.mockResolvedValue(false);
    const response = await GET(new Request("https://kebu.test/api/admin/employer-reviews"));
    expect(response.status).toBe(401);
  });

  it("returns the full decision history for each business, most recent first", async () => {
    setup();
    const response = await GET(new Request("https://kebu.test/api/admin/employer-reviews"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.reviews).toHaveLength(1);
    expect(body.history).toHaveLength(2);
    expect(body.history[0]).toMatchObject({ decision: "approved", business_id: businessId });
    expect(body.history[1]).toMatchObject({ decision: "rejected" });
  });

  it("503s cleanly if the history query itself fails, without silently hiding it", async () => {
    setup({ historyError: { message: "db down" } });
    const response = await GET(new Request("https://kebu.test/api/admin/employer-reviews"));
    expect(response.status).toBe(503);
    expect((await response.json()).error).toMatch(/history/i);
  });
});
