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

import { POST } from "@/app/api/create/rich-text-edit-suggestion/route";

/**
 * Real route-level coverage for /api/create/rich-text-edit-suggestion — mirrors
 * tests/create/parallax-edit-suggestion-route.test.ts and motion-edit-suggestion-route.test.ts,
 * both of which go through the same shared Yandé creative-tool interface
 * (lib/yande/creative-tools.ts), plus one check unique to this route: the sent runs must
 * actually join back to the sent text before either is trusted as "the real current state".
 */
function request(body: unknown) {
  return new Request("https://kebu.test/api/create/rich-text-edit-suggestion", {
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
  yandeStructured.mockResolvedValue({ output: { formats: [{ match: "shipping", mark: "bold", value: true }] }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
});

describe("Yande rich-text-edit-suggestion route", () => {
  it("503s when Yande is not configured, before any auth or model call", async () => {
    yandeConfigured.mockReturnValue(false);
    const res = await call({ instruction: "make 'shipping' bold", text: "Free shipping today" });
    expect(res.status).toBe(503);
    expect(requireUser).not.toHaveBeenCalled();
    expect(yandeStructured).not.toHaveBeenCalled();
  });

  it("rate-limits before any real work", async () => {
    builderRateLimit.mockReturnValueOnce(new Response("", { status: 429 }));
    const res = await call({ instruction: "make 'shipping' bold", text: "Free shipping today" });
    expect(res.status).toBe(429);
  });

  it("requires sign-in", async () => {
    requireUser.mockResolvedValue({ error: Response.json({ error: "Sign in." }, { status: 401 }) });
    const res = await call({ instruction: "make 'shipping' bold", text: "Free shipping today" });
    expect(res.status).toBe(401);
  });

  it("rejects an invalid body", async () => {
    expect((await call({ instruction: "" })).status).toBe(400);
    expect((await call({ instruction: "make it bold", text: "x".repeat(5001) })).status).toBe(400);
  });

  it("rejects sent runs that don't join back to the sent text, before trusting either as real state", async () => {
    const res = await call({ instruction: "make it bold", text: "Free shipping today", runs: [{ text: "Something else entirely" }] });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "The sent formatting doesn't match the sent text." });
    expect(yandeStructured).not.toHaveBeenCalled();
  });

  it("returns the real suggested formatting merged into, and re-validated against, the real current text — through the shared creative-tool interface", async () => {
    const res = await call({ instruction: "make 'shipping' bold", text: "Free shipping today" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ runs: [{ text: "Free " }, { text: "shipping", bold: true }, { text: " today" }] });
    const call0 = yandeStructured.mock.calls[0][0] as { feature: string; systemPrompt: string };
    expect(call0.feature).toBe("rich_text_edit_suggestion");
    expect(call0.systemPrompt).toContain('Instruction: "make \'shipping\' bold"');
    expect(call0.systemPrompt).toContain('"Free shipping today"');
  });

  it("merges and validates cleanly on an honest no-op patch, returning the unchanged real runs rather than an error", async () => {
    yandeStructured.mockResolvedValue({ output: {}, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
    const res = await call({ instruction: "do nothing", text: "Free shipping today", runs: [{ text: "Free shipping today" }] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ runs: [{ text: "Free shipping today" }] });
  });

  it("422s with the real error, never partially applying, when the suggested match doesn't exist verbatim in the real text", async () => {
    yandeStructured.mockResolvedValue({ output: { formats: [{ match: "free trial", mark: "bold", value: true }] }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
    const res = await call({ instruction: "make 'free trial' bold", text: "Free shipping today" });
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/doesn't appear in this element's real text/);
  });

  it("502s cleanly when the gateway fails, never fabricating a formatting result", async () => {
    yandeStructured.mockRejectedValue(new Error("private provider detail"));
    const res = await call({ instruction: "make 'shipping' bold", text: "Free shipping today" });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("private provider detail");
  });
});
