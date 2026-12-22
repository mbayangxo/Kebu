import { describe, expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { existsSync } from "node:fs";
import {
  renderCompositionToVideoFile,
  escapeDrawtext,
  atempoChain,
  FFMPEG_PATH,
  FFPROBE_PATH,
} from "@/lib/studio/video-render";
import { emptyStudioComposition, newCompositionId, type CompositionClip } from "@/lib/studio/composition";

function ffmpegAvailable(): boolean {
  try {
    const result = spawnSync(FFMPEG_PATH, ["-version"], { stdio: "ignore" });
    const probeResult = spawnSync(FFPROBE_PATH, ["-version"], { stdio: "ignore" });
    return result.status === 0 && probeResult.status === 0;
  } catch {
    return false;
  }
}

const hasFfmpeg = ffmpegAvailable();

describe("ffmpeg/ffprobe are bundled, not a system-PATH assumption (Vercel serverless has no system ffmpeg)", () => {
  test("FFMPEG_PATH/FFPROBE_PATH resolve to real, present, executable files under node_modules by default", () => {
    // Regression guard for the exact failure this repo saw on a Vercel-like
    // runtime: `spawn ffmpeg ENOENT` because the route relied on a bare
    // "ffmpeg"/"ffprobe" command name with no binary actually shipped. These
    // must point at a real file on disk (the @ffmpeg-installer/@ffprobe-installer
    // packages' bundled static binaries), not just a bare command name that only
    // happens to resolve on a machine that has ffmpeg pre-installed.
    expect(FFMPEG_PATH).not.toBe("ffmpeg");
    expect(FFPROBE_PATH).not.toBe("ffprobe");
    expect(FFMPEG_PATH).toContain("node_modules");
    expect(FFPROBE_PATH).toContain("node_modules");
    expect(existsSync(FFMPEG_PATH)).toBe(true);
    expect(existsSync(FFPROBE_PATH)).toBe(true);
  });

  test("renders a real MP4 end-to-end with PATH stripped down to just the Node.js binary (no system ffmpeg, no /usr/bin — mimics Vercel's Lambda-like runtime)", async () => {
    const previousPath = process.env.PATH;
    try {
      process.env.PATH = join(process.execPath, "..");
      const outDir = await mkdtemp(join(tmpdir(), "kebu-video-render-no-path-"));
      try {
        const composition = emptyStudioComposition({ width: 320, height: 240 });
        const videoTrack = composition.tracks.find((t) => t.kind === "video")!;
        composition.clips = [
          {
            id: newCompositionId("cl"),
            trackId: videoTrack.id,
            name: "Badge",
            startMs: 0,
            durationMs: 500,
            sourceInMs: 0,
            speed: 1,
            volume: 1,
            opacity: 1,
            fadeInMs: 0,
            fadeOutMs: 0,
            x: 0,
            y: 0,
            scale: 1,
            rotation: 0,
            chromaEnabled: false,
            chromaColor: "#00FF00",
            chromaSimilarity: 0.4,
            brightness: 0,
            contrast: 0,
            saturation: 0,
            designLayer: { type: "rect", fill: "#FFFFFF" },
            designWidth: 40,
            designHeight: 40,
          } as CompositionClip,
        ];

        const result = await renderCompositionToVideoFile(composition, {
          outputDir: outDir,
          outputName: "no-path-render",
          resolveSource: async () => ({ error: "no media needed for this clip" }),
        });

        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const bytes = await readFile(result.outputPath);
        expect(bytes.byteLength).toBeGreaterThan(500);

        const probe = spawnSync(FFPROBE_PATH, [
          "-v",
          "error",
          "-print_format",
          "json",
          "-show_streams",
          "-show_format",
          result.outputPath,
        ]);
        expect(probe.status).toBe(0);
        const info = JSON.parse(probe.stdout.toString());
        expect(info.streams.some((s: { codec_type: string }) => s.codec_type === "video")).toBe(true);
        expect(Number(info.format.duration)).toBeGreaterThan(0.3);
      } finally {
        await rm(outDir, { recursive: true, force: true });
      }
    } finally {
      process.env.PATH = previousPath;
    }
  }, 30_000);
});

function ffprobeJson(file: string): { streams: { codec_type: string; width?: number; height?: number }[]; format: { duration: string } } {
  const result = spawnSync(FFPROBE_PATH, ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", file]);
  if (result.status !== 0) throw new Error(result.stderr.toString());
  return JSON.parse(result.stdout.toString());
}

describe.skipIf(!hasFfmpeg)("Studio real server-side video render", () => {
  test("renders a short real timeline (trim/cut + overlay text + soundtrack) into a real playable MP4", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kebu-video-render-fixture-"));
    try {
      // Build two distinguishable real source videos with ffmpeg's own lavfi test sources
      // (no network, no fabricated bytes): a 3s red clip and a 3s blue clip, each 320x240.
      const redClip = join(dir, "red.mp4");
      const blueClip = join(dir, "blue.mp4");
      const tone = join(dir, "tone.wav");
      const make = (args: string[]) => {
        const result = spawnSync(FFMPEG_PATH, ["-y", ...args]);
        if (result.status !== 0) throw new Error(result.stderr.toString());
      };
      make(["-f", "lavfi", "-i", "color=c=red:s=320x240:d=3:r=30", "-pix_fmt", "yuv420p", redClip]);
      make(["-f", "lavfi", "-i", "color=c=blue:s=320x240:d=3:r=30", "-pix_fmt", "yuv420p", blueClip]);
      make(["-f", "lavfi", "-i", "sine=frequency=440:duration=6", tone]);

      const composition = emptyStudioComposition({ width: 320, height: 240 });
      const videoTrack = composition.tracks.find((t) => t.kind === "video")!;
      const musicTrack = composition.tracks.find((t) => t.kind === "music")!;
      const captionTrack = composition.tracks.find((t) => t.kind === "caption")!;

      const clips: CompositionClip[] = [
        {
          id: newCompositionId("cl"),
          trackId: videoTrack.id,
          name: "Red segment",
          sourceUrl: `file://${redClip}`,
          startMs: 0,
          durationMs: 1500, // trimmed/cut shorter than the real 3s source clip
          sourceInMs: 500, // real trim: skip the first 0.5s of source
          speed: 1,
          volume: 1,
          opacity: 1,
          fadeInMs: 0,
          fadeOutMs: 0,
          x: 0,
          y: 0,
          scale: 1,
          rotation: 0,
          chromaEnabled: false,
          chromaColor: "#00FF00",
          chromaSimilarity: 0.4,
          brightness: 0,
          contrast: 0,
          saturation: 0,
        },
        {
          id: newCompositionId("cl"),
          trackId: videoTrack.id,
          name: "Blue segment",
          sourceUrl: `file://${blueClip}`,
          startMs: 1500,
          durationMs: 1500, // concatenated right after the red segment
          sourceInMs: 0,
          speed: 1,
          volume: 1,
          opacity: 1,
          fadeInMs: 0,
          fadeOutMs: 0,
          x: 0,
          y: 0,
          scale: 1,
          rotation: 0,
          chromaEnabled: false,
          chromaColor: "#00FF00",
          chromaSimilarity: 0.4,
          brightness: 0,
          contrast: 0,
          saturation: 0,
        },
        {
          id: newCompositionId("cl"),
          trackId: musicTrack.id,
          name: "Soundtrack",
          sourceUrl: `file://${tone}`,
          startMs: 0,
          durationMs: 3000,
          sourceInMs: 0,
          speed: 1,
          volume: 0.8,
          opacity: 1,
          fadeInMs: 0,
          fadeOutMs: 300,
          x: 0,
          y: 0,
          scale: 1,
          rotation: 0,
          chromaEnabled: false,
          chromaColor: "#00FF00",
          chromaSimilarity: 0.4,
          brightness: 0,
          contrast: 0,
          saturation: 0,
        },
      ];
      composition.clips = clips;

      const withCaption = {
        ...composition,
        clips: [
          ...composition.clips,
          {
            ...clips[0]!,
            id: newCompositionId("cl"),
            trackId: captionTrack.id,
            name: "Caption",
            sourceUrl: undefined,
            startMs: 0,
            durationMs: 3000,
            captionText: "Real caption: 50% off, 10:30am",
          } as CompositionClip,
        ],
      };

      const outDir = await mkdtemp(join(tmpdir(), "kebu-video-render-output-"));
      try {
        const result = await renderCompositionToVideoFile(withCaption, {
          outputDir: outDir,
          outputName: "test-render",
          resolveSource: async (clip) => {
            if (!clip.sourceUrl) return { error: "missing source" };
            const local = clip.sourceUrl.replace("file://", "");
            return { path: local };
          },
        });

        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.width).toBe(320);
        expect(result.height).toBe(240);
        expect(result.durationMs).toBe(3000);

        const bytes = await readFile(result.outputPath);
        expect(bytes.byteLength).toBeGreaterThan(1000);

        const probeInfo = ffprobeJson(result.outputPath);
        const videoStream = probeInfo.streams.find((s) => s.codec_type === "video");
        const audioStream = probeInfo.streams.find((s) => s.codec_type === "audio");
        expect(videoStream).toBeTruthy();
        expect(audioStream).toBeTruthy();
        expect(videoStream!.width).toBe(320);
        expect(videoStream!.height).toBe(240);
        expect(Number(probeInfo.format.duration)).toBeGreaterThan(2.8);
        expect(Number(probeInfo.format.duration)).toBeLessThan(3.4);

        // Decode the actual pixel at the center at t=0.5s (red segment) and t=2.2s (blue
        // segment) to prove the real source clips were actually cut/placed in order, not
        // just that *some* video exists.
        const samplePixel = (seconds: number) => {
          const raw = spawnSync(FFMPEG_PATH, [
            "-ss",
            String(seconds),
            "-i",
            result.outputPath,
            "-frames:v",
            "1",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-vf",
            "crop=2:2:159:119",
            "-",
          ]);
          const buf = Buffer.from(raw.stdout);
          return [buf[0], buf[1], buf[2]];
        };
        const redPixel = samplePixel(0.5);
        const bluePixel = samplePixel(2.2);
        expect(redPixel[0]!).toBeGreaterThan(150);
        expect(redPixel[2]!).toBeLessThan(100);
        expect(bluePixel[2]!).toBeGreaterThan(150);
        expect(bluePixel[0]!).toBeLessThan(100);
      } finally {
        await rm(outDir, { recursive: true, force: true });
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);

  test("renders with an unsupported designLayer shape skipped and reported as a warning, never silently misdrawn", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kebu-video-render-ellipse-"));
    try {
      const outDir = await mkdtemp(join(tmpdir(), "kebu-video-render-ellipse-out-"));
      try {
        const composition = emptyStudioComposition({ width: 320, height: 240 });
        const overlayTrack = composition.tracks.find((t) => t.kind === "overlay")!;
        composition.clips = [
          {
            id: newCompositionId("cl"),
            trackId: overlayTrack.id,
            name: "Logo badge",
            startMs: 0,
            durationMs: 800,
            sourceInMs: 0,
            speed: 1,
            volume: 1,
            opacity: 1,
            fadeInMs: 0,
            fadeOutMs: 0,
            x: 10,
            y: 10,
            scale: 1,
            rotation: 0,
            chromaEnabled: false,
            chromaColor: "#00FF00",
            chromaSimilarity: 0.4,
            brightness: 0,
            contrast: 0,
            saturation: 0,
            designLayer: { type: "ellipse", fill: "#FFFFFF" },
            designWidth: 40,
            designHeight: 40,
          } as CompositionClip,
        ];

        const result = await renderCompositionToVideoFile(composition, {
          outputDir: outDir,
          outputName: "ellipse-skip",
          resolveSource: async () => ({ error: "should not be called" }),
        });
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.warnings.some((w) => w.includes("ellipse"))).toBe(true);
        const info = ffprobeJson(result.outputPath);
        expect(info.streams.some((s) => s.codec_type === "video")).toBe(true);
      } finally {
        await rm(outDir, { recursive: true, force: true });
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe.skipIf(!hasFfmpeg)("transitions (fade, dissolve, slide) render for real between two media clips", () => {
  function makeColorClips(dir: string) {
    const redClip = join(dir, "red.mp4");
    const blueClip = join(dir, "blue.mp4");
    const make = (args: string[]) => {
      const result = spawnSync(FFMPEG_PATH, ["-y", ...args]);
      if (result.status !== 0) throw new Error(result.stderr.toString());
    };
    make(["-f", "lavfi", "-i", "color=c=red:s=320x240:d=2:r=30", "-pix_fmt", "yuv420p", redClip]);
    make(["-f", "lavfi", "-i", "color=c=blue:s=320x240:d=2:r=30", "-pix_fmt", "yuv420p", blueClip]);
    return { redClip, blueClip };
  }

  const base = {
    sourceInMs: 0, speed: 1, volume: 1, opacity: 1, fadeInMs: 0, fadeOutMs: 0,
    x: 0, y: 0, scale: 1, rotation: 0,
    chromaEnabled: false, chromaColor: "#00FF00", chromaSimilarity: 0.4,
    brightness: 0, contrast: 0, saturation: 0,
  };

  function samplePixel(file: string, seconds: number, x: number, y: number) {
    const raw = spawnSync(FFMPEG_PATH, [
      "-ss", String(seconds), "-i", file, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-vf", `crop=2:2:${x}:${y}`, "-",
    ]);
    const buf = Buffer.from(raw.stdout);
    return { r: buf[0]!, g: buf[1]!, b: buf[2]! };
  }

  test("dissolve crossfades the incoming clip in while the outgoing clip stays visible beneath it, and reports no warning", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kebu-video-render-dissolve-"));
    const outDir = await mkdtemp(join(tmpdir(), "kebu-video-render-dissolve-out-"));
    try {
      const { redClip, blueClip } = makeColorClips(dir);
      const composition = emptyStudioComposition({ width: 320, height: 240 });
      const videoTrack = composition.tracks.find((t) => t.kind === "video")!;
      const a = { ...base, id: "cl_a", trackId: videoTrack.id, name: "A", sourceUrl: `file://${redClip}`, startMs: 0, durationMs: 1000 } as CompositionClip;
      const b = { ...base, id: "cl_b", trackId: videoTrack.id, name: "B", sourceUrl: `file://${blueClip}`, startMs: 700, durationMs: 1000 } as CompositionClip;
      composition.clips = [a, b];
      composition.transitions = [{ id: "tx_1", fromClipId: "cl_a", toClipId: "cl_b", kind: "dissolve", durationMs: 300 }];

      const result = await renderCompositionToVideoFile(composition, {
        outputDir: outDir,
        outputName: "dissolve",
        resolveSource: async (clip) => ({ path: clip.sourceUrl!.replace("file://", "") }),
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      // Unlike the rect-based warning test below, both sides here are real media
      // clips, so this transition is actually covered — no "render as cuts" warning.
      expect(result.warnings.some((w) => /transition/.test(w))).toBe(false);

      // Well before the dissolve window [700,1000]ms: pure red. Well after: pure blue.
      const before = samplePixel(result.outputPath, 0.3, 159, 119);
      expect(before.r).toBeGreaterThan(150);
      expect(before.b).toBeLessThan(100);
      const after = samplePixel(result.outputPath, 1.5, 159, 119);
      expect(after.b).toBeGreaterThan(150);
      expect(after.r).toBeLessThan(100);

      // At the exact midpoint of the window, smoothstep(0.5) == 0.5 exactly, so the
      // incoming blue clip sits at 50% opacity over the still-fully-opaque red —
      // a real, roughly even blend, not a hard cut and not a silently dropped effect.
      const mid = samplePixel(result.outputPath, 0.85, 159, 119);
      expect(mid.r).toBeGreaterThan(70);
      expect(mid.r).toBeLessThan(185);
      expect(mid.b).toBeGreaterThan(70);
      expect(mid.b).toBeLessThan(185);
    } finally {
      await rm(dir, { recursive: true, force: true });
      await rm(outDir, { recursive: true, force: true });
    }
  }, 30_000);

  test("fade dips through black at the cut instead of jumping straight from one clip to the next", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kebu-video-render-fade-"));
    const outDir = await mkdtemp(join(tmpdir(), "kebu-video-render-fade-out-"));
    try {
      const { redClip, blueClip } = makeColorClips(dir);
      const composition = emptyStudioComposition({ width: 320, height: 240 });
      const videoTrack = composition.tracks.find((t) => t.kind === "video")!;
      const a = { ...base, id: "cl_a", trackId: videoTrack.id, name: "A", sourceUrl: `file://${redClip}`, startMs: 0, durationMs: 1000 } as CompositionClip;
      const b = { ...base, id: "cl_b", trackId: videoTrack.id, name: "B", sourceUrl: `file://${blueClip}`, startMs: 1000, durationMs: 1000 } as CompositionClip;
      composition.clips = [a, b];
      composition.transitions = [{ id: "tx_1", fromClipId: "cl_a", toClipId: "cl_b", kind: "fade", durationMs: 300 }];

      const result = await renderCompositionToVideoFile(composition, {
        outputDir: outDir,
        outputName: "fade",
        resolveSource: async (clip) => ({ path: clip.sourceUrl!.replace("file://", "") }),
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.warnings.some((w) => /transition/.test(w))).toBe(false);

      const before = samplePixel(result.outputPath, 0.3, 159, 119);
      expect(before.r).toBeGreaterThan(150);
      const after = samplePixel(result.outputPath, 1.7, 159, 119);
      expect(after.b).toBeGreaterThan(150);

      // At the exact cut (both clips' own fade windows meet at t=1.0s, each near-
      // transparent there), the composite dips toward the black base canvas —
      // clearly darker than either pure-color clip either side of it.
      const dip = samplePixel(result.outputPath, 1.0, 159, 119);
      expect(dip.r).toBeLessThan(120);
      expect(dip.b).toBeLessThan(120);
    } finally {
      await rm(dir, { recursive: true, force: true });
      await rm(outDir, { recursive: true, force: true });
    }
  }, 30_000);

  test("slide pushes the incoming clip in from the right while the outgoing clip moves out to the left", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kebu-video-render-slide-"));
    const outDir = await mkdtemp(join(tmpdir(), "kebu-video-render-slide-out-"));
    try {
      const { redClip, blueClip } = makeColorClips(dir);
      const composition = emptyStudioComposition({ width: 320, height: 240 });
      const videoTrack = composition.tracks.find((t) => t.kind === "video")!;
      const a = { ...base, id: "cl_a", trackId: videoTrack.id, name: "A", sourceUrl: `file://${redClip}`, startMs: 0, durationMs: 1000 } as CompositionClip;
      const b = { ...base, id: "cl_b", trackId: videoTrack.id, name: "B", sourceUrl: `file://${blueClip}`, startMs: 600, durationMs: 1000 } as CompositionClip;
      composition.clips = [a, b];
      composition.transitions = [{ id: "tx_1", fromClipId: "cl_a", toClipId: "cl_b", kind: "slide", durationMs: 400 }];

      const result = await renderCompositionToVideoFile(composition, {
        outputDir: outDir,
        outputName: "slide",
        resolveSource: async (clip) => ({ path: clip.sourceUrl!.replace("file://", "") }),
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.warnings.some((w) => /transition/.test(w))).toBe(false);

      // At the exact midpoint of the [600,1000]ms slide window, A (outgoing) has
      // shifted exactly half a frame-width left and B (incoming) exactly half a
      // frame-width right — by construction (matching durations/positions) they
      // tile the frame with no overlap and no gap: the left half is still red,
      // the right half is already blue.
      const left = samplePixel(result.outputPath, 0.8, 79, 119);
      expect(left.r).toBeGreaterThan(150);
      expect(left.b).toBeLessThan(100);
      const right = samplePixel(result.outputPath, 0.8, 239, 119);
      expect(right.b).toBeGreaterThan(150);
      expect(right.r).toBeLessThan(100);
    } finally {
      await rm(dir, { recursive: true, force: true });
      await rm(outDir, { recursive: true, force: true });
    }
  }, 30_000);

  test("a transition where either side is a design/shape clip (not real media) is still not covered, and still warns", async () => {
    // Regression guard: confirms the existing honesty warning (tested below with two
    // rect clips) is not accidentally widened to claim coverage it doesn't have.
    const outDir = await mkdtemp(join(tmpdir(), "kebu-video-render-uncovered-"));
    try {
      const composition = emptyStudioComposition({ width: 320, height: 240 });
      const overlayTrack = composition.tracks.find((t) => t.kind === "overlay")!;
      const rectBase = { ...base, trackId: overlayTrack.id, designLayer: { type: "rect" as const, fill: "#FF0000" }, designWidth: 60, designHeight: 40 };
      const a = { ...rectBase, id: "cl_a", name: "A", startMs: 0, durationMs: 600 } as CompositionClip;
      const b = { ...rectBase, id: "cl_b", name: "B", startMs: 600, durationMs: 600 } as CompositionClip;
      composition.clips = [a, b];
      composition.transitions = [{ id: "tx_1", fromClipId: "cl_a", toClipId: "cl_b", kind: "slide", durationMs: 300 }];
      const result = await renderCompositionToVideoFile(composition, { outputDir: outDir, outputName: "uncovered", resolveSource: async () => ({ error: "unused" }) });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.warnings.some((w) => /transition/.test(w) && /text\/shape\/caption/.test(w))).toBe(true);
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe.skipIf(!hasFfmpeg)("server MP4 is honest about motion it does not render yet", () => {
  test("transitions and keyframed camera moves produce warnings instead of silently disappearing", async () => {
    const outDir = await mkdtemp(join(tmpdir(), "kebu-video-render-motion-"));
    try {
      const composition = emptyStudioComposition({ width: 320, height: 240 });
      const overlayTrack = composition.tracks.find((t) => t.kind === "overlay")!;
      const base = { trackId: overlayTrack.id, sourceInMs: 0, speed: 1, volume: 1, opacity: 1, fadeInMs: 0, fadeOutMs: 0, x: 0, y: 0, scale: 1, rotation: 0,
        chromaEnabled: false, chromaColor: "#00FF00", chromaSimilarity: 0.4, brightness: 0, contrast: 0, saturation: 0,
        designLayer: { type: "rect" as const, fill: "#FF0000" }, designWidth: 60, designHeight: 40 };
      const a = { ...base, id: "cl_a", name: "A", startMs: 0, durationMs: 600 } as CompositionClip;
      const b = { ...base, id: "cl_b", name: "B", startMs: 600, durationMs: 600 } as CompositionClip;
      composition.clips = [a, b];
      composition.transitions = [{ id: "tx_1", fromClipId: "cl_a", toClipId: "cl_b", kind: "dissolve", durationMs: 300 }];
      composition.keyframes = [{ id: "kf_1", clipId: "cl_a", property: "scale", timeMs: 0, value: 1.2, easing: "linear" }];
      const result = await renderCompositionToVideoFile(composition, { outputDir: outDir, outputName: "motion-warn", resolveSource: async () => ({ error: "unused" }) });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.warnings.some((w) => /transition/.test(w) && /Export video/.test(w))).toBe(true);
      expect(result.warnings.some((w) => /camera moves/.test(w))).toBe(true);
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("escapeDrawtext / atempoChain (pure helpers)", () => {
  test("escapes ffmpeg drawtext metacharacters", () => {
    expect(escapeDrawtext("50% off: today's deal")).toBe("50\\% off\\: today’s deal");
  });
  test("chains atempo stages to cover speeds outside the single-filter 0.5-2.0 range", () => {
    expect(atempoChain(1)).toBe("atempo=1.0000");
    expect(atempoChain(4)).toBe("atempo=2.0000,atempo=2.0000");
    expect(atempoChain(0.25)).toBe("atempo=0.5000,atempo=0.5000");
  });
});
