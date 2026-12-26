import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { yandeStructured } = vi.hoisted(() => ({ yandeStructured: vi.fn() }));
vi.mock("@/lib/yande/gateway", () => ({ yandeStructured }));

import { z } from "zod";
import { registerYandeCreativeTool, getYandeCreativeTool, listYandeCreativeTools, suggestYandeCreativeEdit, __resetYandeCreativeToolsForTests } from "@/lib/yande/creative-tools";

afterEach(() => { __resetYandeCreativeToolsForTests(); vi.clearAllMocks(); });

const fixturePatchSchema = z.object({ note: z.string().max(40).optional() });
type FixtureState = { note: string };

/**
 * Real tests for the shared Yandé creative-tool interface (ledger D32 /
 * queue #15) — the one place every native capability's "ask Yandé to
 * suggest a change" route now routes through, instead of each hand-rolling
 * its own copy of this logic. tests/studio/canvas-edit-suggestion-route.test.ts
 * and tests/create/parallax-edit-suggestion-route.test.ts cover the two
 * real capabilities currently wired through it end to end; this file
 * covers the shared mechanism itself in isolation, with a disposable
 * fixture capability so it never depends on — or risks polluting — either
 * real one's own registration.
 */
describe("Yandé creative-tool registry", () => {
  it("registers a capability and lists it in the Parity Gate's real inventory", () => {
    expect(listYandeCreativeTools()).toEqual([]);
    registerYandeCreativeTool({ capability: "fixture", patchSchema: fixturePatchSchema, buildPrompt: () => "prompt" });
    expect(listYandeCreativeTools()).toEqual(["fixture"]);
    expect(getYandeCreativeTool("fixture")?.capability).toBe("fixture");
  });

  it("throws on a duplicate registration rather than silently overwriting the first one", () => {
    registerYandeCreativeTool({ capability: "fixture", patchSchema: fixturePatchSchema, buildPrompt: () => "prompt" });
    expect(() => registerYandeCreativeTool({ capability: "fixture", patchSchema: fixturePatchSchema, buildPrompt: () => "other" })).toThrow(/already registered/);
  });

  it("returns undefined for an unregistered capability, never a fabricated tool", () => {
    expect(getYandeCreativeTool("unknown-capability")).toBeUndefined();
    expect(listYandeCreativeTools()).toEqual([]);
  });
});

describe("suggestYandeCreativeEdit — the one shared mechanism every capability route calls through", () => {
  it("builds the prompt from the registered tool's own real current state and instruction, tags AI usage by capability, and returns the schema-validated patch", async () => {
    const buildPrompt = vi.fn((state: FixtureState, instruction: string) => `Current: ${state.note} | Instruction: ${instruction}`);
    registerYandeCreativeTool({ capability: "fixture", patchSchema: fixturePatchSchema, buildPrompt, maxTokens: 123 });
    yandeStructured.mockResolvedValue({ output: { note: "changed" }, model: "fixture-model", inputTokens: 1, outputTokens: 1 });

    const result = await suggestYandeCreativeEdit({ capability: "fixture", userId: "user-1", state: { note: "original" } as FixtureState, instruction: "change the note" });

    expect(result).toEqual({ note: "changed" });
    expect(buildPrompt).toHaveBeenCalledWith({ note: "original" }, "change the note");
    const call = yandeStructured.mock.calls[0][0] as { feature: string; userId: string; systemPrompt: string; maxTokens: number; data: unknown };
    expect(call.feature).toBe("fixture_edit_suggestion");
    expect(call.userId).toBe("user-1");
    expect(call.systemPrompt).toBe("Current: original | Instruction: change the note");
    expect(call.maxTokens).toBe(123);
    expect(call.data).toEqual({ instruction: "change the note", state: { note: "original" } });
  });

  it("defaults to a 300-token budget when the tool does not specify one", async () => {
    registerYandeCreativeTool({ capability: "fixture", patchSchema: fixturePatchSchema, buildPrompt: () => "prompt" });
    yandeStructured.mockResolvedValue({ output: {}, model: "fixture-model", inputTokens: 1, outputTokens: 1 });
    await suggestYandeCreativeEdit({ capability: "fixture", userId: "user-1", state: { note: "x" }, instruction: "do nothing" });
    expect((yandeStructured.mock.calls[0][0] as { maxTokens: number }).maxTokens).toBe(300);
  });

  it("throws a real, specific error for an unregistered capability rather than silently no-opting or calling the AI gateway anyway", async () => {
    await expect(suggestYandeCreativeEdit({ capability: "never-registered", userId: "user-1", state: {}, instruction: "x" })).rejects.toThrow(/No Yandé creative tool is registered for "never-registered"/);
    expect(yandeStructured).not.toHaveBeenCalled();
  });

  it("propagates the gateway's own failure rather than swallowing it — callers keep their existing try/catch-to-502 shape", async () => {
    registerYandeCreativeTool({ capability: "fixture", patchSchema: fixturePatchSchema, buildPrompt: () => "prompt" });
    yandeStructured.mockRejectedValue(new Error("gateway down"));
    await expect(suggestYandeCreativeEdit({ capability: "fixture", userId: "user-1", state: { note: "x" }, instruction: "change it" })).rejects.toThrow("gateway down");
  });
});
