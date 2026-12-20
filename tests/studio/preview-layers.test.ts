import { describe, expect, test } from "vitest";
import { addAssetToComposition, addClipFromAsset, emptyStudioComposition, type StudioComposition } from "@/lib/studio/composition";
import { activeClipsInDrawOrder, visualLayersAt } from "@/lib/studio/preview-layers";

function overlapping(): StudioComposition {
  let c = emptyStudioComposition({ width: 1280, height: 720 });
  const v1 = c.tracks.find((t) => t.kind === "video")!.id;
  const overlay = c.tracks.find((t) => t.kind === "overlay")!.id;
  c = addAssetToComposition(c, { id: "img", kind: "image", url: "https://example.com/a.png", fileName: "a.png", durationMs: null });
  c = addAssetToComposition(c, { id: "vid", kind: "video", url: "https://example.com/b.mp4", fileName: "b.mp4", durationMs: 4000 });
  for (const [asset, track, at] of [["img", v1, 0], ["vid", v1, 1000], ["img", overlay, 500]] as const) {
    const r = addClipFromAsset(c, asset, { trackId: track, atMs: at });
    if ("error" in r) throw new Error(r.error);
    c = r;
  }
  return c;
}

describe("shared preview/export layer model", () => {
  test("stacks by track order, then later-starting clips above earlier ones", () => {
    const c = overlapping();
    const order = activeClipsInDrawOrder(c, 1500).map((cl) => `${c.tracks.find((t) => t.id === cl.trackId)!.kind}@${cl.startMs}`);
    expect(order[0]).toBe("video@0");
    expect(order[1]).toBe("video@1000");
    expect(order.at(-1)).toMatch(/^overlay@/);
  });
  test("muted and non-solo tracks drop out of both preview and export", () => {
    const c = overlapping();
    c.tracks = c.tracks.map((t) => (t.kind === "overlay" ? { ...t, solo: true } : t));
    expect(activeClipsInDrawOrder(c, 1500).every((cl) => c.tracks.find((t) => t.id === cl.trackId)!.kind === "overlay")).toBe(true);
    c.tracks = c.tracks.map((t) => (t.kind === "overlay" ? { ...t, solo: false, muted: true } : t));
    expect(activeClipsInDrawOrder(c, 1500).some((cl) => c.tracks.find((t) => t.id === cl.trackId)!.kind === "overlay")).toBe(false);
  });
  test("layers carry media kind, transition opacity and the slide push in composition pixels", () => {
    const c = overlapping();
    const [a, b] = c.clips.filter((cl) => c.tracks.find((t) => t.id === cl.trackId)!.kind === "video").sort((x, y) => x.startMs - y.startMs);
    c.transitions = [{ id: "tx", fromClipId: a!.id, toClipId: b!.id, kind: "slide", durationMs: 1000 }];
    const layers = visualLayersAt(c, 1500);
    expect(layers.map((l) => l.media)).toEqual(["image", "video", "image"]);
    const incoming = layers.find((l) => l.clip.id === b!.id)!;
    expect(incoming.x).toBeCloseTo(640);
    expect(incoming.opacity).toBe(1);
  });
});
