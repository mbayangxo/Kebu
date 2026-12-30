import { NextRequest, NextResponse } from "next/server";
import { beforeEach,describe,it,expect,vi } from "vitest";
vi.mock("server-only",()=>({}));
const h=vi.hoisted(()=>({auth:vi.fn(),service:vi.fn(),target:vi.fn(),schedule:vi.fn(),from:vi.fn(),rpc:vi.fn(),existing:null as unknown,configured:true,fetchRefImages:vi.fn(),renderWebsiteRef:vi.fn(),extractVideoRef:vi.fn()}));
vi.mock("@/lib/create/auth",()=>({requireUser:h.auth}));vi.mock("@/lib/api-guard",()=>({aiRateLimit:()=>null,builderRateLimit:()=>null}));
vi.mock("@/lib/opportunity/admin",()=>({createServiceClient:h.service}));
vi.mock("@/lib/generation/targets",async original=>({...await original<typeof import("@/lib/generation/targets")>(),loadGenerationTarget:h.target}));
vi.mock("@/lib/generation/api",async original=>({...await original<typeof import("@/lib/generation/api")>(),scheduleGeneration:h.schedule,generationReadiness:()=>({configured:h.configured})}));
// Each reference source is its own, separately-tested mechanism
// (reference-images.test.ts, website-url-reference.test.ts,
// video-reference.test.ts); this suite proves only that the route threads
// their combined result/warnings through to the durable job and the
// response — not the fetch/trust/render/extraction logic itself.
vi.mock("@/lib/generation/reference-images",()=>({fetchReferenceImages:h.fetchRefImages}));
vi.mock("@/lib/generation/website-url-reference",()=>({renderWebsiteUrlReference:h.renderWebsiteRef}));
vi.mock("@/lib/generation/video-reference",()=>({extractVideoReferenceFrames:h.extractVideoRef}));
import { POST as start } from "@/app/api/generation/[kind]/[targetId]/route";
import { POST as control } from "@/app/api/generation/runs/[id]/route";
import { fixtureRun,target,studioDocument,owner } from "./fixtures";
beforeEach(()=>{vi.clearAllMocks();h.existing=null;h.configured=true;const query={select:()=>query,eq:()=>query,maybeSingle:async()=>({data:h.existing,error:null})};h.from.mockReturnValue(query);h.auth.mockResolvedValue({supabase:{from:h.from,rpc:h.rpc},user:{id:owner}});h.service.mockReturnValue({rpc:h.rpc});h.target.mockResolvedValue({base:studioDocument(),source:{canvas:studioDocument(),updatedAt:"2026-10-26"},profile:null,savedDirection:null});h.rpc.mockImplementation(async(_name,args)=>({data:{...fixtureRun(),actor_id:args.p_actor??owner,data:args.p_data??fixtureRun().data},error:null}));h.fetchRefImages.mockResolvedValue({images:[],warnings:[]});h.renderWebsiteRef.mockResolvedValue({images:[],warnings:[]});h.extractVideoRef.mockResolvedValue({images:[],warnings:[]});});
const request=(body:unknown,origin="http://localhost")=>new NextRequest(`http://localhost/api/generation/studio/${target}`,{method:"POST",headers:{"content-type":"application/json",origin,host:"localhost"},body:JSON.stringify(body)});
const params=()=>({params:Promise.resolve({kind:"studio",targetId:target})});
describe("generation API authority and durable request receipts",()=>{
 it("blocks cross-origin before any auth/provider work",async()=>{expect((await start(request({},"https://untrusted.invalid"),params())).status).toBe(403);expect(h.auth).not.toHaveBeenCalled();expect(h.rpc).not.toHaveBeenCalled();});
 it("requires an authenticated identity",async()=>{h.auth.mockResolvedValue({error:NextResponse.json({error:"Sign in"},{status:401})});expect((await start(request({}),params())).status).toBe(401);expect(h.target).not.toHaveBeenCalled();});
 it.each(["builder","studio"] as const)("%s creates a durable job for the authenticated actor, never client ownership",async kind=>{const input={requestId:crypto.randomUUID(),brief:{...fixtureRun(kind).data.brief},actor_id:"forged"};expect((await start(request(input),{params:Promise.resolve({kind,targetId:target})})).status).toBe(400);delete (input as {actor_id?:string}).actor_id;const result=await start(request(input),{params:Promise.resolve({kind,targetId:target})});expect(result.status).toBe(202);expect(h.rpc.mock.calls[0][1].p_actor).toBe(owner);expect(h.rpc.mock.calls[0][1].p_data.maxCalls).toBe(7);expect(h.schedule).toHaveBeenCalledTimes(1);});
 it("does not charge or schedule when prerequisites or editing permission are unavailable",async()=>{h.configured=false;expect((await start(request({requestId:crypto.randomUUID(),brief:fixtureRun().data.brief}),params())).status).toBe(503);expect(h.rpc).not.toHaveBeenCalled();h.configured=true;h.target.mockRejectedValue(new Error("No edit permission"));expect((await start(request({requestId:crypto.randomUUID(),brief:fixtureRun().data.brief}),params())).status).toBe(409);expect(h.schedule).not.toHaveBeenCalled();});
 it("returns the same confirmed job after a lost response without enqueueing another",async()=>{const run=fixtureRun();h.existing=run;const result=await start(request({requestId:crypto.randomUUID(),brief:run.data.brief}),params());expect(result.status).toBe(200);expect((await result.json()).run.id).toBe(run.id);expect(h.rpc).not.toHaveBeenCalled();expect(h.schedule).not.toHaveBeenCalled();});
 it("does not expose or control someone else's run",async()=>{const result=await control(request({action:"cancel"}),{params:Promise.resolve({id:crypto.randomUUID()})});expect(result.status).toBe(404);expect(h.rpc).not.toHaveBeenCalled();expect(h.from).toHaveBeenCalledWith("creative_generation_runs");});
 it("sends the reviewed revision to the transactional acceptance boundary",async()=>{const run=fixtureRun();h.existing=run;h.rpc.mockResolvedValue({data:{accepted:true},error:null});expect((await control(request({action:"accept",revision:7}),{params:Promise.resolve({id:run.id})})).status).toBe(200);expect(h.rpc).toHaveBeenCalledWith("accept_creative_generation",{p_id:run.id,p_revision:7});expect(h.schedule).not.toHaveBeenCalled();});
 it("rejects oversized requests before any durable or provider work",async()=>{expect((await start(request({requestId:crypto.randomUUID(),brief:{...fixtureRun().data.brief,prompt:"a".repeat(100000)}}),params())).status).toBe(400);expect(h.rpc).not.toHaveBeenCalled();});
 it("combines a website-URL reference with uploaded reference images, caps the combined total at 4, and surfaces both sources' warnings",async()=>{
  h.fetchRefImages.mockResolvedValue({images:[{data:"a",mediaType:"image/png"},{data:"b",mediaType:"image/png"},{data:"c",mediaType:"image/png"}],warnings:["upload-one.png: could not be downloaded."]});
  h.renderWebsiteRef.mockResolvedValue({images:[{data:"d",mediaType:"image/jpeg"},{data:"e",mediaType:"image/jpeg"}],warnings:[]});
  const result=await start(request({requestId:crypto.randomUUID(),brief:fixtureRun().data.brief,referenceImageUrls:["https://project.supabase.co/a.png"],referenceWebsiteUrl:"https://a-real-reference.example/"}),params());
  expect(result.status).toBe(202);
  expect(h.fetchRefImages).toHaveBeenCalledWith(["https://project.supabase.co/a.png"]);
  expect(h.renderWebsiteRef).toHaveBeenCalledWith("https://a-real-reference.example/");
  expect(h.rpc.mock.calls[0][1].p_data.referenceImages).toEqual([{data:"a",mediaType:"image/png"},{data:"b",mediaType:"image/png"},{data:"c",mediaType:"image/png"},{data:"d",mediaType:"image/jpeg"}]);
  expect((await result.json()).referenceWarnings).toEqual(["upload-one.png: could not be downloaded."]);
 });
 it("never renders a website reference when none was supplied — zero behavior change for every existing brief",async()=>{
  const result=await start(request({requestId:crypto.randomUUID(),brief:fixtureRun().data.brief}),params());
  expect(result.status).toBe(202);
  expect(h.renderWebsiteRef).not.toHaveBeenCalled();
  expect(h.fetchRefImages).not.toHaveBeenCalled();
  expect(h.rpc.mock.calls[0][1].p_data.referenceImages).toBeUndefined();
 });
 it("skips the website render entirely once uploaded images already fill the combined cap, rather than wasting a real browser render",async()=>{
  h.fetchRefImages.mockResolvedValue({images:[{data:"a",mediaType:"image/png"},{data:"b",mediaType:"image/png"},{data:"c",mediaType:"image/png"},{data:"d",mediaType:"image/png"}],warnings:[]});
  const result=await start(request({requestId:crypto.randomUUID(),brief:fixtureRun().data.brief,referenceImageUrls:["https://project.supabase.co/a.png"],referenceWebsiteUrl:"https://a-real-reference.example/"}),params());
  expect(result.status).toBe(202);
  expect(h.renderWebsiteRef).not.toHaveBeenCalled();
  expect(h.rpc.mock.calls[0][1].p_data.referenceImages).toHaveLength(4);
 });
 it("threads a video reference's extracted frames into the same combined cap and warnings, and skips extraction once the cap is already full",async()=>{
  h.extractVideoRef.mockResolvedValue({images:[{data:"f0",mediaType:"image/jpeg"},{data:"f1",mediaType:"image/jpeg"}],warnings:["https://project.supabase.co/clip.mp4: a frame near 1.5s could not be extracted."]});
  let result=await start(request({requestId:crypto.randomUUID(),brief:fixtureRun().data.brief,referenceVideoUrl:"https://project.supabase.co/clip.mp4"}),params());
  expect(result.status).toBe(202);
  expect(h.extractVideoRef).toHaveBeenCalledWith("https://project.supabase.co/clip.mp4");
  expect(h.rpc.mock.calls[0][1].p_data.referenceImages).toEqual([{data:"f0",mediaType:"image/jpeg"},{data:"f1",mediaType:"image/jpeg"}]);
  expect((await result.json()).referenceWarnings).toEqual(["https://project.supabase.co/clip.mp4: a frame near 1.5s could not be extracted."]);
  h.extractVideoRef.mockClear();
  h.fetchRefImages.mockResolvedValue({images:[{data:"a",mediaType:"image/png"},{data:"b",mediaType:"image/png"},{data:"c",mediaType:"image/png"},{data:"d",mediaType:"image/png"}],warnings:[]});
  result=await start(request({requestId:crypto.randomUUID(),brief:fixtureRun().data.brief,referenceImageUrls:["https://project.supabase.co/a.png"],referenceVideoUrl:"https://project.supabase.co/clip.mp4"}),params());
  expect(result.status).toBe(202);
  expect(h.extractVideoRef).not.toHaveBeenCalled();
 });
});
