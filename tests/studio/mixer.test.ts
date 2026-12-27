import { expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { emptyStudioComposition, compositionClipSchema, studioCompositionSchema } from "@/lib/studio/composition";
import { effectiveClipVolume } from "@/lib/studio/audio-engine";
import { clipTransformAtTime, upsertKeyframe } from "@/lib/studio/keyframes";
import { FFMPEG_PATH, renderCompositionToVideoFile } from "@/lib/studio/video-render";

function session() {
  const c = emptyStudioComposition({ width: 320, height: 240 });
  const track = c.tracks.find(t => t.kind === "audio")!;
  track.volume = c.masterVolume = 0.5;
  c.clips = [compositionClipSchema.parse({
    id: "voice", trackId: track.id, sourceUrl: "https://example.org/voice.wav",
    name: "Voice", startMs: 0, durationMs: 2000, volume: 0.5, sourceInMs: 0, speed: 1,
  })];
  return c;
}

test("volume can rise from zero after reopening and still respects mute and solo", () => {
  let c = session();
  c.clips[0].volume = 0;
  for (const value of [0, 1]) {
    const next = upsertKeyframe(c, { clipId: "voice", property: "volume", value, timeMs: value * 1000 });
    if ("error" in next) throw Error(next.error);
    c = next;
  }
  c = studioCompositionSchema.parse(JSON.parse(JSON.stringify(c)));
  const gain = clipTransformAtTime(c, c.clips[0], 500).volume;
  expect(effectiveClipVolume(c, "voice", gain)).toBeCloseTo(0.125);
  const track = c.tracks.find(t => t.kind === "audio")!;
  track.muted = true;
  expect(effectiveClipVolume(c, "voice", gain)).toBe(0);
  track.muted = false;
  c.tracks.find(t => t.kind === "music")!.solo = true;
  expect(effectiveClipVolume(c, "voice", gain)).toBe(0);
});

function ffmpeg(args: string[]) {
  const r = spawnSync(FFMPEG_PATH, ["-v", "error", ...args]);
  if (r.status !== 0) throw Error(String(r.stderr || r.error));
  return r.stdout;
}

function rms(path: string, at: string) {
  const samples = ffmpeg(["-ss", at, "-i", path, "-t", "0.2", "-ac", "1", "-f", "s16le", "-"]);
  expect(samples.length).toBeGreaterThan(1000);
  let sum = 0;
  for (let i = 0; i < samples.length; i += 2) sum += samples.readInt16LE(i) ** 2;
  return Math.sqrt(sum * 2 / samples.length);
}

test("MP4 applies each gain once and preserves levels when an overlapping clip ends", async () => {
  const dir = await mkdtemp(join(tmpdir(), "studio-mix-"));
  try {
    const path = join(dir, "test.wav");
    ffmpeg(["-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-ac", "2", path]);
    const c = session();
    c.clips.push({ ...c.clips[0], id: "second", durationMs: 700 });
    const result = await renderCompositionToVideoFile(c, {
      outputDir: dir, outputName: "mix", resolveSource: async () => ({ path }),
    });
    if (!result.ok) throw Error(result.error);
    const reference = rms(path, "0.3");
    expect(Math.abs(rms(result.outputPath, "0.3") / reference - 0.25)).toBeLessThan(0.02);
    expect(Math.abs(rms(result.outputPath, "1.2") / reference - 0.125)).toBeLessThan(0.02);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 30000);
