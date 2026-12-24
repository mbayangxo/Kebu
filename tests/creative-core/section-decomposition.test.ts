import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {describe,expect,it} from "vitest";
import {expectFor,resolveNode,applyTransaction} from "@/lib/creative-core";
import {builderTransactionSchema} from "@/lib/create/kcd-transaction-schema";
import {decomposeLegacySection} from "@/lib/create/kcd-section-decomposition";
import {prepareBuilderTransaction} from "@/lib/create/kcd-write-boundary";
import {createKcdPublishedSnapshot} from "@/lib/create/kcd-published-snapshot";
import {builderRegistry} from "@/lib/create/kcd-adapter";
import {KcdPrimitiveSubtree} from "@/app/components/create/kcd/primitive-subtree";
import {decompositionFixture} from "./fixtures/decomposition";
describe("explicit legacy decomposition",()=>{
 for(const family of ["hero","editorial-hero","split","text","image","gallery","video","legally-blonde-hero"])it(`${family} becomes ordinary editable nodes, preserving root identity and inverse history`,()=>{
  const f=decompositionFixture(family),before=JSON.stringify(f.doc),plan=decomposeLegacySection(f.doc,f.root);expect(JSON.stringify(f.doc)).toBe(before);expect(plan.nodes.every(n=>!n.type.startsWith("legacy-section:"))).toBe(true);
  const tx={txId:crypto.randomUUID(),origin:"user" as const,label:"Convert",ops:plan.ops,expect:expectFor(f.doc,plan.ops)},saved=prepareBuilderTransaction(f.doc,builderTransactionSchema.parse(tx));expect(saved.ok).toBe(true);if(!saved.ok)return;
  const doc=saved.prediction.document;expect(doc.nodes[f.root].type).toBe("section");expect(doc.pages[0].deviceLayout.mobile?.order).toEqual([f.root]);expect(doc.nodes[f.root].version).toBe(2);expect(createKcdPublishedSnapshot(doc).snapshot.rendererRequirement.minVersion).toBe(11);
  const html=renderToStaticMarkup(createElement(KcdPrimitiveSubtree,{document:doc,rootId:f.root,device:"desktop",responsive:true}));expect(html).toContain(`data-kcd-node-id="${f.root}"`);
  const inverse=saved.prediction.inverse,undo=applyTransaction(doc,{...tx,txId:crypto.randomUUID(),ops:inverse,expect:expectFor(doc,inverse)},builderRegistry);expect(undo.ok).toBe(true);if(undo.ok){expect(undo.document.nodes[f.root].type).toBe(`legacy-section:${family}`);expect(undo.document.nodes[f.root].props).toEqual(f.doc.nodes[f.root].props);}
 });
 it("preserves device hero copy and backdrop/overlay/copy layering",()=>{
  const f=decompositionFixture(),plan=decomposeLegacySection(f.doc,f.root),heading=plan.nodes.find(n=>n.props.text==="A new creative chapter")!;
  expect(resolveNode(heading,"mobile",builderRegistry.get("text")).text).toBe("Phone creative chapter");expect(plan.nodes.filter(n=>n.props.fillContainer).map(n=>n.props.layer)).toEqual([0,1]);
 });
 for(const layout of ["grid","single","featured","carousel","masonry"])it(`gallery ${layout} preserves all images and links`,()=>{
  const f=decompositionFixture("gallery");f.doc.nodes[f.root].props.layout=layout;const plan=decomposeLegacySection(f.doc,f.root);expect(plan.nodes.filter(n=>n.type==="image")).toHaveLength(2);expect(plan.nodes.find(n=>n.type==="image")?.props.href).toBe("contact");expect(plan.nodes.some(n=>n.props.layout===(layout==="carousel"||layout==="masonry"?layout:"grid"))).toBe(true);
 });
 it("refuses locks, connected data, foreign fields and unsafe media without mutation",()=>{
  for(const patch of [{locked:true},{motion:{preset:"legacy"}},{dataBinding:{}},{props:{heading:"Story",arbitraryCss:"bad"}},{props:{heading:"Story",imageUrl:"javascript:alert(1)"}}]){const f=decompositionFixture();Object.assign(f.doc.nodes[f.root],patch);const before=JSON.stringify(f.doc);expect(()=>decomposeLegacySection(f.doc,f.root)).toThrow();expect(JSON.stringify(f.doc)).toBe(before);}
 });

 describe("legally-blonde-hero (May Lècor's real hero: a free-form cutout collage, not a heading/body hero)",()=>{
  it("preserves every visible layer's real position, size, depth, link, ambient motion and scroll parallax",()=>{
   const f=decompositionFixture("legally-blonde-hero"),plan=decomposeLegacySection(f.doc,f.root);
   const byType=plan.nodes.filter(n=>n.type==="image");
   // backdrop + cutoutLeft + cutoutAccent + cutoutRight + heroPhoto + titleLogo + the one
   // extraCutout — macbook/cutoutSparkle/sparkleGif are hidden+empty and correctly excluded.
   expect(byType.map(n=>n.props.src)).toEqual([
    "/templates/maylecor/pink-paper-original.webp","/templates/maylecor/cutout-left.png","/templates/maylecor/cutout-accent.png",
    "/templates/maylecor/cutout-right.png","/templates/maylecor/hero-photo.png","/templates/maylecor/logo-circle-seal.png","/templates/maylecor/city-skyline.png",
   ]);
   const cutoutLeft=plan.nodes.find(n=>n.props.src==="/templates/maylecor/cutout-left.png")!;
   // 20% top * 800px desktop height, 4% left * 1280px desktop width, 28%*0.55 width — the
   // real DEFAULT_SLOTS position/widthPct, scaled by the real authored layerScales.
   expect(cutoutLeft.props).toMatchObject({position:"absolute",x:51,y:160,elementWidth:197,rotation:-4,layer:10});
   expect(cutoutLeft.motion).toEqual({version:1,preset:"bob",trigger:"load",duration:2400,delay:0,distance:7,easing:"ease-in-out",enabled:true});
   expect((cutoutLeft.parallax as {xSpeed:number;ySpeed:number;xDistancePx:number;yDistancePx:number;axis:string}).axis).toBe("both");
   expect((cutoutLeft.parallax as {xSpeed:number}).xSpeed).toBe(-1); // layerScroll.cutoutLeft.x = -160 (negative)
   expect((cutoutLeft.parallax as {xDistancePx:number}).xDistancePx).toBe(160);
   const titleLogo=plan.nodes.find(n=>n.props.src==="/templates/maylecor/logo-circle-seal.png")!;
   expect(titleLogo.motion).toMatchObject({preset:"spin",trigger:"load",duration:14000,easing:"linear"});
   expect(titleLogo.parallax).toBeUndefined(); // no layerScroll entry for titleLogo
   const heroPhoto=plan.nodes.find(n=>n.props.src==="/templates/maylecor/hero-photo.png")!;
   expect(heroPhoto.motion).toBeUndefined();expect(heroPhoto.parallax).toBeUndefined(); // genuinely stationary, not a gap
   const city=plan.nodes.find(n=>n.props.src==="/templates/maylecor/city-skyline.png")!;
   expect(city.props.layer).toBe(5);expect((city.parallax as {xSpeed:number;ySpeed:number}).xSpeed).toBe(1); // layerScroll["may-city-skyline"].x = 64 (positive)
  });
  it("device overrides scale real pixel position/size for tablet and phone, and scale the parallax distance budget the same way",()=>{
   const f=decompositionFixture("legally-blonde-hero"),plan=decomposeLegacySection(f.doc,f.root);
   const tx={txId:crypto.randomUUID(),origin:"user" as const,label:"Convert",ops:plan.ops,expect:expectFor(f.doc,plan.ops)},saved=prepareBuilderTransaction(f.doc,builderTransactionSchema.parse(tx));
   expect(saved.ok).toBe(true);if(!saved.ok)return;
   const cutoutLeft=Object.values(saved.prediction.document.nodes).find(n=>n.props.src==="/templates/maylecor/cutout-left.png")!;
   expect(cutoutLeft.overrides.tablet).toMatchObject({x:31,y:205,elementWidth:118});
   expect(cutoutLeft.overrides.mobile).toMatchObject({x:16,y:169,elementWidth:60});
   expect((cutoutLeft.parallax as {devices?:{tablet?:{xDistancePx:number};mobile?:{xDistancePx:number}}}).devices?.tablet?.xDistancePx).toBeCloseTo(160*768/1200,5);
   expect((cutoutLeft.parallax as {devices?:{mobile?:{xDistancePx:number}}}).devices?.mobile?.xDistancePx).toBeCloseTo(160*390/1200,5);
  });
  it("honours hiddenLayers, an explicit layerPositions override, a layerLinks href, and scrollMode:viewport turning parallax off entirely",()=>{
   const f=decompositionFixture("legally-blonde-hero");
   f.doc.nodes[f.root].props={...f.doc.nodes[f.root].props,scrollMode:"viewport",layerPositions:{cutoutLeft:{leftPct:50,topPct:10}},layerLinks:{cutoutLeft:"/music"}};
   const plan=decomposeLegacySection(f.doc,f.root);
   const cutoutLeft=plan.nodes.find(n=>n.props.src==="/templates/maylecor/cutout-left.png")!;
   expect(cutoutLeft.props.href).toBe("/music");
   expect(cutoutLeft.props.x).toBe(Math.round(0.5*1280)); // the explicit layerPositions override, not the DEFAULT_SLOTS 4%
   expect(cutoutLeft.parallax).toBeUndefined(); // scrollMode: viewport — legacy never applies scroll travel in this mode either
   expect(cutoutLeft.motion).toBeDefined(); // ambient motion is independent of scrollMode; it stays
  });
  it("motionEnabled:false turns off both ambient motion and parallax, matching the real component's own gating",()=>{
   const f=decompositionFixture("legally-blonde-hero");
   f.doc.nodes[f.root].props={...f.doc.nodes[f.root].props,motionEnabled:false};
   const plan=decomposeLegacySection(f.doc,f.root);
   for(const n of plan.nodes){expect(n.motion).toBeUndefined();expect(n.parallax).toBeUndefined();}
  });
  it("refuses, without mutating the document, every genuinely unsupported field or value",()=>{
   const cases:[string,Record<string,unknown>][]=[
    ["a circular text-ring logo (no native equivalent)",{titleAsText:true}],
    ["the bonus music section",{showExtras:true}],
    ["scene videos",{sceneVideos:[{id:"a",src:"/x.mp4"}]}],
    ["the hero's own embedded nav (site_chrome migration path exists separately)",{navLinks:[{label:"Home",href:"/"}]}],
    ["the hero's own embedded navigation toggle",{showNavigation:true}],
    ["a social rail toggle",{socialRailVisible:true}],
    ["an unsupported ambient-motion value",{layerMotions:{cutoutLeft:"pulse"}}],
    ["a text-kind cutout layer",{extraCutouts:[{id:"x",src:"/x.png",kind:"text",text:"Hi",topPct:1,leftPct:1,widthPct:1}]}],
    ["an opacity below the native 0.1 floor",{layerOpacity:{cutoutLeft:0}}],
    ["a custom frame crop",{layerCrop:{cutoutLeft:10}}],
    ["a non-finite scroll travel value",{layerScroll:{cutoutLeft:{x:Infinity,y:0}}}],
   ];
   for(const [label,patch] of cases){
    const f=decompositionFixture("legally-blonde-hero");f.doc.nodes[f.root].props={...f.doc.nodes[f.root].props,...patch};
    const before=JSON.stringify(f.doc);
    expect(()=>decomposeLegacySection(f.doc,f.root),label).toThrow();
    expect(JSON.stringify(f.doc),label).toBe(before);
   }
  });
 });
});
