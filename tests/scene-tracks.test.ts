import {test} from "vitest";
import {strict as assert} from "node:assert";
import {pose, tracksSchema, type Frame} from "../lib/create/scene-tracks";
const a:Frame={at:0,x:10,y:10,rotation:0,opacity:100,scale:1,ease:"smooth"};
const b:Frame={...a,at:100,x:90,rotation:180,opacity:50,scale:2};
const layer={kind:"link",url:"/music",label:"Play",frames:[a,b]};
test("independent layers retain reversible positions through JSON",()=>{
 const tracks=tracksSchema.parse(JSON.parse(JSON.stringify([layer,{...layer,frames:[a]}])));
 assert.deepEqual([0,50,100,50,0].map(at=>pose(tracks[0].frames,at).x),[10,50,90,50,10]);
 assert.equal(pose(tracks[1].frames,100).x,10);
 assert.equal(pose([a,b],50).rotation,90);
 assert.equal(pose([a,b],50).opacity,75);
 assert.equal(pose([a,b],50).scale,1.5);
});
test("hold jumps at the next frame and easing respects endpoints",()=>{
 for(const ease of ["linear","hold","smooth","in","out"] as const){
 const frames=[{...a,ease},b];
 assert.equal(pose(frames,100).x,90);
 assert.equal(pose(frames,0).x,10);
 assert.equal(pose(frames,50).x,{linear:50,hold:10,smooth:50,in:30,out:70}[ease]);
 }
});
test("reject unsafe links, excessive layers and invalid keyframes",()=>{
 for(const url of ["javascript:alert(1)","//bad","/\\bad","https://a b"])assert.equal(tracksSchema.safeParse([{...layer,url}]).success,false);
 for(const frames of [[],[a,a],[b,a],[{...a,x:110}],Array.from({length:21},(_,at)=>({...a,at}))])assert.equal(tracksSchema.safeParse([{...layer,frames}]).success,false);
 assert.equal(tracksSchema.safeParse(Array(9).fill(layer)).success,false);
});

test("public scene shows multiple scoped links and cutout layers",async()=>{
 const {createElement}=await import("react");
 const {renderToStaticMarkup}=await import("react-dom/server");
 const {SceneStudio}=await import("../app/components/create/scene-studio");
 const tracks=tracksSchema.parse([layer,{...layer,url:"/about"},{...layer,kind:"image",url:"/art.png"}]);
 const markup=renderToStaticMarkup(createElement(SceneStudio,{siteBase:"/site",items:[{src:"/cover.jpg",tracks}]}));
 for(const part of ['href="/site/music"','href="/site/about"','src="/art.png"'])assert(markup.includes(part));
});

test("empty and invalid progress safely resolve",()=>{
 assert.equal(pose([],NaN).opacity,100);
 assert.equal(pose([a,b],NaN).x,10);
 assert.equal(pose([a,b],200).x,90);
});

test("interaction targets round-trip and cannot hijack navigation",()=>{
 for(const on of ["hover","click"]){
 const item={...layer,kind:"text",url:"",trigger:{on,goto:25}};
 assert.deepEqual(tracksSchema.parse([item])[0].trigger,item.trigger);
 assert.equal(tracksSchema.safeParse([{...item,kind:"link"}]).success,false);
 for(const goto of [-1,101])assert.equal(tracksSchema.safeParse([{...item,trigger:{on,goto}}]).success,false);
 }
});
test("media approval includes track assets but excludes navigation",async()=>{
 const {websiteMediaReferences}=await import("../lib/create/website-media-policy");
 const media=websiteMediaReferences({tracks:[layer,{...layer,kind:"image",url:"/art.png"}],modelUrl:"/room.glb",videoSrc:"/film.mp4",foreground:"/face.png"});
 assert.deepEqual([...media].sort(),["/art.png","/face.png","/film.mp4","/room.glb"]);
});

test("bent segments preserve their endpoints, direction and reduced motion", () => {
  const frames = tracksSchema.parse([{...layer, frames:[{...a,bend:20}, b]}])[0].frames;
  assert.equal(pose(frames, 50).y, 30);
  assert.equal(pose(frames, 50).x, 50);
  assert.equal(pose(frames, 0).y, 10);
  assert.equal(pose(frames, 100).y, 10);
  assert.deepEqual(pose(frames, 25, true), b);
});
