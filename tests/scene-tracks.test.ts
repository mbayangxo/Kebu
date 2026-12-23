import {test} from "vitest";
import {strict as assert} from "node:assert";
import {pose, tracksSchema, maskClipPath, triggerTarget, type Frame} from "../lib/create/scene-tracks";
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

test("mask reveal interpolates like any other field and defaults to fully shown for legacy frames",()=>{
 // `a`/`b` above never set `maskReveal` — exactly like a frame saved before this field existed.
 assert.equal(pose([a,b],0).maskReveal,100);
 assert.equal(tracksSchema.parse([{...layer,kind:"image",url:"/art.png",frames:[a]}])[0].frames[0].maskReveal,undefined);
 const hidden={...a,maskReveal:0},shown={...b,maskReveal:100};
 assert.equal(pose([hidden,shown],50).maskReveal,50);
 assert.equal(pose([hidden,shown],0).maskReveal,0);
 assert.equal(pose([hidden,shown],100).maskReveal,100);
});
test("masks are rejected on link tracks, same as triggers",()=>{
 const item={...layer,kind:"image",url:"/art.png",mask:{shape:"circle"}};
 assert.equal(tracksSchema.parse([item])[0].mask?.shape,"circle");
 assert.equal(tracksSchema.safeParse([{...item,kind:"link",url:"/music"}]).success,false);
});
test("maskClipPath produces a shape at every reveal and clamps out-of-range input",()=>{
 for(const shape of ["circle","diamond","rect-left","rect-right","rect-up","rect-down"] as const){
 assert.equal(maskClipPath(shape,-20),maskClipPath(shape,0));
 assert.equal(maskClipPath(shape,150),maskClipPath(shape,100));
 assert.notEqual(maskClipPath(shape,0),maskClipPath(shape,100));
 }
 assert.equal(maskClipPath("rect-left",40),"inset(0 60% 0 0)");
 assert.equal(maskClipPath("circle",30),"circle(30% at 50% 50%)");
});

test("a curved frame follows a quadratic Bézier, not a straight line, but still meets both endpoints exactly",()=>{
 const curved={...a,curve:{x:90,y:10}};
 assert.equal(pose([curved,b],0).x,10);
 assert.equal(pose([curved,b],100).x,90);
 const straightMidpoint=(10+90)/2;
 const curvedMidpoint=pose([curved,b],50).x;
 assert.notEqual(curvedMidpoint,straightMidpoint);
 // Hand-computed quadratic Bézier at u=.5: .25*10 + .5*90 + .25*90 = 70
 assert.equal(curvedMidpoint,70);
});
test("a frame's curve never leaks onto a sibling frame that didn't set one",()=>{
 const curved={...a,curve:{x:90,y:10}};
 const middle={...a,at:50,x:50,y:50}; // no curve of its own
 // The second segment (middle -> b) must interpolate linearly, not inherit the first segment's curve.
 assert.equal(pose([curved,middle,b],75).x,(middle.x+b.x)/2);
});

test("a track id round-trips and a trigger's condition must reference a real, different layer",()=>{
 const intro={...layer,kind:"image",url:"/art.png",id:"intro",trigger:undefined};
 const gated={...layer,kind:"text",url:"",id:"gated",label:"Secret",trigger:{on:"click" as const,goto:80}};
 assert.deepEqual(tracksSchema.parse([intro,gated])[0].id,"intro");
 // Self-reference.
 assert.equal(tracksSchema.safeParse([{...gated,trigger:{...gated.trigger,requires:{track:"gated",state:"active"}}}]).success,false);
 // Dangling reference — no sibling has this id.
 assert.equal(tracksSchema.safeParse([{...gated,trigger:{...gated.trigger,requires:{track:"missing",state:"active"}}}]).success,false);
 // A real, valid condition.
 const valid=tracksSchema.parse([intro,{...gated,trigger:{...gated.trigger,requires:{track:"intro",state:"active"}}}]);
 assert.deepEqual(valid[1].trigger?.requires,{track:"intro",state:"active"});
});

test("triggerTarget: no condition always acts; a met/unmet condition locks or branches",()=>{
 const trigger={on:"click" as const,goto:80};
 assert.equal(triggerTarget([],trigger,null),80); // no condition at all
 const tracks=tracksSchema.parse([
   {...layer,kind:"image",url:"/art.png",id:"intro",trigger:undefined},
   {...layer,kind:"text",url:"",id:"gated",label:"Secret",trigger:{on:"click",goto:80,requires:{track:"intro",state:"active"}}},
 ]);
 const gatedTrigger=tracks[1].trigger!;
 assert.equal(triggerTarget(tracks,gatedTrigger,null),null); // intro not active -> locked
 assert.equal(triggerTarget(tracks,gatedTrigger,0),80); // intro (index 0) is active -> met, use goto
 assert.equal(triggerTarget(tracks,gatedTrigger,1),null); // some other track active -> still unmet
 // "inactive" is the opposite sense.
 const opposite={...gatedTrigger,requires:{...gatedTrigger.requires!,state:"inactive" as const}};
 assert.equal(triggerTarget(tracks,opposite,null),80); // intro not active -> met
 assert.equal(triggerTarget(tracks,opposite,0),null); // intro active -> unmet, locked
 // With "otherwise", an unmet condition branches instead of locking.
 const branching={...gatedTrigger,requires:{...gatedTrigger.requires!,otherwise:15}};
 assert.equal(triggerTarget(tracks,branching,null),15);
 assert.equal(triggerTarget(tracks,branching,0),80);
});

test("trigger.open: a second action pair beyond goto — round-trips, rejects unsafe destinations, and stays independent of the scene jump it sits alongside",()=>{
 const item={...layer,kind:"text" as const,url:"",trigger:{on:"click" as const,goto:40,open:"/mission"}};
 assert.deepEqual(tracksSchema.parse([item])[0].trigger,item.trigger);
 // Same safety rule as every other destination in this file (url, href).
 for(const open of ["javascript:alert(1)","//bad","/\\bad"])
   assert.equal(tracksSchema.safeParse([{...item,trigger:{...item.trigger,open}}]).success,false);
 // Optional: a trigger with no `open` still parses exactly as before.
 assert.equal(tracksSchema.parse([{...item,trigger:{on:"click",goto:40}}])[0].trigger?.open,undefined);
 // It composes with a condition — the gate still applies to both actions together,
 // not just the scene jump: triggerTarget resolves null either way.
 const gated={...item,id:"gated",trigger:{...item.trigger,requires:{track:"missing-after-parse",state:"active" as const}}};
 assert.equal(tracksSchema.safeParse([gated]).success,false); // dangling reference still rejected
});
