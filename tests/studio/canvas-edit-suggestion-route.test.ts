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
function accountPreference(ai_enabled: boolean | null, error: Error | null = null) {
  const maybeSingle = async () => ({ data: ai_enabled === null ? null : { ai_enabled }, error });
  return { from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }) };
}

import { POST } from "@/app/api/studio/canvas-edit-suggestion/route";

// The full real layer shape (canvasLayerSchema) — this route now validates
// and merges against it, not a hand-rolled narrow subset (see
// docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md §1).
const baseLayer = { id: "layer-1", type: "text", name: "Headline", x: 10, y: 10, width: 200, height: 60, rotation: 0, opacity: 1, locked: false, text: "Hello", fontSize: 32, color: "#000000" };

function request(body: unknown) {
  return new Request("https://kebu.test/api/studio/canvas-edit-suggestion", {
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
  requireUser.mockResolvedValue({ supabase: accountPreference(true), user: { id: "user-1", email: "owner@kebu.test" } });
  yandeStructured.mockResolvedValue({ output: { color: "orange", fontSize: 48 }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
});

describe("Yande canvas-edit-suggestion route", () => {
  it("503s when Yande is not configured, before any auth or model call", async () => {
    yandeConfigured.mockReturnValue(false);
    const res = await call({ instruction: "make it orange", layer: baseLayer });
    expect(res.status).toBe(503);
    expect(requireUser).not.toHaveBeenCalled();
    expect(yandeStructured).not.toHaveBeenCalled();
  });

  it("rate-limits before any real work", async () => {
    builderRateLimit.mockReturnValueOnce(new Response("", { status: 429 }));
    const res = await call({ instruction: "make it orange", layer: baseLayer });
    expect(res.status).toBe(429);
  });

  it.each([accountPreference(false), accountPreference(null), accountPreference(null, new Error("offline"))])(
    "keeps canvas content local without confirmed account permission",
    async supabase => {
      requireUser.mockResolvedValue({ supabase, user: { id: "user-1" } });
      expect((await call({ instruction: "make it orange", layer: baseLayer })).status).toBe(403);
      expect(yandeStructured).not.toHaveBeenCalled();
    },
  );

  it("requires sign-in", async () => {
    requireUser.mockResolvedValue({ error: Response.json({ error: "Sign in." }, { status: 401 }) });
    const res = await call({ instruction: "make it orange", layer: baseLayer });
    expect(res.status).toBe(401);
  });

  it("rejects an invalid body", async () => {
    expect((await call({ instruction: "", layer: baseLayer })).status).toBe(400);
    expect((await call({ instruction: "make it orange" })).status).toBe(400);
    expect((await call({ instruction: "make it orange", layer: { ...baseLayer, fontSize: 9999 } })).status).toBe(400);
  });

  it("returns the real suggested patch merged into, and re-validated against, the full real layer — through the shared creative-tool interface", async () => {
    const res = await call({ instruction: "make it bigger and orange", layer: baseLayer });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ layer: { ...baseLayer, color: "orange", fontSize: 48 } });
    const call0 = yandeStructured.mock.calls[0][0] as { feature: string; systemPrompt: string };
    expect(call0.feature).toBe("canvas_edit_suggestion");
    expect(call0.systemPrompt).toContain('Instruction: "make it bigger and orange"');
    expect(call0.systemPrompt).toContain('"fontSize":32');
  });

  it("merges and validates cleanly through the route on an honest no-op patch (nothing confidently changeable), returning the unchanged real layer rather than an error", async () => {
    yandeStructured.mockResolvedValue({ output: {}, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
    const res = await call({ instruction: "do nothing", layer: baseLayer });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ layer: baseLayer });
  });

  it("502s cleanly when the gateway fails, never fabricating a patch", async () => {
    yandeStructured.mockRejectedValue(new Error("private provider detail"));
    const res = await call({ instruction: "make it orange", layer: baseLayer });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("private provider detail");
  });
});
