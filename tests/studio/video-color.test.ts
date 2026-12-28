import { expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { compositionClipSchema, emptyStudioComposition, studioCompositionSchema } from "@/lib/studio/composition";
import { clipFilters, keyFramePixels, matchClipGrade, mp4ClipFilters, videoLooks } from "@/lib/studio/video-color";
import { FFMPEG_PATH, renderCompositionToVideoFile } from "@/lib/studio/video-render";

function scene() {
  const c = emptyStudioComposition({width:320, height:240});
  c.clips = ["red","blue"].map((name,i) => compositionClipSchema.parse({
    id:name, trackId:c.tracks.find(t => t.kind === "video")!.id, name,
    startMs: i*500, durationMs:500, sourceUrl:"https://example.org/"+name+".png",
  }));
  return c;
}

test("grade bounds, reset, and saved hue and sepia", () => {
  const clip = scene().clips[0];
  expect(mp4ClipFilters(clip)).toEqual([]);
  expect(compositionClipSchema.safeParse({...clip, hueDegrees:181}).success).toBe(false);
  expect(compositionClipSchema.safeParse({...clip, sepia:-1}).success).toBe(false);
  const graded = compositionClipSchema.parse({...clip,...videoLooks.Amber});
  expect(clipFilters(graded)).toContain("hue-rotate(-6deg) sepia(0.35)");
  expect(mp4ClipFilters({...graded, ...videoLooks.Original})).toEqual([]);
});

test("keying keeps the source alpha on non-key pixels", () => {
  const data = new Uint8ClampedArray([0,255,0,255, 255,0,0,120]);
  keyFramePixels(data,{...scene().clips[0],chromaEnabled:true});
  expect(Array.from(data)).toEqual([0,255,0,0,255,0,0,120]);
});

test.each([0, 0.3])("decoded MP4 contains the saved grade and key removal with blend %s", async (chromaBlend) => {
  const c = scene();
  Object.assign(c.clips[0],videoLooks.Noir);
  Object.assign(c.clips[1],videoLooks.Amber,{chromaBlend,chromaEnabled:true,chromaColor:"#1428e6",chromaSimilarity:0.1});
  const dir = await mkdtemp(join(tmpdir(),"studio-grade-"));
  try {
    const rendered = await renderCompositionToVideoFile(studioCompositionSchema.parse(JSON.parse(JSON.stringify(c))), {
      outputDir:dir, outputName:"grade", resolveSource:async clip => ({path:resolve("public/demo/studio/"+clip.id+"-160x90.png")}),
    });
    if (!rendered.ok) throw Error(rendered.error);
    const rgb = (time:string) => {
      const r=spawnSync(FFMPEG_PATH, ["-v","error","-ss",time,"-i",rendered.outputPath,"-frames:v","1","-vf","crop=32:32,scale=1:1","-f","rawvideo","-pix_fmt","rgb24","-"]);
      expect(r.status).toBe(0);
      expect(r.stdout.length).toBe(3);
      return Array.from(r.stdout);
    };
    const red = rgb("0.2");
    expect(Math.max(...red)-Math.min(...red)).toBeLessThan(8);
    expect(red[0]).toBeGreaterThan(15);
    expect(red[0]).toBeLessThan(60);
    expect(Math.max(...rgb("0.75"))).toBeLessThan(30);
  } finally {
    await rm(dir,{recursive:true,force:true});
  }
},30000);

test("matches only the picture grade, reopens it, and respects locked tracks", () => {
  const composition = scene();
  Object.assign(composition.clips[0], videoLooks.Amber, {chromaEnabled:true});
  Object.assign(composition.clips[1], {volume:0.2, rotation:45, chromaEnabled:false});
  const matched = matchClipGrade(composition, "blue", "red");
  if ("error" in matched) throw new Error(matched.error);
  const reopened = studioCompositionSchema.parse(JSON.parse(JSON.stringify(matched)));
  expect(reopened.clips[0]).toEqual(composition.clips[0]);
  expect(reopened.clips[1]).toEqual({...composition.clips[1], ...videoLooks.Amber});
  expect(mp4ClipFilters(reopened.clips[1])).toEqual(mp4ClipFilters({...composition.clips[1], ...videoLooks.Amber}));
  expect(matchClipGrade(composition, "blue", "blue")).toHaveProperty("error");
  const locked = {...composition, tracks:composition.tracks.map(track => ({...track, locked:true}))};
  expect(matchClipGrade(locked, "blue", "red")).toHaveProperty("error");
});

test("soft key edges survive reopening and agree with the FFmpeg filter on opaque and transparent footage", () => {
  const c = scene();
  Object.assign(c.clips[0], {chromaEnabled:true, chromaColor:"#000000", chromaSimilarity:0.1, chromaBlend:0.4});
  const clip = studioCompositionSchema.parse(JSON.parse(JSON.stringify(c))).clips[0];
  expect(compositionClipSchema.safeParse({...clip, chromaBlend:1.1}).success).toBe(false);
  const frame = Buffer.from([0,0,0,255, 76,76,76,255, 255,255,255,255, 76,76,76,128]);
  const pixels = new Uint8ClampedArray(frame);
  keyFramePixels(pixels, clip);
  expect([pixels[3],pixels[7],pixels[11],pixels[15]]).toEqual([0,126,255,63]);
  const result = spawnSync(FFMPEG_PATH, ["-v","error","-f","rawvideo","-pix_fmt","rgba","-s","4x1","-i","-",
    "-vf",mp4ClipFilters(clip).join(","),"-frames:v","1","-f","rawvideo","-pix_fmt","rgba","-"], {input:frame});
  expect(result.status, result.stderr.toString()).toBe(0);
  expect([...result.stdout]).toEqual([...pixels]);
});
