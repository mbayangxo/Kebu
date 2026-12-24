import { describe, expect, it } from "vitest";
import { applyCreativePresetOps, defaultNativeMotion, defaultNativeParallax, extractCreativePreset, expectFor, type KcdDocument, type NodeId, type Op } from "@/lib/creative-core";
import { prepareBuilderTransaction } from "@/lib/create/kcd-write-boundary";
import { content, emptyDocument, node, PAGE_A, uuidFor } from "./helpers";

const source = uuidFor(1, 0xa1) as NodeId;
const target = uuidFor(1, 0xa2) as NodeId;

function fixture() {
  const doc = emptyDocument([PAGE_A]); doc.meta.documentSchemaVersion = "kcd-1";
  doc.nodes[source] = node({ id: source, type: "section", pageId: PAGE_A, orderKey: "V" });
  doc.nodes[target] = node({ id: target, type: "section", pageId: PAGE_A, orderKey: "W" });
  return doc;
}

function apply(doc: KcdDocument, ops: Op[]) {
  const result = prepareBuilderTransaction(doc, { txId: uuidFor(1, 0xa3), origin: "user", label: "Preset", ops, expect: expectFor(doc, ops) });
  if (!result.ok) throw new Error(result.error.message);
  return result.prediction;
}

describe("extractCreativePreset", () => {
  it("refuses to save a preset from an element with nothing set", () => {
    const doc = fixture();
    const result = extractCreativePreset(doc.nodes[source], "My preset");
    expect(result).toEqual({ ok: false, error: "This element has no motion, interaction or parallax set — nothing to save yet." });
  });

  it("refuses an empty name", () => {
    const doc = fixture();
    doc.nodes[source].motion = defaultNativeMotion;
    expect(extractCreativePreset(doc.nodes[source], "   ")).toEqual({ ok: false, error: "Name this preset before saving it." });
  });

  it("captures exactly the real motion+interaction+parallax the element has, nothing invented", () => {
    const doc = fixture();
    const interaction = { version: 1 as const, effect: "lift" as const, duration: 180, easing: "ease-out" as const };
    doc.nodes[source].motion = defaultNativeMotion;
    doc.nodes[source].interaction = interaction;
    doc.nodes[source].parallax = defaultNativeParallax;
    const result = extractCreativePreset(doc.nodes[source], "  Drift and lift  ");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.preset).toEqual({ version: 1, name: "Drift and lift", sourceType: "section", motion: defaultNativeMotion, interaction, parallax: defaultNativeParallax });
    }
  });

  it("captures a subset when only one effect is set (e.g. parallax only)", () => {
    const doc = fixture();
    doc.nodes[source].parallax = defaultNativeParallax;
    const result = extractCreativePreset(doc.nodes[source], "Just parallax");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.preset).toEqual({ version: 1, name: "Just parallax", sourceType: "section", parallax: defaultNativeParallax });
      expect(result.preset).not.toHaveProperty("motion");
      expect(result.preset).not.toHaveProperty("interaction");
    }
  });
});

describe("applyCreativePresetOps + real transaction pipeline", () => {
  it("applies a captured preset to a different element, exactly reproducing the source's effects", () => {
    const doc = fixture();
    doc.nodes[source].motion = defaultNativeMotion;
    doc.nodes[source].parallax = { ...defaultNativeParallax, ySpeed: 0.77 };
    const extracted = extractCreativePreset(doc.nodes[source], "Reusable combo");
    if (!extracted.ok) throw new Error(extracted.error);
    const applied = applyCreativePresetOps(doc.nodes[target], extracted.preset);
    if (!applied.ok) throw new Error(applied.error);
    expect(applied.ops).toEqual([
      { op: "setMotion", id: target, value: defaultNativeMotion },
      { op: "setParallax", id: target, value: { ...defaultNativeParallax, ySpeed: 0.77 } },
    ]);
    const saved = apply(doc, applied.ops);
    expect(saved.document.nodes[target].motion).toEqual(defaultNativeMotion);
    expect(saved.document.nodes[target].parallax).toEqual({ ...defaultNativeParallax, ySpeed: 0.77 });
    // The source is completely untouched by applying its own preset elsewhere.
    expect(saved.document.nodes[source].motion).toEqual(defaultNativeMotion);
    expect(content(saved.document)).not.toEqual(content(doc)); // only the target actually changed
  });

  it("a motion-only preset never touches the target's own existing interaction or parallax", () => {
    const doc = fixture();
    doc.nodes[source].motion = defaultNativeMotion;
    const targetInteraction = { version: 1 as const, effect: "grow" as const, duration: 200, easing: "linear" as const };
    doc.nodes[target].interaction = targetInteraction;
    const extracted = extractCreativePreset(doc.nodes[source], "Motion only");
    if (!extracted.ok) throw new Error(extracted.error);
    const applied = applyCreativePresetOps(doc.nodes[target], extracted.preset);
    if (!applied.ok) throw new Error(applied.error);
    const saved = apply(doc, applied.ops);
    expect(saved.document.nodes[target].motion).toEqual(defaultNativeMotion);
    expect(saved.document.nodes[target].interaction).toEqual(targetInteraction); // untouched
  });

  it("refuses to apply to a type that cannot carry these effects", () => {
    const doc = fixture();
    doc.nodes[source].motion = defaultNativeMotion;
    const extracted = extractCreativePreset(doc.nodes[source], "x");
    if (!extracted.ok) throw new Error(extracted.error);
    doc.nodes[target].type = "legacy-section:text";
    const applied = applyCreativePresetOps(doc.nodes[target], extracted.preset);
    expect(applied).toEqual({ ok: false, error: 'Presets cannot be applied to "legacy-section:text" elements.' });
  });

  it("refuses an invalid/tampered preset payload rather than applying it half-validated", () => {
    const doc = fixture();
    const applied = applyCreativePresetOps(doc.nodes[target], { version: 1, name: "bad", sourceType: "section", motion: { version: 2 } } as never);
    expect(applied).toEqual({ ok: false, error: "This preset is invalid and cannot be applied." });
  });

  it("is a real end-to-end reuse across node types: captured from a video, applied to an image", () => {
    const doc = fixture();
    doc.nodes[source].type = "video";
    doc.nodes[source].interaction = { version: 1, effect: "dim", duration: 150, easing: "ease" };
    doc.nodes[target].type = "image";
    doc.nodes[target].props = { ...doc.nodes[target].props, src: "" };
    const extracted = extractCreativePreset(doc.nodes[source], "Dim on hover");
    if (!extracted.ok) throw new Error(extracted.error);
    const applied = applyCreativePresetOps(doc.nodes[target], extracted.preset);
    if (!applied.ok) throw new Error(applied.error);
    const saved = apply(doc, applied.ops);
    expect(saved.document.nodes[target].interaction).toEqual({ version: 1, effect: "dim", duration: 150, easing: "ease" });
  });
});
