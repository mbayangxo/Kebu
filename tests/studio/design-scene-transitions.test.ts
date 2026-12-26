import { describe, expect, it } from "vitest";
import { defaultCanvasDocument } from "@/lib/studio/canvas-document";
import { designDocumentToComposition } from "@/lib/studio/design-to-composition";

describe("Studio design scene transitions", () => {
  it("persists a transition on the canvas document and carries it into video", () => {
    const base = defaultCanvasDocument("instagram_post");
    const first = base.pages[0]!;
    const second = {
      ...first,
      id: "pg_second",
      name: "Second",
      transitionKind: "fade" as const,
      transitionDurationMs: 650,
      layers: first.layers.map((layer, index) => ({ ...layer, id: layer.id + "_2_" + index })),
    };
    const doc = {
      ...base,
      pages: [first, second],
    };

    const composition = designDocumentToComposition(doc);
    expect(composition.transitions).toHaveLength(1);
    expect(composition.transitions[0]?.kind).toBe("fade");
    expect(composition.transitions[0]?.durationMs).toBe(650);
  });

  it("does not invent transitions when the scene is a cut", () => {
    const base = defaultCanvasDocument("instagram_post");
    const first = base.pages[0]!;
    const second = {
      ...first,
      id: "pg_second",
      name: "Second",
      transitionKind: "cut" as const,
      layers: first.layers.map((layer, index) => ({ ...layer, id: layer.id + "_cut_" + index })),
    };
    const composition = designDocumentToComposition({ ...base, pages: [first, second] });
    expect(composition.transitions).toEqual([]);
  });
});

it("imports a soundtrack once, trims to scenes and retains the full audio asset", () => {
  const doc = defaultCanvasDocument("instagram_post");
  const soundtrack = {
    url: "https://example.org/design.wav", durationMs: 90000,
    bpm: 120, beatsMs: [0, 500], snapToBeats: true,
  };
  const c = designDocumentToComposition({ ...doc, soundtrack });
  const music = c.tracks.find(t => t.kind === "music")!;
  const clips = c.clips.filter(clip => clip.trackId === music.id);
  expect(clips).toHaveLength(1);
  expect(clips[0].sourceUrl).toBe(soundtrack.url);
  expect(clips[0].durationMs).toBeLessThan(soundtrack.durationMs);
  expect(c.assets.find(a => a.url === soundtrack.url)?.durationMs).toBe(90000);
  expect(c.music?.beatsMs).toEqual([0, 500]);
  expect(c.music?.method).toBe("design_timeline");
  const short = designDocumentToComposition({ ...doc, soundtrack: { ...soundtrack, durationMs: 700 } });
  expect(short.clips.find(clip => clip.sourceUrl === soundtrack.url)?.durationMs).toBe(700);
});
