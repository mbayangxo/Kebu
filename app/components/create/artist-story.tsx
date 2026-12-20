"use client";
/* eslint-disable @next/next/no-img-element */
import {useEffect,useRef} from "react";
import "./artist-story.css";

export type StoryEntry={src:string;alt?:string;href?:string;copy?:string};
export function ArtistStory({name,photo,logo,figure,subtitle,entries}:{
 name:string;photo:string;logo?:string;figure?:string;subtitle:string;entries:StoryEntry[];
}){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const el=ref.current;
  if(!el)return;
  const query=matchMedia("(prefers-reduced-motion: reduce)");
  const stage=el.firstElementChild as HTMLElement;
  const scenes=Array.from(el.querySelectorAll("section"));
  let raf=0;
  function draw(){
   raf=0;
   if(!el)return;
   const stacked=getComputedStyle(stage).position!=="sticky";
   const length=Math.max(1,el.offsetHeight-stage.offsetHeight);
   const p=Math.min(1,Math.max(0,-el.getBoundingClientRect().top/length))*(scenes.length-.04);
   const ramp=(x:number)=>{const t=Math.min(1,Math.max(0,x));return t*t*(3-2*t)};
   el.style.setProperty("--exit",String(stacked?0:ramp((p-.1)/.68)));
   const activeScene = Math.min(scenes.length - 1, Math.max(0, Math.floor(p - 0.25)));
   scenes.forEach((scene,i)=>{
    const progress=stacked?1:ramp((p-i+.12)/.74);
    scene.style.setProperty("--in",String(i===0?1:progress));
    scene.style.setProperty("--out",String(stacked?0:ramp((p-i-.9)/.84)));
    scene.inert=!stacked && i!==activeScene;
   });
  }
  const queue=()=>{if(!raf)raf=requestAnimationFrame(draw)};
  draw();
  window.addEventListener("scroll",queue,true);
  window.addEventListener("resize",queue);
  query.addEventListener("change",queue);
  return ()=>{cancelAnimationFrame(raf);window.removeEventListener("scroll",queue,true);window.removeEventListener("resize",queue);query.removeEventListener("change",queue)};
 },[entries.length]);
 return <div ref={ref} className="ml-story" style={{"--length":entries.length+2} as React.CSSProperties}>
  <div className="ml-stage">
   <section className="ml-cover">
    <div className="ml-clouds"/>
    <svg viewBox="0 0 1200 300" preserveAspectRatio="none" aria-hidden="true">
    {Array.from({length:50},(_,i)=>{
     const h=42+(i*73)%152;
     return <path key={i} d={`M${i*25} 300v-${h}h5v-12h5v-${i%7===0?65:5}h3v${i%7===0?65:5}h6v12h7V300Z`} fill={["#50647e","#94a3b4","#384657"][i%3]}/>;
    })}</svg>
    <div className="ml-figure"><img src={figure||photo} alt={name}/></div>
    <h1 tabIndex={-1}>{logo?<img src={logo} alt={name}/>:name}</h1>
    <strong>{subtitle}</strong><small>01　 /　 SCROLL ↓</small>
   </section>
   {entries.map((entry,i)=><section key={i} className={["ml-bio","ml-split","ml-paper","ml-book","ml-finale"][i%5]}>
    <div className="ml-stage-layer" aria-hidden="true"><img src={figure||photo} alt="" loading="lazy"/></div>
    <div className="ml-print"><img src={entry.src||photo} alt="" loading={i>0?"lazy":"eager"}/></div>
    <div className="ml-copy">
     <small>0{i+2}　 /　 {name}</small>
     <h2>{entry.alt}</h2>
     {entry.copy&&<p>{entry.copy}</p>}
     {entry.href&&<a href={entry.href}>{entry.href === "/music" ? "Open the listening room" : entry.alt ? `Explore ${entry.alt}` : "Explore"} ↗</a>}
     {i===entries.length-1&&<button className="ml-replay" onClick={()=>{
      ref.current?.scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
      ref.current?.querySelector("h1")?.focus({preventScroll:true});
     }}>Back to the opening ↑</button>}
    </div>
   </section>)}
  </div>
 </div>
}
