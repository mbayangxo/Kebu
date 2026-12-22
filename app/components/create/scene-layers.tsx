"use client";
/* eslint-disable @next/next/no-img-element */
import {useState} from "react";
import {pose,stickerInk,splitTitle,maskClipPath,triggerTarget,type Track} from "../../../lib/create/scene-tracks";

export function destination(url:string|undefined,base:string){
 if(!url||/[\s\\]/.test(url))return;
 if(/^https:\/\//i.test(url)||url.startsWith("#"))return url;
 if(/^\/(?!\/)/.test(url))return base.replace(/\/$/,"")+url;
}

export function Layers({tracks,at,base,editor}:{tracks:Track[];at:number;base:string;editor?:boolean}){
 const [active,setActive]=useState<{index:number;at:number;hover:boolean;target:number}|null>(null);
 // Resume scroll control as soon as the timeline moves.
 if(active && (active.at!==at || !tracks[active.index]?.trigger)) setActive(null);
 const activeIndex=active?.index??null;
 const target=active?active.target:at;
 return <>{tracks.map((t,i)=>{
   const pressed=active?.index===i;
   // Keep the control under the pointer so a hover cannot oscillate or hide its own exit.
   const f=pose(t.frames,pressed?at:target);
   if(f.opacity<1)return null;
   const url=destination(t.url,base);
   const style={left:f.x+"%",top:f.y+"%",opacity:f.opacity/100,transform:"translate(-50%,-50%) rotate("+f.rotation+"deg) scale("+f.scale+")",
     ...(t.mask?{clipPath:maskClipPath(t.mask.shape,f.maskReveal)}:{})};
   if(t.kind==="link")return url&&t.label?<a key={i} className="ks-pin" style={style} href={url} onClick={e=>{if(editor)e.preventDefault()}}>{t.label}</a>:null;
   const raw=t.kind==="text"?(t.reveal&&!t.trigger?<Title track={t} at={target}/>:t.label):destination(t.url,"")&&!t.url.startsWith("#")?<img loading="lazy" decoding="async" src={t.url} alt={t.label}/>:null;
   if(!raw)return null;
   const content=t.sticker&&t.kind==="text"?<span className={"ks-badge ks-badge-"+t.sticker.shape}
     style={{backgroundColor:t.sticker.fill,color:stickerInk(t.sticker.fill)}}>{raw}</span>:raw;
   if(!t.trigger)return <span key={i} className="ks-layer" style={style}>{content}</span>;
   const trigger=t.trigger;
   // A locked trigger (an unmet condition with nowhere to branch to) renders
   // but never acts — visible, accessible, honestly disabled, not hidden.
   const locked=triggerTarget(tracks,trigger,activeIndex)===null;
   function activate(hover:boolean){
     if(!hover&&pressed&&!active?.hover){setActive(null);return}
     const resolved=triggerTarget(tracks,trigger,activeIndex);
     if(resolved===null)return;
     setActive({index:i,at,hover,target:resolved});
     // A second trigger action alongside the scene jump above: once resolved
     // (unconditional, or its condition is actually met), also navigate.
     // Only for a real click, and never in the Builder's own preview, where
     // a trigger's job is to demonstrate the jump, not leave the canvas.
     if(!hover&&!editor&&trigger.open){
       const dest=destination(trigger.open,base);
       if(dest)window.location.href=dest;
     }
   }
   return <button key={i} type="button" className="ks-layer ks-trigger" style={style} disabled={locked&&!pressed}
     aria-label={t.label.trim()||"Activate layer "+(i+1)} aria-pressed={pressed}
     onPointerEnter={e=>{if(trigger.on==="hover"&&e.pointerType==="mouse"&&!pressed)activate(true)}}
     onPointerLeave={()=>setActive(prev=>prev?.index===i&&prev.hover?null:prev)}
     onClick={()=>activate(false)}
     onKeyDown={e=>{if(e.key==="Escape"){e.stopPropagation();setActive(null)}}}>
     {content}
   </button>;
 })}</>;
}

function Title({track,at}:{track:Track;at:number}){
 const parts=splitTitle(track.label,track.reveal??"words");
 return <><span className="ks-readable">{track.label}</span><span aria-hidden="true">
 {parts.map((part,i)=>{
   if(!part.trim())return part;
   const u=Math.min(1,Math.max(0,(at-30*i/Math.max(1,parts.length-1))/24));
   return <span className="ks-unit" key={i} style={{display:"inline-block",opacity:u,transform:"translateY("+(1-u)*.7+"em)"}}>{part}</span>;
 })}
 </span></>;
}
