import {test,expect} from "vitest";
import {applyExperience} from "../../lib/create/experience-plan";
import {createWebsiteBriefSchema,validateWebsiteDefinition} from "../../lib/create/website-schema";
import {retime,stickerInk,splitTitle,tracksSchema} from "../../lib/create/scene-tracks";

const brief={mode:"ai",businessName:"Lumière",category:"art",countryCode:"US",description:"A gallery for film and music",photoUrls:["/sky.jpg","/rose.jpg"]};
function generate(experience?:string,mode="ai"){
 const request=createWebsiteBriefSchema.parse({...brief,mode,experience});
 const site={schemaVersion:"website-v1",title:"Lumière",theme:{},pages:[{title:"Home",slug:"home",sections:[
 {type:"text",props:{body:"Welcome"}},
 {id:"photos-gallery",type:"gallery",props:{layout:"grid",items:[{src:"/sky.jpg",alt:"Sky"},{src:"/rose.jpg",alt:"Rose"}]}}
 ]}]};
 applyExperience(site,request);
 const result=validateWebsiteDefinition(JSON.parse(JSON.stringify(site)));
 if(!result.ok)throw Error(JSON.stringify(result.issues));
 return result.data;
}
for(const experience of ["traditional","immersive","hybrid"]){
 for(const mode of ["photos","ai"]){
 test(mode+" preserves "+experience+" in a validated definition",()=>{
 const site=generate(experience,mode);
 expect(site.theme.experience).toBe(experience);
 const gallery=site.pages[0].sections[1].props;
 expect(gallery.layout).toBe(experience==="traditional"?"grid":"immersive");
 if(experience==="traditional")return;
 expect(gallery.sceneMode).toBe("timeline");
 const items=gallery.items as {tracks:unknown;src:string}[];
 expect(items.map(item=>item.src)).toEqual(brief.photoUrls);
 expect(tracksSchema.parse(items[0].tracks)[0].reveal).toBe("words");
 });
 }
}
test("unspecified mode leaves the original gallery alone",()=>{
 expect(generate().pages[0].sections[1].props.layout).toBe("grid");
});
test("letter animation preserves joined emoji and accented graphemes",()=>{
 expect(splitTitle("e\u0301👩🏾‍🎤","letters")).toEqual(["e\u0301","👩🏾‍🎤"]);
 expect(splitTitle("May  Lècor","words").join("")).toBe("May  Lècor");
});

test("retiming cannot cross or overwrite neighboring frames",()=>{
 const frames=tracksSchema.parse((generate("hybrid").pages[0].sections[1].props.items as {tracks:unknown}[])[0].tracks)[0].frames;
 for(const bad of [0,100,101,NaN])expect(retime(frames,45,bad)).toBe(frames);
 expect(retime(frames,45,65).map(f=>f.at)).toEqual([0,65,100]);
 expect(frames[1].at).toBe(45);
});
test("stickers select readable ink and only accept hex colors",()=>{
 expect(stickerInk("#ffadd6")).toBe("#000000");
 expect(stickerInk("#30002a")).toBe("#ffffff");
 const tracks=tracksSchema.parse((generate("hybrid").pages[0].sections[1].props.items as {tracks:unknown}[])[0].tracks);
 const item={...tracks[0],sticker:{shape:"seal",fill:"#30002a"}};
 expect(tracksSchema.parse([item])[0].sticker).toEqual(item.sticker);
 expect(tracksSchema.safeParse([{...item,sticker:{shape:"seal",fill:"url(x)"}}]).success).toBe(false);
});
