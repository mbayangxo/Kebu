"use client";
/* eslint-disable @next/next/no-img-element */
import {useState,useRef} from "react";
import type {StoryEntry} from "./artist-story";
import "./interactive-gallery.css";

type Slide=StoryEntry & {group?:string;videoSrc?:string};
function safe(url?:string){
 return url && /^(https:\/\/|\/(?![\/\\])|#)/i.test(url) ? url : undefined;
}
function GalleryMedia({item}:{item:Slide}){
 const video = safe(item.videoSrc);
 if(video && !video.startsWith("#")) {
   return <video controls playsInline preload="none" poster={item.src} src={video} aria-label={item.alt || "Gallery video"}>
     <a href={video}>Open video</a>
   </video>;
 }
 return <img loading="lazy" decoding="async" src={item.src} alt={item.alt||""}/>;
}
function Card({item,index}:{item:Slide;index:number}){
 const start=useRef<number[]>([]);
 const drag=useRef(false);
 const detail=useRef<HTMLDialogElement>(null);
 const [open,setOpen]=useState(false);
 const trigger=useRef<HTMLButtonElement>(null);
 function move(el:HTMLButtonElement,x:number,y:number){
   const area=el.parentElement!;
   area.querySelectorAll<HTMLButtonElement>(".ig-card").forEach(card=>card.style.zIndex=card===el?"5":"1");
   el.style.left=Math.max(0,Math.min(x,area.clientWidth-el.offsetWidth))+"px";
   el.style.top=Math.max(0,Math.min(y,area.clientHeight-el.offsetHeight))+"px";
 }
 return <>
 <button ref={trigger} type="button" aria-haspopup="dialog" className="ig-card" style={{left:(index===2?45:4+index*26)+"%",top:(index===2?51:index===1?24:4)+"%"}}
 onPointerDown={e=>{
   const el=e.currentTarget;
   if(e.button!==0)return;
   el.setPointerCapture(e.pointerId);
   el.focus({preventScroll:true});
   start.current=[e.clientX,e.clientY,el.offsetLeft,el.offsetTop];drag.current=false;
 }}
 onPointerCancel={()=>{drag.current=true}} onPointerMove={e=>{
   if(!e.currentTarget.hasPointerCapture(e.pointerId))return;
   const [a,b,x,y]=start.current;
   if(Math.hypot(e.clientX-a,e.clientY-b)<5)return;
   drag.current=true;move(e.currentTarget,x+e.clientX-a,y+e.clientY-b);
 }}
 onKeyDown={e=>{
   const i=["ArrowUp","ArrowRight","ArrowDown","ArrowLeft"].indexOf(e.key);
   if(i<0)return;
   e.preventDefault();const el=e.currentTarget;
   move(el,el.offsetLeft+[0,16,0,-16][i],el.offsetTop+[-16,0,16,0][i]);
 }}
 onClick={e=>{if(!drag.current||!e.detail){setOpen(true);detail.current?.showModal()}}}>
 <img loading="lazy" decoding="async" src={item.src} alt=""/>{item.alt||"Project "+(index+1)}
 </button>
 <dialog ref={detail} aria-label={item.alt||"Project details"} onClose={event=>{setOpen(false);event.currentTarget.querySelector("video")?.pause();trigger.current?.focus({preventScroll:true})}}><button type="button" onClick={()=>detail.current?.close()}>Close ×</button>
 <h3>{item.alt}</h3>{open&&<GalleryMedia item={item}/>}<p>{item.copy}</p>
 {item.href&&<a href={item.href}>View project ↗</a>}</dialog></>;
}
function Catalogue({heading,slides}:{heading?:string;slides:Slide[]}){
 const [query,search]=useState("");
 const [category,choose]=useState("");
 const [selected,select]=useState(0);
 const [powered,setPowered]=useState(true);
 const matches=slides.map((item,id)=>({item,id})).filter(({item})=>
 (!category||item.group===category)&&[item.alt,item.copy,item.group].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
 const focus=matches.find(x=>x.id===selected)||matches[0];
 function tune(delta:number){
 const at=matches.findIndex(x=>x.id===focus?.id);
 if(matches.length)select(matches[(at+delta+matches.length)%matches.length].id)
 }
 const stage=useRef<HTMLDivElement>(null);
 return <div className="film-index">
 <div className="film-head"><h2>{heading||"Films"}</h2>
 <input aria-label="Search films" type="search" placeholder="Find a film or artist" value={query} onChange={e=>search(e.target.value)}/></div>
 <nav aria-label="Film categories">{Array.from(new Set(["",...slides.map(x=>x.group||"")])).map(g=>
 <button type="button" key={g} aria-pressed={category===g} onClick={()=>choose(g)}>{g||"All films"}</button>)}</nav>
 {focus?<div ref={stage} tabIndex={-1} className="film-stage">
 <div className="nh-set" data-powered={powered}><div className="nh-glass" key={focus.id}>{powered?<GalleryMedia item={focus.item}/>:<div className="nh-off" role="status">Television off</div>}</div>
 <div className="nh-panel"><span>{powered?"CH "+String(focus.id+1).padStart(2,"0"):"STANDBY"}</span><button type="button" aria-label="Television power" aria-pressed={powered} onClick={()=>setPowered(p=>!p)}>⏻</button>
 <button disabled={!powered||matches.length<2} type="button" aria-label="Previous channel" onClick={()=>tune(-1)}>−</button><button disabled={matches.length<2} type="button" aria-label="Next channel" onClick={()=>tune(1)}>+</button><i/></div></div><article key={focus.id} aria-live="polite">
 <small>{focus.item.group}　/　{String(focus.id+1).padStart(2,"0")}</small>
 <h3>{focus.item.alt||"Untitled"}</h3><p>{focus.item.copy}</p>
 {focus.item.href&&<a href={focus.item.href}>{focus.item.videoSrc?"More details ↗":"Watch in screening room ↗"}</a>}
 </article></div>:<p>No films match. <button type="button" onClick={()=>{search("");choose("")}}>Clear filters</button></p>}
 <p role="status">{matches.length} {matches.length===1?"film":"films"}</p>
 <div className="film-shelf">{matches.map(({item,id})=><button key={id} type="button" aria-pressed={id===focus?.id}
 onClick={()=>{select(id);requestAnimationFrame(()=>{stage.current?.focus({preventScroll:true});stage.current?.scrollIntoView({block:"center"})})}}>
 <img src={item.src} loading="lazy" alt=""/><small>{String(id+1).padStart(2,"0")}　/　{item.group}</small>
 <strong>{item.alt||"Untitled"}</strong></button>)}</div></div>
}
export function InteractiveGallery({layout,heading,items}:{layout:string;heading?:string;items:Slide[]}){
 const [index,set]=useState(0);
 const [paused,pause]=useState(false);
 const [open,toggle]=useState(false);
 const [group,filter]=useState("");
 const [reset,refresh]=useState(0);
 const [list,setList]=useState(false);
 const slides=items.filter(i=>safe(i.src)&&!i.src.startsWith("#")).map(i=>({...i,href:safe(i.href)}));
 if(!slides.length)return null;
 if(layout==="cinema")return <Catalogue heading={heading} slides={slides}/>;
 const n=index%slides.length;
 const slide=slides[n];
 if(layout==="scroll-story")return <div className="ig ig-chapters"><h2>{heading}</h2>
 {slides.map((item,i)=><article key={i}><div className="ig-chapter-media"><GalleryMedia item={item}/></div>
 <div><h3>{item.alt}</h3><p>{item.copy}</p>{item.href&&<a href={item.href}>Explore ↗</a>}</div></article>)}</div>;
 const buttons=slides.length>1&&<nav>{[-1,1].map(d=><button type="button" key={d} onClick={()=>{set((n+d+slides.length)%slides.length);toggle(false)}}>{d===1?"Next →":"← Previous"}</button>)}</nav>;
 if(layout==="campaign-wall"){
  const cards=slides.filter(i=>!group||i.group===group);
  return <div className="ig ig-wall"><h2>{heading}</h2><nav>
  {Array.from(new Set(["",...slides.map(i=>i.group||"")])).map(g=><button type="button" key={g} aria-pressed={group===g} onClick={()=>filter(g)}>{g||"All"}</button>)}
  <button type="button" aria-pressed={list} onClick={()=>setList(!list)}>{list?"Drag view":"Index view"}</button>
  {!list&&<button type="button" onClick={()=>refresh(reset+1)}>Reset</button>}</nav>
  <p className="ig-wall-count" role="status">{cards.length} {cards.length===1?"project":"projects"}</p>
  {list?<>{!cards.length&&<p>No projects in this category.</p>}<div className="ig-index">{cards.map((item,i)=><article key={i}><GalleryMedia item={item}/><div><small>{item.group}</small><h3>{item.alt}</h3><p>{item.copy}</p>{item.href&&<a href={item.href}>Open project ↗</a>}</div></article>)}</div></>:<>
  <p>Drag or use arrow keys. Select a card for details.</p>
  {!cards.length&&<p>No projects in this category.</p>}<div key={group+":"+reset}>{Array.from({length:Math.ceil(cards.length/3)},(_,row)=><div key={row} className="ig-row">
  {cards.slice(row*3,row*3+3).map((item,i)=><Card key={i} item={item} index={i}/>)}</div>)}</div></>}</div>
 }
 const tv=layout==="television";
 return <div className={"ig ig-"+layout}>
 <h2>{heading}</h2>
 <div className="ig-view" key={n}><GalleryMedia item={slide}/>
 {tv&&!paused&&<div className="ig-static"/>}</div>
 <div aria-live="polite"><small>{tv?"CH":"Item"} {String(n+1).padStart(2,"0")}</small><h3>{slide.alt}</h3>
 {(tv||open)&&<><p>{slide.copy}</p>{slide.href&&<a href={slide.href}>Explore ↗</a>}</>}</div>
 {tv?<button type="button" onClick={()=>pause(!paused)}>{paused?"Enable static":"Disable static"}</button>:<button type="button" aria-expanded={open} onClick={()=>toggle(!open)}>{open?"Back":"View details"}</button>}
 {buttons}</div>
}
