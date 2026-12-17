import {describe,it,expect} from "vitest";
import {mediaRequest,canTransitionMedia,selectMediaAdapter} from "@/lib/studio/media-generation-contract";
const id="123e4567-e89b-42d3-a456-426614174000";
const base={businessId:id,projectId:id,requestKey:"unique-request-123",prompt:"A cinematic cabin",sourceAssetIds:[],maxCostCents:500};
describe("media generation contract",()=>{
 it("accepts a bounded text-to-image request",()=>expect(mediaRequest.safeParse({...base,capability:"text-to-image"}).success).toBe(true));
 it("requires source assets for image-to-video",()=>expect(mediaRequest.safeParse({...base,capability:"image-to-video"}).success).toBe(false));
 it("rejects arbitrary source URLs and negative budgets",()=>{
 expect(mediaRequest.safeParse({...base,capability:"image-to-video",sourceAssetIds:["https://example.com/image.png"]}).success).toBe(false);
 expect(mediaRequest.safeParse({...base,capability:"text-to-image",maxCostCents:-1}).success).toBe(false);
 });
 it("rejects blank prompts for text generation",()=>expect(mediaRequest.safeParse({...base,capability:"text-to-video",prompt:" "}).success).toBe(false));
 it("prevents terminal job resurrection",()=>{
 expect(canTransitionMedia("queued","running")).toBe(true);
 expect(canTransitionMedia("running","succeeded")).toBe(true);
 expect(canTransitionMedia("cancelled","running")).toBe(false);
 expect(canTransitionMedia("succeeded","running")).toBe(false);
 });
 it("does not pretend an unavailable adapter exists",()=>expect(selectMediaAdapter([],"image-to-3d")).toBeNull());
});
