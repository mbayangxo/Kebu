"use client";
/* eslint-disable @next/next/no-img-element */
import {useState} from "react";
import {pose,type Track} from "../../../lib/create/scene-tracks";

export function destination(url:string|undefined,base:string){
 if(!url||/[\s\\]/.test(url))return;
 if(/^https:\/\//i.test(url)||url.startsWith("#"))return url;
 if(/^\/(?!\/)/.test(url))return base.replace(/\/$/,"")+url;
}

export function Layers({tracks,at,base,editor}:{tracks:Track[];at:number;base:string;editor?:boolean}){
 const [active,setActive]=useState<{index:number;at:number;hover:boolean}|null>(null);
 // Resume scroll control as soon as the timeline moves.
 if(active && (active.at!==at || !tracks[active.index]?.trigger)) setActive(null);
 const target=active ? tracks[active.index]?.trigger?.goto ?? at : at;
 return <>{tracks.map((t,i)=>{
   const pressed=active?.index===i;
   // Keep the control under the pointer so a hover cannot oscillate or hide its own exit.
   const f=pose(t.frames,pressed?at:target);
   if(f.opacity<1)return null;
   const url=destination(t.url,base);
   const style={left:f.x+"%",top:f.y+"%",opacity:f.opacity/100,transform:"translate(-50%,-50%) rotate("+f.rotation+"deg) scale("+f.scale+")"};
   if(t.kind==="link")return url&&t.label?<a key={i} className="ks-pin" style={style} href={url} onClick={e=>{if(editor)e.preventDefault()}}>{t.label}</a>:null;
   const content=t.kind==="text"?t.label:destination(t.url,"")&&!t.url.startsWith("#")?<img src={t.url} alt={t.label}/>:null;
   if(!content)return null;
   if(!t.trigger)return <span key={i} className="ks-layer" style={style}>{content}</span>;
   return <button key={i} type="button" className="ks-layer ks-trigger" style={style}
     aria-label={t.label.trim()||"Activate layer "+(i+1)} aria-pressed={pressed}
     onPointerEnter={e=>{if(t.trigger?.on==="hover"&&e.pointerType==="mouse"&&!pressed)setActive({index:i,at,hover:true})}}
     onPointerLeave={()=>setActive(prev=>prev?.index===i&&prev.hover?null:prev)}
     onClick={()=>setActive(prev=>prev?.index===i&&!prev.hover?null:{index:i,at,hover:false})}
     onKeyDown={e=>{if(e.key==="Escape"){e.stopPropagation();setActive(null)}}}>
     {content}
   </button>;
 })}</>;
}
