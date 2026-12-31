import {useState} from "react";
import "./artist-story.css";
import "./may-world-layers.css";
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
 <div aria-hidden="true" className="ms-far"/>
 <div aria-hidden="true" className="ms-sky"><i/><i/><i/><i/></div>
 <div aria-hidden="true" className="ms-halo"/>
 <div aria-hidden="true" className="ms-glints">{Array.from({length:19},(_,i)=><i key={i} style={{left:(i*37%98)+"%",top:(i*17%92)+"%",animationDelay:-i*.36+"s",fontSize:16+i%4*9}}>✦</i>)}</div>
 <div className="may-city" aria-hidden="true">{Array.from({length:44},(_,i)=><i key={i} style={{height:(24+i*47%75)+"%"}}/>)}</div>
 <div aria-hidden="true" className="ms-stripes"/>
 {/* Owner (2026-12-31): "look at Elle, she has a picture, a background of her two faces... and
     then behind that, she has the photo of her" — a soft duotone echo of the same real photo,
     mirrored and set back, behind the crisp foreground cutout. Same photo, no second asset
     needed; the duotone uses this page's own established pink palette (ms-halo/ms-petals), not a
     clashing new color, and stays static — no oscillating motion, matching the owner's "lifting
     only" rule. */}
 <img className="may-person-echo" aria-hidden="true" src={mayStoryFigure(photo)} alt=""/>
 <img className="may-person" src={mayStoryFigure(photo)} alt=""/>
 <div aria-hidden="true" className="ms-sticker"><img src="/templates/maylecor/may-portrait-cutout.png" alt="" loading="lazy" decoding="async"/></div>
 <div aria-hidden="true" className="ms-flock"><Flamingo/><Flamingo/></div>
 <div className="ms-record" aria-hidden="true"><i/></div>
 <div aria-hidden="true" className="ms-petals">{[0,1,2].map(i=><div key={i}><i/><i/></div>)}</div>
 <div className="may-sign"><h1>{logo?<img src={logo} alt={name}/>:name}</h1>
 <nav aria-label="Artist pages">{links.map(([slug,label])=><a key={slug} href={base+"/"+slug} className="may-illustrated-link"><MayNavArt slug={slug}/><span>{label}</span><span className="may-nav-pop" aria-hidden="true"><MayNavArt slug={slug}/><b>{label}</b><small>{slug==="music"?"Listening room":slug==="videos"?"Film archive":slug==="photos"?"Photo album":"Meet the artist"}</small></span></a>)}</nav></div>
 </section>
}
/** Original small editorial illustrations; labels remain visible and accessible. */
function MayNavArt({slug}:{slug:string}){
 return <svg aria-hidden="true" viewBox="0 0 48 48" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
 {slug==="music"?<><circle cx="24" cy="24" r="19" fill="#f9a6c8"/><circle cx="24" cy="24" r="13"/><circle cx="24" cy="24" r="5" fill="#fff4e9"/><path d="M12 19a13 13 0 0 1 7-7M29 36a13 13 0 0 0 7-7"/></>:slug==="videos"?<><rect x="6" y="16" width="36" height="25" rx="3" fill="#f9a6c8"/><path d="m6 16 35-8-2-7-35 8z" fill="#fff4e9"/><path d="m12 7 6 6m6-9 6 6m6-9 5 5"/><path d="m20 22 11 7-11 7z" fill="#fff4e9"/></>:slug==="photos"?<><rect x="5" y="9" width="38" height="30" rx="5" fill="#f9a6c8"/><path d="m15 9 3-5h12l3 5" fill="#fff4e9"/><circle cx="24" cy="24" r="10" fill="#fff4e9"/><circle cx="24" cy="24" r="5"/><path d="M34 15h4"/></>:<><path d="M8 7h32v34H8z" fill="#fff4e9"/><path d="M24 30C4 17 18 9 24 19c6-10 20-2 0 11Z" fill="#f9a6c8"/><path d="M15 35h18"/></>}
 </svg>
}
/** Original vector flamingo for May's World (drawn for Kebu, not reference art). */
function Flamingo(){
 return <div className="ms-flamingo"><svg viewBox="0 0 60 100" role="presentation">
 <g className="leg-a"><path d="M27 58 L25 96 L18 98" fill="none" stroke="#c2185b" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/></g>
 <g className="leg-b"><path d="M33 58 L35 80 L29 84 L36 96 L42 97" fill="none" stroke="#c2185b" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/></g>
 <ellipse cx="30" cy="50" rx="17" ry="11" fill="#ff7eb3"/>
 <path d="M17 47 Q30 38 45 46 Q36 56 20 54 Z" fill="#ff5c9d"/>
 <path d="M46 50 L57 46 L52 54 Z" fill="#ff5c9d"/>
 <g className="neck"><path d="M40 44 C52 30 30 26 36 12" fill="none" stroke="#ff7eb3" strokeWidth="5" strokeLinecap="round"/>
 <circle cx="37" cy="11" r="5.5" fill="#ff8fbd"/>
 <path d="M41 10 Q49 12 46 19 Q44 15 41 14 Z" fill="#2b1022"/>
 <path d="M41 10 Q46 10.5 47 14" fill="none" stroke="#fff4f8" strokeWidth="1.2"/>
 <circle cx="37.5" cy="9.5" r="1.1" fill="#2b1022"/></g>
 </svg></div>
}
export function ArtistArchive({press,base,definition}:{press:boolean;base:string;definition:WebsiteDefinition}){
 const intro=definition?.pages.find(p=>p.slug==="about")?.sections.find(s=>s.type==="text"&&!s.props.hidden);
 const house="https://ndaoan-house.genial-wasp-1417.chatgpt.site/";
 const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "") || "https://alkebulan-platform.vercel.app";
 if(press)return <section className="may-desk">
 <div><small>MAY LÈCOR　 /　 MEDIA</small><h1>Press desk</h1>
 <p>{String(intro?.props.body??"")}</p>
 <a href={base+"/about"}>Read May’s story ↗</a></div>
 <div className="may-pass"><small>PRESS PASS　 /　 ACCESS REQUIRED</small>
 <h2>Media kit</h2><p>Biography, cover artwork and photography. Sign in to request access. Once approved, return to download your kit.</p>
 <a href={appUrl + "/may-press"}>Open the press desk →</a>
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