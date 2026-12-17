import {useState} from "react";
import "./artist-story.css";
/* eslint-disable @next/next/no-img-element */
import type {WebsiteDefinition} from "@/lib/create/website-schema";


export const mayProject="c11f9749-2d33-46d1-9649-8d762db4ce25";
export const mayHero="62ad77aa-2e58-44ba-9efe-bc407ebf0407";
/** A photograph the owner saved replaces the bundled cutout; template defaults keep May's figure. */
export function mayStoryFigure(photo?:string){return photo&&!photo.startsWith("/templates/")?photo:"/templates/maylecor/may-figure.png"}
export function MayStory({definition,base,logo,name,photo}:{definition?:WebsiteDefinition;base:string;photo:string;logo:string;name:string}){
 const links=[["music","Music"],["videos","Films"],["photos","Photos"],["about","About May"]].filter(([slug])=>!definition||definition.pages.some(p=>p.slug===slug));
 return <section className="may-front" aria-label={name} onPointerMove={e=>{
 if(e.pointerType!=="mouse"||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
 const box=e.currentTarget.getBoundingClientRect();e.currentTarget.style.setProperty("--look",String((e.clientX-box.left)/box.width-.5))
 }} onPointerLeave={e=>e.currentTarget.style.setProperty("--look","0")}>
 <div aria-hidden="true" className="ms-sky"><i/><i/><i/><i/></div>
 <div aria-hidden="true" className="ms-halo"/>
 <div aria-hidden="true" className="ms-glints">{Array.from({length:19},(_,i)=><i key={i} style={{left:(i*37%98)+"%",top:(i*17%92)+"%",animationDelay:-i*.36+"s",fontSize:16+i%4*9}}>✦</i>)}</div>
 <div className="may-city" aria-hidden="true">{Array.from({length:44},(_,i)=><i key={i} style={{height:(24+i*47%75)+"%"}}/>)}</div>
 <img className="may-person" src={mayStoryFigure(photo)} alt=""/>
 <div className="ms-record" aria-hidden="true"><i/></div>
 <div aria-hidden="true" className="ms-petals">{[0,1,2].map(i=><div key={i}><i/><i/></div>)}</div>
 <div className="may-sign"><h1>{logo?<img src={logo} alt={name}/>:name}</h1>
 <nav aria-label="Artist pages">{links.map(([slug,label])=><a key={slug} href={base+"/"+slug}>{label}</a>)}</nav></div>
 </section>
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
 const [flip,turn]=useState(false);
 return <section className="may-room">
 <div className="may-deck" data-flip={flip}><div className="may-disc"><img alt="" src="/templates/maylecor/yaw-laa-taan-cover.png"/></div>
 <button type="button" className="may-sleeve" aria-label="Turn the record sleeve" aria-pressed={flip} onClick={()=>turn(!flip)}><img className="may-art" alt="May Lècor · Yaw Laa Taan" src="/templates/maylecor/yaw-laa-taan-cover.png"/><span>YAW LAA TAAN<br/>✳<br/>May Lècor<br/><i>New York · Dakar</i></span></button></div>
 <div><small>MAY LÈCOR　 /　 LISTENING ROOM</small><h1>Yaw Laa<br/><i>Taan</i></h1>
 <div className="may-actions"><button type="button" onClick={()=>turn(!flip)}>{flip?"Show cover":"Turn sleeve"} ↻</button><a href="https://soundcloud.com/maylecor">Listen on SoundCloud ↗</a><a href={base+"/videos"}>Video archive →</a></div>
 <a className="may-watch" style={{display:"inline-flex",alignItems:"center",gap:14}} href="https://ndaoan-house.genial-wasp-1417.chatgpt.site/#ch27"><img alt="" style={{width:55,height:72,objectFit:"cover",borderRadius:5,border:"2px solid #ffdabf"}} src="https://ndaoan-house.genial-wasp-1417.chatgpt.site/26.jpg"/><span>Watch the lyric cut ↗<br/><small>NDAOAN House · 0:40</small></span></a></div>
 </section>
}