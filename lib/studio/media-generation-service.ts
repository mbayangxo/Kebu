import {mediaRequest,selectMediaAdapter,type MediaRequest,type MediaGenerationAdapter,type MediaReceipt} from "./media-generation-contract";

export type MediaReservation={kind:"new";jobId:string}|{kind:"existing";jobId:string};
export interface MediaJobStore {
 // Must atomically authorize the actor against business/project/assets,
 // reserve budget and deduplicate by actor + requestKey + request fingerprint.
 reserve(actorId:string,request:MediaRequest,providerId:string):Promise<MediaReservation>;
 // Compare-and-set against the reserved job; never overwrite a terminal state.
 attachReceipt(jobId:string,receipt:MediaReceipt):Promise<void>;
 // An ambiguous network failure must retain the reservation for reconciliation.
 markSubmissionUncertain(jobId:string):Promise<void>;
}
export async function submitMediaJob(input:unknown,actorId:string,adapters:readonly MediaGenerationAdapter[],store:MediaJobStore){
 if(!actorId.trim())throw new Error("Authentication required");
 const request=mediaRequest.parse(input);
 const adapter=selectMediaAdapter(adapters,request.capability);
 if(!adapter)throw new Error("Media generation is not configured for this capability");
 const reservation=await store.reserve(actorId,request,adapter.id);
 if(reservation.kind==="existing")return {jobId:reservation.jobId,reused:true};
 try{
  const receipt=await adapter.submit(request);
  if(!receipt.providerJobId.trim()||receipt.providerJobId.length>512||!["queued","running"].includes(receipt.state))throw new Error("Invalid provider receipt");
  await store.attachReceipt(reservation.jobId,receipt);
 }catch{
  await store.markSubmissionUncertain(reservation.jobId);
  throw new Error("Submission requires reconciliation; do not create another request");
 }
 return {jobId:reservation.jobId,reused:false};
}
