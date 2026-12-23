import { describe, expect, it } from "vitest";
import {
  addAssetToComposition,
  addClipFromAsset,
  addTrack,
  compileStoryboardToClips,
  emptyStudioComposition,
  everyNthBeat,
  parseStudioComposition,
  removeTrack,
  reorderTrack,
  snapCompositionTimeToBeats,
  splitClipAt,
  studioCompositionSchema,
  updateClip,
  VIDEO_ASPECT_PRESETS,
} from "@/lib/studio/composition";

describe("Studio video aspect presets", () => {
  it("offers a named Spotify Canvas preset at the real 9:16 Canvas frame", () => {
    const preset = VIDEO_ASPECT_PRESETS.find((p) => p.id === "spotify_canvas");
    expect(preset).toBeTruthy();
    // Spotify Canvas delivery is 1080x1920 — same frame as 9:16, found by name instead of ratio.
    expect(preset).toMatchObject({ width: 1080, height: 1920 });
  });

  it("has no duplicate preset ids", () => {
    const ids = VIDEO_ASPECT_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("Studio composition architecture", () => {
  it("creates empty composition with video + audio + music tracks", () => {
    const c = emptyStudioComposition({ width: 1080, height: 1920, editMode: "full_timeline" });
    expect(c.editMode).toBe("full_timeline");
    expect(c.tracks.filter((t) => t.kind === "video")).toHaveLength(2);
    expect(c.tracks.some((t) => t.kind === "audio")).toBe(true);
    expect(c.tracks.some((t) => t.kind === "music")).toBe(true);
    expect(c.tracks.some((t) => t.kind === "overlay")).toBe(true);
    expect(c.tracks.some((t) => t.kind === "caption")).toBe(true);
    expect(c.assets).toEqual([]);
    expect(studioCompositionSchema.safeParse(c).success).toBe(true);
  });

  it("compiles storyboard scenes into sequential clips", () => {
    let c = emptyStudioComposition({ width: 1080, height: 1080 });
    const videoTrackId = c.tracks.find((t) => t.kind === "video")!.id;
    c = {
      ...c,
      storyboard: [
        { id: "s1", name: "Open", durationMs: 2000, order: 0 },
        { id: "s2", name: "Product", durationMs: 3000, order: 1 },
        { id: "s3", name: "Logo", durationMs: 1500, order: 2 },
      ],
    };
    const next = compileStoryboardToClips(c, videoTrackId);
    expect(next.clips).toHaveLength(3);
    expect(next.clips[0]!.startMs).toBe(0);
    expect(next.clips[1]!.startMs).toBe(2000);
    expect(next.clips[2]!.startMs).toBe(5000);
  });

  it("adds asset, places clip, moves, splits", () => {
    let c = emptyStudioComposition({ width: 1080, height: 1920 });
    c = addAssetToComposition(c, {
      id: "as1",
      kind: "video",
      url: "https://example.com/a.mp4",
      fileName: "a.mp4",
      durationMs: 8000,
    });
    const placed = addClipFromAsset(c, "as1", { atMs: 0 });
    expect("error" in placed).toBe(false);
    if ("error" in placed) return;
    c = placed;
    expect(c.clips).toHaveLength(1);
    const moved = updateClip(c, c.clips[0]!.id, { startMs: 1000 });
    expect("error" in moved).toBe(false);
    if ("error" in moved) return;
    c = moved;
    const split = splitClipAt(c, c.clips[0]!.id, 3000);
    expect("error" in split).toBe(false);
    if ("error" in split) return;
    expect(split.clips).toHaveLength(2);
    expect(parseStudioComposition(split).clips).toHaveLength(2);
  });

  it("supports beat-aligned cut helpers", () => {
    const beats = [0, 500, 1000, 1500, 2000, 2500, 3000, 3500];
    expect(snapCompositionTimeToBeats(480, beats, 80)).toBe(500);
    expect(everyNthBeat(beats, 4)).toEqual([0, 2000]);
  });

  describe("addTrack / removeTrack — the fixed-6-track gap", () => {
    it("adds a new track of the requested kind, ordered after the existing tracks", () => {
      const c = emptyStudioComposition({ width: 1080, height: 1920 });
      const maxOrder = Math.max(...c.tracks.map((t) => t.order));
      const next = addTrack(c, { kind: "video", name: "V3" });
      expect("error" in next).toBe(false);
      if ("error" in next) return;
      expect(next.tracks).toHaveLength(c.tracks.length + 1);
      const added = next.tracks.find((t) => t.name === "V3")!;
      expect(added.kind).toBe("video");
      expect(added.order).toBe(maxOrder + 1);
      expect(studioCompositionSchema.safeParse(next).success).toBe(true);
    });

    it("refuses to add a track past the 32-track schema limit", () => {
      let c = emptyStudioComposition({ width: 1080, height: 1920 });
      for (let i = c.tracks.length; i < 32; i++) {
        const next = addTrack(c, { kind: "overlay" });
        expect("error" in next).toBe(false);
        if ("error" in next) return;
        c = next;
      }
      expect(c.tracks).toHaveLength(32);
      const overflow = addTrack(c, { kind: "overlay" });
      expect(overflow).toEqual({ error: "Track limit reached (32)." });
    });

    it("removes an empty track", () => {
      const c = emptyStudioComposition({ width: 1080, height: 1920 });
      const trackId = c.tracks.find((t) => t.kind === "overlay")!.id;
      const next = removeTrack(c, trackId);
      expect("error" in next).toBe(false);
      if ("error" in next) return;
      expect(next.tracks.some((t) => t.id === trackId)).toBe(false);
    });

    it("refuses to remove a track that still holds a clip — no silent data loss", () => {
      let c = emptyStudioComposition({ width: 1080, height: 1920 });
      const videoTrackId = c.tracks.find((t) => t.kind === "video")!.id;
      c = addAssetToComposition(c, {
        id: "as1",
        kind: "video",
        url: "https://example.com/a.mp4",
        fileName: "a.mp4",
        durationMs: 8000,
      });
      const placed = addClipFromAsset(c, "as1", { trackId: videoTrackId, atMs: 0 });
      expect("error" in placed).toBe(false);
      if ("error" in placed) return;
      const result = removeTrack(placed, videoTrackId);
      expect(result).toEqual({ error: "Move or delete this track's clips before removing it." });
    });

    it("errors on an unknown track id", () => {
      const c = emptyStudioComposition({ width: 1080, height: 1920 });
      expect(removeTrack(c, "not-a-real-track")).toEqual({ error: "Track not found." });
    });
  });

  describe("reorderTrack — the one real multi-track-UI gap: order is only ever assigned once, at creation", () => {
    it("swaps a track's real sorted-order position with the adjacent one when moved up", () => {
      let c = emptyStudioComposition({ width: 1080, height: 1920 });
      c = addTrack(c, { kind: "overlay", name: "Overlay" }) as typeof c; // real last track after this
      const sorted = [...c.tracks].sort((a, b) => a.order - b.order);
      const overlay = sorted[sorted.length - 1]!;
      const neighbor = sorted[sorted.length - 2]!;
      const next = reorderTrack(c, overlay.id, "up");
      expect("error" in next).toBe(false);
      if ("error" in next) return;
      const movedOverlay = next.tracks.find((t) => t.id === overlay.id)!;
      const movedNeighbor = next.tracks.find((t) => t.id === neighbor.id)!;
      expect(movedOverlay.order).toBe(neighbor.order);
      expect(movedNeighbor.order).toBe(overlay.order);
      expect(studioCompositionSchema.safeParse(next).success).toBe(true);
    });

    it("moving a track up then down returns it to its original real order — no drift", () => {
      let c = emptyStudioComposition({ width: 1080, height: 1920 });
      c = addTrack(c, { kind: "overlay", name: "Overlay" }) as typeof c;
      const before = [...c.tracks].sort((a, b) => a.order - b.order);
      const overlay = before[before.length - 1]!;
      const up = reorderTrack(c, overlay.id, "up");
      expect("error" in up).toBe(false);
      if ("error" in up) return;
      const down = reorderTrack(up, overlay.id, "down");
      expect("error" in down).toBe(false);
      if ("error" in down) return;
      const after = [...down.tracks].sort((a, b) => a.order - b.order).map((t) => t.id);
      expect(after).toEqual(before.map((t) => t.id));
    });

    it("is a safe no-op moving the first track up, or the last track down", () => {
      const c = emptyStudioComposition({ width: 1080, height: 1920 });
      const sorted = [...c.tracks].sort((a, b) => a.order - b.order);
      const first = sorted[0]!;
      const last = sorted[sorted.length - 1]!;
      const upFromTop = reorderTrack(c, first.id, "up");
      expect("error" in upFromTop).toBe(false);
      if ("error" in upFromTop) return;
      expect(upFromTop.tracks.map((t) => t.order)).toEqual(c.tracks.map((t) => t.order));
      const downFromBottom = reorderTrack(c, last.id, "down");
      expect("error" in downFromBottom).toBe(false);
      if ("error" in downFromBottom) return;
      expect(downFromBottom.tracks.map((t) => t.order)).toEqual(c.tracks.map((t) => t.order));
    });

    it("errors on an unknown track id", () => {
      const c = emptyStudioComposition({ width: 1080, height: 1920 });
      expect(reorderTrack(c, "not-a-real-track", "up")).toEqual({ error: "Track not found." });
    });

    it("only touches the two swapped tracks — every other track's real order is untouched", () => {
      let c = emptyStudioComposition({ width: 1080, height: 1920 });
      c = addTrack(c, { kind: "overlay", name: "Overlay" }) as typeof c;
      c = addTrack(c, { kind: "caption", name: "Caption 2" }) as typeof c;
      const sorted = [...c.tracks].sort((a, b) => a.order - b.order);
      const middle = sorted[Math.floor(sorted.length / 2)]!;
      const untouchedIds = sorted.filter((t) => t.id !== middle.id && t.id !== sorted[Math.floor(sorted.length / 2) - 1]!.id).map((t) => t.id);
      const next = reorderTrack(c, middle.id, "up");
      expect("error" in next).toBe(false);
      if ("error" in next) return;
      for (const id of untouchedIds) {
        expect(next.tracks.find((t) => t.id === id)!.order).toBe(c.tracks.find((t) => t.id === id)!.order);
      }
    });
  });
});
