import {test,expect} from "vitest";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {sectionPropsSchemas} from "@/lib/create/website-schema";
import {InteractiveGallery} from "@/app/components/create/interactive-gallery";

test.each(["reveal","television","campaign-wall","scroll-story"])("%s survives storing and reopening gallery props",layout=>{
 const items=[{src:"/photo.jpg",alt:"One",href:"/project",group:"Work",copy:"First chapter"}];
 const parse=sectionPropsSchemas.gallery.parse;
 const restored=parse(JSON.parse(JSON.stringify(parse({layout,items}))));
 expect(restored).toMatchObject({layout,items});
 const html=renderToStaticMarkup(createElement(InteractiveGallery,restored));
 expect(html).toContain("/photo.jpg");
 expect(html).toContain(layout==="scroll-story"?"ig-chapters":layout==="campaign-wall"?"ig-wall":"ig-"+layout);
 expect(html).not.toMatch(/May Lècor|K-Direction|DKLNS/);
});
test("untrusted project links are not used by wall details",()=>{
 const html=renderToStaticMarkup(createElement(InteractiveGallery,{layout:"campaign-wall",items:[{src:"/ok.jpg",href:"javascript:bad()"}]}));
 expect(html).not.toContain("javascript:");
});

test("legacy boarding data becomes an unbranded reveal",()=>{
 const props=sectionPropsSchemas.gallery.parse({layout:"boarding",items:[{src:"/a.png",alt:"Guest"}]});
 expect(props.layout).toBe("reveal");
 expect(renderToStaticMarkup(createElement(InteractiveGallery,props))).not.toMatch(/Board|Flight|KD001/);
});
test("track storage preserves direct HTTPS media and rejects executable links",()=>{
 const parse=sectionPropsSchemas["maylecor-music"].safeParse;
 const music=(audioUrl:string)=>parse({artistName:"Artist",albumArt:"",socialLinks:[],tracks:[{id:"one",title:"Single",audioUrl}]});
 expect(music("https://example.org/song.mp3")).toMatchObject({success:true,data:{tracks:[{audioUrl:"https://example.org/song.mp3"}]}});
 expect(music("javascript:bad()").success).toBe(false);
});
