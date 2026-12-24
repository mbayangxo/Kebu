import { buildIndex,preflight,parseDocument,documentToJson,isSpatialLocked,newNodeId,keyBetween,resolveNode,validateNativeMotion, type KcdDocument,type KcdNode,type NodeId,type Op } from "@/lib/creative-core";
import {builderRegistry} from "./kcd-adapter";
import {primitiveDefinition} from "./kcd-primitive-operations";
import {PILOT_WEB_DOM_MANIFEST} from "./kcd-adapter/render-view";
import {containsUnsafeSiteContent} from "./site-seo";
import {kcdLegacyRenderDefinition} from "./kcd-adapter/render-view";
import {BUILDER_DEVICE_FRAME,BUILDER_DEVICE_HEIGHT,type BuilderDevice} from "./builder-device";
import {localizeLegallyBlondeAssetUrl} from "./legally-blonde-defaults";

export const DECOMPOSABLE_SECTIONS=new Set(["hero","editorial-hero","split","text","image","gallery","video","legally-blonde-hero"]);
type Part={key:string;parent:string|null;type:string;props:Record<string,unknown>;a11y?:KcdNode["a11y"];hidden?:boolean;motion?:unknown;parallax?:unknown};
const known:Record<string,string[]>={
 hero:["heading","subheading","buttonLabel","buttonHref","secondaryButtonLabel","secondaryButtonHref","align","background","minHeight","image","overlayOpacity"],
 "editorial-hero":["eyebrow","heading","subheading","buttonLabel","buttonHref","secondaryButtonLabel","secondaryButtonHref","imageUrl","imageAlt","overlayOpacity","align","heightVh","background"],
 split:["heading","body","imageUrl","imageAlt","imagePosition","buttonLabel","buttonHref","background"],
 text:["heading","body"],image:["src","alt","caption"],gallery:["heading","items","layout","columns","instagramHandle","followLabel"],video:["heading","src","title","caption","thumbnail","items","layout","columns"],
 /**
  * The real, confirmed prop surface of app/components/create/legally-blonde-layout.tsx's
  * LegallyBlondeHeroProps (May Lècor's actual hero: a free-form cutout collage, not a
  * heading/body hero). Deliberately excludes the section's own embedded nav/chrome/social-rail
  * fields (navLinks, navDisplay, navScale, navSize, navLayout, navFontFamily, navFontSizePx,
  * navFontWeight, chromeLogo, chromeLogoScale, showChromeLogo, showNavigation, headerHeightScale,
  * headerBgColor, socialLinks, socialRailVisible, socialRailBg, socialRailLeftPct,
  * socialRailTopPct, socialRailIconSize) on purpose: those duplicate the site-wide chrome this
  * codebase already has a real, separate migration path for (site_chrome /
  * extractSiteChromeFromSections in lib/create/site-chrome.ts) — decomposition does not
  * reinvent a second copy of that as new elements, and correctly refuses (via the generic
  * unknown-key guard below) rather than silently dropping a visible nav/social rail.
  */
 "legally-blonde-hero":["title","subtitle","brandLabel","backgroundLayer","titleLogo","cutoutLeft","cutoutRight","cutoutAccent","cutoutSparkle","macbook","sparkleGif","heroPhoto","accentColor","displayFont","motionEnabled","showExtras","titleAsText","appearance","scrollMode","layerScales","layerScroll","layerMotions","hiddenLayers","layerMoves","layerPositions","layerZIndex","layerOpacity","layerRotation","layerLinks","lockedLayers","extraCutouts","sectionMinHeightPx"],
};
/** Explicit conversion; refuse foreign capabilities rather than silently discarding them. Root identity remains stable. */
export function decomposeLegacySection(document:KcdDocument,id:NodeId,createId=newNodeId):{ops:Op[];nodes:KcdNode[];family:string} {
 const original=document.nodes[id],family=original?.type.replace(/^legacy-section:/,"");
 if(!original||!original.type.startsWith("legacy-section:")||!DECOMPOSABLE_SECTIONS.has(family))throw new Error("This section cannot be converted to editable elements yet.");
 if(isSpatialLocked(document,id))throw new Error("Unlock this section before converting it.");
 if(original.parentId!==null||buildIndex(document).children(original.pageId,id).length)throw new Error("Only an intact legacy section can be converted.");
 if(original.motion!==undefined||original.interaction!==undefined||original.dataBinding!==undefined)throw new Error("This section has legacy effects or connected data. Remove or migrate those settings before converting.");
 if(original.unknown && Object.keys(original.unknown).some(key=>key!=="legacy"))throw new Error("Unrecognized section data must be resolved before conversion.");
 const allowed=new Set([...known[family],"hidden"]);
 for(const values of [original.props,...Object.values(original.overrides)])for(const key of Object.keys(values??{}))if(!allowed.has(key))throw new Error(`Conversion cannot preserve “${key}”. The original section is unchanged.`);
 const theme=kcdLegacyRenderDefinition(document).theme,primary=theme?.primary??"#111111";
 const devices=["desktop","tablet","mobile"] as const;
 const plans=devices.map(device=>{
  const p=resolveNode(original,device,builderRegistry.get(original.type)),parts:Part[]=[{key:"root",parent:null,type:"section",props:{background:p.background??"#ffffff",paddingY:"lg",width:"default",gap:"md",hidden:p.hidden===true}}];
  const add=(key:string,parent:string,type:string,props:Record<string,unknown>,a11y?:KcdNode["a11y"],hidden=false,motion?:unknown,parallax?:unknown)=>{parts.push({key,parent,type,props,a11y,hidden,motion,parallax});};
  const text=(key:string,parent:string,value:unknown,variant="body",href?:unknown,color?:string)=>add(key,parent,"text",{text:String(value??""),variant,...(href?{href}:{}),...(color?{color}:{})},variant==="heading"?{headingLevel:family==="hero"||family==="editorial-hero"?1:2}:undefined,!value);
  if(family==="hero"||family==="editorial-hero"){
   const media=family==="hero"?p.image:p.imageUrl,height=family==="hero"?p.minHeight??"80vh":`${p.heightVh??80}vh`,vh=height==="auto"?0:Number(String(height).replace("vh",""));if(!Number.isFinite(vh)||vh<0||vh>100)throw new Error("This hero height cannot be preserved.");
   parts[0].props={...parts[0].props,paddingY:"none",width:"full",minHeightVh:vh,contentPlacement:vh?"end":"center",background:p.background??(media?"#111111":primary)};
   add("backdrop","root","image",{src:String(media??""),fillContainer:true,fit:"cover",layer:0},family==="editorial-hero"?{alt:String(p.imageAlt??"")}:{decorative:true},!media);
   const overlay=Number(p.overlayOpacity??(family==="hero"?0.42:0.5));if(!Number.isFinite(overlay)||overlay<0||overlay>1)throw new Error("This overlay cannot be preserved.");
   add("overlay","root","group",{fillContainer:true,layer:1,background:`#000000${Math.round(overlay*255).toString(16).padStart(2,"0")}`},undefined,!media);
   add("copy","root","group",{layer:2,padding:"xl",gap:"md",align:p.align==="center"?"center":"start"});
   const color=media?"#ffffff":"#111111";text("eyebrow","copy",p.eyebrow,"eyebrow",undefined,color);text("heading","copy",p.heading,"heading",undefined,color);text("body","copy",p.subheading,"body",undefined,color);
   add("actions","copy","group",{direction:"row",wrap:true,gap:"md"});text("cta","actions",p.buttonLabel,"body",p.buttonHref,color);text("secondary","actions",p.secondaryButtonLabel,"body",p.secondaryButtonHref,color);
  }else if(family==="split"){
   add("split","root","group",{direction:device==="desktop"?"row":"column",gap:"lg",align:"center"});
   add("copy","split","group",{gap:"md"});text("heading","copy",p.heading,"heading");text("body","copy",p.body);text("cta","copy",p.buttonLabel,"body",p.buttonHref);
   add("picture","split","image",{src:String(p.imageUrl??""),aspectRatio:"4:3"},{alt:String(p.imageAlt??"")},!p.imageUrl);
  }else if(family==="text"){text("heading","root",p.heading,"heading");text("body","root",p.body);}
  else if(family==="image"){add("picture","root","image",{src:String(p.src??"")},{alt:String(p.alt??"")},!p.src);text("caption","root",p.caption,"caption");}
  else if(family==="legally-blonde-hero"){
   if(p.titleAsText===true)throw new Error("Turn off \u201cUse text instead of a logo\u201d before converting \u2014 a spinning text ring has no native equivalent yet.");
   if(p.showExtras===true)throw new Error("Turn off the bonus music section before converting.");
   if(Array.isArray(p.sceneVideos)&&(p.sceneVideos as unknown[]).length)throw new Error("This hero's scene videos cannot be preserved yet.");
   for(const field of ["layerFrameAspectRatio","layerFrameFit","layerCrop","layerWidthScale","layerHeightScale"]){const map=p[field] as Record<string,unknown>|undefined;if(map&&Object.keys(map).length)throw new Error(`A custom ${field} cannot be preserved yet.`);}
   const motionOn=p.motionEnabled!==false,parallaxOn=motionOn&&p.scrollMode!=="viewport";
   const hiddenSet=new Set(Array.isArray(p.hiddenLayers)?p.hiddenLayers as string[]:[]);
   const positions=(p.layerPositions??{}) as Record<string,{leftPct:number;topPct:number}>;
   const moves=(p.layerMoves??{}) as Record<string,{dx?:number;dy?:number}>;
   const scales=(p.layerScales??{}) as Record<string,number>;
   const zIndexes=(p.layerZIndex??{}) as Record<string,number>;
   const opacities=(p.layerOpacity??{}) as Record<string,number>;
   const rotations=(p.layerRotation??{}) as Record<string,number>;
   const links=(p.layerLinks??{}) as Record<string,string>;
   const scroll=(p.layerScroll??{}) as Record<string,{x?:number;y?:number}>;
   const layerMotionsMap=(p.layerMotions??{}) as Record<string,string>;
   const frameW=BUILDER_DEVICE_FRAME[device],frameH=BUILDER_DEVICE_HEIGHT[device];
   const AMBIENT:Record<string,{duration:number;distance:number;easing:"linear"|"ease-in-out"}>={spin:{duration:14000,distance:0,easing:"linear"},float:{duration:3200,distance:12,easing:"ease-in-out"},bob:{duration:2400,distance:7,easing:"ease-in-out"}};
   const defaultAmbient:Record<string,string>={titleLogo:"spin"};
   const layerMotionFor=(key:string):unknown=>{
    if(!motionOn||device!=="desktop")return undefined;
    const raw=layerMotionsMap[key]??defaultAmbient[key]??"none";
    if(raw==="none")return undefined;
    if(raw!=="spin"&&raw!=="float"&&raw!=="bob")throw new Error(`This layer's "${raw}" motion cannot be preserved yet \u2014 set it to spin, float, bob or none before converting.`);
    const a=AMBIENT[raw];
    return {version:1,preset:raw,trigger:"load",duration:a.duration,delay:0,distance:a.distance,easing:a.easing,enabled:true};
   };
   const deviceDistanceScale=(d:BuilderDevice)=>Math.min(1,BUILDER_DEVICE_FRAME[d]/1200);
   const layerParallaxFor=(key:string):unknown=>{
    if(!parallaxOn||device!=="desktop")return undefined;
    const travel=scroll[key];
    const tx=Number(travel?.x??0),ty=Number(travel?.y??0);
    if(!Number.isFinite(tx)||!Number.isFinite(ty))throw new Error(`This layer's scroll travel cannot be preserved.`);
    if(!tx&&!ty)return undefined;
    const axis=tx&&ty?"both":tx?"x":"y";
    const xDist=Math.min(2000,Math.abs(tx)),yDist=Math.min(2000,Math.abs(ty));
    return {
     version:1,enabled:true,axis,xSpeed:tx?Math.sign(tx):0,ySpeed:ty?Math.sign(ty):0,
     xDistancePx:xDist,yDistancePx:yDist,easing:"linear",
     pin:{enabled:false,startOffsetPx:0,durationPx:100,release:"snap"},
     input:{scroll:true,mouse:{enabled:false,strength:0},touch:{enabled:false,strength:0}},
     reducedMotion:"static",
     devices:{
      tablet:{xDistancePx:Math.min(2000,xDist*deviceDistanceScale("tablet")),yDistancePx:Math.min(2000,yDist*deviceDistanceScale("tablet"))},
      mobile:{xDistancePx:Math.min(2000,xDist*deviceDistanceScale("mobile")),yDistancePx:Math.min(2000,yDist*deviceDistanceScale("mobile"))},
     },
    };
   };
   const place=(key:string,baseTopPct:number,baseLeftPct:number,baseWidthPct:number,baseRotate:number,fallbackZIndex=10)=>{
    const pos=positions[key],move=moves[key];
    const leftPct=pos?Number(pos.leftPct):baseLeftPct+Number(move?.dx??0)/12;
    const topPct=pos?Number(pos.topPct):baseTopPct+Number(move?.dy??0)/7;
    if(!Number.isFinite(leftPct)||!Number.isFinite(topPct))throw new Error(`This layer's position cannot be preserved.`);
    const scale=Number(scales[key]??1);if(!Number.isFinite(scale)||scale<=0)throw new Error(`This layer's scale cannot be preserved.`);
    const widthPct=Math.max(4,baseWidthPct*scale);
    const opacity=opacities[key];
    if(opacity!==undefined&&(!Number.isFinite(opacity)||opacity<0.1||opacity>1))throw new Error("This layer's opacity cannot be preserved \u2014 set it between 0.1 and 1 before converting.");
    const rotation=Math.max(-180,Math.min(180,Number(rotations[key]??baseRotate)));
    return {
     position:"absolute" as const,
     x:Math.round(leftPct/100*frameW),y:Math.round(topPct/100*frameH),
     elementWidth:Math.max(16,Math.round(widthPct/100*frameW)),
     layer:Math.max(0,Math.min(1000,Math.round(Number(zIndexes[key]??fallbackZIndex)))),
     rotation,
     ...(opacity!==undefined?{opacity}:{}),
    };
   };
   const resolvedSrc=(key:string):string=>hiddenSet.has(key)?"":localizeLegallyBlondeAssetUrl(String(p[key]??""))??"";
   const linkFor=(key:string):string|undefined=>{const href=links[key];return typeof href==="string"&&href?href:undefined;};
   parts[0].props={...parts[0].props,background:String(p.accentColor??"#E9006B"),paddingY:"none",width:"full",canvasHeight:Math.max(360,Math.min(1800,Number(p.sectionMinHeightPx??720))),contentPlacement:"center"};
   const bg=hiddenSet.has("backgroundLayer")||p.backgroundHidden===true?"":localizeLegallyBlondeAssetUrl(String(p.backgroundLayer??""))??"";
   if(bg)add("backdrop","root","image",{src:bg,fillContainer:true,fit:"cover",layer:0},{decorative:true});
   const SLOTS:{key:string;topPct:number;leftPct:number;widthPct:number;rotate:number}[]=[
    {key:"cutoutLeft",topPct:20,leftPct:4,widthPct:28,rotate:-4},
    {key:"cutoutAccent",topPct:14,leftPct:30,widthPct:40,rotate:0},
    {key:"cutoutRight",topPct:22,leftPct:68,widthPct:26,rotate:5},
    {key:"cutoutSparkle",topPct:12,leftPct:42,widthPct:14,rotate:0},
    {key:"heroPhoto",topPct:62,leftPct:35,widthPct:25,rotate:0},
    {key:"macbook",topPct:62,leftPct:65,widthPct:25,rotate:0},
    {key:"titleLogo",topPct:36,leftPct:30,widthPct:38,rotate:0},
   ];
   for(const slot of SLOTS){
    const src=resolvedSrc(slot.key);
    if(!src)continue;
    const href=linkFor(slot.key);
    add(slot.key,"root","image",{src,...place(slot.key,slot.topPct,slot.leftPct,slot.widthPct,slot.rotate),...(href?{href}:{})},{alt:""},false,layerMotionFor(slot.key),layerParallaxFor(slot.key));
   }
   const extras=Array.isArray(p.extraCutouts)?p.extraCutouts as Record<string,unknown>[]:[];
   for(const [i,cut] of extras.entries()){
    if(cut.kind!==undefined&&cut.kind!=="image")throw new Error("A text cutout layer cannot be preserved yet.");
    const extraAllowed=new Set(["id","src","alt","href","topPct","leftPct","widthPct","rotate","zIndex","parallaxRole"]);
    for(const key of Object.keys(cut))if(!extraAllowed.has(key))throw new Error(`Conversion cannot preserve a cutout's "${key}" field.`);
    const extraId=String(cut.id??`extra-${i}`);
    if(hiddenSet.has(extraId))continue;
    const src=localizeLegallyBlondeAssetUrl(String(cut.src??""))??"";
    if(!src)continue;
    const topPct=Number(cut.topPct??30),leftPct=Number(cut.leftPct??40),widthPct=Number(cut.widthPct??14),rotate=Number(cut.rotate??0);
    if(![topPct,leftPct,widthPct,rotate].every(Number.isFinite))throw new Error("A cutout's position cannot be preserved.");
    let extraZIndexFallback=10;if(cut.zIndex!==undefined){const z=Number(cut.zIndex);if(!Number.isFinite(z))throw new Error("A cutout's layer depth cannot be preserved.");extraZIndexFallback=z;}
    const href=typeof cut.href==="string"&&cut.href?cut.href:undefined;
    add(extraId,"root","image",{src,...place(extraId,topPct,leftPct,widthPct,rotate,extraZIndexFallback),...(href?{href}:{})},{alt:""},false,layerMotionFor(extraId),layerParallaxFor(extraId));
   }
  }
  else {
   text("heading","root",p.heading,"heading");const gallery=family==="gallery",layout=String(p.layout??"grid"),columns=Number(p.columns??(gallery?3:2));
   if(!["grid","single","featured",...(gallery?["carousel","masonry"]:[])].includes(layout))throw new Error("This media layout cannot be preserved.");
   add("collection","root","group",{layout:layout==="carousel"||layout==="masonry"?layout:"grid",columns:layout==="single"?1:device==="mobile"?1:columns,gap:"md"});
   const items=Array.isArray(p.items)?p.items as Record<string,unknown>[]:[];
   const entries=gallery?items:items.length?items:[{src:p.src,title:p.title,caption:p.caption,thumbnail:p.thumbnail}];
   if(!gallery && items.length && p.src && !items.some(item=>item.src===p.src))throw new Error("Both single-video and video-list content are stored. Resolve that ambiguity before conversion.");
   for(const [i,item] of entries.entries()){
    const itemAllowed=new Set(gallery?["src","alt","href"]:["src","title","caption","thumbnail"]);for(const key of Object.keys(item))if(!itemAllowed.has(key))throw new Error(`Conversion cannot preserve item field “${key}”.`);
    add(`card-${i}`,"collection","group",{gap:"sm",...(layout==="featured"&&i===0?{gridSpan:device==="mobile"?1:columns}: {})});
    add(`media-${i}`,`card-${i}`,gallery?"image":"video",{src:String(item.src??""),...(gallery?{aspectRatio:layout==="masonry"?"auto":"4:3",...(item.href?{href:item.href}:{})}:{poster:String(item.thumbnail??"")})},gallery?{alt:String(item.alt??"")}:{label:String(item.title??"Video")},!item.src);
    if(!gallery){text(`title-${i}`,`card-${i}`,item.title,"subheading");text(`caption-${i}`,`card-${i}`,item.caption,"caption");}
   }
   if(gallery && p.instagramHandle){const handle=String(p.instagramHandle).replace(/^@/,"");if(!/^[A-Za-z0-9._]+$/.test(handle))throw new Error("Check the Instagram handle before converting.");text("follow","root",p.followLabel??"Follow us","body",`https://www.instagram.com/${handle}/`);}
  }
  return parts;
 });
 const keys=[...new Set(plans.flatMap(parts=>parts.map(part=>part.key)))].filter(key=>plans.some(parts=>parts.some(part=>part.key===key&&!part.hidden))),ids=new Map(keys.map(key=>[key,key==="root"?id:createId()]));
 const orders=new Map<string|null,string>(),nodes:KcdNode[]=[];
 for(const key of keys){const base=plans[0].find(part=>part.key===key)??plans.find(parts=>parts.some(part=>part.key===key))!.find(part=>part.key===key)!,definition=primitiveDefinition({type:base.type,typeVersion:1})!;
  const values=plans.map(parts=>parts.find(part=>part.key===key)),overrides:KcdNode["overrides"]={};
  for(const [i,device] of (["tablet","mobile"] as const).entries()){
   const next=values[i+1];if(!next)continue;const bucket:Record<string,unknown>={};for(const prop of new Set([...Object.keys(base.props),...Object.keys(next.props)]))if(JSON.stringify(base.props[prop])!==JSON.stringify(next.props[prop])){if(!definition.properties.some(descriptor=>descriptor.key===prop&&descriptor.overridable))throw new Error(`The per-device ${prop} setting cannot be preserved.`);if(next.props[prop]===undefined)throw new Error(`The per-device ${prop} default cannot be preserved.`);bucket[prop]=next.props[prop];}if(Object.keys(bucket).length)overrides[device]=bucket;
   if(JSON.stringify(base.a11y)!==JSON.stringify(next.a11y))throw new Error("Per-device accessibility settings cannot be preserved.");
  }
  let orderKey=original.orderKey;if(key!=="root"){orderKey=keyBetween(orders.get(base.parent)??null,null);orders.set(base.parent,orderKey);}
  const hideOn=devices.filter((_,i)=>!values[i]||values[i]!.hidden);
  nodes.push({id:ids.get(key)!,type:base.type,typeVersion:1,pageId:original.pageId,parentId:base.parent?ids.get(base.parent)!:null,orderKey,props:base.props,overrides,version:key==="root"?original.version:1,...(base.motion!==undefined?{motion:base.motion}:{}),...(base.parallax!==undefined?{parallax:base.parallax}:{}),...(key==="root"?{...(original.a11y?{a11y:original.a11y}:{}),...(original.visibility?{visibility:original.visibility}:{}),...(original.responsiveState?{responsiveState:original.responsiveState}:{})}:{...(base.a11y?{a11y:base.a11y}:{}),...(hideOn.length?{visibility:{hideOn}}:{})})});
 }
 // Preserve left/right split ordering on every device with ordinary container order data.
 if(family==="split")for(const device of devices){const source=resolveNode(original,device,builderRegistry.get(original.type));if(source.imagePosition==="left"){const container=nodes.find(node=>node.id===ids.get("split"))!,order=[ids.get("picture")!,ids.get("copy")!];if(device==="desktop")container.props.childOrder=order;else container.overrides[device]={...container.overrides[device],childOrder:order};}else if(device!=="desktop" && nodes.find(node=>node.id===ids.get("split"))!.props.childOrder){const container=nodes.find(node=>node.id===ids.get("split"))!;container.overrides[device]={...container.overrides[device],childOrder:[ids.get("copy")!,ids.get("picture")!]};}}
 const next={...document,nodes:{...document.nodes}};delete next.nodes[id];for(const node of nodes)next.nodes[node.id]=node;const parsed=parseDocument(documentToJson(next));if(!parsed.ok)throw new Error(parsed.issues[0].message);const issue=preflight(next,builderRegistry,PILOT_WEB_DOM_MANIFEST)[0];if(issue)throw new Error(issue.message);for(const node of nodes){const definition=primitiveDefinition(node)!;for(const device of devices){if(!definition.propsSchema.safeParse(resolveNode(node,device,definition)).success)throw new Error(`The ${definition.displayName.toLowerCase()} settings cannot be preserved safely.`);}
  // Defence in depth: propsSchema above never looks at motion/parallax (those are separate
  // KcdNode fields, normally validated only when a real setMotion/setParallax op runs through
  // the write pipeline) — re-validate them here too, the same "never trust a value just because
  // this function generated it" discipline applyCreativePresetOps already uses.
  if(node.motion!==undefined||node.parallax!==undefined){const check=validateNativeMotion(node);if(!check.ok)throw new Error(check.error);}
 }if(containsUnsafeSiteContent(JSON.stringify(nodes)))throw new Error("Unsafe content cannot be converted.");
 return {family,nodes,ops:[{op:"removeNode",id},{op:"restoreSubtree",nodes:[nodes[0]]},...(nodes.length>1?[{op:"insertSubtree" as const,nodes:nodes.slice(1).map(node=>{const placed={...node} as Partial<KcdNode>;delete placed.version;return placed as Omit<KcdNode,"version">;})}]:[])]};
}
