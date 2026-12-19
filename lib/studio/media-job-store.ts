import {randomUUID} from "node:crypto";
import {mediaJobRecord,mediaRequestFingerprint,assertSameMediaRequest,type MediaJobRecord} from "./media-job-record";
import type {MediaJobStore} from "./media-generation-service";
export interface MediaJobTransaction {
 // Lock the actor's budget and request-key namespace until commit.
 lockActor(actorId:string):Promise<void>;
 authorize(actorId:string,request:MediaJobRecord["request"]):Promise<void>;
 findByRequest(actorId:string,key:string):Promise<MediaJobRecord|null>;
 lockJob(id:string):Promise<MediaJobRecord|null>;
 reserveBudget(actorId:string,cents:number):Promise<void>;
 insert(record:MediaJobRecord):Promise<void>;
 update(record:MediaJobRecord,expectedRevision:number):Promise<void>;
}
export interface MediaJobDatabase {
 transaction<T>(work:(tx:MediaJobTransaction)=>Promise<T>):Promise<T>;
}
export function createMediaJobStore(db:MediaJobDatabase):MediaJobStore{
 return {
 reserve(actorId,request,providerId){
 return db.transaction(async tx=>{
 await tx.lockActor(actorId);
 await tx.authorize(actorId,request);
 const existing=await tx.findByRequest(actorId,request.requestKey);
 if(existing){assertSameMediaRequest(existing,actorId,request);return {kind:"existing" as const,jobId:existing.id};}
 const record=mediaJobRecord.parse({id:randomUUID(),actorId,request,fingerprint:mediaRequestFingerprint(request),providerId,providerJobId:null,state:"reserved",revision:0,reservedCents:request.maxCostCents});
 await tx.reserveBudget(actorId,record.reservedCents);
 await tx.insert(record);
 return {kind:"new" as const,jobId:record.id};
 });
 },
 attachReceipt(jobId,receipt){
 return db.transaction(async tx=>{
 const job=await tx.lockJob(jobId);
 if(!job||!["reserved","submission_uncertain"].includes(job.state))throw new Error("Job cannot accept receipt");
 await tx.update(mediaJobRecord.parse({...job,providerJobId:receipt.providerJobId,state:receipt.state,revision:job.revision+1}),job.revision);
 });
 },
 markSubmissionUncertain(jobId){
 return db.transaction(async tx=>{
 const job=await tx.lockJob(jobId);
 if(!job)throw new Error("Job not found");
 if(job.state!=="reserved")return;
 await tx.update(mediaJobRecord.parse({...job,state:"submission_uncertain",revision:job.revision+1}),job.revision);
 });
 }
 };
}
