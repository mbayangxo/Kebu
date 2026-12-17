import {createHash} from "node:crypto";
import {z} from "zod";
import {mediaRequest,type MediaRequest} from "./media-generation-contract";

export function mediaRequestFingerprint(input:MediaRequest):string{
 const r=mediaRequest.parse(input);
 return createHash("sha256").update(JSON.stringify([r.capability,r.businessId,r.projectId,r.prompt,r.sourceAssetIds,r.maxCostCents])).digest("hex");
}
export const mediaJobRecord=z.object({
 id:z.string().uuid(),
 actorId:z.string().uuid(),
 request:mediaRequest,
 fingerprint:z.string().regex(/^[a-f0-9]{64}$/),
 providerId:z.string().min(1).max(128),
 providerJobId:z.string().min(1).max(512).nullable(),
 state:z.enum(["reserved","submission_uncertain","queued","running","succeeded","failed","cancelled"]),
 revision:z.number().int().nonnegative(),
 reservedCents:z.number().int().nonnegative(),
}).strict().superRefine((r,ctx)=>{
 if(r.fingerprint!==mediaRequestFingerprint(r.request))ctx.addIssue({code:"custom",path:["fingerprint"],message:"Request fingerprint mismatch"});
 if(r.reservedCents>r.request.maxCostCents)ctx.addIssue({code:"custom",path:["reservedCents"],message:"Reservation exceeds request budget"});
 if(["queued","running","succeeded"].includes(r.state)&&!r.providerJobId)ctx.addIssue({code:"custom",path:["providerJobId"],message:"Provider receipt required"});
});
export type MediaJobRecord=z.infer<typeof mediaJobRecord>;
export function assertSameMediaRequest(existing:MediaJobRecord,actorId:string,request:MediaRequest):void{
 if(existing.actorId!==actorId||existing.request.requestKey!==request.requestKey||existing.fingerprint!==mediaRequestFingerprint(request))throw new Error("Request key conflict");
}
