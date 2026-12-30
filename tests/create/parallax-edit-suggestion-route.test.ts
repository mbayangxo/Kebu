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
vi.mock("@/lib/yande/ai-independence", () => ({ isAiEnabledForCaller: async () => ({ enabled: true }) }));

import { POST } from "@/app/api/create/parallax-edit-suggestion/route";

/**
 * Real route-level coverage for /api/create/parallax-edit-suggestion — this
 * route had none before this batch (lib/yande/parallax-edit.ts's own
 * pure-function tests covered the schema/prompt/merge logic, never the
 * HTTP route itself). Mirrors the shape of
 * tests/studio/canvas-edit-suggestion-route.test.ts exactly, since both
 * routes now go through the same shared Yandé creative-tool interface
 * (lib/yande/creative-tools.ts).
 */
const baseParallax = { version: 1 as const, enabled: true, axis: "y" as const, xSpeed: 0, ySpeed: 0.5, xDistancePx: 0, yDistancePx: 200, easing: "smooth" as const, pin: { enabled: false, startOffsetPx: 0, durationPx: 1000, release: "snap" as const }, input: { scroll: true, mouse: { enabled: false, strength: 0 }, touch: { enabled: false, strength: 0 } }, reducedMotion: "static" as const };

function request(body: unknown) {
  return new Request("https://kebu.test/api/create/parallax-edit-suggestion", {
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
  yandeStructured.mockResolvedValue({ output: { ySpeed: 1.2, easing: "in-out-quad" }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
});

describe("Yande parallax-edit-suggestion route", () => {
  it("503s when Yande is not configured, before any auth or model call", async () => {
    yandeConfigured.mockReturnValue(false);
    const res = await call({ instruction: "drift faster", parallax: baseParallax });
    expect(res.status).toBe(503);
    expect(requireUser).not.toHaveBeenCalled();
    expect(yandeStructured).not.toHaveBeenCalled();
  });

  it("rate-limits before any real work", async () => {
    builderRateLimit.mockReturnValueOnce(new Response("", { status: 429 }));
    const res = await call({ instruction: "drift faster", parallax: baseParallax });
    expect(res.status).toBe(429);
  });

  it("requires sign-in", async () => {
    requireUser.mockResolvedValue({ error: Response.json({ error: "Sign in." }, { status: 401 }) });
    const res = await call({ instruction: "drift faster", parallax: baseParallax });
    expect(res.status).toBe(401);
  });

  it("rejects an invalid body", async () => {
    expect((await call({ instruction: "" })).status).toBe(400);
    expect((await call({ instruction: "drift faster", parallax: { ...baseParallax, ySpeed: 99 } })).status).toBe(400);
  });

  it("returns the real suggested patch merged into, and re-validated against, the full real parallax settings — through the shared creative-tool interface", async () => {
    const res = await call({ instruction: "drift faster and ease in-out", parallax: baseParallax });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ parallax: { ...baseParallax, ySpeed: 1.2, easing: "in-out-quad" } });
    const call0 = yandeStructured.mock.calls[0][0] as { feature: string; systemPrompt: string };
    expect(call0.feature).toBe("parallax_edit_suggestion");
    expect(call0.systemPrompt).toContain('Instruction: "drift faster and ease in-out"');
    expect(call0.systemPrompt).toContain('"ySpeed":0.5');
  });

  it("merges and validates cleanly on an honest no-op patch, returning the unchanged real parallax settings rather than an error", async () => {
    yandeStructured.mockResolvedValue({ output: {}, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
    const res = await call({ instruction: "do nothing", parallax: baseParallax });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ parallax: baseParallax });
  });

  it("502s cleanly when the gateway fails, never fabricating a patch", async () => {
    yandeStructured.mockRejectedValue(new Error("private provider detail"));
    const res = await call({ instruction: "drift faster", parallax: baseParallax });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("private provider detail");
  });
});
