import {emptyDocument,node,PAGE_A,uuidFor} from "../helpers";
import type {NodeId} from "../../../lib/creative-core";
export function decompositionFixture(family="editorial-hero"){
 const doc=emptyDocument();doc.meta.documentSchemaVersion="kcd-1";const root=uuidFor(1,0x3f3) as NodeId;
 const shared={heading:"A new creative chapter",subheading:"Build a world around your story.",buttonLabel:"Contact us",buttonHref:"contact"};
 const props:Record<string,Record<string,unknown>>={hero:{...shared,image:"/brand/kebu-mark.png",minHeight:"70vh",overlayOpacity:0.5},"editorial-hero":{...shared,eyebrow:"Kebu editorial",imageUrl:"/brand/kebu-mark.png",imageAlt:"Campaign art",heightVh:70,overlayOpacity:0.5},split:{heading:shared.heading,body:shared.subheading,imageUrl:"/brand/kebu-mark.png",imageAlt:"Campaign art",imagePosition:"left",buttonLabel:"Contact us",buttonHref:"contact"},text:{heading:shared.heading,body:shared.subheading},image:{src:"/brand/kebu-mark.png",alt:"Campaign art",caption:"A creative story"},gallery:{heading:"Campaign collection",items:[{src:"/brand/kebu-mark.png",alt:"First frame",href:"contact"},{src:"/brand/favicon.png",alt:"Second frame"}],layout:"grid",columns:2},video:{heading:"Campaign film",src:"/qa-video.webm",title:"The film",caption:"Behind the scenes",thumbnail:"/brand/kebu-mark.png",layout:"single",columns:2},
  /** Mirrors May Lècor's real defaultMaylecorKsendrProps() shape exactly, minus the section's
   * own embedded nav/chrome/social-rail fields (intentionally unsupported — see
   * kcd-section-decomposition.ts's own comment on "legally-blonde-hero"'s known fields). */
  "legally-blonde-hero":{
   title:"MAY LECOR",subtitle:"English pop artist. Music, visuals, and May's world.",brandLabel:"MAY LECOR",
   backgroundLayer:"/templates/maylecor/pink-paper-original.webp",
   titleLogo:"/templates/maylecor/logo-circle-seal.png",
   cutoutLeft:"/templates/maylecor/cutout-left.png",cutoutRight:"/templates/maylecor/cutout-right.png",cutoutAccent:"/templates/maylecor/cutout-accent.png",
   cutoutSparkle:"",macbook:"",sparkleGif:"",
   heroPhoto:"/templates/maylecor/hero-photo.png",
   accentColor:"#E9006B",displayFont:"Steelfish",motionEnabled:true,showExtras:false,titleAsText:false,appearance:"light",
   scrollMode:"parallax",
   layerScales:{titleLogo:0.85,cutoutAccent:0.52,cutoutLeft:0.55,cutoutRight:0.36,heroPhoto:0.34},
   layerScroll:{cutoutLeft:{x:-160,y:-32},cutoutRight:{x:160,y:24},cutoutAccent:{x:-96,y:-72},"may-city-skyline":{x:64,y:80}},
   layerMotions:{cutoutLeft:"bob",cutoutRight:"float",cutoutAccent:"bob",titleLogo:"spin"},
   hiddenLayers:["macbook","cutoutSparkle","sparkleGif"],
   layerMoves:{},layerPositions:{},layerZIndex:{},layerOpacity:{},layerRotation:{},layerLinks:{},lockedLayers:[],
   extraCutouts:[{id:"may-city-skyline",src:"/templates/maylecor/city-skyline.png",alt:"New York skyline",href:"",topPct:42,leftPct:28,widthPct:68,rotate:0,zIndex:5,parallaxRole:"city"}],
   sectionMinHeightPx:720,
  },
 };
 doc.nodes[root]=node({id:root,type:`legacy-section:${family}`,pageId:PAGE_A,orderKey:"V",props:props[family],overrides:family==="hero"||family==="editorial-hero"?{tablet:{heading:"Tablet creative chapter"},mobile:{heading:"Phone creative chapter"}}:{}});
 doc.pages[0].deviceLayout.mobile={order:[root]};return{doc,root};
}
