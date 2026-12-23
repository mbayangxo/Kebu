"use client";
/* eslint-disable @next/next/no-img-element */
import {useEffect,useState} from "react";
import {pose,retime, type Track, type Frame} from "../../../lib/create/scene-tracks";
import {Layers} from "./scene-layers";
import {AssetUrlPicker} from "./asset-url-picker";

const start:Frame={at:0,x:50,y:40,rotation:0,scale:1,opacity:100,ease:"smooth"};
const controls = [
 ["x","Across (%)",0,100,1],["y","Down (%)",0,100,1],
 ["rotation","Rotation (°)",-720,720,1],["scale","Scale",.1,4,.05],
 ["opacity","Opacity (%)",0,100,1]
] as const;

export function TrackEditor({src,tracks=[],save,projectId}:{src?:string;tracks?:Track[];save:(tracks:Track[])=>void;projectId?:string}){
 const [at,seek]=useState(0);
 const [playing,play]=useState(false);
 useEffect(()=>{
   if(!playing)return;
   const timer=setInterval(()=>seek(v=>Math.min(100,v+1)),40);
   return ()=>clearInterval(timer);
 },[playing]);
 useEffect(()=>{if(at>=100)play(false)},[at]);
 const [selected,select]=useState(0);
 const index=Math.min(selected,tracks.length-1);
 const track=tracks[index];
 const frame=track && pose(track.frames,at);
 const exists=track?.frames.some(f=>f.at===at);
 const nextFrame=track?.frames.find(f=>f.at>at);
 function change(patch:Partial<Track>){
   play(false);
   // A layer saved before conditions existed has no id yet — give it one the
   // moment it's actually edited, not just from opening the editor.
   save(tracks.map((t,i)=>i===index?{...t,...(t.id?{}:{id:crypto.randomUUID()}),...patch}:t));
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
 <label>Scene progress · {at}%<input className="block w-full" type="range" min="0" max="100" value={at} onChange={e=>{play(false);seek(+e.target.value)}}/></label>
 <button className="rounded border p-2" type="button" onClick={()=>{if(at>=100)seek(0);play(!playing)}}>{playing?"Pause preview":"Play preview"}</button>
 <p>Use Scroll navigation for playback. Other modes show the final frame.</p>
 <div className="flex flex-wrap gap-2 my-2">
 {(["image","text","link"] as const).map(kind=><button type="button" className="rounded border p-2" key={kind} disabled={tracks.length>=8} onClick={()=>{
   select(tracks.length);play(false);seek(0);
   save([...tracks,{id:crypto.randomUUID(),kind,label:kind==="link"?"Explore":kind==="text"?"Headline":"",url:"",frames:[{...start}]}]);
 }}>+ {kind}</button>)}</div>
 <details>
 <summary>Animated stickers</summary>
 <div className="flex flex-wrap gap-1">
 {["🎀","🦋","✨","🌸","💿","📸","🎬","🎧","🌍","✈️","💌","🪩"].map(icon=>
 <button key={icon} type="button" className="p-2 text-xl" aria-label={"Add "+icon} disabled={tracks.length>=8} onClick={()=>{
   select(tracks.length);seek(0);play(true);
   save([...tracks,{id:crypto.randomUUID(),kind:"text",url:"",label:icon,frames:[
     {...start,x:30,y:48,rotation:-15,scale:.8},
     {...start,at:50,x:38,y:26,rotation:12,scale:1.35},
     {...start,at:100,x:46,y:38,rotation:0}
   ]}]);
 }}>{icon}</button>)}
 </div>
 <p>Stickers use your device’s emoji style. Edit the layer label to substitute your own emoji.</p>
 </details>
 {tracks.length>0&&<div className="my-3 space-y-1" aria-label="Layer timeline rows">
 {tracks.map((row,i)=><button type="button" key={i} aria-pressed={i===index} className="flex w-full items-center gap-2 rounded border px-2 py-1"
 onClick={()=>{play(false);select(i)}}>
 <span className="w-1/3 truncate text-left">{i+1} · {row.label||row.kind}</span>
 <span className="relative mx-2 block h-6 flex-1" aria-hidden="true">
 <span className="absolute inset-x-0 top-1/2 h-px bg-current opacity-30"/>
 {row.frames.map(f=><span key={f.at} style={{left:f.at+"%"}} className="absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-current"/>)}
 <span className="absolute inset-y-0 w-0.5 bg-pink-500" style={{left:at+"%"}}/>
 </span></button>)}
 </div>}
 {track&&<>
 <div className="flex flex-wrap gap-2">
 <button type="button" disabled={tracks.length>=8} onClick={()=>{
 play(false);save([...tracks,{...track,id:crypto.randomUUID()}]);select(tracks.length);
 }}>Duplicate layer</button>
 {[-1,1].map(delta=><button type="button" key={delta} disabled={!tracks[index+delta]} onClick={()=>{
 const next=tracks.slice();next[index]=tracks[index+delta];next[index+delta]=track;
 play(false);save(next);select(index+delta);
 }}>{delta<0?"Move up":"Move down"}</button>)}
 </div>
 {track.kind==="text"&&<>
 <label>Sticker style<select className="block w-full rounded border p-2" value={track.sticker?.shape??"none"} onChange={e=>{
 const shape=e.target.value;
 change({sticker:shape==="pill"||shape==="seal"||shape==="ticket"?{shape,fill:track.sticker?.fill??"#ffadd6"}:undefined});
 }}>
 <option value="none">Plain text</option><option value="pill">Pill</option><option value="ticket">Ticket</option><option value="seal">Seal</option>
 </select></label>
 {track.sticker&&<label>Sticker color<input type="color" value={track.sticker.fill} onChange={e=>change({sticker:{...track.sticker!,fill:e.target.value}})}/></label>}
 </>}
 <select className="w-full border p-2" aria-label="Active layer" value={index} onChange={e=>{play(false);select(+e.target.value)}}>
 {tracks.map((t,i)=><option key={i} value={i}>{i+1} · {t.kind} {t.label}</option>)}</select>
 <label>{track.kind==="image"?"Alternative text":"Label"}<input className="block w-full border p-2" maxLength={80} value={track.label} onChange={e=>change({label:e.target.value})}/></label>
 {track.kind==="text"&&!track.trigger&&<label>Text entrance
 <select className="block w-full border p-2" value={track.reveal??"none"} onChange={e=>change({reveal:e.target.value==="words"?"words":e.target.value==="letters"?"letters":undefined})}>
 <option value="none">Whole layer</option><option value="words">Word by word</option><option value="letters">Letter by letter</option>
 </select></label>}
 {track.kind!=="link"&&<>
 <label>Interaction<select className="block w-full border p-2" value={track.trigger?.on??"none"} onChange={e=>change({trigger:e.target.value==="none"?undefined:{on:e.target.value==="hover"?"hover":"click",goto:track.trigger?.goto??(at<50?100:0)}})}>
 <option value="none">None</option><option value="click">Click or tap</option><option value="hover">Hover or tap</option>
 </select></label>
 {track.trigger&&<><label>Show other layers at {track.trigger.goto}%
 <input className="block w-full" type="range" min="0" max="100" value={track.trigger.goto} onChange={e=>change({trigger:{...track.trigger!,goto:+e.target.value}})}/></label>
 <p>The control stays in place. Activate again or press Escape to reset. Scroll to resume the timeline.</p>
 <label>Condition<select className="block w-full border p-2" value={track.trigger.requires?.track??"none"} onChange={e=>{
   const other=e.target.value;
   change({trigger:other==="none"?{...track.trigger!,requires:undefined}:{...track.trigger!,requires:{track:other,state:track.trigger!.requires?.state??"active",otherwise:track.trigger!.requires?.otherwise}}});
 }}>
 <option value="none">Always available</option>
 {tracks.filter(o=>o.id&&o.id!==track.id).map(o=><option key={o.id} value={o.id}>Only react to "{o.label||o.kind}"</option>)}
 </select></label>
 {track.trigger.requires&&<>
 <label>Required state<select className="block w-full border p-2" value={track.trigger.requires.state} onChange={e=>change({trigger:{...track.trigger!,requires:{...track.trigger!.requires!,state:e.target.value==="inactive"?"inactive":"active"}}})}>
 <option value="active">is currently open</option><option value="inactive">is currently closed</option>
 </select></label>
 <label className="flex items-center gap-2"><input type="checkbox" checked={track.trigger.requires.otherwise!==undefined} onChange={e=>change({trigger:{...track.trigger!,requires:{...track.trigger!.requires!,otherwise:e.target.checked?(at<50?100:0):undefined}}})}/>Go somewhere else when the condition isn't met</label>
 {track.trigger.requires.otherwise!==undefined&&<label>Otherwise, go to {track.trigger.requires.otherwise}%
 <input className="block w-full" type="range" min="0" max="100" value={track.trigger.requires.otherwise} onChange={e=>change({trigger:{...track.trigger!,requires:{...track.trigger!.requires!,otherwise:+e.target.value}}})}/></label>}
 <p>{track.trigger.requires.otherwise!==undefined?"A real branch: it jumps to a different place depending on the condition.":"Locked and shown dimmed until the condition is met — nothing happens if activated early."}</p>
 </>}
 {track.trigger.on==="click"&&<label>Also open a page when activated (optional)<input className="block w-full border p-2" maxLength={500} placeholder="https://… or /path" value={track.trigger.open??""} onChange={e=>change({trigger:{...track.trigger!,open:e.target.value||undefined}})}/></label>}
 {track.trigger.open&&<p>Navigates there the moment this control actually acts — locked, it still does nothing.</p>}
 </>}
 <label>Mask<select className="block w-full border p-2" value={track.mask?.shape??"none"} onChange={e=>{
   const shape=e.target.value;
   change({mask:shape==="none"?undefined:{shape:shape as NonNullable<Track["mask"]>["shape"]}});
 }}>
 <option value="none">None (fully visible)</option>
 <option value="circle">Circle</option><option value="diamond">Diamond</option>
 <option value="rect-left">Wipe from left</option><option value="rect-right">Wipe from right</option>
 <option value="rect-up">Wipe from bottom</option><option value="rect-down">Wipe from top</option>
 </select></label>
 {track.mask&&<p>Set "Reveal" below for each keyframe — 0% hides the layer behind the mask shape, 100% shows it fully.</p>}
 </>}
 {track.kind==="link"&&<label>Destination<input className="block w-full border p-2" maxLength={500} placeholder="https://… or /path" value={track.url} onChange={e=>change({url:e.target.value})}/></label>}
 {track.kind==="image"&&<AssetUrlPicker projectId={projectId} label="Cutout" value={track.url} onChange={url=>change({url})}/>}
 <div className="my-2 flex flex-wrap gap-2">{track.frames.map(f=><button type="button" className="rounded border p-1" key={f.at} aria-pressed={at===f.at} onClick={()=>{play(false);seek(f.at)}}>◆ {f.at}%</button>)}</div>
 <button type="button" disabled={exists?track.frames.length===1:track.frames.length>=20} onClick={()=>exists?change({frames:track.frames.filter(f=>f.at!==at)}):key({})}>{exists?"Remove":"Add"} keyframe at {at}%</button>
 {exists&&<label className="block">Keyframe time · {at}%
 <input className="block w-full" type="range" min={0} max={100} value={at} onChange={e=>{
 const next=+e.target.value,frames=retime(track.frames,at,next);
 if(frames!==track.frames){change({frames});seek(next)}
 }}/></label>}
 <fieldset disabled={!exists&&track.frames.length>=20}>
 {(track.mask?[...controls,["maskReveal","Mask reveal (%)",0,100,1] as const]:controls).map(([prop,label,min,max,step])=><label className="block mt-2" key={prop}>{label} · {Number(frame[prop].toFixed(2))}
 <input className="block w-full" type="range" min={min} max={max} step={step} value={frame[prop]} onChange={e=>key({[prop]:+e.target.value})}/></label>)}
 <label>Motion to next frame<select className="block w-full border p-2" value={frame.ease} onChange={e=>key({ease:e.target.value as Frame["ease"]})}>{["linear","smooth","in","out","hold","settle","bounce"].map(v=><option key={v}>{v}</option>)}</select></label>
 {nextFrame&&<label className="flex items-center gap-2 mt-2"><input type="checkbox" checked={!!frame.curve} onChange={e=>key({curve:e.target.checked?{x:(frame.x+nextFrame.x)/2,y:(frame.y+nextFrame.y)/2}:undefined})}/>Curve toward a point on the way to the next keyframe</label>}
 {nextFrame&&frame.curve&&<>
 <label className="block mt-2">Curve point · across {Number(frame.curve.x.toFixed(2))}%<input className="block w-full" type="range" min={0} max={100} value={frame.curve.x} onChange={e=>key({curve:{...frame.curve!,x:+e.target.value}})}/></label>
 <label className="block mt-2">Curve point · down {Number(frame.curve.y.toFixed(2))}%<input className="block w-full" type="range" min={0} max={100} value={frame.curve.y} onChange={e=>key({curve:{...frame.curve!,y:+e.target.value}})}/></label>
 </>}
 </fieldset>
 <button type="button" className="mt-3 underline" onClick={()=>{
   const removedId=track.id;
   save(tracks.filter((_,i)=>i!==index)
     .map(t=>t.trigger?.requires?.track===removedId?{...t,trigger:{...t.trigger!,requires:undefined}}:t));
 }}>Remove layer</button>
 </>}
 </details>
}
