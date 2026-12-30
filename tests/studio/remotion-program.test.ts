import { describe, expect, it } from "vitest";
import { emptyStudioComposition, type StudioComposition } from "@/lib/studio/composition";
import { upsertKeyframe } from "@/lib/studio/keyframes";
import {
  KEBU_STUDIO_REMOTION_COMPOSITION_ID,
  buildRemotionProgram,
  remotionProgramMatchesComposition,
} from "@/lib/studio/remotion-program";

function withClip(c: StudioComposition, startMs: number, durationMs: number): StudioComposition {
  const track = c.tracks.find((t) => t.kind === "video")!;
  return {
    ...c,
    clips: [
      ...c.clips,
      {
        id: `clip_${c.clips.length}`, trackId: track.id, name: "Clip", sourceUrl: "https://example.com/a.png",
        startMs, durationMs, sourceInMs: 0, speed: 1, volume: 1, opacity: 1, fadeInMs: 0, fadeOutMs: 0,
        x: 0, y: 0, scale: 1, rotation: 0, chromaEnabled: false, chromaColor: "#00FF00", chromaSimilarity: 0.4,
        brightness: 0, contrast: 0, saturation: 0,
      },
    ],
  };
}

describe("buildRemotionProgram — the real, editable 'parameterized video program', not a video", () => {
  it("always targets the one real composition id Root.tsx registers", () => {
    const program = buildRemotionProgram(emptyStudioComposition({ width: 1080, height: 1920 }));
    expect(program.compositionId).toBe(KEBU_STUDIO_REMOTION_COMPOSITION_ID);
    expect(program.compositionId).toBe("KebuStudioComposition");
  });

  it("carries the composition's own real width/height/fps through unchanged", () => {
    const c = { ...emptyStudioComposition({ width: 1280, height: 720 }), frameRate: 24 };
    const program = buildRemotionProgram(c);
    expect(program.width).toBe(1280);
    expect(program.height).toBe(720);
    expect(program.fps).toBe(24);
  });

  it("derives durationInFrames from the real compositionDurationMs — never a hardcoded default, and rounds UP so no real content is truncated", () => {
    let c = emptyStudioComposition({ width: 1080, height: 1920 });
    c = withClip(c, 0, 1001); // 1.001s at 30fps = 30.03 frames
    const program = buildRemotionProgram({ ...c, frameRate: 30 });
    expect(program.durationInFrames).toBe(31);
  });

  it("the empty-timeline default (5000ms per compositionDurationMs) still produces a real, positive frame count", () => {
    const program = buildRemotionProgram(emptyStudioComposition({ width: 1080, height: 1920 }));
    expect(program.durationInFrames).toBeGreaterThan(0);
    expect(Number.isInteger(program.durationInFrames)).toBe(true);
  });

  it("embeds the REAL composition document as props — the same object a caller would hand to Remotion Studio for live editing, not a flattened summary of it", () => {
    let c = emptyStudioComposition({ width: 1080, height: 1920 });
    c = withClip(c, 0, 2000);
    const program = buildRemotionProgram(c);
    expect(program.props.composition.clips).toHaveLength(1);
    expect(program.props.composition.clips[0]!.sourceUrl).toBe("https://example.com/a.png");
  });

  it("is a pure function: calling it twice on the same composition gives the same program", () => {
    const c = emptyStudioComposition({ width: 1080, height: 1920 });
    expect(buildRemotionProgram(c)).toEqual(buildRemotionProgram(c));
  });

  it("rejects a composition that doesn't actually validate against the real schema — never silently coerces it", () => {
    const c = emptyStudioComposition({ width: 1080, height: 1920 });
    expect(() => buildRemotionProgram({ ...c, width: -1 })).toThrow();
  });
});

describe("remotionProgramMatchesComposition", () => {
  it("is true right after building a program from a composition", () => {
    const c = emptyStudioComposition({ width: 1080, height: 1920 });
    expect(remotionProgramMatchesComposition(buildRemotionProgram(c), c)).toBe(true);
  });

  it("is false once a clip changes the real duration, even if width/height/fps didn't change", () => {
    const c = emptyStudioComposition({ width: 1080, height: 1920 });
    const program = buildRemotionProgram(c);
    const edited = withClip(c, 0, 9000);
    expect(remotionProgramMatchesComposition(program, edited)).toBe(false);
  });

  it("keyframes changing the timeline's own content does not, by itself, change the cached program's frame/size numbers — the caller still needs the fresh props, this check is about the program's own numeric fields only", () => {
    let c = emptyStudioComposition({ width: 1080, height: 1920 });
    c = withClip(c, 0, 1000);
    const program = buildRemotionProgram(c);
    const withKeyframe = upsertKeyframe(c, { clipId: c.clips[0]!.id, property: "opacity", timeMs: 200, value: 0.5 });
    if ("error" in withKeyframe) throw new Error(withKeyframe.error);
    expect(remotionProgramMatchesComposition(program, withKeyframe)).toBe(true);
  });
});
