import { z } from "zod";

export const mediaCapability = z.enum(["text-to-image","image-to-image","text-to-video","image-to-video","image-to-3d","segmentation","upscale","audio"]);
export type MediaCapability = z.infer<typeof mediaCapability>;
export const mediaRequest = z.object({
 capability: mediaCapability,
 businessId: z.string().uuid(),
 projectId: z.string().uuid(),
 requestKey: z.string().min(16).max(128),
 prompt: z.string().trim().max(8000),
 sourceAssetIds: z.array(z.string().uuid()).max(8),
 maxCostCents: z.number().int().nonnegative().max(100000),
}).strict().superRefine((r,ctx)=>{
 if(["image-to-image","image-to-video","image-to-3d","segmentation","upscale"].includes(r.capability)&&!r.sourceAssetIds.length)ctx.addIssue({code:"custom",path:["sourceAssetIds"],message:"A source asset is required"});
 if(["text-to-image","text-to-video","audio"].includes(r.capability)&&!r.prompt)ctx.addIssue({code:"custom",path:["prompt"],message:"A prompt is required"});
});
export type MediaRequest = z.infer<typeof mediaRequest>;
export type MediaState = "queued"|"running"|"succeeded"|"failed"|"cancelled";
const transitions: Record<MediaState, readonly MediaState[]> = {
 queued:["running","failed","cancelled"],running:["succeeded","failed","cancelled"],succeeded:[],failed:[],cancelled:[]
};
export function canTransitionMedia(from:MediaState,to:MediaState):boolean {
 return transitions[from].includes(to);
}
export type MediaReceipt = {providerJobId:string; state:"queued"|"running"};
export type MediaOutput = {assetId:string; mimeType:string; byteLength:number; model:string};
export type MediaPoll = {state:"queued"|"running"}|{state:"failed";reason:string}|{state:"cancelled"}|{state:"succeeded";outputs:MediaOutput[];costCents:number};
// Implementations must resolve asset IDs using server-side tenant authorization.
// Outputs are validated and persisted to the owned asset library before success.
export interface MediaGenerationAdapter {
 readonly id:string;
 readonly capabilities:readonly MediaCapability[];
 submit(request:MediaRequest):Promise<MediaReceipt>;
 poll(providerJobId:string):Promise<MediaPoll>;
 cancel(providerJobId:string):Promise<void>;
}
export function selectMediaAdapter(adapters:readonly MediaGenerationAdapter[],capability:MediaCapability):MediaGenerationAdapter|null {
 return adapters.find(a=>a.capabilities.includes(capability))??null;
}
