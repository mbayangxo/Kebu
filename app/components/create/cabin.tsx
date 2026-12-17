"use client";
import {useRef,useState} from "react";
export function Cabin(){
 const dialog=useRef<HTMLDialogElement>(null);
 const [stop,set]=useState(0);
 const trigger=useRef<HTMLButtonElement>(null);
 const views=[
 ["Cabin","Welcome aboard","Choose a stop to explore K Direction.","",""],
 ["The label","K Direction","Independent music from New York to Dakar. Meet the label behind the artists.","About the label","https://www.k-direction.com/about"],
 ["Artists","May Lècor","New York → Dakar    /    KD001","Enter May’s world","https://www.maylecor.com/"],
 ["Contact","Get in touch","Bookings, press and partnerships.","Contact the team","https://www.k-direction.com/contact"]
 ];
 const v=views[stop];
 return <><button ref={trigger} type="button" aria-haspopup="dialog" onClick={()=>{set(0);dialog.current?.showModal()}}> Enter the cabin　↗</button>
 <dialog className="kd-cabin" ref={dialog} onClose={()=>trigger.current?.focus()} aria-label="Explore the K Direction cabin">
 <div className="kd-view" data-stop={stop}/>
 <div className="kd-cabin-progress" aria-hidden="true">{views.map(([title],i)=><span key={title} data-active={i===stop}/>)}</div>
 <div className="kd-row"><strong>K ↗　 DIRECTION　 /　 KD001</strong><button type="button" onClick={()=>dialog.current?.close()}>Exit ✕</button></div>
 <div className="kd-console">
 <div key={stop} aria-live="polite"><h2>{v[1]}</h2><p>{v[2]}</p>
 {v[4]&&<a href={v[4]}>{v[3]} ↗</a>}</div>
 <div className="kd-cabin-controls"><button type="button" disabled={stop===0} onClick={()=>set(s=>Math.max(0,s-1))}>← Previous</button><span>0{stop+1} / 0{views.length}</span><button type="button" disabled={stop===views.length-1} onClick={()=>set(s=>Math.min(views.length-1,s+1))}>Next →</button></div>
 <nav aria-label="Cabin destinations">{views.map(([title],i)=><button key={title} type="button" aria-pressed={i===stop} onClick={()=>set(i)}>{title}</button>)}</nav>
 </div></dialog></>
}