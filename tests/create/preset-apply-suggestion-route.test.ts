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

import { POST } from "@/app/api/create/preset-apply-suggestion/route";

/**
 * Real route-level coverage for /api/create/preset-apply-suggestion — mirrors the sibling
 * *-edit-suggestion route tests, both going through the same shared Yandé creative-tool
 * interface (lib/yande/creative-tools.ts), adapted to this capability's selection shape
 * (chosenId, not a merged settings object).
 */
const presets = [
  { id: "preset-1", name: "Drift and lift", sourceType: "image" },
  { id: "preset-2", name: "Quiet fade", sourceType: "text" },
];

function request(body: unknown) {
  return new Request("https://kebu.test/api/create/preset-apply-suggestion", {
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
  yandeStructured.mockResolvedValue({ output: { presetId: "preset-1" }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
});

describe("Yande preset-apply-suggestion route", () => {
  it("503s when Yande is not configured, before any auth or model call", async () => {
    yandeConfigured.mockReturnValue(false);
    const res = await call({ instruction: "apply drift and lift", presets });
    expect(res.status).toBe(503);
    expect(requireUser).not.toHaveBeenCalled();
    expect(yandeStructured).not.toHaveBeenCalled();
  });

  it("rate-limits before any real work", async () => {
    builderRateLimit.mockReturnValueOnce(new Response("", { status: 429 }));
    const res = await call({ instruction: "apply drift and lift", presets });
    expect(res.status).toBe(429);
  });

  it("requires sign-in", async () => {
    requireUser.mockResolvedValue({ error: Response.json({ error: "Sign in." }, { status: 401 }) });
    const res = await call({ instruction: "apply drift and lift", presets });
    expect(res.status).toBe(401);
  });

  it("rejects an invalid body", async () => {
    expect((await call({ instruction: "" })).status).toBe(400);
    expect((await call({ instruction: "apply it", presets: [{ id: "", name: "", sourceType: "" }] })).status).toBe(400);
  });

  it("returns the real chosen id, validated against the real list sent — through the shared creative-tool interface", async () => {
    const res = await call({ instruction: "apply drift and lift", presets });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ chosenId: "preset-1" });
    const call0 = yandeStructured.mock.calls[0][0] as { feature: string; systemPrompt: string };
    expect(call0.feature).toBe("preset_apply_edit_suggestion");
    expect(call0.systemPrompt).toContain('Instruction: "apply drift and lift"');
    expect(call0.systemPrompt).toContain('"name":"Drift and lift"');
  });

  it("returns a null chosenId, not an error, on an honest no-op — the client surfaces the 'wasn't sure' message itself", async () => {
    yandeStructured.mockResolvedValue({ output: {}, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
    const res = await call({ instruction: "do nothing", presets });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ chosenId: null });
  });

  it("422s with the real error, never fabricating a choice, when the suggested id isn't in the real list sent", async () => {
    yandeStructured.mockResolvedValue({ output: { presetId: "preset-does-not-exist" }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
    const res = await call({ instruction: "apply something", presets });
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/isn't among your real saved presets/);
  });

  it("502s cleanly when the gateway fails, never fabricating a choice", async () => {
    yandeStructured.mockRejectedValue(new Error("private provider detail"));
    const res = await call({ instruction: "apply drift and lift", presets });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("private provider detail");
  });
});
