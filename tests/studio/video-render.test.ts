import { describe, expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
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
