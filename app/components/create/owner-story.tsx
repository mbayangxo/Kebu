/* eslint-disable @next/next/no-img-element */
import {useRef,useState} from "react";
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
  {src:"/templates/maylecor/yaw-laa-taan-cover.png",alt:"Yaw Laa Taan",copy:"Cover artwork",href:base+"/music"}
 ]}/>;
}
export function ArtistArchive({press,base,definition}:{press:boolean;base:string;definition:WebsiteDefinition}){
 const intro=definition?.pages.find(p=>p.slug==="about")?.sections.find(s=>s.type==="text"&&!s.props.hidden);
 const house="https://ndaoan-house.genial-wasp-1417.chatgpt.site/";
 if(press)return <section className="may-desk">
 <div><small>MAY LÈCOR　 /　 MEDIA</small><h1>Press desk</h1>
 <p>{String(intro?.props.body??"")}</p>
 <a href={base+"/about"}>Read May’s story ↗</a></div>
 <div className="may-pass"><small>PRESS PASS　 /　 ACCESS REQUIRED</small>
 <h2>Media kit</h2><p>Biography, cover artwork and photography. Sign in to request access. Once approved, return to download your kit.</p>
 <a href="https://alkebulan-platform.vercel.app/may-press">Open the press desk →</a>
 <p><a href="mailto:Bookings@k-direction.com">Bookings ↗</a>　<a href="mailto:mgmt@k-direction.com">Management ↗</a></p></div></section>;
 return <section className="may-news"><small>THE MAY LÈCOR JOURNAL　 /　 VOL. 01</small><h1>On the reel</h1>
 <div className="may-reel">{[
 ["Yaw Laa Taan","The cover","/templates/maylecor/yaw-laa-taan-cover.png",base+"/music"],
 ["Film notebook","Twenty takes",house+"3.jpg",house+"#ch4"],
 ["The lyric edits","Eighteen cuts",house+"26.jpg",house+"#ch27"]
 ].map(([title,label,img,url],i)=><a key={title} href={url}><img src={img} alt="" /><small>0{i+1}　/　{label}</small><h2>{title} ↗</h2></a>)}</div></section>
}
export function MayListeningRoom({base}:{base:string}){
 const clip=useRef<HTMLVideoElement>(null);
 const [open,setOpen]=useState(false);
 const [failed,setFailed]=useState(false);
 return <section className="may-room">
 <div className="may-deck"><div className="may-disc"><img alt="" src="/templates/maylecor/yaw-laa-taan-cover.png"/></div>
 <img className="may-art" alt="May Lècor · Yaw Laa Taan" src="/templates/maylecor/yaw-laa-taan-cover.png"/></div>
 <div><small>MAY LÈCOR　 /　 LISTENING ROOM</small><h1>Yaw Laa<br/><i>Taan</i></h1>
 <div className="may-actions"><a href="https://soundcloud.com/maylecor">Listen on SoundCloud ↗</a><a href={base+"/videos"}>Video archive →</a></div>
 <button className="may-watch" type="button" aria-expanded={open} onClick={()=>{
 const video=clip.current;
 if(!video)return;
 if(open)video.pause();
 else{setFailed(false);video.closest("dialog")?.showModal();video.play().catch(()=>setFailed(true))}
 setOpen(!open)
 }}>{open?"Close film ×":"▶　Play the lyric cut · 40 sec"}</button>
 <dialog className="may-film" onClose={()=>{clip.current?.pause();setOpen(false)}}><button aria-label="Close film" onClick={()=>clip.current?.closest("dialog")?.close()}>Close ×</button><video ref={clip} poster="https://ndaoan-house.genial-wasp-1417.chatgpt.site/26.jpg" preload="metadata" playsInline controls aria-label="Yaw Laa Taan lyric cut" src="/templates/maylecor/yaw-lyric.mp4"/>{failed&&<p>Playback didn’t start. Try the player controls or <a href="https://ndaoan-house.genial-wasp-1417.chatgpt.site/#ch27">watch at NDAOAN House ↗</a>.</p>}</dialog></div>
 </section>
}