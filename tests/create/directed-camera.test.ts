import {expect,test} from "vitest";
import {cameraKeysSchema,cameraPose,directedPose,type CameraKey} from "../../lib/create/model-camera";
import {validateWebsiteDefinition} from "../../lib/create/website-schema";
const start:CameraKey={at:0,yaw:0,tilt:0,zoom:.5,lift:0,ease:"linear"};
const end:CameraKey={...start,at:100,yaw:360,tilt:60,zoom:1.5,lift:.5};
test("preset fallback keeps legacy models identical",()=>{
 expect(directedPose(undefined,"orbit","turn",.5,.2)).toEqual(cameraPose("orbit","turn",.5,.2));
});
test("custom orbit reverses with the timeline and includes visitor rotation",()=>{
 const read=(u:number)=>directedPose([start,end],"push","still",u,.2);
 expect(read(.5)).toEqual({yaw:Math.PI+.2,tilt:Math.PI/6,zoom:1,lift:.25});
 expect(read(1).yaw).toBeCloseTo(2*Math.PI+.2);
 expect(read(.25).zoom).toBe(.75);
 expect(read(0).zoom).toBe(.5);
});
test("hold and smooth segments",()=>{
 const read=(ease:CameraKey["ease"],u:number)=>directedPose([{...start,ease},end],undefined,"still",u);
 expect(read("hold",.999).zoom).toBe(.5);
 expect(read("hold",1).zoom).toBe(1.5);
 expect(read("smooth",.25).zoom).toBeLessThan(.75);
});
test("invalid camera sequences are rejected",()=>{
 for(const invalid of [[end,start],[start,start],[start],[start,{...end,zoom:0}],[start,{...end,tilt:90}],Array.from({length:17},(_,at)=>({...start,at}))]){
 expect(cameraKeysSchema.safeParse(invalid).success).toBe(false);
 }
});
test("camera keys and embedded clip survive site validation",()=>{
 const item={src:"/cover.png",modelUrl:"https://example.com/object.glb",cameraKeys:[start,end],animationClip:0};
 const site={schemaVersion:"website-v1",title:"Test",theme:{},pages:[{title:"Home",slug:"home",sections:[{type:"gallery",props:{layout:"immersive",items:[item]}}]}]};
 const result=validateWebsiteDefinition(JSON.parse(JSON.stringify(site)));
 if(!result.ok)throw Error(JSON.stringify(result.issues));
 expect(result.data.pages[0].sections[0].props.items).toMatchObject([item]);
});
