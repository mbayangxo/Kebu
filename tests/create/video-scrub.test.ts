import {expect,test} from "vitest";
import {canScrub} from "../../lib/create/motion-core";

function ranges(...pairs:number[][]):TimeRanges{
  return {length:pairs.length,start:i=>pairs[i][0],end:i=>pairs[i][1]};
}
test("manual playback when seeking is unavailable or the requested interval has gaps",()=>{
  expect(canScrub(4,ranges())).toBe(false);
  expect(canScrub(4,ranges([0,0]))).toBe(false);
  expect(canScrub(Infinity,ranges([0,4]))).toBe(false);
  expect(canScrub(4,ranges([0,1],[2,4]))).toBe(false);
  expect(canScrub(4,ranges([0,4]),80,20)).toBe(false);
});
test("full and trimmed clips can scrub in a contiguous seekable range",()=>{
  expect(canScrub(4,ranges([0,4]))).toBe(true);
  expect(canScrub(4,ranges([.8,3.2]),20,80)).toBe(true);
});
