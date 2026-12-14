import {test,expect} from "vitest";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {sectionPropsSchemas} from "@/lib/create/website-schema";
import {InteractiveGallery} from "@/app/components/create/interactive-gallery";

test.each(["boarding","television","campaign-wall","scroll-story"])("%s survives storing and reopening gallery props",layout=>{
 const items=[{src:"/photo.jpg",alt:"One",href:"/project",group:"Work",copy:"First chapter"}];
 const parse=sectionPropsSchemas.gallery.parse;
 const restored=parse(JSON.parse(JSON.stringify(parse({layout,items}))));
 expect(restored).toMatchObject({layout,items});
 const html=renderToStaticMarkup(createElement(InteractiveGallery,restored));
 expect(html).toContain("/photo.jpg");
 expect(html).toContain(layout==="scroll-story"?"ml-story":layout==="campaign-wall"?"ig-wall":"ig-"+layout);
 expect(html).not.toMatch(/May Lècor|K-Direction|DKLNS/);
});
test("untrusted project links are not used by wall details",()=>{
 const html=renderToStaticMarkup(createElement(InteractiveGallery,{layout:"campaign-wall",items:[{src:"/ok.jpg",href:"javascript:bad()"}]}));
 expect(html).not.toContain("javascript:");
});
