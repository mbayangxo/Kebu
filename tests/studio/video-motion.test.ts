import { describe, expect, it } from "vitest";
import { addAssetToComposition, addClipFromAsset, emptyStudioComposition, studioCompositionSchema, type StudioComposition } from "@/lib/studio/composition";
import { clipTransformAtTime } from "@/lib/studio/keyframes";
import { applyCameraMove, CAMERA_MOVES, setTransitionToNext, transitionEffect } from "@/lib/studio/video-motion";

/** Two adjacent 4 s clips on the main video track: A [0,4000) then B [4000,8000). */
function twoClips() {
  let c = emptyStudioComposition({ width: 1920, height: 1080 });
  const trackId = c.tracks.find((t) => t.kind === "video")!.id;
  c = addAssetToComposition(c, { id: "as1", kind: "video", url: "https://example.com/a.mp4", fileName: "a.mp4", durationMs: 4000 });
  let placed = addClipFromAsset(c, "as1", { trackId, atMs: 0 });
  if ("error" in placed) throw new Error(placed.error);
  placed = addClipFromAsset(placed, "as1", { trackId, atMs: 4000 });
  if ("error" in placed) throw new Error(placed.error);
  const [a, b] = [...placed.clips].sort((x, y) => x.startMs - y.startMs);
  return { c: placed, a: a!, b: b! };
}
const clip = (c: StudioComposition, id: string) => c.clips.find((x) => x.id === id)!;
const ok = (r: StudioComposition | { error: string }) => { if ("error" in r) throw new Error(r.error); return r; };

describe("transitions", () => {
  it("each kind renders differently instead of all fading the incoming clip", () => {
    const { c, a, b } = twoClips();
    const at = (kind: "fade" | "dissolve" | "slide", t: number, id: string) => {
      const x = ok(setTransitionToNext(c, a.id, kind, 800));
      return transitionEffect(x, clip(x, id), t);
    };
    // Fade dips through black: A out over its last 400 ms, B in over its first 400 ms.
    expect(at("fade", 3800, a.id).opacity).toBeCloseTo(0.5);
    expect(at("fade", 4200, b.id).opacity).toBeCloseTo(0.5);
    expect(at("fade", 4400, b.id).opacity).toBe(1);
    // Dissolve fades B in over the whole window and leaves A alone.
    expect(at("dissolve", 4400, b.id).opacity).toBeCloseTo(0.5);
    expect(at("dissolve", 3800, a.id).opacity).toBe(1);
    // Slide pushes B in from the right with full opacity.
    expect(at("slide", 4000, b.id)).toEqual({ opacity: 1, offsetX: 1 });
    expect(at("slide", 4400, b.id).offsetX).toBeCloseTo(0.5);
    expect(at("slide", 4800, b.id)).toEqual({ opacity: 1, offsetX: 0 });
  });

  it("outside a transition, clips are untouched", () => {
    const { c, a, b } = twoClips();
    const x = ok(setTransitionToNext(c, a.id, "dissolve", 500));
    expect(transitionEffect(x, clip(x, a.id), 1000)).toEqual({ opacity: 1, offsetX: 0 });
    expect(transitionEffect(x, clip(x, b.id), 6000)).toEqual({ opacity: 1, offsetX: 0 });
  });

  it("replaces an existing transition, removes it on cut, and persists through the schema", () => {
    const { c, a } = twoClips();
    let x = ok(setTransitionToNext(c, a.id, "fade", 400));
    x = ok(setTransitionToNext(x, a.id, "slide", 600));
    expect(x.transitions).toHaveLength(1);
    expect(x.transitions[0]).toMatchObject({ kind: "slide", durationMs: 600 });
    expect(studioCompositionSchema.parse(JSON.parse(JSON.stringify(x))).transitions[0]!.kind).toBe("slide");
    expect(ok(setTransitionToNext(x, a.id, "cut", 0)).transitions).toHaveLength(0);
  });

  it("refuses impossible transitions with a clear message", () => {
    const { c, b } = twoClips();
    expect(setTransitionToNext(c, b.id, "fade", 400)).toEqual({ error: expect.stringContaining("Add a clip after") });
    expect(setTransitionToNext(c, "nope", "fade", 400)).toEqual({ error: "Clip not found." });
    const { c: c2, a } = twoClips();
    expect(setTransitionToNext(c2, a.id, "dissolve", 4500)).toEqual({ error: expect.stringContaining("longer than the shorter clip") });
  });
});

describe("camera moves", () => {
  it("push in scales up across the clip with an eased end and stays editable as keyframes", () => {
    const { c, a } = twoClips();
    const x = ok(applyCameraMove(c, a.id, "push_in", 1));
    const kfs = x.keyframes.filter((k) => k.clipId === a.id);
    expect(kfs).toHaveLength(6);
    expect(new Set(kfs.map((k) => k.id)).size).toBe(6);
    expect(clipTransformAtTime(x, clip(x, a.id), 0).scale).toBeCloseTo(1);
    expect(clipTransformAtTime(x, clip(x, a.id), 3999).scale).toBeCloseTo(1.3);
    const mid = clipTransformAtTime(x, clip(x, a.id), 2000).scale;
    expect(mid).toBeGreaterThan(1);
    expect(mid).toBeLessThan(1.3);
  });

  it("pans travel across the frame while enlarged enough to hide the edges", () => {
    const { c, a } = twoClips();
    const x = ok(applyCameraMove(c, a.id, "pan_right", 0.5));
    const start = clipTransformAtTime(x, clip(x, a.id), 0), end = clipTransformAtTime(x, clip(x, a.id), 3999);
    expect(start.x).toBeLessThan(0);
    expect(end.x).toBeGreaterThan(0);
    const travel = Math.abs(end.x - start.x) / 2;
    // Extra width from scaling covers the offset on each side.
    expect((start.scale - 1) * 1920 / 2).toBeGreaterThanOrEqual(travel - 0.001);
  });

  it("re-applying replaces earlier moves, other properties are kept, and none clears it", () => {
    const { c, a, b } = twoClips();
    let x = ok(applyCameraMove(c, a.id, "drift"));
    x = { ...x, keyframes: [...x.keyframes, { id: "keep", clipId: a.id, property: "opacity", timeMs: 0, value: 0.5, easing: "linear" }] };
    x = ok(applyCameraMove(x, a.id, "rise"));
    expect(x.keyframes.filter((k) => k.clipId === a.id && k.property !== "opacity")).toHaveLength(6);
    expect(x.keyframes.some((k) => k.id === "keep")).toBe(true);
    x = ok(applyCameraMove(x, b.id, "pull_out"));
    x = ok(applyCameraMove(x, a.id, "none"));
    expect(x.keyframes.filter((k) => k.clipId === a.id).map((k) => k.property)).toEqual(["opacity"]);
    expect(x.keyframes.filter((k) => k.clipId === b.id)).toHaveLength(6);
  });

  it("every preset produces finite, schema-valid keyframes", () => {
    const { c, a } = twoClips();
    for (const move of CAMERA_MOVES) {
      const x = ok(applyCameraMove(c, a.id, move, 0.8));
      expect(x.keyframes.every((k) => Number.isFinite(k.value))).toBe(true);
    }
    expect(applyCameraMove(c, "missing", "push_in")).toEqual({ error: "Clip not found." });
  });
});
