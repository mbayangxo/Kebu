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

import { POST } from "@/app/api/create/motion-edit-suggestion/route";

/**
 * Real route-level coverage for /api/create/motion-edit-suggestion — mirrors
 * tests/create/parallax-edit-suggestion-route.test.ts exactly, since both routes go through the
 * same shared Yandé creative-tool interface (lib/yande/creative-tools.ts).
 */
const baseMotion = { version: 1 as const, preset: "fade" as const, trigger: "enter" as const, duration: 500, delay: 0, distance: 24, easing: "ease-out" as const, enabled: true };

function request(body: unknown) {
  return new Request("https://kebu.test/api/create/motion-edit-suggestion", {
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
  yandeStructured.mockResolvedValue({ output: { duration: 900, easing: "ease-in-out" }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
});

describe("Yande motion-edit-suggestion route", () => {
  it("503s when Yande is not configured, before any auth or model call", async () => {
    yandeConfigured.mockReturnValue(false);
    const res = await call({ instruction: "fade in slower", motion: baseMotion });
    expect(res.status).toBe(503);
    expect(requireUser).not.toHaveBeenCalled();
    expect(yandeStructured).not.toHaveBeenCalled();
  });

  it("rate-limits before any real work", async () => {
    builderRateLimit.mockReturnValueOnce(new Response("", { status: 429 }));
    const res = await call({ instruction: "fade in slower", motion: baseMotion });
    expect(res.status).toBe(429);
  });

  it("requires sign-in", async () => {
    requireUser.mockResolvedValue({ error: Response.json({ error: "Sign in." }, { status: 401 }) });
    const res = await call({ instruction: "fade in slower", motion: baseMotion });
    expect(res.status).toBe(401);
  });

  it("rejects an invalid body", async () => {
    expect((await call({ instruction: "" })).status).toBe(400);
    expect((await call({ instruction: "fade in slower", motion: { ...baseMotion, duration: 99999 } })).status).toBe(400);
  });

  it("returns the real suggested patch merged into, and re-validated against, the full real motion settings — through the shared creative-tool interface", async () => {
    const res = await call({ instruction: "slow it down and ease in-out", motion: baseMotion });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ motion: { ...baseMotion, duration: 900, easing: "ease-in-out" } });
    const call0 = yandeStructured.mock.calls[0][0] as { feature: string; systemPrompt: string };
    expect(call0.feature).toBe("motion_edit_suggestion");
    expect(call0.systemPrompt).toContain('Instruction: "slow it down and ease in-out"');
    expect(call0.systemPrompt).toContain('"duration":500');
  });

  it("merges and validates cleanly on an honest no-op patch, returning the unchanged real motion settings rather than an error", async () => {
    yandeStructured.mockResolvedValue({ output: {}, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
    const res = await call({ instruction: "do nothing", motion: baseMotion });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ motion: baseMotion });
  });

  it("502s cleanly when the gateway fails, never fabricating a patch", async () => {
    yandeStructured.mockRejectedValue(new Error("private provider detail"));
    const res = await call({ instruction: "fade in slower", motion: baseMotion });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("private provider detail");
  });

  describe("kinetic/stagger nodeType grounding (ledger D58's narrow, bounded reading)", () => {
    it("applies a kinetic/stagger suggestion when the real element is a text node", async () => {
      yandeStructured.mockResolvedValue({ output: { kinetic: "letters", stagger: 60 }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
      const res = await call({ instruction: "stagger it letter by letter", motion: baseMotion, nodeType: "text" });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ motion: { ...baseMotion, kinetic: "letters", stagger: 60 } });
    });

    it("422s a kinetic/stagger suggestion when the real element is not a text node — never silently inert", async () => {
      yandeStructured.mockResolvedValue({ output: { kinetic: "words" }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
      const res = await call({ instruction: "stagger it word by word", motion: baseMotion, nodeType: "shape" });
      expect(res.status).toBe(422);
      expect((await res.json()).error).toMatch(/text element/i);
    });

    it("defaults nodeType to the empty string (matches no real type) when an old client omits it, still refusing kinetic/stagger", async () => {
      yandeStructured.mockResolvedValue({ output: { kinetic: "letters" }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
      const res = await call({ instruction: "stagger it", motion: baseMotion });
      expect(res.status).toBe(422);
    });

    it("tells the model whether this real element is a text element, in the system prompt", async () => {
      await call({ instruction: "slow it down", motion: baseMotion, nodeType: "text" });
      const textPrompt = (yandeStructured.mock.calls[0][0] as { systemPrompt: string }).systemPrompt;
      expect(textPrompt).toMatch(/This element is a text element/i);

      vi.clearAllMocks();
      yandeStructured.mockResolvedValue({ output: {}, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
      await call({ instruction: "slow it down", motion: baseMotion, nodeType: "shape" });
      const shapePrompt = (yandeStructured.mock.calls[0][0] as { systemPrompt: string }).systemPrompt;
      expect(shapePrompt).toMatch(/This element is NOT a text element/i);
    });
  });
});
