import { describe, expect, it, vi, afterEach } from "vitest";
vi.mock("server-only",()=>({}));
import { advanceGenerationStage, type PipelineServices } from "@/lib/generation/engine";
import { buildCandidate, repairCandidate } from "@/lib/generation/targets";
import { inspectStudioPage } from "@/lib/generation/preview-checks";
import { previewToken, validPreviewToken } from "@/lib/generation/preview-token";
import { generationView } from "@/lib/generation/api";
import { direction, fixtureRun, plan, report, studioDocument } from "./fixtures";
const receipt={model:"fixture",inputTokens:12,outputTokens:24};
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe("shared native generation and bounded repair",()=>{
 for(const kind of ["builder","studio"] as const){
  it(`${kind}: plans, builds, inspects, repairs, reinspects and becomes ready`,async()=>{
   const run=fixtureRun(kind); let inspected=0; const outputs:unknown[]=[direction,kind==="builder"?plan():{document:studioDocument()}, {issues:[],summary:"No visual issues"}];
   const services:PipelineServices={source:async()=>run.data.source,request:async(schema)=>({...receipt,output:schema.parse(outputs.shift())}),inspect:async()=>report(inspected++===0?[{code:"spacing",message:"Increase space",severity:"error",repairable:true}]:[]),images:async()=>[{mediaType:"image/jpeg",data:"fixture"}]};
   let next=await advanceGenerationStage(run,services);expect(next.state).toBe("awaiting_approval");Object.assign(run,next); // approval is independently enforced in SQL
   run.state="working";next=await advanceGenerationStage(run,services);Object.assign(run,next);expect(next.phase).toBe("checking");expect(next.data.candidate).toBeTruthy();
   Object.assign(run,await advanceGenerationStage(run,services));Object.assign(run,await advanceGenerationStage(run,services));expect(run.phase).toBe("repairing");
   const doc=(run.data.candidate as ReturnType<typeof buildCandidate>).document;
   const objectId=kind==="studio"?"title":Object.values((doc as import("@/lib/creative-core").KcdDocument).nodes).find(n=>n.type==="text")!.id;
   outputs.push({changes:[{pageId:doc.pages[0].id,objectId,key:"fontSize",value:42,device:"base"}]});
   Object.assign(run,await advanceGenerationStage(run,services));expect(run.data.repairs).toBe(1);expect(run.data.history).toHaveLength(1);
   outputs.push({issues:[],summary:"Pass"});Object.assign(run,await advanceGenerationStage(run,services));Object.assign(run,await advanceGenerationStage(run,services));expect(run.state).toBe("ready");expect(run.data.report?.visualReview).toBe("passed");expect(run.data.usage.every(u=>!("output" in u))).toBe(true);
  });
 }
 it("stops before calling a provider when saved work changed",async()=>{const run=fixtureRun(),request=vi.fn();expect((await advanceGenerationStage(run,{source:async()=>({newer:true}),request} as unknown as PipelineServices)).state).toBe("needs_rebase");expect(request).not.toHaveBeenCalled();});
 it("never repairs content, media, locked objects or exhausted budgets",async()=>{const run=fixtureRun();run.data.candidate=buildCandidate(run,{document:studioDocument()});for(const key of ["text","imageUrl","locked","id"]){expect(()=>repairCandidate(run,{changes:[{pageId:"page-1",objectId:"title",key,value:"changed",device:"base"}]})).toThrow(/presentation/);}run.phase="repairing";run.data.repairs=1;await expect(advanceGenerationStage(run,{source:async()=>run.data.source} as PipelineServices)).rejects.toThrow(/human review/);});
 it("rejects introduced media, unsafe IDs, removed locked artwork and changed preserved text",()=>{const run=fixtureRun();let doc=studioDocument();doc.pages[0].layers[0].locked=true;run.data.base=structuredClone(doc);doc.pages[0].layers=[];expect(()=>buildCandidate(run,{document:doc})).toThrow(/Locked/);run.data.base=studioDocument();doc=studioDocument();doc.pages[0].layers[0].type="image";expect(()=>buildCandidate(run,{document:doc})).toThrow(/placeholders/);doc=studioDocument();doc.pages[0].id="../escape";expect(()=>buildCandidate(run,{document:doc})).toThrow(/IDs/);doc=studioDocument();doc.pages[0].layers.push({...doc.pages[0].layers[0],id:"media",type:"image",imageUrl:"https://unknown.invalid/a.png"});expect(()=>buildCandidate(run,{document:doc})).toThrow(/media/);doc=studioDocument();doc.pages[0].layers[0].text="Rewritten";run.data.brief.preserveText=true;expect(()=>buildCandidate(run,{document:doc})).toThrow(/preservation/);doc=studioDocument();doc.pages[0].layers[0].id="existing locked ID";doc.pages[0].layers[0].locked=true;run.data.base=structuredClone(doc);expect(()=>buildCandidate(run,{document:doc})).not.toThrow();});
 it("preserves repeated text rather than allowing one instance to replace two",()=>{
  const run=fixtureRun(); const source=studioDocument();
  source.pages[0].layers[0].text="Repeat this";
  source.pages[0].layers.push({...source.pages[0].layers[0],id:"second-copy"});
  source.layers=structuredClone(source.pages[0].layers);
  run.data.base=source;run.data.brief.preserveText=true;
  const missing=structuredClone(source);missing.pages[0].layers.pop();missing.layers=structuredClone(missing.pages[0].layers);
  expect(()=>buildCandidate(run,{document:missing})).toThrow(/preservation/);
  expect(()=>buildCandidate(run,{document:source})).not.toThrow();
 });
 it("does not count the Studio legacy layer mirror as additional authored text",()=>{
  const run=fixtureRun();const source=studioDocument();
  const second=structuredClone(source.pages[0]);second.id="second";second.layers[0].id="second-title";second.layers[0].text="Second page";
  source.pages.push(second);source.layers=structuredClone(second.layers);
  run.data.base=source;run.data.brief.preserveText=true;
  expect(()=>buildCandidate(run,{document:source})).not.toThrow();
 });
 it("reviews every page batch before readiness and never hides a later-page failure",async()=>{const run=fixtureRun();const doc=studioDocument();doc.pages.push({...doc.pages[0],id:"second",layers:[]},{...doc.pages[0],id:"third",layers:[]});run.data.candidate=buildCandidate(run,{document:doc});run.data.report=report();run.phase="reviewing";const services:PipelineServices={source:async()=>run.data.source,images:async()=>[{data:"fixture",mediaType:"image/jpeg"}],request:async schema=>({output:schema.parse({issues:[],summary:"First batch"}),...receipt}),inspect:async()=>report()};Object.assign(run,await advanceGenerationStage(run,services));expect(run.state).toBe("queued");expect(run.data.reviewBatch).toBe(1);services.request=async schema=>({output:schema.parse({issues:[{code:"late_page",message:"Review the last page",severity:"review",repairable:false}],summary:"Last batch"}),...receipt});Object.assign(run,await advanceGenerationStage(run,services));expect(run.state).toBe("needs_attention");expect(run.data.report?.status).toBe("fail");});
 it("inspection of saved empty media is a failure, rather than successful placeholder output",()=>{const doc=studioDocument();doc.pages[0].layers[0].type="image";vi.stubGlobal("document",{createElement:()=>({getContext:()=>({measureText:()=>({width:0})})})});expect(inspectStudioPage(doc,"page-1")).toContainEqual(expect.objectContaining({code:"missing_media",repairable:false}));});
 it("rejects an introduced frameMediaUrl the same way as an introduced imageUrl",()=>{const run=fixtureRun();const doc=studioDocument();run.data.base=structuredClone(doc);doc.pages[0].layers.push({...doc.pages[0].layers[0],id:"framed",frameMediaUrl:"https://unknown.invalid/frame.png"});expect(()=>buildCandidate(run,{document:doc})).toThrow(/media/);});
 it("never flags text_clipping for a short single line the real renderer draws completely, but still catches text that genuinely overflows the box",()=>{
  vi.stubGlobal("document",{createElement:()=>({getContext:()=>({measureText:(t:string)=>({width:t.length*10})})})});
  const shortInBox=studioDocument(5);shortInBox.pages[0].layers[0].text="Hi";shortInBox.pages[0].layers[0].fontSize=24;shortInBox.pages[0].layers[0].width=500;
  expect(inspectStudioPage(shortInBox,"page-1")).not.toContainEqual(expect.objectContaining({code:"text_clipping"}));
  const genuinelyOverflowing=studioDocument(5);genuinelyOverflowing.pages[0].layers[0].text="aa bb cc dd ee ff gg hh";genuinelyOverflowing.pages[0].layers[0].fontSize=24;genuinelyOverflowing.pages[0].layers[0].width=30;
  expect(inspectStudioPage(genuinelyOverflowing,"page-1")).toContainEqual(expect.objectContaining({code:"text_clipping"}));
 });
 it("preview capability expires and is fenced by candidate/revision/cancellation",()=>{vi.stubEnv("CREATIVE_PREVIEW_SECRET","a".repeat(40));const run=fixtureRun();run.data.candidate={document:studioDocument()};const token=previewToken(run);expect(validPreviewToken(run,token)).toBe(true);expect(validPreviewToken({...run,revision:2},token)).toBe(false);expect(validPreviewToken({...run,state:"cancelled"},token)).toBe(false);expect(validPreviewToken({...run,lease_until:"2020-01-01"},token)).toBe(false);expect(validPreviewToken(run,"bad")).toBe(false);});
 it("threads attached reference-screenshot images into both the planning and generating provider calls, as real vision input, and notes them so the model reconstructs rather than flattens them",async()=>{
  const run=fixtureRun(); run.data.referenceImages=[{mediaType:"image/jpeg",data:"fixture-reference"}];
  const outputs:unknown[]=[direction,{document:studioDocument()}];
  const seenImages:(unknown[]|undefined)[]=[], seenInstructions:string[]=[];
  const services:PipelineServices={source:async()=>run.data.source,request:async(schema,instruction,_data,images)=>{seenInstructions.push(instruction);seenImages.push(images);return {...receipt,output:schema.parse(outputs.shift())};},inspect:async()=>report(),images:async()=>[{mediaType:"image/jpeg",data:"fixture"}]};
  Object.assign(run,await advanceGenerationStage(run,services));
  expect(seenImages[0]).toEqual(run.data.referenceImages);
  expect(seenInstructions[0]).toMatch(/reference/i);
  run.state="working";
  Object.assign(run,await advanceGenerationStage(run,services));
  expect(seenImages[1]).toEqual(run.data.referenceImages);
  expect(seenInstructions[1]).toMatch(/never flatten/i);
 });
 it("never passes reference images to the provider when none were attached to the run",async()=>{
  const run=fixtureRun(); const seenImages:(unknown[]|undefined)[]=[];
  const services:PipelineServices={source:async()=>run.data.source,request:async(schema,_instruction,_data,images)=>{seenImages.push(images);return {...receipt,output:schema.parse(direction)};},inspect:async()=>report(),images:async()=>[{mediaType:"image/jpeg",data:"fixture"}]};
  await advanceGenerationStage(run,services);
  expect(seenImages[0]).toBeUndefined();
 });
 it("treats several reference screenshots supplied together as one combined reference, passing all of them through together and saying so explicitly in both planning's and generating's instruction — not just using the first and ignoring the rest",async()=>{
  const run=fixtureRun(); run.data.referenceImages=[{mediaType:"image/jpeg",data:"page-one"},{mediaType:"image/png",data:"page-two"},{mediaType:"image/jpeg",data:"page-three"}];
  const outputs:unknown[]=[direction,{document:studioDocument()}];
  const seenImages:(unknown[]|undefined)[]=[], seenInstructions:string[]=[];
  const services:PipelineServices={source:async()=>run.data.source,request:async(schema,instruction,_data,images)=>{seenInstructions.push(instruction);seenImages.push(images);return {...receipt,output:schema.parse(outputs.shift())};},inspect:async()=>report(),images:async()=>[{mediaType:"image/jpeg",data:"fixture"}]};
  Object.assign(run,await advanceGenerationStage(run,services));
  expect(seenImages[0]).toEqual(run.data.referenceImages); // all 3, together, in one call
  expect(seenInstructions[0]).toMatch(/3 reference screenshots were supplied together as one combined reference/i);
  expect(seenInstructions[0]).toMatch(/never build from only the first image/i);
  run.state="working";
  Object.assign(run,await advanceGenerationStage(run,services));
  expect(seenImages[1]).toEqual(run.data.referenceImages);
  expect(seenInstructions[1]).toMatch(/3 reference screenshots were supplied together as one combined reference/i);
  expect(seenInstructions[1]).toMatch(/never build from only the first image/i);
 });
 it("does not add the multi-reference combination note for a single attached reference image",async()=>{
  const run=fixtureRun(); run.data.referenceImages=[{mediaType:"image/jpeg",data:"single"}];
  const services:PipelineServices={source:async()=>run.data.source,request:async(schema,instruction)=>{expect(instruction).not.toMatch(/combined reference/i);return {...receipt,output:schema.parse(direction)};},inspect:async()=>report(),images:async()=>[{mediaType:"image/jpeg",data:"fixture"}]};
  await advanceGenerationStage(run,services);
 });
 it("tells the model a reference is a starting point whose use is governed by the brief's own words — recreate, inspire, redesign, extract, or rebrand — rather than always defaulting to a literal clone (Visual Reference Intelligence's required recreation modes, spec §3)",async()=>{
  const run=fixtureRun(); run.data.referenceImages=[{mediaType:"image/jpeg",data:"fixture-reference"}];
  const outputs:unknown[]=[direction,{document:studioDocument()}];
  const seenInstructions:string[]=[];
  const services:PipelineServices={source:async()=>run.data.source,request:async(schema,instruction)=>{seenInstructions.push(instruction);return {...receipt,output:schema.parse(outputs.shift())};},inspect:async()=>report(),images:async()=>[{mediaType:"image/jpeg",data:"fixture"}]};
  Object.assign(run,await advanceGenerationStage(run,services));
  run.state="working";
  Object.assign(run,await advanceGenerationStage(run,services));
  for(const instruction of seenInstructions){
   expect(instruction).toMatch(/follow the brief's own instruction for how to use it/i);
   expect(instruction).toMatch(/recreate or clone/i);
   expect(instruction).toMatch(/redesign or modernize/i);
   expect(instruction).toMatch(/extract only the specific part requested/i);
   expect(instruction).toMatch(/substitute the attached brand profile's own identity over its structure for a rebrand/i);
   expect(instruction).toMatch(/never default to a literal reproduction/i);
  }
 });
 it("never adds the recreation-mode note when no reference image is attached — it only applies when there is a reference to choose a mode for",async()=>{
  const run=fixtureRun();
  const services:PipelineServices={source:async()=>run.data.source,request:async(schema,instruction)=>{expect(instruction).not.toMatch(/follow the brief's own instruction for how to use it/i);return {...receipt,output:schema.parse(direction)};},inspect:async()=>report(),images:async()=>[{mediaType:"image/jpeg",data:"fixture"}]};
  await advanceGenerationStage(run,services);
 });
 it("tells the model to disclose, in `warnings`, any reference effect this native document model cannot yet represent — the closest real approximation, never a silent drop or a fake",async()=>{
  const run=fixtureRun(); run.data.referenceImages=[{mediaType:"image/jpeg",data:"fixture-reference"}];
  const services:PipelineServices={source:async()=>run.data.source,request:async(schema,instruction)=>{expect(instruction).toMatch(/true 3D, complex parallax\/camera motion, or motion implied by a video reference/i);expect(instruction).toMatch(/add one plain-language entry per such gap to `warnings`/i);return {...receipt,output:schema.parse({document:studioDocument()})};},inspect:async()=>report(),images:async()=>[{mediaType:"image/jpeg",data:"fixture"}]};
  run.phase="generating";
  await advanceGenerationStage(run,services);
 });
 it("never mentions capability-gap disclosure when no reference is attached — nothing to disclose a gap against",async()=>{
  const run=fixtureRun();
  const services:PipelineServices={source:async()=>run.data.source,request:async(schema,instruction)=>{expect(instruction).not.toMatch(/add one plain-language entry per such gap/i);return {...receipt,output:schema.parse({document:studioDocument()})};},inspect:async()=>report(),images:async()=>[{mediaType:"image/jpeg",data:"fixture"}]};
  run.phase="generating";
  await advanceGenerationStage(run,services);
 });
 it("carries the model's own disclosed capability-gap warnings from a Builder plan onto the resulting candidate, and surfaces them through generationView for the customer to actually see",()=>{
  const run=fixtureRun("builder");
  const candidate=buildCandidate(run,{...plan(),warnings:["Could not represent the reference's 3D carousel natively; used a static image row instead."]});
  expect(candidate.warnings).toEqual(["Could not represent the reference's 3D carousel natively; used a static image row instead."]);
  run.data.candidate=candidate;
  expect(generationView(run).data.candidateWarnings).toEqual(["Could not represent the reference's 3D carousel natively; used a static image row instead."]);
 });
 it("carries the model's own disclosed capability-gap warnings from a Studio candidate too, defaulting to none when the model discloses none",()=>{
  const run=fixtureRun("studio");
  const withWarning=buildCandidate(run,{document:studioDocument(),warnings:["Could not represent the reference's parallax tilt natively; used a static layer instead."]});
  expect(withWarning.warnings).toEqual(["Could not represent the reference's parallax tilt natively; used a static layer instead."]);
  const withoutWarning=buildCandidate(run,{document:studioDocument()});
  expect(withoutWarning.warnings).toEqual([]);
 });
 it("preserves a previously-disclosed capability-gap warning through an automatic repair, for both Builder and Studio candidates, rather than silently dropping it",()=>{
  const studioRun=fixtureRun("studio");
  studioRun.data.candidate=buildCandidate(studioRun,{document:studioDocument(),warnings:["Could not represent the reference's parallax tilt natively; used a static layer instead."]});
  const studioRepaired=repairCandidate(studioRun,{changes:[{pageId:"page-1",objectId:"title",key:"fontSize",value:42,device:"base"}]});
  expect(studioRepaired.warnings).toEqual(["Could not represent the reference's parallax tilt natively; used a static layer instead."]);
  const builderRun=fixtureRun("builder");
  builderRun.data.candidate=buildCandidate(builderRun,{...plan(),warnings:["Could not represent the reference's 3D carousel natively; used a static image row instead."]});
  const doc=(builderRun.data.candidate as {document:import("@/lib/creative-core").KcdDocument}).document;
  const objectId=Object.values(doc.nodes).find(n=>n.type==="text")!.id;
  const builderRepaired=repairCandidate(builderRun,{changes:[{pageId:doc.pages[0].id,objectId,key:"fontSize",value:42,device:"base"}]});
  expect(builderRepaired.warnings).toEqual(["Could not represent the reference's 3D carousel natively; used a static image row instead."]);
 });
 it("never forwards reference images into the reviewing stage's visual-review call — those must be real rendered-candidate screenshots, not the original reference",async()=>{
  const run=fixtureRun(); run.data.referenceImages=[{mediaType:"image/jpeg",data:"fixture-reference"}];
  run.data.candidate=buildCandidate(run,{document:studioDocument()}); run.data.report=report(); run.phase="reviewing";
  const seenImages:(unknown[]|undefined)[]=[];
  const services:PipelineServices={source:async()=>run.data.source,images:async()=>[{data:"rendered-screenshot",mediaType:"image/jpeg"}],request:async(schema,_instruction,_data,images)=>{seenImages.push(images);return {output:schema.parse({issues:[],summary:"Pass"}),...receipt};},inspect:async()=>report()};
  await advanceGenerationStage(run,services);
  expect(seenImages[0]).toEqual([{data:"rendered-screenshot",mediaType:"image/jpeg"}]);
 });
});
