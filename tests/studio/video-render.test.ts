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
      // Decode the four exact sample frames once. Several assertions share a frame.
      const times = [0, 0.5, 1, 1.7];
      const select = times.map(time => `eq(n,${Math.round(time * c.frameRate)})`).join("+");
      const frameBytes = 320 * 240 * 3;
      const data = spawnSync(FFMPEG_PATH, ["-v", "error", "-i", result.outputPath,
        "-vf", `select='${select}'`, "-vsync", "0", "-frames:v", String(times.length),
        "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], { maxBuffer: frameBytes * (times.length + 1) });
      expect(data.status, data.stderr.toString()).toBe(0);
      expect(data.stdout.length).toBe(frameBytes * times.length);
      const red = (at: number, x: number, y: number) =>
        data.stdout[times.indexOf(at) * frameBytes + (y * 320 + x) * 3];
      expect(red(0, 20, 120)).toBeLessThan(40);
      expect(red(0.5, 20, 120)).toBeGreaterThan(200);
      expect(red(1, 20, 120)).toBeLessThan(40);
      expect(red(1, 160, 20)).toBeGreaterThan(200);
      expect(red(1.7, 160, 120)).toBeGreaterThan(95);
      expect(red(1.7, 160, 120)).toBeLessThan(165);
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

describe.skipIf(!hasFfmpeg)("keyframed x/y, opacity, rotation and scale render for real; a clip's own static scale is applied", () => {
  function makeSolid(dir: string, name: string, color: string, w: number, h: number) {
    const file = join(dir, `${name}.mp4`);
    const result = spawnSync(FFMPEG_PATH, ["-y", "-f", "lavfi", "-i", `color=c=${color}:s=${w}x${h}:d=2:r=30`, "-pix_fmt", "yuv420p", file]);
    if (result.status !== 0) throw new Error(result.stderr.toString());
    return file;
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
  function isRed(p: { r: number; g: number; b: number }) {
    return p.r > 150 && p.b < 100;
  }
  function isBackground(p: { r: number; g: number; b: number }) {
    return p.r < 60 && p.g < 60 && p.b < 60;
  }

  test("keyframed x moves the clip across the frame, matching interpolateKeyframes' own linear blend", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kebu-video-render-kf-x-"));
    const outDir = await mkdtemp(join(tmpdir(), "kebu-video-render-kf-x-out-"));
    try {
      // A 160x240 source scaled into an identical box keeps exactly w=160 (no
      // aspect-ratio distortion), so overlayX = W/2+x-w/2 = 80+x is exact.
      const redClip = makeSolid(dir, "red", "red", 160, 240);
      const composition = emptyStudioComposition({ width: 320, height: 240 });
      const videoTrack = composition.tracks.find((t) => t.kind === "video" && t.order === 0)!;
      const clip = {
        ...base, id: "cl_a", trackId: videoTrack.id, name: "Mover", sourceUrl: `file://${redClip}`,
        startMs: 0, durationMs: 1000, designWidth: 160, designHeight: 240,
      } as CompositionClip;
      composition.clips = [clip];
      composition.keyframes = [
        { id: "kf_1", clipId: "cl_a", property: "x", timeMs: 0, value: -160, easing: "linear" },
        { id: "kf_2", clipId: "cl_a", property: "x", timeMs: 1000, value: 0, easing: "linear" },
      ];

      const result = await renderCompositionToVideoFile(composition, {
        outputDir: outDir,
        outputName: "kf-x",
        resolveSource: async (c) => ({ path: c.sourceUrl!.replace("file://", "") }),
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.warnings).toEqual([]);

      // x=-160 → overlayX=-80, box spans [-80,80]: x=120 uncovered, x=200 uncovered.
      const start = { a: samplePixel(result.outputPath, 0.03, 119, 119), b: samplePixel(result.outputPath, 0.03, 199, 119) };
      expect(isBackground(start.a)).toBe(true);
      expect(isBackground(start.b)).toBe(true);
      // Midpoint (linear, u=0.5): x=-80 → overlayX=0, box spans [0,160]: x=120 covered, x=200 still not.
      const mid = { a: samplePixel(result.outputPath, 0.5, 119, 119), b: samplePixel(result.outputPath, 0.5, 199, 119) };
      expect(isRed(mid.a)).toBe(true);
      expect(isBackground(mid.b)).toBe(true);
      // End: x=0 → overlayX=80, box spans [80,240]: both x=120 and x=200 covered.
      const end = { a: samplePixel(result.outputPath, 0.9, 119, 119), b: samplePixel(result.outputPath, 0.9, 199, 119) };
      expect(isRed(end.a)).toBe(true);
      expect(isRed(end.b)).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
      await rm(outDir, { recursive: true, force: true });
    }
  }, 30_000);

  test("keyframed opacity ramps a real alpha blend over blue, via geq (colorchannelmixer can't take a per-frame expression)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kebu-video-render-kf-opacity-"));
    const outDir = await mkdtemp(join(tmpdir(), "kebu-video-render-kf-opacity-out-"));
    try {
      const redClip = makeSolid(dir, "red", "red", 320, 240);
      const blueClip = makeSolid(dir, "blue", "blue", 320, 240);
      const composition = emptyStudioComposition({ width: 320, height: 240 });
      const videoTrack = composition.tracks.find((t) => t.kind === "video" && t.order === 0)!;
      const overlayTrack = composition.tracks.find((t) => t.kind === "overlay")!;
      const bg = { ...base, id: "cl_bg", trackId: videoTrack.id, name: "Blue", sourceUrl: `file://${blueClip}`, startMs: 0, durationMs: 1000 } as CompositionClip;
      const fg = { ...base, id: "cl_fg", trackId: overlayTrack.id, name: "Red", sourceUrl: `file://${redClip}`, startMs: 0, durationMs: 1000 } as CompositionClip;
      composition.clips = [bg, fg];
      composition.keyframes = [
        { id: "kf_1", clipId: "cl_fg", property: "opacity", timeMs: 0, value: 0, easing: "linear" },
        { id: "kf_2", clipId: "cl_fg", property: "opacity", timeMs: 1000, value: 1, easing: "ease_in_out" },
      ];

      const result = await renderCompositionToVideoFile(composition, {
        outputDir: outDir,
        outputName: "kf-opacity",
        resolveSource: async (c) => ({ path: c.sourceUrl!.replace("file://", "") }),
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.warnings).toEqual([]);

      const start = samplePixel(result.outputPath, 0.03, 159, 119);
      expect(start.b).toBeGreaterThan(150);
      expect(start.r).toBeLessThan(100);
      const end = samplePixel(result.outputPath, 0.9, 159, 119);
      expect(end.r).toBeGreaterThan(150);
      expect(end.b).toBeLessThan(100);
      // ease_in_out(0.5) == 0.5 exactly (both of its piecewise branches agree at
      // the boundary) — the same real, roughly-even blend as the dissolve test.
      const mid = samplePixel(result.outputPath, 0.5, 159, 119);
      expect(mid.r).toBeGreaterThan(70);
      expect(mid.r).toBeLessThan(185);
      expect(mid.b).toBeGreaterThan(70);
      expect(mid.b).toBeLessThan(185);
    } finally {
      await rm(dir, { recursive: true, force: true });
      await rm(outDir, { recursive: true, force: true });
    }
  }, 30_000);

  test("keyframed rotation actually turns the clip, and its bounding box (ow/oh) follows the same dynamic angle", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kebu-video-render-kf-rotate-"));
    const outDir = await mkdtemp(join(tmpdir(), "kebu-video-render-kf-rotate-out-"));
    try {
      // A 160x40 source scaled into an identical box keeps exactly w=160,h=40 —
      // a real rectangle, not a square (whose rotation a solid fill can't reveal).
      const redClip = makeSolid(dir, "red", "red", 160, 40);
      const composition = emptyStudioComposition({ width: 320, height: 240 });
      const overlayTrack = composition.tracks.find((t) => t.kind === "overlay")!;
      const clip = {
        ...base, id: "cl_a", trackId: overlayTrack.id, name: "Rotator", sourceUrl: `file://${redClip}`,
        startMs: 0, durationMs: 1000, designWidth: 160, designHeight: 40,
      } as CompositionClip;
      composition.clips = [clip];
      composition.keyframes = [
        { id: "kf_1", clipId: "cl_a", property: "rotation", timeMs: 0, value: 0, easing: "linear" },
        { id: "kf_2", clipId: "cl_a", property: "rotation", timeMs: 1000, value: 90, easing: "linear" },
      ];

      const result = await renderCompositionToVideoFile(composition, {
        outputDir: outDir,
        outputName: "kf-rotate",
        resolveSource: async (c) => ({ path: c.sourceUrl!.replace("file://", "") }),
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.warnings).toEqual([]);

      // At 0°: bounding box is still 160x40, centered — spans x[80,240], covers x=200.
      const start = samplePixel(result.outputPath, 0.03, 199, 119);
      expect(isRed(start)).toBe(true);
      // At 90°: rotw(90°)=40, roth(90°)=160 — the box has turned vertical and
      // narrowed to x[140,180], which no longer reaches x=200.
      const end = samplePixel(result.outputPath, 0.9, 199, 119);
      expect(isBackground(end)).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
      await rm(outDir, { recursive: true, force: true });
    }
  }, 30_000);

  test("a clip's own static scale (no keyframes) now actually sizes its box, instead of being silently ignored", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kebu-video-render-static-scale-"));
    const outDir = await mkdtemp(join(tmpdir(), "kebu-video-render-static-scale-out-"));
    try {
      // A 100x100 source scaled into an identical 100x100 box stays exactly
      // 100x100 (square in, square box, no aspect-ratio distortion).
      const redClip = makeSolid(dir, "red", "red", 100, 100);
      const composition = emptyStudioComposition({ width: 320, height: 240 });
      const videoTrack = composition.tracks.find((t) => t.kind === "video" && t.order === 0)!;
      const clip = {
        ...base, id: "cl_a", trackId: videoTrack.id, name: "Scaled", sourceUrl: `file://${redClip}`,
        startMs: 0, durationMs: 500, designWidth: 50, designHeight: 50, scale: 2,
      } as CompositionClip;
      composition.clips = [clip];

      const result = await renderCompositionToVideoFile(composition, {
        outputDir: outDir,
        outputName: "static-scale",
        resolveSource: async (c) => ({ path: c.sourceUrl!.replace("file://", "") }),
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      // designWidth*scale = 50*2 = 100 → box spans x[110,210]. Sample x=200: only
      // covered when the ×2 static scale is actually applied, not the plain 50×50
      // box (which would span only x[135,185] and miss x=200 entirely).
      const sample = samplePixel(result.outputPath, 0.2, 199, 119);
      expect(isRed(sample)).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
      await rm(outDir, { recursive: true, force: true });
    }
  }, 30_000);

  test("keyframed scale shrinks a plain media clip toward its own CENTER (matching the browser's translate-to-center-then-scale anchor)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kebu-video-render-kf-scale-center-"));
    const outDir = await mkdtemp(join(tmpdir(), "kebu-video-render-kf-scale-center-out-"));
    try {
      // A 100x100 source scaled into an identical 100x100 box stays exactly
      // 100x100 (square in, square box, no aspect-ratio distortion), so the
      // max box (scale 1) is exactly 100x100 and every offset below is exact.
      const redClip = makeSolid(dir, "red", "red", 100, 100);
      const composition = emptyStudioComposition({ width: 320, height: 240 });
      const videoTrack = composition.tracks.find((t) => t.kind === "video" && t.order === 0)!;
      const clip = {
        ...base, id: "cl_a", trackId: videoTrack.id, name: "Shrinker", sourceUrl: `file://${redClip}`,
        startMs: 0, durationMs: 1000, designWidth: 100, designHeight: 100,
      } as CompositionClip;
      composition.clips = [clip];
      composition.keyframes = [
        { id: "kf_1", clipId: "cl_a", property: "scale", timeMs: 0, value: 1, easing: "linear" },
        { id: "kf_2", clipId: "cl_a", property: "scale", timeMs: 1000, value: 0.2, easing: "linear" },
      ];

      const result = await renderCompositionToVideoFile(composition, {
        outputDir: outDir,
        outputName: "kf-scale-center",
        resolveSource: async (c) => ({ path: c.sourceUrl!.replace("file://", "") }),
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.warnings).toEqual([]);

      // Centered at (160,120). A point 2px from center is inside the box at
      // every scale down to 0.2 (half-width 10) — stays red throughout.
      const innerStart = samplePixel(result.outputPath, 0.03, 161, 121);
      const innerEnd = samplePixel(result.outputPath, 0.9, 161, 121);
      expect(isRed(innerStart)).toBe(true);
      expect(isRed(innerEnd)).toBe(true);
      // A point 45px from center is inside the box at scale 1 (half-width 50)
      // but outside it once the box has shrunk toward scale 0.2 (half-width
      // 10) — proving the shrink is real, not a no-op, and that it is
      // centered (not anchored at some corner, which this point would not
      // otherwise distinguish).
      const outerStart = samplePixel(result.outputPath, 0.03, 205, 121);
      const outerEnd = samplePixel(result.outputPath, 0.9, 205, 121);
      expect(isRed(outerStart)).toBe(true);
      expect(isBackground(outerEnd)).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
      await rm(outDir, { recursive: true, force: true });
    }
  }, 30_000);

  test("keyframed scale grows a design-layer clip from its own TOP-LEFT corner (matching the browser's translate-to-(x,y)-then-scale anchor, not the center)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kebu-video-render-kf-scale-topleft-"));
    const outDir = await mkdtemp(join(tmpdir(), "kebu-video-render-kf-scale-topleft-out-"));
    try {
      const redClip = makeSolid(dir, "red", "red", 100, 100);
      const composition = emptyStudioComposition({ width: 320, height: 240 });
      const overlayTrack = composition.tracks.find((t) => t.kind === "overlay")!;
      const clip = {
        ...base, id: "cl_a", trackId: overlayTrack.id, name: "Grower", sourceUrl: `file://${redClip}`,
        startMs: 0, durationMs: 1000, x: 40, y: 40, designWidth: 100, designHeight: 100,
        designLayer: { type: "image" as const },
      } as CompositionClip;
      composition.clips = [clip];
      composition.keyframes = [
        { id: "kf_1", clipId: "cl_a", property: "scale", timeMs: 0, value: 1, easing: "linear" },
        { id: "kf_2", clipId: "cl_a", property: "scale", timeMs: 1000, value: 2, easing: "linear" },
      ];

      const result = await renderCompositionToVideoFile(composition, {
        outputDir: outDir,
        outputName: "kf-scale-topleft",
        resolveSource: async (c) => ({ path: c.sourceUrl!.replace("file://", "") }),
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.warnings).toEqual([]);

      // Anchor regression guard: (45,45) is 5px inside the clip's own (40,40)
      // top-left corner. At scale 1 (the box's own un-scaled 100x100 extent,
      // anchored at (40,40)) this is deep inside, so it must stay red. If the
      // box were (wrongly) centered instead, at this same moment the visible
      // box would be centered and HALF the max size — a span this point
      // would fall entirely outside, turning this into a background pixel.
      // Catching that distinguishes the two anchors, not just "it's red".
      const anchorCheck = samplePixel(result.outputPath, 0.03, 45, 45);
      expect(isRed(anchorCheck)).toBe(true);
      // A point 150px down-right of the (40,40) anchor — outside the scale-1
      // box (max extent 100, i.e. absolute [40,140)) but inside the scale-2
      // box once it has grown to its full 200x200 extent (absolute [40,240)).
      const growthStart = samplePixel(result.outputPath, 0.03, 190, 190);
      const growthEnd = samplePixel(result.outputPath, 0.9, 190, 190);
      expect(isBackground(growthStart)).toBe(true);
      expect(isRed(growthEnd)).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
      await rm(outDir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe.skipIf(!hasFfmpeg)("server MP4 is honest about motion it does not render yet", () => {
  test("uncovered transitions and keyframed scale (zoom) produce warnings instead of silently disappearing", async () => {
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
      // These are rect (design-layer) clips, not media clips, so the dissolve stays
      // uncovered too — covered only when both sides are real image/video clips.
      expect(result.warnings.some((w) => /transition/.test(w) && /Export video/.test(w))).toBe(true);
      expect(result.warnings.some((w) => /scale/.test(w) && /zoom/.test(w))).toBe(true);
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
