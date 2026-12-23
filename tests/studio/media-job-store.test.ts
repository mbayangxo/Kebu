import {describe,it,expect,vi} from "vitest";
import {createMediaJobStore,type MediaJobTransaction,type MediaJobDatabase} from "@/lib/studio/media-job-store";
import {mediaRequest} from "@/lib/studio/media-generation-contract";
import type {MediaJobRecord} from "@/lib/studio/media-job-record";
const id="123e4567-e89b-42d3-a456-426614174000";
const request=mediaRequest.parse({capability:"text-to-image",businessId:id,projectId:id,requestKey:"unique-request-123",prompt:"Cabin",sourceAssetIds:[],maxCostCents:500});
function setup(){
 let record:MediaJobRecord|null=null;
 const tx:MediaJobTransaction={
 lockActor:vi.fn(),authorize:vi.fn(),findByRequest:vi.fn(async()=>record),lockJob:vi.fn(async()=>record),
 reserveBudget:vi.fn(),insert:vi.fn(async(r:MediaJobRecord)=>{record=r;}),update:vi.fn(async(r:MediaJobRecord)=>{record=r;})
 };
 const db:MediaJobDatabase={transaction:async work=>work(tx)};
 return {store:createMediaJobStore(db),tx,record:()=>record};
}
describe("media job store",()=>{
 it("reserves once for identical requests",async()=>{
 const {store,tx}=setup();
 const a=await store.reserve(id,request,"provider");
 expect(await store.reserve(id,request,"provider")).toEqual({kind:"existing",jobId:a.jobId});
 expect(tx.reserveBudget).toHaveBeenCalledTimes(1);
 });
 it("rejects a reused key with different content",async()=>{
 const {store}=setup();await store.reserve(id,request,"provider");
 await expect(store.reserve(id,{...request,prompt:"Different"},"provider")).rejects.toThrow("conflict");
 });
 it("attaches receipts and never downgrades accepted jobs",async()=>{
 const {store,record}=setup();const job=await store.reserve(id,request,"provider");
 await store.attachReceipt(job.jobId,{providerJobId:"remote",state:"queued"});
 await store.markSubmissionUncertain(job.jobId);
 expect(record()?.state).toBe("queued");
 expect(record()?.revision).toBe(1);
 });
 it("allows reconciliation of uncertain submission",async()=>{
 const {store,record}=setup();const job=await store.reserve(id,request,"provider");
 await store.markSubmissionUncertain(job.jobId);
 expect(record()?.state).toBe("submission_uncertain");
 await store.attachReceipt(job.jobId,{providerJobId:"remote",state:"running"});
 expect(record()?.state).toBe("running");
 });
});
