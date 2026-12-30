import {expect, test} from "vitest";
import {addStoryboardScene, compileStoryboardToClips, compositionClipSchema, emptyStudioComposition, removeStoryboardScene, studioCompositionSchema, updateStoryboardScene} from "@/lib/studio/composition";
import {inheritSetup, moveScene, productionSheet} from "@/lib/studio/production-plan";

function film() {
  let c = emptyStudioComposition({width:640,height:360});
  c = addStoryboardScene(c,{name:"Entrance"});
  c = addStoryboardScene(c,{name:"Close-up"});
  return updateStoryboardScene(c,c.storyboard[0].id,{production:{wardrobe:"Red coat",camera:"35 mm",action:"Arrive"}});
}

test("copy setup without overwriting the shot, save notes and reorder the plan", () => {
  let c=film();
  const [a,b]=c.storyboard;
  const setup=inheritSetup(a,{...b,production:{camera:"85 mm"}});
  expect(setup).toEqual({wardrobe:"Red coat",camera:"85 mm"});
  c=updateStoryboardScene(c,b.id,{production:setup});
  c=moveScene(c,b.id,-1);
  const report=productionSheet(studioCompositionSchema.parse(JSON.parse(JSON.stringify(c))));
  expect(report).toContain("1. Close-up");
  expect(report).toContain("Camera and lens · 85 mm");
  expect(report.match(/Red coat/g)).toHaveLength(2);
});

test("planning appends once and keeps footage, clip IDs and edit links", () => {
  const c=film();
  const track=c.tracks.find(t=>t.kind==="video")!;
  const existing=compositionClipSchema.parse({id:"original",trackId:track.id,startMs:0,durationMs:1200,sourceUrl:"https://example.org/take.mp4"});
  c.clips.push(existing);
  const cut=compileStoryboardToClips(c,track.id);
  expect(cut.clips[0]).toEqual(existing);
  expect(cut.clips.map(clip=>clip.startMs)).toEqual([0,1200,4200]);
  expect(compileStoryboardToClips(cut,track.id)).toBe(cut);
  expect(productionSheet(cut)).toContain("1.20s – 4.20s");
  const detached=removeStoryboardScene(cut,c.storyboard[0].id);
  expect(detached.clips[1].sceneId).toBeNull();
  expect(detached.clips).toHaveLength(3);
  track.locked=true;
  expect(compileStoryboardToClips(c,track.id)).toBe(c);
  track.locked=false;
  existing.durationMs=599000;
  expect(compileStoryboardToClips(c,track.id)).toBe(c);
});
