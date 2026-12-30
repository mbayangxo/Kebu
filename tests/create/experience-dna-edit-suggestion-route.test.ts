import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const { requireUser, yandeStructured, yandeConfigured, builderRateLimit } = vi.hoisted(() => ({
  requireUser: vi.fn(),
  yandeStructured: vi.fn(),
  yandeConfigured: vi.fn(),
  builderRateLimit: vi.fn((): Response | null => null),
}));

vi.mock("@/lib/create/auth", () => ({ requireUser }));
vi.mock("@/lib/yande/gateway", () => ({ yandeStructured, yandeConfigured }));
vi.mock("@/lib/api-guard", () => ({ builderRateLimit }));

import { POST } from "@/app/api/create/experience-dna-edit-suggestion/route";
import { newExperienceDna } from "@/lib/create/experience-dna";

/**
 * Real route-level coverage for /api/create/experience-dna-edit-suggestion — mirrors
 * tests/create/parallax-edit-suggestion-route.test.ts and motion-edit-suggestion-route.test.ts,
 * both of which go through the same shared Yandé creative-tool interface
 * (lib/yande/creative-tools.ts). This route never reads or writes the real project row — only
 * the already-loaded draft the client itself sends.
 */
const baseDna = {
  ...newExperienceDna(),
  goal: "Launch awareness for the new collection",
  audience: "Returning customers aged 25-45",
  visitorAction: "Join the waitlist",
  pages: [{ slug: "home", title: "Home", purpose: "Introduce the collection" }],
};

function request(body: unknown) {
  return new Request("https://kebu.test/api/create/experience-dna-edit-suggestion", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const call = (body: unknown) => POST(request(body));

beforeEach(() => {
  vi.clearAllMocks();
  builderRateLimit.mockReturnValue(null);
  yandeConfigured.mockReturnValue(true);
  requireUser.mockResolvedValue({ supabase: {}, user: { id: "user-1", email: "owner@kebu.test" } });
  yandeStructured.mockResolvedValue({ output: { goal: "A clearer, sharper goal statement" }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
});

describe("Yande experience-dna-edit-suggestion route", () => {
  it("503s when Yande is not configured, before any auth or model call", async () => {
    yandeConfigured.mockReturnValue(false);
    const res = await call({ instruction: "make the goal clearer", dna: baseDna });
    expect(res.status).toBe(503);
    expect(requireUser).not.toHaveBeenCalled();
    expect(yandeStructured).not.toHaveBeenCalled();
  });

  it("rate-limits before any real work", async () => {
    builderRateLimit.mockReturnValueOnce(new Response("", { status: 429 }));
    const res = await call({ instruction: "make the goal clearer", dna: baseDna });
    expect(res.status).toBe(429);
  });

  it("requires sign-in", async () => {
    requireUser.mockResolvedValue({ error: Response.json({ error: "Sign in." }, { status: 401 }) });
    const res = await call({ instruction: "make the goal clearer", dna: baseDna });
    expect(res.status).toBe(401);
  });

  it("rejects an invalid body", async () => {
    expect((await call({ instruction: "" })).status).toBe(400);
    expect((await call({ instruction: "make it clearer", dna: { ...baseDna, goal: "" } })).status).toBe(400);
  });

  it("returns the real suggested patch merged into, and re-validated against, the full real brief — through the shared creative-tool interface", async () => {
    const res = await call({ instruction: "make the goal clearer", dna: baseDna });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ dna: { ...baseDna, goal: "A clearer, sharper goal statement" } });
    const call0 = yandeStructured.mock.calls[0][0] as { feature: string; systemPrompt: string };
    expect(call0.feature).toBe("experience_dna_edit_suggestion");
    expect(call0.systemPrompt).toContain('Instruction: "make the goal clearer"');
    expect(call0.systemPrompt).toContain('"goal":"Launch awareness for the new collection"');
  });

  it("merges and validates cleanly on an honest no-op patch, returning the unchanged real brief rather than an error", async () => {
    yandeStructured.mockResolvedValue({ output: {}, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
    const res = await call({ instruction: "do nothing", dna: baseDna });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ dna: baseDna });
  });

  it("422s with the real error, never fabricating a result, when the suggested page edit names a slug that doesn't exist", async () => {
    yandeStructured.mockResolvedValue({ output: { pages: [{ slug: "pricing", title: "Pricing" }] }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
    const res = await call({ instruction: "edit the pricing page", dna: baseDna });
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/doesn't exist in this site's real plan/);
  });

  it("502s cleanly when the gateway fails, never fabricating a patch", async () => {
    yandeStructured.mockRejectedValue(new Error("private provider detail"));
    const res = await call({ instruction: "make the goal clearer", dna: baseDna });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("private provider detail");
  });
});
