import { describe, expect, it } from "vitest";
import { defaultNativeParallax, nativeParallaxEnabled, nativeParallaxSchema, parallaxOffsetAt, resolveParallaxForDevice, expectFor, type KcdDocument, type NodeId, type Op } from "@/lib/creative-core";
import { easeProgress } from "@/lib/create/motion-core";
import { prepareBuilderTransaction } from "@/lib/create/kcd-write-boundary";
import { documentToRows, rowsToDocument } from "@/lib/create/kcd-adapter";
import { primitiveDuplicateOperation } from "@/lib/create/kcd-primitive-operations";
import { content, emptyDocument, idSource, node, PAGE_A, uuidFor } from "./helpers";

const id = uuidFor(1, 0xe3) as NodeId;
function fixture() { const doc = emptyDocument([PAGE_A]); doc.meta.documentSchemaVersion = "kcd-1"; doc.nodes[id] = node({ id, type: "section", pageId: PAGE_A, orderKey: "V" }); return doc; }
function apply(doc: KcdDocument, ops: Op[]) { const result = prepareBuilderTransaction(doc, { txId: uuidFor(1, 0xe4), origin: "user", label: "Parallax", ops, expect: expectFor(doc, ops) }); if (!result.ok) throw new Error(result.error.message); return result.prediction; }

describe("native parallax document commands", () => {
  it("saves, reloads through storage, and reverses exactly", () => {
    const doc = fixture();
    const saved = apply(doc, [{ op: "setParallax", id, value: defaultNativeParallax }]);
    expect(saved.document.nodes[id].version).toBe(doc.nodes[id].version + 1);
    expect(rowsToDocument(documentToRows(saved.document)).document.nodes[id]).toMatchObject({ parallax: defaultNativeParallax });
    expect(content(apply(saved.document, saved.inverse).document)).toEqual(content(doc));
    expect(doc.nodes[id].parallax).toBeUndefined();
  });

  it("clear and duplicate preserve full device settings and undo", () => {
    const doc = fixture();
    doc.nodes[id].parallax = { ...defaultNativeParallax, devices: { tablet: { enabled: false }, mobile: { xSpeed: -0.5 } } };
    const copied = apply(doc, [primitiveDuplicateOperation(doc, id, idSource(0xe5))]);
    const copy = Object.values(copied.document.nodes).find(n => n.id !== id)!;
    expect(copy.parallax).toEqual(doc.nodes[id].parallax);
    const cleared = apply(doc, [{ op: "setParallax", id, value: null }]);
    expect(cleared.document.nodes[id].parallax).toBeUndefined();
    expect(content(apply(cleared.document, cleared.inverse).document)).toEqual(content(doc));
  });

  it.each([
    { ...defaultNativeParallax, xSpeed: 4 },
    { ...defaultNativeParallax, yDistancePx: -1 },
    { ...defaultNativeParallax, easing: "bounce" },
    { ...defaultNativeParallax, version: 2 },
    { ...defaultNativeParallax, pin: { ...defaultNativeParallax.pin, release: "explode" } },
    { ...defaultNativeParallax, input: { ...defaultNativeParallax.input, mouse: { enabled: true, strength: 9 } } },
    { ...defaultNativeParallax, axis: "diagonal" },
    { ...defaultNativeParallax, script: "alert(1)" },
  ])("rejects invalid parallax atomically: %j", (value) => {
    const doc = fixture(), before = content(doc);
    expect(() => apply(doc, [{ op: "setProp", id, path: "paddingY", value: "lg" }, { op: "setParallax", id, value }])).toThrow();
    expect(content(doc)).toEqual(before);
  });

  it("refuses native commands on legacy sections before persistence", () => {
    const doc = fixture(); doc.nodes[id].type = "legacy-section:text"; doc.nodes[id].props = { heading: "Legacy", body: "Preserved" };
    expect(() => apply(doc, [{ op: "setParallax", id, value: defaultNativeParallax }])).toThrow(/Native effects require/);
  });

  it("inherits desktop enablement and speed independently for each device", () => {
    const parallax = nativeParallaxSchema.parse({ ...defaultNativeParallax, enabled: true, devices: { mobile: { enabled: false }, tablet: { xSpeed: -1 } } });
    expect(["desktop", "tablet", "mobile"].map((d) => nativeParallaxEnabled(parallax, d as "desktop" | "tablet" | "mobile"))).toEqual([true, true, false]);
    expect(resolveParallaxForDevice(parallax, "tablet").xSpeed).toBe(-1);
    expect(resolveParallaxForDevice(parallax, "tablet").ySpeed).toBe(parallax.ySpeed);
    expect(resolveParallaxForDevice(parallax, "mobile").enabled).toBe(false);
  });

  it("computes independent, signed x/y offsets clamped to distance, reusing the shared easing core", () => {
    const parallax = nativeParallaxSchema.parse({ ...defaultNativeParallax, axis: "both", xSpeed: 2, ySpeed: -1, xDistancePx: 100, yDistancePx: 50, easing: "linear" });
    expect(parallaxOffsetAt(parallax, 0, easeProgress)).toEqual({ x: 0, y: 0 });
    // xSpeed=2 would want 100px at t=0.5, but the 100px distance cap holds it there.
    expect(parallaxOffsetAt(parallax, 0.5, easeProgress)).toEqual({ x: 100, y: -25 });
    expect(parallaxOffsetAt(parallax, 1, easeProgress).x).toBe(100); // clamped, not 200
    expect(parallaxOffsetAt(parallax, 1, easeProgress).y).toBe(-50); // clamped, not -50 exactly at t=1 anyway
  });

  it("a single-axis element never moves on the other axis", () => {
    const xOnly = nativeParallaxSchema.parse({ ...defaultNativeParallax, axis: "x", xSpeed: 1, ySpeed: 1, xDistancePx: 80, yDistancePx: 80 });
    expect(parallaxOffsetAt(xOnly, 1, easeProgress)).toEqual({ x: 80, y: 0 });
    const yOnly = nativeParallaxSchema.parse({ ...defaultNativeParallax, axis: "y", xSpeed: 1, ySpeed: 1, xDistancePx: 80, yDistancePx: 80 });
    expect(parallaxOffsetAt(yOnly, 1, easeProgress)).toEqual({ x: 0, y: 80 });
  });

  it("follows a diagonal/custom motion path through keyframes instead of linear speed", () => {
    const parallax = nativeParallaxSchema.parse({
      ...defaultNativeParallax, axis: "path", xDistancePx: 100, yDistancePx: 100,
      path: [{ progress: 0, x: 0, y: 0 }, { progress: 0.5, x: 100, y: -50 }, { progress: 1, x: -20, y: 100 }],
    });
    expect(parallaxOffsetAt(parallax, 0, easeProgress)).toEqual({ x: 0, y: 0 });
    expect(parallaxOffsetAt(parallax, 0.5, easeProgress)).toEqual({ x: 100, y: -50 });
    expect(parallaxOffsetAt(parallax, 0.75, easeProgress)).toEqual({ x: 40, y: 25 });
    expect(parallaxOffsetAt(parallax, 1, easeProgress)).toEqual({ x: -20, y: 100 });
  });

  it("is independently configurable per element: one node's parallax never affects a sibling's", () => {
    const doc = fixture();
    const sibling = uuidFor(1, 0xe6) as NodeId;
    doc.nodes[sibling] = node({ id: sibling, type: "section", pageId: PAGE_A, orderKey: "W" });
    const saved = apply(doc, [{ op: "setParallax", id, value: defaultNativeParallax }]);
    expect(saved.document.nodes[id].parallax).toEqual(defaultNativeParallax);
    expect(saved.document.nodes[sibling].parallax).toBeUndefined();
  });
});
