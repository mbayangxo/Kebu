import {test,expect,vi,afterEach} from "vitest";
import {buildStructuredSiteFromPhotos,generateWebsiteWithAi} from "../../lib/create/ai-generate";
import {applyExperience} from "../../lib/create/experience-plan";
import {createWebsiteBriefSchema,validateWebsiteDefinition} from "../../lib/create/website-schema";

const chat=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/yande/gateway",()=>({yandeChat:chat}));
vi.mock("../../lib/create/templates-seed",()=>({TEMPLATE_SEEDS:[]}));
afterEach(()=>{vi.unstubAllEnvs();chat.mockReset()});
const input={businessName:"Lumière",description:"An independent film gallery",category:"art",countryCode:"US",photoUrls:["/still.jpg"],desiredPages:["home"]};
for(const experience of ["traditional","hybrid","immersive"]){
 test("photo generation preserves "+experience,()=>{
  const brief=createWebsiteBriefSchema.parse({...input,experience,mode:"photos"});
  const site=buildStructuredSiteFromPhotos(brief);
  applyExperience(site,brief);
  const result=validateWebsiteDefinition(site);
  if(!result.ok)throw Error(JSON.stringify(result.issues));
  expect(result.data.theme.experience).toBe(experience);
  expect(result.data.pages[0].sections.find(s=>s.type==="gallery")?.props.layout).toBe(experience==="traditional"?"grid":"immersive");
 });
 test("simulated AI creates "+experience+" and respects approved photos",async()=>{
  vi.stubEnv("ANTHROPIC_API_KEY","mock-only");
  const brief=createWebsiteBriefSchema.parse({...input,experience,mode:"ai"});
  const answer=(src:string)=>({reply:JSON.stringify({title:"Lumière",schemaVersion:"website-v1",theme:{},pages:[{title:"Home",slug:"home",sections:[{type:"gallery",props:{layout:"grid",items:[{src,alt:"Film still"}]}}]}]})});
  chat.mockResolvedValueOnce(answer("/invented.jpg")).mockResolvedValueOnce(answer("/still.jpg"));
  const result=await generateWebsiteWithAi(brief);
  expect(chat.mock.calls[0][0].userMessage).toContain("Navigation direction: "+experience);
  if(!result.ok)throw Error(result.error);
  expect(result.repaired).toBe(true);
  applyExperience(result.definition,brief);
  expect(validateWebsiteDefinition(result.definition).ok).toBe(true);
  expect(result.definition.theme.experience).toBe(experience);
 });
}
