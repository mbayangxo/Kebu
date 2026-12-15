"use client";
/* eslint-disable @next/next/no-img-element */
import {useRef,useState} from "react";
import "./label-flight.css";
export function LabelFlight(){
 const [open,setOpen]=useState(false);
 const boardingOrigin=useRef<HTMLButtonElement>(null);
 const root=useRef<HTMLDivElement>(null);
 function board(next:boolean){
  setOpen(next);
  requestAnimationFrame(()=>{
   if(next) root.current?.querySelector<HTMLAnchorElement>("#ticket a")?.focus();
   else boardingOrigin.current?.focus();
  });
 }
 return <div ref={root} className={open?"kd-flight board":"kd-flight"} onKeyDown={e=>{if(open&&e.key==="Escape")board(false)}}>

<header><b>K↗　 DIRECTION</b><nav><a href="#departures">Artists</a><a href="https://www.k-direction.com/about">Label</a><a href="https://www.k-direction.com/contact">Contact ↗</a></nav></header>
<main><div id="window"><img src="/templates/maylecor/portrait.jpg" alt="May Lècor"/></div>
<svg id="flight" viewBox="0 0 800 420" aria-hidden="true"><path d="M10 390 Q555 400 752 38" fill="none" stroke="#3655a7" strokeDasharray="6 9" strokeWidth="2"/><path id="plane" fill="#102f94" d="M35 0Q32-5 23-5H7L-8-34H-15L-9-5H-25L-32-15H-36L-33 0L-36 15H-32L-25 5H-9L-15 34H-8L7 5H23Q32 5 35 0"/></svg>
<section id="start"><small>K-Direction Airlines　 /　 KD001</small><h1>Taking<br/><i>flight.</i></h1><button aria-controls="ticket" aria-expanded={open} onClick={event=>{boardingOrigin.current=event.currentTarget;board(true)}}>Board with May Lècor　↗</button></section>
<section id="ticket"><small>Boarding pass　 /　 KD001</small><h2>May Lècor</h2><p>New York → Dakar<br/>Artist introduction　 ·　 K-Direction</p><hr/><a className="cta" href="#artist-feature">Explore May’s artist profile ↓</a><button onClick={()=>board(false)}>Back</button></section></main>
<div id="departures"><small>Departures　 /　 Artist roster</small>
<button aria-controls="ticket" aria-expanded={open} onClick={event=>{boardingOrigin.current=event.currentTarget;board(true)}}><span>KD001　 May Lècor</span><span>New York → Dakar</span><span>Board ↗</span></button>
<a href="mailto:Bookings@k-direction.com">Booking enquiries ↗</a></div>
<section id="artist-feature" aria-labelledby="artist-feature-title">
  <figure><img src="/templates/maylecor/press-photoshoot.png" alt="May Lècor in a pink dress against a wall of roses" loading="lazy" /><figcaption>May Lècor · Press photography</figcaption></figure>
  <div><p className="kd-artist-kicker">K Direction artist roster</p><h2 id="artist-feature-title">May Lècor</h2>
  <p>A New York African love story. May Lècor brings her West African roots and New York upbringing into her music and visual work.</p>
  <nav aria-label="May Lècor artist links"><a href="https://www.maylecor.com/music">Music ↗</a><a href="https://www.maylecor.com/press">Press ↗</a><a href="mailto:Bookings@k-direction.com">Book May ↗</a></nav></div>
</section><footer><span>Independent record label</span><a href="https://www.maylecor.com/updates">Artist news →</a></footer>
</div>
}
