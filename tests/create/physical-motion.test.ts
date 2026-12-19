import {it,expect} from "vitest";
import {physicalMotion} from "../../lib/create/physical-motion";
import {pose,type Frame} from "../../lib/create/scene-tracks";
import {cameraKeysSchema,directedPose} from "../../lib/create/model-camera";

it("rebounds under gravity and scrubs in reverse without losing state",()=>{
  const frame:Frame={at:0,x:0,y:0,scale:1,opacity:100,rotation:0,ease:"bounce"};
  const keys=[frame,{...frame,at:100,y:100}];
  expect(pose(keys,100/2.75).y).toBeCloseTo(100);
  expect(pose(keys,150/2.75).y).toBeCloseTo(75);
  expect(pose(keys,100/2.75).y).toBeCloseTo(100);
  expect(pose(keys,1,true).y).toBe(100);
});
it("settles the 3D camera without zoom overshoot",()=>{
  const a={at:0,zoom:1,lift:0,yaw:0,tilt:0,ease:"settle"};
  const keys=cameraKeysSchema.parse([a,{...a,at:100,zoom:2}]);
  expect(directedPose(keys,undefined,undefined,.5).zoom).toBeGreaterThan(1.9);
  for(const kind of ["bounce","settle"] as const){
    for(let i=0;i<=100;i++){
      const value=physicalMotion(kind,i/100);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  }
});