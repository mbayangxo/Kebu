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
  test("a still image fades over its full duration and a gradient remains visible above it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "studio-still-"));
    try {
      const c = emptyStudioComposition({ width: 320, height: 240 });
      const path = join(process.cwd(), "public/demo/studio/red-160x90.png");
      const clip = {
        id: "photo", trackId: c.tracks.find(t => t.kind === "video")!.id, name: "Photo",
        sourceUrl: "file://" + path, startMs: 0, durationMs: 1600, fadeInMs: 1000,
        sourceInMs: 0, speed: 1, volume: 0, opacity: 1, fadeOutMs: 0,
        x: 0, y: 0, scale: 1, rotation: 0,
      } as CompositionClip;
      c.clips = [clip, { ...clip, id: "bar", sourceUrl: undefined, fadeInMs: 0,
        designLayer: { type: "rect", fillType: "linear_gradient", gradientFrom: "#00FF00", gradientTo: "#0000FF", gradientAngle: 0 },
        designWidth: 300, designHeight: 20, x: 10, y: 10 }];
      const result = await renderCompositionToVideoFile(c, { outputDir: dir, outputName: "still", resolveSource: async () => ({ path }) });
      if (!result.ok) throw new Error(result.error);
      const pixel = (at: string, x: number, y: number) => {
        const data = spawnSync(FFMPEG_PATH, ["-ss", at, "-i", result.outputPath, "-frames:v", "1",
          "-vf", `crop=2:2:${x}:${y}`, "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]);
        expect(data.status).toBe(0);
        return data.stdout;
      };
      expect(pixel("0.1", 160, 120)[0]).toBeLessThan(70);
      expect(pixel("1.2", 160, 120)[0]).toBeGreaterThan(150);
      expect(pixel("1.2", 30, 20)[1]).toBeGreaterThan(180);
      expect(pixel("1.2", 280, 20)[2]).toBeGreaterThan(180);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);

  test("decodes scaled, rotated and translucent camera frames", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kebu-camera-"));
    try {
      const c = emptyStudioComposition({ width: 320, height: 240 });
      const path = join(dir, "source.mp4");
      expect(spawnSync(FFMPEG_PATH, ["-f", "lavfi", "-i", "color=red:s=320x120:d=2:r=30", path]).status).toBe(0);
      c.clips = [{ id: "camera", trackId: c.tracks.find(t => t.kind === "video")!.id, name: "Camera",
        sourceUrl: "file://" + path, startMs: 0, durationMs: 2000,
        sourceInMs: 0, speed: 1, volume: 0, opacity: 1, fadeInMs: 0, fadeOutMs: 0,
        x: 0, y: 0, scale: 1, rotation: 0 } as CompositionClip];
      for (const property of ["scale", "rotation", "opacity"] as const) {
        const values = { scale: [0.5, 1.5, 1, 1], rotation: [0, 0, 90, 90], opacity: [1, 1, 1, 0.5] };
        values[property].forEach((value, index) => c.keyframes.push({ id: property + index, clipId: "camera",
          property, timeMs: index * 500, value, easing: "linear" }));
      }
      const result = await renderCompositionToVideoFile(c, { outputDir: dir, outputName: "camera", resolveSource: async () => ({ path }) });
      if (!result.ok) throw new Error(result.error);
      expect(result.warnings).toEqual([]);
      const red = (at: string, x: number, y: number) => {
        const data = spawnSync(FFMPEG_PATH, ["-ss", at, "-i", result.outputPath, "-frames:v", "1",
          "-vf", `crop=2:2:${x}:${y}`, "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]);
        expect(data.status).toBe(0);
        return data.stdout[0];
      };
      expect(red("0", 20, 120)).toBeLessThan(40);
      expect(red("0.5", 20, 120)).toBeGreaterThan(200);
      expect(red("1", 20, 120)).toBeLessThan(40);
      expect(red("1", 160, 20)).toBeGreaterThan(200);
      expect(red("1.7", 160, 120)).toBeGreaterThan(95);
      expect(red("1.7", 160, 120)).toBeLessThan(165);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);

  test.each(["fade", "slide", "dissolve"] as const)("renders %s on actual video frames", async kind => {
    const dir = await mkdtemp(join(tmpdir(), "kebu-transition-"));
    try {
      const c = emptyStudioComposition({ width: 320, height: 240 });
      for (const color of ["red", "blue"]) {
        const path = join(dir, color + ".mp4");
        expect(spawnSync(FFMPEG_PATH, ["-f", "lavfi", "-i", `color=${color}:s=320x240:d=2:r=30`, path]).status).toBe(0);
        c.clips.push({ id: color, trackId: c.tracks.find(t => t.kind === "video")!.id, name: color,
          sourceUrl: "file://" + path, startMs: color === "blue" ? 600 : 0,
          durationMs: color === "red" && kind === "fade" ? 600 : 1400,
          sourceInMs: 0, speed: 1, volume: 0, opacity: 1, fadeInMs: 0, fadeOutMs: 0,
          x: 0, y: 0, scale: 1, rotation: 0 } as CompositionClip);
      }
      c.transitions = [{ id: "tx", kind, fromClipId: "red", toClipId: "blue", durationMs: 800 }];
      const result = await renderCompositionToVideoFile(c, { outputDir: dir, outputName: kind,
        resolveSource: async clip => ({ path: join(dir, clip.id + ".mp4") }) });
      if (!result.ok) throw new Error(result.error);
      expect(result.warnings).toEqual([]);
      const pixel = (at: string, x = 160) => {
        const data = spawnSync(FFMPEG_PATH, ["-ss", at, "-i", result.outputPath, "-frames:v", "1",
          "-vf", `crop=2:2:${x}:120`, "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]);
        expect(data.status).toBe(0);
        return data.stdout;
      };
      expect(pixel("0.1")[0]).toBeGreaterThan(190);
      expect(pixel("1.6")[2]).toBeGreaterThan(190);
      if (kind === "fade") {
        expect(pixel("0.55")[0]).toBeLessThan(55);
        expect(pixel("0.65")[2]).toBeLessThan(55);
      } else if (kind === "slide") {
        expect(pixel("1", 50)[0]).toBeGreaterThan(190);
        expect(pixel("1", 270)[2]).toBeGreaterThan(190);
      } else {
        for (const channel of [0, 2]) {
          expect(pixel("1")[channel]).toBeGreaterThan(85);
          expect(pixel("1")[channel]).toBeLessThan(175);
        }
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);

  test("decodes moving media and gain after trimming embedded audio", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kebu-curve-"));
    try {
      const path = join(dir, "source.mp4");
      const made = spawnSync(FFMPEG_PATH, ["-f", "lavfi", "-i", "color=red:s=320x240:d=3",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=3", "-pix_fmt", "yuv420p", path]);
      expect(made.status).toBe(0);
      const c = emptyStudioComposition({ width: 320, height: 240 });
      c.clips = [{ id: "moving", trackId: c.tracks.find(t => t.kind === "video")!.id,
        name: "Moving", sourceUrl: "file://" + path, startMs: 200, durationMs: 1800,
        sourceInMs: 1000, speed: 1, volume: 0, opacity: 1, fadeInMs: 0, fadeOutMs: 0,
        x: 0, y: 0, scale: 1, rotation: 0 } as CompositionClip];
      for (const property of ["x", "volume"] as const) {
        for (const timeMs of [0, 400, 1000]) {
          const end = timeMs === 1000;
          c.keyframes.push({ id: property + timeMs, clipId: "moving", property, timeMs,
            value: property === "x" ? (end ? 0 : 260) : Number(end), easing: "ease_in_out" });
        }
      }
      // Exercise the full 2,000-keyframe limit with a graph larger than a shell argument.
      for (let i = 0; i < 1994; i++) {
        c.keyframes.push({ id: "y" + i, clipId: "moving", property: "y", timeMs: i,
          value: i % 2, easing: "ease_in_out" });
      }
      const result = await renderCompositionToVideoFile(c, { outputDir: dir, outputName: "curve", resolveSource: async () => ({ path }) });
      if (!result.ok) throw new Error(result.error);
      expect(result.warnings).toEqual([]);
      const decode = (at: string, args: string[]) => {
        const data = spawnSync(FFMPEG_PATH, ["-ss", at, "-i", result.outputPath, ...args, "-"]);
        expect(data.status).toBe(0);
        expect(data.stdout.length).toBeGreaterThan(0);
        return data.stdout;
      };
      const red = (at: string) => decode(at, ["-frames:v", "1", "-vf", "crop=2:2:160:120", "-pix_fmt", "rgb24", "-f", "rawvideo"])[0];
      const peak = (at: string) => {
        const pcm = decode(at, ["-t", "0.1", "-ac", "1", "-f", "s16le"]);
        let max = 0;
        for (let i = 0; i < pcm.length; i += 2) max = Math.max(max, Math.abs(pcm.readInt16LE(i)));
        return max;
      };
      expect(red("0.4")).toBeLessThan(40);
      expect(red("1.6")).toBeGreaterThan(170);
      expect(peak("0.4")).toBeLessThan(100);
      expect(peak("1.6")).toBeGreaterThan(500);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);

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

  test.each(["ellipse", "line", "icon", "frame", "rect"] as const)("renders %s artwork with a transparent surround", async type => {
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
            designLayer: { type, fill: "#FFFFFF", strokeWidth: type === "line" ? 6 : 0, cornerRadius: 16, text: "I", color: "#000000", fontSize: 28 },
            designWidth: 40,
            designHeight: 40,
          } as CompositionClip,
        ];

        const result = await renderCompositionToVideoFile(composition, {
          outputDir: outDir,
          outputName: type,
          resolveSource: async () => ({ error: "should not be called" }),
        });
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.warnings).toEqual([]);
        const pixel = (x: number, y: number) => {
          const data = spawnSync(FFMPEG_PATH, ["-ss", "0.5", "-i", result.outputPath, "-frames:v", "1",
            "-vf", `crop=2:2:${x}:${y}`, "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]);
          expect(data.status).toBe(0);
          return data.stdout[0];
        };
        expect(pixel(20, 30)).toBeGreaterThan(190);
        expect(pixel(10, 10)).toBeLessThan(55);
        if (type === "icon") expect(pixel(30, 30)).toBeLessThan(100);
        if (type === "line") expect(pixel(30, 20)).toBeLessThan(55);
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

describe.skipIf(!hasFfmpeg)("server MP4 is honest about motion it does not render yet", () => {
  test("transitions and keyframed camera moves produce warnings instead of silently disappearing", async () => {
    const outDir = await mkdtemp(join(tmpdir(), "kebu-video-render-motion-"));
    try {
      const composition = emptyStudioComposition({ width: 320, height: 240 });
      const overlayTrack = composition.tracks.find((t) => t.kind === "overlay")!;
      const base = { trackId: overlayTrack.id, sourceInMs: 0, speed: 1, volume: 1, opacity: 1, fadeInMs: 0, fadeOutMs: 0, x: 0, y: 0, scale: 1, rotation: 0,
        chromaEnabled: false, chromaColor: "#00FF00", chromaSimilarity: 0.4, brightness: 0, contrast: 0, saturation: 0,
        designLayer: { type: "text" as const, text: "Title", color: "#FF0000" }, designWidth: 60, designHeight: 40 };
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
