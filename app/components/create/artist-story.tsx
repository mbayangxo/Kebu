"use client";
import { useEffect, useRef } from "react";
import "./artist-story.css";

export function ArtistStory({photo,logo,base="",name="May Lècor",motion=true}:{
  photo:string;logo:string;base?:string;name?:string;motion?:boolean;
}) {
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const el=ref.current;
    if(!el||!motion)return;
    const mq=matchMedia("(prefers-reduced-motion: reduce)");
    let frame=0;
    const draw=()=>{
      frame=0;
      const p=Math.max(0,Math.min(1,-el.getBoundingClientRect().top/Math.max(1,el.offsetHeight-window.innerHeight)));
      const stacked=getComputedStyle(el.firstElementChild!).position!=="sticky";
      el.querySelectorAll("section").forEach((section,i)=>{
        section.inert=!stacked && i!==(p<.38?0:p<.75?1:2);
      });
      for(const [key,start,end] of [["exit",0,.24],["rise",.25,.49],["turn",.61,.88]] as const){
        const x=Math.min(1,Math.max(0,(p-start)/(end-start)));
        el.style.setProperty("--"+key,String(x*x*(3-2*x)));
      }
    };
    const queue=()=>{if(!frame)frame=requestAnimationFrame(draw)};
    draw();
    window.addEventListener("scroll",queue,{passive:true});
    window.addEventListener("resize",queue);
    mq.addEventListener("change",queue);
    return ()=>{cancelAnimationFrame(frame);window.removeEventListener("scroll",queue);window.removeEventListener("resize",queue);mq.removeEventListener("change",queue)};
  },[motion]);
  return <div className="ml-story" data-still={!motion} ref={ref}>
    <div className="ml-stage">
      <section className="ml-cover">
        <svg viewBox="0 0 1200 300" preserveAspectRatio="none" aria-hidden="true">
          {Array.from({length:38},(_,i)=>{
            const h=40+(i*71)%150;
            return <path key={i} d={`M${i*33} 300v-${h}h8v-12h6v-${i%7===0?65:5}h3v${i%7===0?65:5}h7v12h12V300Z`} fill={["#b94162","#f79699","#87264c"][i%3]}/>;
          })}
        </svg>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo} alt={name} className="ml-face"/>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <h1><img src={logo} alt={name}/></h1>
        <strong>New York<br/><i>to Dakar.</i></strong>
        <small>01 / 03　 SCROLL ↓</small>
      </section>
      <section className="ml-bio">
        <div><small>02 / 03　 THE ARTIST</small><h2>Before<br/>the <i>mic.</i></h2>
        <p>At five, {name} was writing poems in New York. By eight, she was recording her songs on cassette with a karaoke machine her uncle gave her.</p>
        <a href={base+"/about"}>Read the biography ↗</a></div>
      </section>
      <section className="ml-book">
        <div><small>03 / 03　 THE NOTEBOOK</small><h2>May’s<br/><i>pages</i></h2>
        <a href={base+"/updates"}>01　Updates ↗</a>
        <a href={base+"/press"}>02　Press ↗</a>
        <a href={base+"/about"}>03　About May ↗</a></div>
      </section>
    </div>
  </div>
}
