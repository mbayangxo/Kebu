"use client";

import {useState} from "react";
import {directedPose,modelFormat,type CameraKey} from "../../../lib/create/model-camera";
import {ModelStage} from "./model-stage";
import {GltfStage} from "./gltf-stage";

type Options={cameraKeys?:CameraKey[];animationClip?:number};
type Props=Options & {url:string;path?:string;motion?:string;light?:number;save:(patch:Options)=>void};
const axes=[
 ["yaw","Orbit (degrees)",-720,720,1],["tilt","Tilt (degrees)",-85,85,1],
 ["zoom","Zoom",.3,2,.01],["lift","Height",-.75,.75,.01]
] as const;

export function CameraEditor(props:Props){
 const [open,setOpen]=useState(false);
 return <details className="my-3 rounded-lg border p-3 text-xs" onToggle={e=>setOpen(e.currentTarget.open)}>
   <summary>Camera &amp; animation</summary>
   {open&&<Controls key={props.url} {...props}/>}
 </details>;
}

function Controls({url,path,motion,light,cameraKeys:keys,animationClip,save}:Props){
 const [at,seek]=useState(0);
 const [clips,setClips]=useState<string[]>([]);
 const gltf=modelFormat(url)==="gltf";
 const settings={url,path,motion,light,cameraKeys:keys,progress:at/100};
 function snapshot(time:number):CameraKey{
   const p=directedPose(keys,path,"still",time/100);
   return {at:time,yaw:p.yaw*180/Math.PI,tilt:p.tilt*180/Math.PI,zoom:p.zoom,lift:p.lift,ease:"smooth"};
 }
 const frame=keys?.find(k=>k.at===at);
 const current=frame??snapshot(at);
 function edit(patch:Partial<CameraKey>){
   if(!keys||(!frame&&keys.length>=16))return;
   save({cameraKeys:[...keys.filter(k=>k.at!==at),{...current,...patch}].sort((a,b)=>a.at-b.at)});
 }
 return <>
   <div className="ks-camera-preview relative my-2 aspect-square overflow-hidden rounded-lg bg-neutral-900">
     {gltf?<GltfStage {...settings} editor animationClip={animationClip} onClips={setClips}/>:<ModelStage {...settings}/>}
   </div>
   {gltf&&clips.length>0&&<label>Embedded animation
     <select className="block w-full rounded border p-2" value={animationClip??""} onChange={e=>save({animationClip:e.target.value===""?undefined:Number(e.target.value)})}>
       <option value="">Still</option>
       {clips.map((name,i)=><option key={i} value={i}>{name}</option>)}
     </select>
   </label>}
   <label>Preview time · {at}%<input className="block w-full" type="range" min={0} max={100} value={at} onChange={e=>seek(+e.target.value)}/></label>
   {!keys?<button type="button" className="rounded border p-2" onClick={()=>save({cameraKeys:[snapshot(0),snapshot(100)]})}>Customize camera path</button>:<>
     <p>Custom keys override the preset. Adjust a control to add a key at the current time.</p>
     <div className="my-2 flex flex-wrap gap-2">{keys.map(k=><button type="button" key={k.at} aria-pressed={k.at===at} onClick={()=>seek(k.at)}>◆ {k.at}%</button>)}</div>
     <fieldset disabled={!frame&&keys.length>=16}>
       {axes.map(([axis,title,min,max,step])=><label key={axis} className="my-2 block">{title} · {Number(current[axis].toFixed(2))}
         <input type="range" className="block w-full" min={min} max={max} step={step} value={current[axis]} onChange={e=>edit({[axis]:+e.target.value})}/>
       </label>)}
       <label>To next key<select className="block w-full rounded border p-2" value={current.ease} onChange={e=>edit({ease:e.target.value as CameraKey["ease"]})}>
         {["linear","smooth","hold","settle"].map(v=><option key={v}>{v}</option>)}
       </select></label>
     </fieldset>
     <button type="button" className="my-2 block underline" disabled={!frame||keys.length<=2} onClick={()=>save({cameraKeys:keys.filter(k=>k.at!==at)})}>Remove camera key</button>
     <button type="button" className="underline" onClick={()=>save({cameraKeys:undefined})}>Restore preset path</button>
   </>}
 </>;
}
