import type {Track} from "./scene-tracks";

type Mode="traditional"|"immersive"|"hybrid";
type Section={type:string;id?:string;props:Record<string,unknown>};
type Plan={theme:{experience?:Mode};pages:{slug:string;sections:Section[]}[]};
type Brief={experience?:Mode;photoUrls?:string[];businessName:string;mode:string};

function title(label:string,i:number):Track {
  return {kind:"text",label:label.slice(0,80),url:"",reveal:"words",frames:[
    {at:0,x:i%2?58:42,y:47,scale:.88,rotation:0,opacity:80,ease:"out"},
    {at:45,x:50,y:36,scale:1,rotation:0,opacity:100,ease:"smooth"},
    {at:100,x:50,y:31,scale:1.06,rotation:0,opacity:100,ease:"linear"}
  ]};
}

// Run only on new definitions, before the final website schema validation.
export function applyExperience(site:Plan,brief:Brief){
  const mode=brief.experience;
  if(!mode || !["photos","ai"].includes(brief.mode))return;
  site.theme.experience=mode;
  if(mode==="traditional"){
    for(const page of site.pages)for(const section of page.sections){
      if(section.type!=="gallery")continue;
      if(section.props.layout==="immersive") section.props.sceneMode="direct";
      if(section.props.layout==="scroll-story") section.props.layout="carousel";
    }
    return;
  }
  const home=site.pages.find(p=>p.slug==="home");
  if(!home)return;
  const photos=brief.photoUrls??[];
  const existing=home.sections.find(s=>s.type==="gallery"&&s.props.layout==="immersive"&&Array.isArray(s.props.items)&&s.props.items.length);
  const gallery=existing??home.sections.find(s=>s.type==="gallery"&&
    ["grid","single","carousel","masonry","scroll-story"].includes(String(s.props.layout??"grid"))&&
    Array.isArray(s.props.items)&&s.props.items.length);
  if(!gallery&&(!photos.length||home.sections.length>=40))return;
  const section:Section=gallery??{type:"gallery",props:{heading:brief.businessName}};
  const items=gallery?gallery.props.items as Record<string,unknown>[]:photos.map(src=>({src,alt:""}));
  section.props={...section.props,layout:"immersive",sceneMode:"timeline",items:items.map((item:Record<string,unknown>,i)=>{
    if(Array.isArray(item.tracks)&&item.tracks.length)return item;
    if(item.videoSrc||item.modelUrl||item.foreground||item.href)return item;
    return {...item,tracks:[title(brief.businessName,i)]};
  })};
  if(!gallery){
    const footer=home.sections.findIndex(s=>s.type==="footer");
    home.sections.splice(footer<0?home.sections.length:footer,0,section);
  }
  if(brief.mode==="photos"&&photos.length&&!("deviceLayouts" in home)){
    const duplicate=home.sections.findIndex(s=>s.id==="photos-hero-image"&&s.props.src===photos[0]);
    if(duplicate>=0&&items.some(item=>item.src===photos[0]))home.sections.splice(duplicate,1);
  }
}
