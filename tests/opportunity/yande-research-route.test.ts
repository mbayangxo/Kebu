import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUser, loadAfricanOpportunityEntitlement, hasVerifiedAfricanOpportunityAccess, yandeChat, yandeConfigured, aiRateLimit } =
  vi.hoisted(() => ({
    requireUser: vi.fn(),
    loadAfricanOpportunityEntitlement: vi.fn(),
    hasVerifiedAfricanOpportunityAccess: vi.fn(),
    yandeChat: vi.fn(),
    yandeConfigured: vi.fn(),
    aiRateLimit: vi.fn((): Response | null => null),
  }));

vi.mock("@/lib/create/auth", () => ({ requireUser }));
vi.mock("@/lib/entitlements/african-opportunity-access", () => ({
  loadAfricanOpportunityEntitlement,
  hasVerifiedAfricanOpportunityAccess,
}));
vi.mock("@/lib/yande/gateway", () => ({ yandeChat, yandeConfigured }));
vi.mock("@/lib/api-guard", () => ({ aiRateLimit }));

import { POST } from "@/app/api/opportunity/yande-research/route";

const LISTING_ROW = {
  id: "opp-001",
  title: "Tony Elumelu Foundation Entrepreneurship Programme",
  country: "Pan-Africa",
  region: "All Africa",
  type: "Grant",
  sectors: ["Tech"],
  eligibility_age_min: 18,
  eligibility_age_max: 35,
  eligibility_gender: "All",
  eligibility_citizenship: ["All African countries"],
  eligibility_residence: ["Africa"],
  diaspora_allowed: true,
  business_stage_required: ["Idea"],
  amount: 5000,
  amount_max: null,
  currency: "USD",
  deadline: "2025-01-15",
  source_url: "https://www.tonyelumelufoundation.org/teep",
  source_name: "Tony Elumelu Foundation",
  verified_status: "verified",
  summary: "Seed funding for African entrepreneurs.",
  description: null,
  documents_required: null,
  application_steps: null,
  notes: null,
  tags: null,
  metadata: {},
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
};

/** Every chain method returns the SAME thenable, however many are called in any order. */
function fakeOpportunitiesDb(rows: typeof LISTING_ROW[]) {
  const merged = Object.assign(Promise.resolve({ data: rows, error: null }), {}) as Promise<unknown> & Record<string, () => unknown>;
  const self = () => merged;
  for (const method of ["select", "order", "limit", "eq", "in", "ilike", "or", "gte", "lte", "contains"]) {
    merged[method] = self;
  }
  return { from: () => merged };
}

const ask = (body: unknown, opts: { origin?: string; contentType?: string } = {}) =>
  POST(
    new NextRequest("https://kebu.test/api/opportunity/yande-research", {
      method: "POST",
      headers: { origin: opts.origin ?? "https://kebu.test", "Content-Type": opts.contentType ?? "application/json" },
      body: JSON.stringify(body),
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  aiRateLimit.mockReturnValue(null);
  yandeConfigured.mockReturnValue(true);
  requireUser.mockResolvedValue({ supabase: fakeOpportunitiesDb([LISTING_ROW]), user: { id: "user-1", email: "owner@kebu.test" } });
  loadAfricanOpportunityEntitlement.mockResolvedValue({ key: "african_opportunity_access", status: "verified" });
  hasVerifiedAfricanOpportunityAccess.mockReturnValue(true);
  yandeChat.mockResolvedValue({ reply: "Tony Elumelu Foundation (ages 18-35) fits.", model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
});

describe("Yande Research — Opportunity OS route", () => {
  it("rejects a cross-origin or non-JSON request before any work", async () => {
    expect((await ask({ message: "Hi" }, { origin: "https://evil.test" })).status).toBe(403);
    expect((await ask({ message: "Hi" }, { contentType: "text/plain" })).status).toBe(403);
    expect(aiRateLimit).not.toHaveBeenCalled();
  });

  it("rate-limits before any real work", async () => {
    aiRateLimit.mockReturnValueOnce(new Response("", { status: 429 }));
    expect((await ask({ message: "Hi", history: [] })).status).toBe(429);
  });

  it("503s when Yande is not configured", async () => {
    yandeConfigured.mockReturnValue(false);
    expect((await ask({ message: "Hi", history: [] })).status).toBe(503);
    expect(requireUser).not.toHaveBeenCalled();
  });

  it("rejects an invalid or oversized body", async () => {
    expect((await ask({ message: "" })).status).toBe(400);
    expect((await ask({ message: "a".repeat(5_000), history: [] })).status).toBe(400);
  });

  it("403s a user without verified Opportunity access — never a side door around the paywall", async () => {
    hasVerifiedAfricanOpportunityAccess.mockReturnValue(false);
    const res = await ask({ message: "What grants exist?", history: [] });
    expect(res.status).toBe(403);
    expect(yandeChat).not.toHaveBeenCalled();
  });

  it("answers for real, grounded in the real matching listing with its real source", async () => {
    const res = await ask({ message: "What can I apply for?", history: [], filters: { country: "Senegal" } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reply: "Tony Elumelu Foundation (ages 18-35) fits.", matchCount: 1 });
    const call0 = yandeChat.mock.calls[0][0] as { systemPrompt: string };
    expect(call0.systemPrompt).toContain("Tony Elumelu Foundation Entrepreneurship Programme");
    expect(call0.systemPrompt).toContain("tonyelumelufoundation.org/teep");
    expect(call0.systemPrompt).toMatch(/never invent/i);
  });

  it("says plainly when nothing matches, rather than inventing a grant", async () => {
    requireUser.mockResolvedValue({ supabase: fakeOpportunitiesDb([]), user: { id: "user-1", email: "owner@kebu.test" } });
    await ask({ message: "Anything in Antarctica?", history: [] });
    const call0 = yandeChat.mock.calls[0][0] as { systemPrompt: string };
    expect(call0.systemPrompt).toContain("No listings matched the current filters.");
  });

  it("502s cleanly when the gateway fails, never fabricating a reply", async () => {
    yandeChat.mockRejectedValue(new Error("private provider detail"));
    const res = await ask({ message: "Hi", history: [] });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("private provider detail");
  });
});
