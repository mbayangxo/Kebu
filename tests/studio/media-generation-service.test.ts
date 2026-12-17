import {describe,it,expect,vi} from "vitest";
import {submitMediaJob,type MediaJobStore} from "@/lib/studio/media-generation-service";
import type {MediaGenerationAdapter} from "@/lib/studio/media-generation-contract";
const id="123e4567-e89b-42d3-a456-426614174000";
const request={capability:"text-to-image",businessId:id,projectId:id,requestKey:"unique-request-123",prompt:"Cabin",sourceAssetIds:[],maxCostCents:500};
function setup(){
 const submit=vi.fn<MediaGenerationAdapter["submit"]>().mockResolvedValue({providerJobId:"remote-1",state:"queued"});
 const adapter:MediaGenerationAdapter={id:"test",capabilities:["text-to-image"],submit,poll:vi.fn(),cancel:vi.fn()};
 const reserve=vi.fn<MediaJobStore["reserve"]>().mockResolvedValue({kind:"new",jobId:"local-1"});
 const store:MediaJobStore={reserve,attachReceipt:vi.fn().mockResolvedValue(undefined),markSubmissionUncertain:vi.fn().mockResolvedValue(undefined)};
 return {adapter,submit,reserve,store};
}
describe("media submission",()=>{
 it("does not call provider before reservation succeeds",async()=>{
 const {adapter,submit,reserve,store}=setup();reserve.mockRejectedValue(new Error("Forbidden"));
 await expect(submitMediaJob(request,id,[adapter],store)).rejects.toThrow("Forbidden");
 expect(submit).not.toHaveBeenCalled();
 });
 it("returns existing job without another provider submission",async()=>{
 const {adapter,submit,reserve,store}=setup();reserve.mockResolvedValue({kind:"existing",jobId:"local-1"});
 expect(await submitMediaJob(request,id,[adapter],store)).toEqual({jobId:"local-1",reused:true});
 expect(submit).not.toHaveBeenCalled();
 });
 it("records the provider receipt",async()=>{
 const {adapter,store}=setup();
 expect(await submitMediaJob(request,id,[adapter],store)).toEqual({jobId:"local-1",reused:false});
 expect(store.attachReceipt).toHaveBeenCalledWith("local-1",{providerJobId:"remote-1",state:"queued"});
 });
 it("preserves ambiguous submissions for reconciliation",async()=>{
 const {adapter,submit,store}=setup();submit.mockRejectedValue(new Error("Timeout"));
 await expect(submitMediaJob(request,id,[adapter],store)).rejects.toThrow("reconciliation");
 expect(store.markSubmissionUncertain).toHaveBeenCalledWith("local-1");
 });
 it("rejects absent authentication or unavailable provider",async()=>{
 const {adapter,store,reserve}=setup();
 await expect(submitMediaJob(request,"",[adapter],store)).rejects.toThrow("Authentication");
 await expect(submitMediaJob(request,id,[],store)).rejects.toThrow("not configured");
 expect(reserve).not.toHaveBeenCalled();
 });
});
