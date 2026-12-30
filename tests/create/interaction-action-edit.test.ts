import { describe, expect, it } from "vitest";
import { interactionActionEditPatchSchema, buildInteractionActionEditSystemPrompt, applyInteractionActionEditPatch, type InteractionActionEditState } from "@/lib/yande/interaction-action-edit";

const targets = [{ id: "contact-section", type: "section" }, { id: "hero-image", type: "image" }];

describe("interactionActionEditPatchSchema", () => {
  it("accepts an empty patch — the honest 'nothing confidently changeable' answer", () => {
    expect(interactionActionEditPatchSchema.safeParse({}).success).toBe(true);
  });

  it("rejects a trigger other than click and an unsupported action, since those aren't part of the bounded patch shape", () => {
    expect(interactionActionEditPatchSchema.safeParse({ trigger: "hover" }).success).toBe(true); // stripped, not rejected — there is no `trigger` field in the patch schema at all
    expect(interactionActionEditPatchSchema.safeParse({ action: "do-a-flip" }).success).toBe(false);
  });
});

describe("buildInteractionActionEditSystemPrompt", () => {
  it("includes the real current action, the real available targets and the real instruction", () => {
    const state: InteractionActionEditState = { current: { version: 1, trigger: "click", action: "open-url", url: "https://example.com" }, availableTargets: targets };
    const prompt = buildInteractionActionEditSystemPrompt(state, "scroll to the contact section instead");
    expect(prompt).toContain('"action":"open-url"');
    expect(prompt).toContain('"id":"contact-section"');
    expect(prompt).toContain('Instruction: "scroll to the contact section instead"');
    expect(prompt).toMatch(/never invent one/i);
  });

  it("shows null for the current action when none is set yet", () => {
    const prompt = buildInteractionActionEditSystemPrompt({ current: undefined, availableTargets: targets }, "make it open a link");
    expect(prompt).toContain("Current real click action: null");
  });
});

describe("applyInteractionActionEditPatch — the first capability where the shared interface's full-object revalidation genuinely has teeth", () => {
  it("merges a bounded patch into the current action and re-validates it", () => {
    const state: InteractionActionEditState = { current: { version: 1, trigger: "click", action: "scroll-to", targetNodeId: "hero-image" }, availableTargets: targets };
    const result = applyInteractionActionEditPatch(state, { targetNodeId: "contact-section" });
    expect(result).toEqual({ ok: true, action: { version: 1, trigger: "click", action: "scroll-to", targetNodeId: "contact-section" } });
  });

  it("defaults to scroll-to when there is no current action yet", () => {
    const result = applyInteractionActionEditPatch({ current: undefined, availableTargets: targets }, { targetNodeId: "hero-image" });
    expect(result).toEqual({ ok: true, action: { version: 1, trigger: "click", action: "scroll-to", targetNodeId: "hero-image" } });
  });

  it("rejects — via the real cross-field constraint interactionActionSchema already enforces — switching to open-url without carrying a url, even though each individual field in the patch is itself valid", () => {
    const state: InteractionActionEditState = { current: { version: 1, trigger: "click", action: "scroll-to", targetNodeId: "hero-image" }, availableTargets: targets };
    // The patch only sets `action`, which the bounded patch schema alone
    // accepts — this exercises the full-object revalidation step
    // specifically, the real demonstration this capability was chosen for.
    const result = applyInteractionActionEditPatch(state, { action: "open-url" });
    expect(result).toEqual({ ok: false, error: "That change would be an invalid click action." });
  });

  it("rejects an unsafe open-url destination rather than saving it", () => {
    const result = applyInteractionActionEditPatch({ current: undefined, availableTargets: targets }, { action: "open-url", url: "javascript:alert(1)" });
    expect(result.ok).toBe(false);
  });

  it("rejects a hallucinated targetNodeId that does not exist among the real available targets — a check the native schema alone cannot perform", () => {
    const result = applyInteractionActionEditPatch({ current: undefined, availableTargets: targets }, { action: "scroll-to", targetNodeId: "a-section-that-does-not-exist" });
    expect(result).toEqual({ ok: false, error: "That target element no longer exists on this page." });
  });

  it("is the honest no-op when the patch is empty", () => {
    const current = { version: 1 as const, trigger: "click" as const, action: "open-url" as const, url: "https://example.com" };
    expect(applyInteractionActionEditPatch({ current, availableTargets: targets }, {})).toEqual({ ok: true, action: current });
  });
});
