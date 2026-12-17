"use client";
/* eslint-disable @next/next/no-img-element */
import {useState} from "react";
import {pose, type Track, type Frame} from "../../../lib/create/scene-tracks";
import {Layers} from "./scene-studio";
import {AssetUrlPicker} from "./asset-url-picker";

const start:Frame={at:0,x:50,y:40,rotation:0,scale:1,opacity:100,ease:"smooth"};
const controls = [
 ["x","Across (%)",0,100,1],["y","Down (%)",0,100,1],
 ["rotation","Rotation (°)",-720,720,1],["scale","Scale",.1,4,.05],
 ["opacity","Opacity (%)",0,100,1]
] as const;

export function TrackEditor({src,tracks=[],save,projectId}:{src?:string;tracks?:Track[];save:(tracks:Track[])=>void;projectId?:string}){
 const [at,seek]=useState(0);
 const [selected,select]=useState(0);
 const index=Math.min(selected,tracks.length-1);
 const track=tracks[index];
 const frame=track && pose(track.frames,at);
 const exists=track?.frames.some(f=>f.at===at);
 function change(patch:Partial<Track>){
   save(tracks.map((t,i)=>i===index?{...t,...patch}:t));
 }
 function key(patch:Partial<Frame>){
   const frames=track.frames.filter(f=>f.at!==at);
   change({frames:[...frames,{...frame,...patch,at}].sort((a,b)=>a.at-b.at)});
 }
 return <details className="my-3 rounded-xl border p-3 text-xs">
 <summary className="cursor-pointer font-semibold">Layer timeline · {tracks.length}/8</summary>
 <div className="ks-shot-preview">
 {src&&<img alt="" src={src} style={{width:"100%",height:"100%",objectFit:"cover"}}/>}
 <Layers tracks={tracks} at={at} base="" editor/>
 </div>
 <label>Scene progress · {at}%<input className="block w-full" type="range" min="0" max="100" value={at} onChange={e=>seek(+e.target.value)}/></label>
 <p>Use Scroll navigation for playback. Other modes show the final frame.</p>
 <div className="flex flex-wrap gap-2 my-2">
 {(["image","text","link"] as const).map(kind=><button type="button" className="rounded border p-2" key={kind} disabled={tracks.length>=8} onClick={()=>{
   select(tracks.length);seek(0);
   save([...tracks,{kind,label:kind==="link"?"Explore":kind==="text"?"Headline":"",url:"",frames:[{...start}]}]);
 }}>+ {kind}</button>)}</div>
 {track&&<>
 <select className="w-full border p-2" aria-label="Active layer" value={index} onChange={e=>select(+e.target.value)}>
 {tracks.map((t,i)=><option key={i} value={i}>{i+1} · {t.kind} {t.label}</option>)}</select>
 <label>{track.kind==="image"?"Alternative text":"Label"}<input className="block w-full border p-2" maxLength={80} value={track.label} onChange={e=>change({label:e.target.value})}/></label>
 {track.kind==="link"&&<label>Destination<input className="block w-full border p-2" maxLength={500} placeholder="https://… or /path" value={track.url} onChange={e=>change({url:e.target.value})}/></label>}
 {track.kind==="image"&&<AssetUrlPicker projectId={projectId} label="Cutout" value={track.url} onChange={url=>change({url})}/>}
 <div className="my-2 flex flex-wrap gap-2">{track.frames.map(f=><button type="button" className="rounded border p-1" key={f.at} aria-pressed={at===f.at} onClick={()=>seek(f.at)}>◆ {f.at}%</button>)}</div>
 <button type="button" disabled={exists?track.frames.length===1:track.frames.length>=20} onClick={()=>exists?change({frames:track.frames.filter(f=>f.at!==at)}):key({})}>{exists?"Remove":"Add"} keyframe at {at}%</button>
 <fieldset disabled={!exists&&track.frames.length>=20}>
 {controls.map(([prop,label,min,max,step])=><label className="block mt-2" key={prop}>{label} · {Number(frame[prop].toFixed(2))}
 <input className="block w-full" type="range" min={min} max={max} step={step} value={frame[prop]} onChange={e=>key({[prop]:+e.target.value})}/></label>)}
 <label>Motion to next frame<select className="block w-full border p-2" value={frame.ease} onChange={e=>key({ease:e.target.value as Frame["ease"]})}>{["linear","smooth","in","out","hold"].map(v=><option key={v}>{v}</option>)}</select></label>
 </fieldset>
 <button type="button" className="mt-3 underline" onClick={()=>save(tracks.filter((_,i)=>i!==index))}>Remove layer</button>
 </>}
 </details>
}
