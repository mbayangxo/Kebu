import { describe, it, expect } from "vitest";
import { sampleMotion, scrollProgress, videoTime, identityPose } from "../lib/create/immersive-motion-core";
describe("immersive motion core", () => {
 const frames = [{at:0,pose:{x:0,opacity:1}},{at:1,pose:{x:100,opacity:0}}];
 it("interpolates independent layer properties",()=>expect(sampleMotion(frames,.5)).toEqual({...identityPose,x:50,opacity:.5}));
 it("honors reduced motion",()=>expect(sampleMotion(frames,.8,true)).toEqual(identityPose));
 it("handles empty tracks",()=>expect(sampleMotion([],1)).toEqual(identityPose));
 it("clamps scroll and video time",()=>{expect(scrollProgress(300,100,200)).toBe(1);expect(scrollProgress(150,100,200)).toBe(.5);expect(videoTime(.5,8)).toBe(4);expect(videoTime(2,8)).toBe(8);});
 it("handles invalid ranges",()=>{expect(scrollProgress(5,10,10)).toBe(0);expect(videoTime(.5,NaN)).toBe(0);});
 it("retains properties omitted by later keyframes",()=>expect(sampleMotion([{at:0,pose:{x:20,scale:2}},{at:1,pose:{rotation:90}}],.5)).toEqual({...identityPose,x:20,scale:2,rotation:45}));
 it("supports easing",()=>expect(sampleMotion([{at:0,pose:{x:0}},{at:1,pose:{x:100},easing:"ease-in"}],.5).x).toBe(25));
});
