/* eslint-disable @next/next/no-img-element */
import type {WebsiteDefinition} from "@/lib/create/website-schema";
import {ArtistStory} from "./artist-story";

export const mayProject="c11f9749-2d33-46d1-9649-8d762db4ce25";
export const mayHero="62ad77aa-2e58-44ba-9efe-bc407ebf0407";
export function MayStory({definition,base,photo,logo,name}:{definition?:WebsiteDefinition;base:string;photo:string;logo:string;name:string}){
 const about=definition?.pages.find(p=>p.slug==="about")?.sections.filter(s=>s.type==="text"&&!s.props.hidden)??[];
 const text=(n:number,field:string)=>String(about[n]?.props[field]??"");
 const press="/templates/maylecor/press-photoshoot.png";
 const figure="/templates/maylecor/may-figure.png";
 const intro=text(0,"body").split("\n\n");
 const sentence=(n:number)=>text(n,"body").split(/(?<=\.) /)[0];
 return <ArtistStory name={name} photo={photo} logo={logo} figure={figure}
 subtitle={text(3,"heading")||name}
 entries={[
  {src:photo,alt:text(0,"heading")||name,copy:intro[0],href:base+"/about"},
  {src:press,alt:text(1,"heading"),copy:sentence(1),href:base+"/about"},
  {src:photo,alt:text(3,"heading"),copy:text(3,"body"),href:base+"/about"},
  {src:press,alt:text(5,"heading"),copy:sentence(5),href:base+"/photos"},
  {src:"/templates/maylecor/yaw-laa-taan-cover.png",alt:"Yaw Laa Taan",copy:"Cover artwork",href:base+"/press"}
 ]}/>;
}
export function ArtistArchive({press,base,definition}:{press:boolean;base:string;definition:WebsiteDefinition}){
 const intro=definition?.pages.find(p=>p.slug==="about")?.sections.find(s=>s.type==="text"&&!s.props.hidden);
 const bio=definition?.pages.find(p=>p.slug==="about")?.sections.filter(s=>s.type==="text"&&!s.props.hidden).map(s=>[s.props.heading,s.props.body].filter(Boolean).join("\n")).join("\n\n");
 return <section style={{padding:"15vh 8% 10vh",background:"#fff3f6",color:"#721032",minHeight:"100svh"}}>
 <h1 style={{font:"italic clamp(44px,8vw,104px)/1 Georgia"}}>{press?"Press":"Updates"}</h1>
 <p style={{whiteSpace:"pre-line",maxWidth:"50ch",font:"20px/1.5 Georgia",margin:"24px 0"}}>{press?String(intro?.props.body??""):"Yaw Laa Taan · Cover artwork"}</p>
 <a href={base+"/about"} style={{textDecoration:"underline"}}>Full biography ↗</a>
 {press&&<nav style={{display:"flex",flexWrap:"wrap",gap:24,marginTop:24,textDecoration:"underline"}}>
 {bio&&<a download="May-Lecor-Biography.txt" href={"data:text/plain;charset=utf-8,"+encodeURIComponent(bio)}>Download biography ↓</a>}
 <a href="/templates/maylecor/yaw-laa-taan-cover.png" download>Cover artwork ↓</a>
 <a href="mailto:Bookings@k-direction.com">Booking enquiries ↗</a>
 <a href="mailto:mgmt@k-direction.com">Management ↗</a></nav>}
 {!press&&<img src="/templates/maylecor/yaw-laa-taan-cover.png" alt="Yaw Laa Taan cover artwork" style={{width:"min(100%,540px)",marginTop:24}}/>}
 {press&&<a href="/templates/maylecor/press-photoshoot.png" download style={{display:"block",marginTop:28}}>Download press photographs ↓
 <img src="/templates/maylecor/press-photoshoot.png" alt="May Lècor in pink against a wall of roses" style={{width:"min(100%,820px)",marginTop:15}}/></a>}
 </section>
}

export function MayListeningRoom({ base }: { base: string }) {
  return <section className="ml-listening" aria-labelledby="ml-listening-title">
    <figure className="ml-listening-sleeve">
      <img src="/templates/maylecor/yaw-laa-taan-cover.png" alt="Yaw Laa Taan cover artwork" />
      <figcaption>Yaw Laa Taan · Cover artwork</figcaption>
    </figure>
    <div className="ml-listening-copy">
      <p className="ml-listening-credit">May Lècor</p>
      <h1 id="ml-listening-title">Listening room</h1>
      <p>Explore May’s recordings and the films that accompany her music.</p>
      <div className="ml-listening-links"><a href="https://soundcloud.com/maylecor">Listen on SoundCloud ↗</a><a href={base + "/videos"}>Explore the video archive →</a></div>
    </div>
  </section>;
}
