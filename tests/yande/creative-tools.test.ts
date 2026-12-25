import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { yandeStructured } = vi.hoisted(() => ({ yandeStructured: vi.fn() }));
vi.mock("@/lib/yande/gateway", () => ({ yandeStructured }));

import { z } from "zod";
import { registerYandeCreativeTool, getYandeCreativeTool, listYandeCreativeTools, suggestYandeCreativeEdit, __resetYandeCreativeToolsForTests, type YandeCreativeEditResult } from "@/lib/yande/creative-tools";

afterEach(() => { __resetYandeCreativeToolsForTests(); vi.clearAllMocks(); });

const fixturePatchSchema = z.object({ note: z.string().max(40).optional() });
type FixtureState = { note: string };
/** A real, bounded merge-and-revalidate step, mirroring applyParallaxEditPatch/applyCanvasEditPatch's own shape, so this fixture exercises the same "reject, never clamp, an invalid merge" contract every real tool must provide. */
function fixtureApplyPatch(state: FixtureState, patch: { note?: string }): YandeCreativeEditResult<FixtureState> {
  const next = { note: patch.note ?? state.note };
  if (next.note.length > 10) return { ok: false, error: "That note would be too long." };
  return { ok: true, state: next };
}

/**
 * Real tests for the shared Yandé creative-tool interface (ledger D32 /
 * queue #15) — the one place every native capability's "ask Yandé to
 * suggest a change" route now routes through, instead of each hand-rolling
 * its own copy of this logic. `applyPatch` is required on every registered
 * tool (not optional) precisely because the audit found one real
 * capability (Studio's canvas layer) shipped without the full-object
 * re-validation step its sibling (Builder's parallax) already had — see
 * docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md §1.
 * tests/studio/canvas-edit-suggestion-route.test.ts and
 * tests/create/parallax-edit-suggestion-route.test.ts cover the two real
 * capabilities currently wired through it end to end; this file covers
 * the shared mechanism itself in isolation, with a disposable fixture
 * capability so it never depends on — or risks polluting — either real
 * one's own registration.
 */
describe("Yandé creative-tool registry", () => {
  it("registers a capability and lists it in the Parity Gate's real inventory", () => {
    expect(listYandeCreativeTools()).toEqual([]);
    registerYandeCreativeTool({ capability: "fixture", patchSchema: fixturePatchSchema, buildPrompt: () => "prompt", applyPatch: fixtureApplyPatch });
    expect(listYandeCreativeTools()).toEqual(["fixture"]);
    expect(getYandeCreativeTool("fixture")?.capability).toBe("fixture");
  });

  it("throws on a duplicate registration rather than silently overwriting the first one", () => {
    registerYandeCreativeTool({ capability: "fixture", patchSchema: fixturePatchSchema, buildPrompt: () => "prompt", applyPatch: fixtureApplyPatch });
    expect(() => registerYandeCreativeTool({ capability: "fixture", patchSchema: fixturePatchSchema, buildPrompt: () => "other", applyPatch: fixtureApplyPatch })).toThrow(/already registered/);
  });

  it("returns undefined for an unregistered capability, never a fabricated tool", () => {
    expect(getYandeCreativeTool("unknown-capability")).toBeUndefined();
    expect(listYandeCreativeTools()).toEqual([]);
  });
});

describe("suggestYandeCreativeEdit — the one shared mechanism every capability route calls through", () => {
  it("builds the prompt from the registered tool's own real current state and instruction, tags AI usage by capability, and returns the merged-and-validated state, never a raw patch", async () => {
    const buildPrompt = vi.fn((state: FixtureState, instruction: string) => `Current: ${state.note} | Instruction: ${instruction}`);
    registerYandeCreativeTool({ capability: "fixture", patchSchema: fixturePatchSchema, buildPrompt, applyPatch: fixtureApplyPatch, maxTokens: 123 });
    yandeStructured.mockResolvedValue({ output: { note: "changed" }, model: "fixture-model", inputTokens: 1, outputTokens: 1 });

    const result = await suggestYandeCreativeEdit({ capability: "fixture", userId: "user-1", state: { note: "original" } as FixtureState, instruction: "change the note" });

    expect(result).toEqual({ ok: true, state: { note: "changed" } });
    expect(buildPrompt).toHaveBeenCalledWith({ note: "original" }, "change the note");
    const call = yandeStructured.mock.calls[0][0] as { feature: string; userId: string; systemPrompt: string; maxTokens: number; data: unknown };
    expect(call.feature).toBe("fixture_edit_suggestion");
    expect(call.userId).toBe("user-1");
    expect(call.systemPrompt).toBe("Current: original | Instruction: change the note");
    expect(call.maxTokens).toBe(123);
    expect(call.data).toEqual({ instruction: "change the note", state: { note: "original" } });
  });

  it("returns a specific ok:false — never throws — when the merged result fails the tool's own re-validation", async () => {
    registerYandeCreativeTool({ capability: "fixture", patchSchema: fixturePatchSchema, buildPrompt: () => "prompt", applyPatch: fixtureApplyPatch });
    yandeStructured.mockResolvedValue({ output: { note: "this note is much too long" }, model: "fixture-model", inputTokens: 1, outputTokens: 1 });
    const result = await suggestYandeCreativeEdit({ capability: "fixture", userId: "user-1", state: { note: "x" }, instruction: "make it longer" });
    expect(result).toEqual({ ok: false, error: "That note would be too long." });
  });

  it("defaults to a 300-token budget when the tool does not specify one", async () => {
    registerYandeCreativeTool({ capability: "fixture", patchSchema: fixturePatchSchema, buildPrompt: () => "prompt", applyPatch: fixtureApplyPatch });
    yandeStructured.mockResolvedValue({ output: {}, model: "fixture-model", inputTokens: 1, outputTokens: 1 });
    await suggestYandeCreativeEdit({ capability: "fixture", userId: "user-1", state: { note: "x" }, instruction: "do nothing" });
    expect((yandeStructured.mock.calls[0][0] as { maxTokens: number }).maxTokens).toBe(300);
  });

  it("throws a real, specific error for an unregistered capability rather than silently no-opting or calling the AI gateway anyway", async () => {
    await expect(suggestYandeCreativeEdit({ capability: "never-registered", userId: "user-1", state: {}, instruction: "x" })).rejects.toThrow(/No Yandé creative tool is registered for "never-registered"/);
    expect(yandeStructured).not.toHaveBeenCalled();
  });

  it("propagates the gateway's own failure rather than swallowing it — callers keep their existing try/catch-to-502 shape, distinct from an ok:false merge rejection", async () => {
    registerYandeCreativeTool({ capability: "fixture", patchSchema: fixturePatchSchema, buildPrompt: () => "prompt", applyPatch: fixtureApplyPatch });
    yandeStructured.mockRejectedValue(new Error("gateway down"));
    await expect(suggestYandeCreativeEdit({ capability: "fixture", userId: "user-1", state: { note: "x" }, instruction: "change it" })).rejects.toThrow("gateway down");
  });
});
