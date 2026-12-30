import { describe, expect, it } from "vitest";
import { emptyStudioComposition, type CompositionClip, type StudioComposition } from "@/lib/studio/composition";
import { activeCaptionAt, designLayerBoxStyle, frameToMs } from "@/remotion/KebuStudioComposition";

const BASE_CLIP: CompositionClip = {
  id: "c1", trackId: "", name: "Clip", startMs: 0, durationMs: 2000, sourceInMs: 0, speed: 1, volume: 1, opacity: 1,
  fadeInMs: 0, fadeOutMs: 0, x: 0, y: 0, scale: 1, rotation: 0, chromaEnabled: false, chromaColor: "#00FF00",
  chromaSimilarity: 0.4, brightness: 0, contrast: 0, saturation: 0,
};

describe("frameToMs — the one real frame↔timeline-ms mapping this composition uses", () => {
  it("matches a plain frame/fps*1000 conversion", () => {
    expect(frameToMs(0, 30)).toBe(0);
    expect(frameToMs(30, 30)).toBe(1000);
    expect(frameToMs(15, 30)).toBe(500);
    expect(frameToMs(1, 30)).toBe(33); // rounds, doesn't truncate
  });
});

describe("designLayerBoxStyle — real per-kind field mapping, same fields video-shape.ts's server rasterizer reads", () => {
  it("text: real font/color/alignment fields, never a hardcoded default when the clip sets its own", () => {
    const clip: CompositionClip = { ...BASE_CLIP, designLayer: { type: "text", text: "Hi", fontSize: 72, color: "#FF0000", textAlign: "center" } };
    const style = designLayerBoxStyle(clip);
    expect(style.fontSize).toBe(72);
    expect(style.color).toBe("#FF0000");
    expect(style.textAlign).toBe("center");
  });

  it("rect/ellipse: a solid fill by default, a real linear-gradient CSS string when fillType is set", () => {
    const rect: CompositionClip = { ...BASE_CLIP, designLayer: { type: "rect", fill: "#112233" } };
    expect(designLayerBoxStyle(rect).background).toBe("#112233");
    const gradient: CompositionClip = { ...BASE_CLIP, designLayer: { type: "ellipse", fillType: "linear_gradient", gradientFrom: "#111111", gradientTo: "#222222", gradientAngle: 45 } };
    expect(designLayerBoxStyle(gradient).background).toBe("linear-gradient(45deg, #111111, #222222)");
    expect(designLayerBoxStyle(gradient).borderRadius).toBe("50%");
  });

  it("line/icon/frame — the three designLayer kinds the ffmpeg server renderer's own isGraphic() names as NOT yet drawn there; this renderer draws all three", () => {
    const line: CompositionClip = { ...BASE_CLIP, designLayer: { type: "line", strokeWidth: 4, stroke: "#FFFFFF" } };
    expect(designLayerBoxStyle(line).height).toBe(4);
    const icon: CompositionClip = { ...BASE_CLIP, designLayer: { type: "icon", text: "★" } };
    expect(designLayerBoxStyle(icon).display).toBe("flex");
    const frame: CompositionClip = { ...BASE_CLIP, designLayer: { type: "frame", frameStyle: "rounded", strokeWidth: 10, stroke: "#FFFFFF" } };
    expect(designLayerBoxStyle(frame).borderRadius).not.toBe(0);
  });

  it("returns an empty style for a clip with no designLayer at all, rather than throwing", () => {
    expect(designLayerBoxStyle(BASE_CLIP)).toEqual({});
  });
});

describe("activeCaptionAt — mirrors composition-browser-export.ts's own caption-track lookup", () => {
  function withCaption(): StudioComposition {
    // emptyStudioComposition already includes exactly one real "caption" track — reuse its real
    // id rather than adding a second one, since activeCaptionAt (matching the browser exporter)
    // picks the FIRST caption-kind track it finds.
    const c = emptyStudioComposition({ width: 1080, height: 1920 });
    const captionTrackId = c.tracks.find((t) => t.kind === "caption")!.id;
    return {
      ...c,
      clips: [{ ...BASE_CLIP, id: "cap1", trackId: captionTrackId, startMs: 500, durationMs: 1000, captionText: "Hello world" }],
    };
  }

  it("returns the real caption text while its clip is active", () => {
    const c = withCaption();
    expect(activeCaptionAt(c, 700)).toBe("Hello world");
  });

  it("returns null before/after the caption clip's own real window", () => {
    const c = withCaption();
    expect(activeCaptionAt(c, 100)).toBeNull();
    expect(activeCaptionAt(c, 2000)).toBeNull();
  });

  it("returns null when the caption track is muted — same rule the browser exporter applies", () => {
    let c = withCaption();
    c = { ...c, tracks: c.tracks.map((t) => (t.kind === "caption" ? { ...t, muted: true } : t)) };
    expect(activeCaptionAt(c, 700)).toBeNull();
  });

  it("returns null when another track is soloed and the caption track isn't", () => {
    let c = withCaption();
    c = { ...c, tracks: c.tracks.map((t) => (t.kind === "video" ? { ...t, solo: true } : t)) };
    expect(activeCaptionAt(c, 700)).toBeNull();
  });
});
