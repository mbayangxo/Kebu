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

import { POST } from "@/app/api/create/brand-brain-apply-suggestion/route";

/**
 * Real route-level coverage for /api/create/brand-brain-apply-suggestion — mirrors
 * tests/create/preset-apply-suggestion-route.test.ts, both going through the same shared Yandé
 * creative-tool interface (lib/yande/creative-tools.ts) with the same selection shape.
 */
const profiles = [
  { id: "profile-1", name: "Main brand" },
  { id: "profile-2", name: "Holiday campaign" },
];

function request(body: unknown) {
  return new Request("https://kebu.test/api/create/brand-brain-apply-suggestion", {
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
  yandeStructured.mockResolvedValue({ output: { profileId: "profile-1" }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
});

describe("Yande brand-brain-apply-suggestion route", () => {
  it("503s when Yande is not configured, before any auth or model call", async () => {
    yandeConfigured.mockReturnValue(false);
    const res = await call({ instruction: "apply the main brand profile", profiles });
    expect(res.status).toBe(503);
    expect(requireUser).not.toHaveBeenCalled();
    expect(yandeStructured).not.toHaveBeenCalled();
  });

  it("rate-limits before any real work", async () => {
    builderRateLimit.mockReturnValueOnce(new Response("", { status: 429 }));
    const res = await call({ instruction: "apply the main brand profile", profiles });
    expect(res.status).toBe(429);
  });

  it("requires sign-in", async () => {
    requireUser.mockResolvedValue({ error: Response.json({ error: "Sign in." }, { status: 401 }) });
    const res = await call({ instruction: "apply the main brand profile", profiles });
    expect(res.status).toBe(401);
  });

  it("rejects an invalid body", async () => {
    expect((await call({ instruction: "" })).status).toBe(400);
    expect((await call({ instruction: "apply it", profiles: [{ id: "", name: "" }] })).status).toBe(400);
  });

  it("returns the real chosen id, validated against the real list sent — through the shared creative-tool interface", async () => {
    const res = await call({ instruction: "apply the main brand profile", profiles });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ chosenId: "profile-1" });
    const call0 = yandeStructured.mock.calls[0][0] as { feature: string; systemPrompt: string };
    expect(call0.feature).toBe("brand_brain_apply_edit_suggestion");
    expect(call0.systemPrompt).toContain('Instruction: "apply the main brand profile"');
    expect(call0.systemPrompt).toContain('"name":"Main brand"');
  });

  it("returns a null chosenId, not an error, on an honest no-op — the client surfaces the 'wasn't sure' message itself", async () => {
    yandeStructured.mockResolvedValue({ output: {}, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
    const res = await call({ instruction: "do nothing", profiles });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ chosenId: null });
  });

  it("422s with the real error, never fabricating a choice, when the suggested id isn't in the real list sent", async () => {
    yandeStructured.mockResolvedValue({ output: { profileId: "profile-does-not-exist" }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
    const res = await call({ instruction: "apply something", profiles });
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/isn't among your real saved Brand Brain profiles/);
  });

  it("502s cleanly when the gateway fails, never fabricating a choice", async () => {
    yandeStructured.mockRejectedValue(new Error("private provider detail"));
    const res = await call({ instruction: "apply the main brand profile", profiles });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("private provider detail");
  });
});
