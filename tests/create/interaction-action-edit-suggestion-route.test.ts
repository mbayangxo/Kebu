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

import { POST } from "@/app/api/create/interaction-action-edit-suggestion/route";

/**
 * Real route-level coverage for the first genuinely NEW capability wired
 * through the shared Yandé creative-tool interface
 * (docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md §12). Mirrors the shape of
 * tests/create/parallax-edit-suggestion-route.test.ts and
 * tests/studio/canvas-edit-suggestion-route.test.ts, since all three now
 * go through the same lib/yande/creative-tools.ts mechanism.
 */
const availableTargets = [{ id: "contact-section", type: "section" }, { id: "hero-image", type: "image" }];

function request(body: unknown) {
  return new Request("https://kebu.test/api/create/interaction-action-edit-suggestion", {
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
  yandeStructured.mockResolvedValue({ output: { action: "scroll-to", targetNodeId: "contact-section" }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
});

describe("Yande interaction-action-edit-suggestion route", () => {
  it("503s when Yande is not configured, before any auth or model call", async () => {
    yandeConfigured.mockReturnValue(false);
    const res = await call({ instruction: "scroll to contact", availableTargets });
    expect(res.status).toBe(503);
    expect(requireUser).not.toHaveBeenCalled();
    expect(yandeStructured).not.toHaveBeenCalled();
  });

  it("rate-limits before any real work", async () => {
    builderRateLimit.mockReturnValueOnce(new Response("", { status: 429 }));
    const res = await call({ instruction: "scroll to contact", availableTargets });
    expect(res.status).toBe(429);
  });

  it("requires sign-in", async () => {
    requireUser.mockResolvedValue({ error: Response.json({ error: "Sign in." }, { status: 401 }) });
    const res = await call({ instruction: "scroll to contact", availableTargets });
    expect(res.status).toBe(401);
  });

  it("rejects an invalid body", async () => {
    expect((await call({ instruction: "" , availableTargets })).status).toBe(400);
    expect((await call({ instruction: "scroll to contact" })).status).toBe(400);
  });

  it("returns the real suggested action merged into, and re-validated against, the real native schema and the real available targets — through the shared creative-tool interface", async () => {
    const res = await call({ instruction: "when clicked, scroll to the contact section", availableTargets });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ interactionAction: { version: 1, trigger: "click", action: "scroll-to", targetNodeId: "contact-section" } });
    const call0 = yandeStructured.mock.calls[0][0] as { feature: string; systemPrompt: string };
    expect(call0.feature).toBe("interaction_action_edit_suggestion");
    expect(call0.systemPrompt).toContain('Instruction: "when clicked, scroll to the contact section"');
    expect(call0.systemPrompt).toContain('"id":"contact-section"');
  });

  it("422s when the model proposes a target that does not exist among the real available targets, rather than saving a hallucinated reference", async () => {
    yandeStructured.mockResolvedValue({ output: { action: "scroll-to", targetNodeId: "a-section-that-does-not-exist" }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
    const res = await call({ instruction: "scroll to contact", availableTargets });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "That target element no longer exists on this page." });
  });

  it("422s when the merged result fails the real cross-field constraint (open-url with no url)", async () => {
    yandeStructured.mockResolvedValue({ output: { action: "open-url" }, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
    const res = await call({ instruction: "make it a link", availableTargets });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "That change would be an invalid click action." });
  });

  it("502s cleanly when the gateway fails, never fabricating a suggestion", async () => {
    yandeStructured.mockRejectedValue(new Error("private provider detail"));
    const res = await call({ instruction: "scroll to contact", availableTargets });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("private provider detail");
  });
});
