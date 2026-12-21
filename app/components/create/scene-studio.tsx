"use client";
/* eslint-disable @next/next/no-img-element */
import {useState,useRef,useEffect} from "react";
import {scrollProgress, videoTime, canScrub} from "../../../lib/create/motion-core";
import {ModelStage} from "./model-stage";
import {GltfStage} from "./gltf-stage";
import {modelFormat,type CameraKey,type Hotspot} from "../../../lib/create/model-camera";
import "./scene-studio.css";
import type {Track} from "../../../lib/create/scene-tracks";
import {Layers,destination} from "./scene-layers";
export {Layers} from "./scene-layers";
type Shot={cameraKeys?:CameraKey[];animationClip?:number;hotspots?:Hotspot[];tracks?:Track[];clipIn?:number;clipOut?:number;modelUrl?:string;camera?:string;light?:number;objectMotion?:string;src:string;alt?:string;copy?:string;href?:string;group?:string;videoSrc?:string;pinX?:number;pinY?:number;action?:string;foreground?:string};
type Props={items:Shot[];heading?:string;siteBase:string;mode?:string;tempo?:number;depth?:number;editor?:boolean};
function Clip({shot,progress}:{shot:Shot;progress:number|null}){
 const ref=useRef<HTMLVideoElement>(null);
 const [manualOnly,setManualOnly]=useState(false);
 const scrub=progress!==null&&!manualOnly;
 const [duration,setDuration]=useState(0),[failed,fail]=useState(false);
 useEffect(()=>{
 const v=ref.current;
 if(v&&duration&&progress!==null&&scrub&&Number.isFinite(duration)){
 const a=scrollProgress(shot.clipIn??0,0,100),b=Math.max(a,scrollProgress(shot.clipOut??100,0,100));
 v.pause();
 const time=videoTime(a+scrollProgress(progress,0,1)*(b-a),Math.max(0,duration-.04));
 if(Math.abs(v.currentTime-time)>.025){
   try{v.currentTime=time}catch{setManualOnly(true)}
 }
 }
 },[progress,duration,scrub,shot.clipIn,shot.clipOut]);
 if(failed)return <small role="status">Video unavailable</small>;
 return <video ref={ref} playsInline muted={scrub} preload="metadata" poster={shot.src} controls={!scrub} src={shot.videoSrc} onLoadedMetadata={e=>{
   const v=e.currentTarget;
   if(!canScrub(v.duration,v.seekable,shot.clipIn,shot.clipOut)){
     setManualOnly(true);
   }else setDuration(v.duration);
 }} onError={()=>fail(true)}/>;
}
export function SceneStudio({items,siteBase,heading,mode="direct",tempo=850,depth=55,editor}:Props){
 const host=useRef<HTMLElement>(null),drag=useRef<number|null>(null);
 const [step,setStep]=useState(0),[reduced,reduce]=useState(false),[manual,pause]=useState(false);
 const n=items.length;
 const lineup=mode==="lineup";
 const [near,activate]=useState(false);
 useEffect(()=>{
   const el=host.current;
   if(!el)return;
   if(typeof IntersectionObserver!=="function"){activate(true);return}
   const observer=new IntersectionObserver(([entry])=>{
     if(lineup)activate(entry.isIntersecting);
     else if(entry.isIntersecting){activate(true);observer.disconnect()}
   },{rootMargin:"300px 0px"});
   observer.observe(el);
   return ()=>observer.disconnect();
 },[n,lineup]);
 const scroll=mode==="timeline"&&!reduced&&!manual&&!editor;
 useEffect(()=>{
 const mq=matchMedia("(prefers-reduced-motion: reduce)");
 const sync=()=>reduce(mq.matches);sync();mq.addEventListener("change",sync);
 return ()=>mq.removeEventListener("change",sync);
 },[]);
 useEffect(()=>{
 const el=host.current;if(!scroll||!el)return;
 let frame=0;
 function read(){frame=0;const box=el!.getBoundingClientRect();setStep(scrollProgress(-box.top,0,Math.max(1,box.height-window.innerHeight))*n)}
 function queue(){if(!frame)frame=requestAnimationFrame(read)}
 read();window.addEventListener("scroll",queue,{passive:true});window.addEventListener("resize",queue);
 return ()=>{cancelAnimationFrame(frame);window.removeEventListener("scroll",queue);window.removeEventListener("resize",queue)};
 },[scroll,n]);
 const index=Math.max(0,Math.min(n-1,Math.floor(step))),shot=items[index];
 if(!shot)return null;
 const progress=scroll?scrollProgress(step-index,0,1):null;
 const ring=mode==="orbit";
 function go(i:number){
 const next=(i+n)%n;
 if(scroll&&host.current){
 const box=host.current.getBoundingClientRect();
 window.scrollTo({top:window.scrollY+box.top+(box.height-window.innerHeight)*(next+.001)/n,behavior:"instant"});
 }else setStep(next);
 }
 const link=destination(shot.href,siteBase);
 return <section className="kscene" aria-label={heading||"Scene viewer"} ref={host} style={{height:scroll?(n+1)*100+"svh":undefined}}>
 <div className={"ks-stage"+(shot.videoSrc&&!scroll?" ks-watch":"")} style={{position:scroll?"sticky":"relative",transitionDuration:(reduced?0:tempo)+"ms"}}
 onPointerDown={e=>{drag.current=(e.target as HTMLElement).closest("a,button,video,input,canvas")?null:e.clientX}}
 onPointerCancel={()=>drag.current=null}
 onPointerUp={e=>{if(drag.current!==null&&Math.abs(e.clientX-drag.current)>48)go(index+Math.sign(drag.current-e.clientX));drag.current=null}}
 onKeyDown={e=>{if((e.target as HTMLElement).closest("video,input,select"))return;if(["ArrowLeft","ArrowRight"].includes(e.key)){e.preventDefault();go(index+(e.key==="ArrowRight"?1:-1))}}}>
 {lineup && <img className="ks-backdrop" src={shot.src} alt="" draggable={false}/>}
 <div className="ks-space" style={{perspective:1500-depth*9}}>
 {items.map((s,i)=>{
 let d=i-index;if(Math.abs(d)>n/2)d-=Math.sign(d)*n;
 if(Math.abs(d)>1||(!near&&i!==index))return null;
 const active=i===index;
 const showSideModel=lineup&&!active&&!reduced&&!s.videoSrc;
 const showCover=!lineup||(!active&&(!s.modelUrl||reduced||s.videoSrc||!near));
 const lineupPose=`translateX(${d*83}%) translateZ(${-Math.abs(d)*depth*2}px) rotateZ(${d*14}deg) scale(${active?1:.84})`;
 return <div key={i} className="ks-shot" aria-hidden={!active} inert={!active} style={{zIndex:lineup&&active?1:undefined,opacity:active||lineup?1:ring&&Math.abs(d)===1 ? .55 : 0,pointerEvents:active?"auto":"none",transform:lineup?lineupPose:ring?"translateX("+d*98+"%) translateZ("+(-Math.abs(d)*depth*4)+"px) rotateY("+(-d*36)+"deg)":"translateZ("+(-Math.abs(d)*depth*5)+"px) translateX("+d*15+"%)",width:lineup?"44%":ring?"60%":"100%",left:lineup?"28%":ring?"20%":0,transitionDuration:(reduced?0:tempo)+"ms"}}>
 {showCover&&<img draggable={false} loading="lazy" decoding="async" alt={s.alt||""} src={s.src} style={{transform:"scale("+(1+(progress||0)*depth*.002)+")"}}/>}
 {showSideModel&&near&&s.modelUrl&&<img className="ks-side-cover" alt="" src={s.src}/>}
 {near&&active&&s.videoSrc&&destination(s.videoSrc,"")&&<Clip key={s.videoSrc} shot={s} progress={progress}/>}
 {near&&(active||ring)&&s.foreground&&destination(s.foreground,"")&&<img alt="" className="ks-front" src={s.foreground} style={{transform:"translateZ("+depth+"px) translateY("+(-(progress||0)*9)+"%)"}}/>}
 {near&&(active||showSideModel)&&s.modelUrl&&/^https:\/\//i.test(s.modelUrl)&&(modelFormat(s.modelUrl)==="gltf"
 ?<GltfStage cameraKeys={s.cameraKeys} animationClip={s.animationClip} key={s.modelUrl} url={s.modelUrl} progress={progress} path={s.camera} motion={s.objectMotion} light={s.light} tempo={reduced||!active?0:tempo} hotspots={active?s.hotspots:undefined} editor={editor}/>
 :<ModelStage cameraKeys={s.cameraKeys} key={s.modelUrl} url={s.modelUrl} progress={progress} path={s.camera} motion={s.objectMotion} light={s.light} tempo={reduced||!active?0:tempo}/>)}
 {active&&s.tracks?.length ? <Layers tracks={s.tracks} at={(progress??1)*100} base={siteBase} editor={editor}/> : null}
 {active&&link&&<a className="ks-pin" style={{left:(shot.pinX??68)+"%",top:(shot.pinY??35)+"%"}} href={link} onClick={e=>{if(editor)e.preventDefault()}}>{shot.action||"Explore"} ↗</a>}
 </div>})}
 </div>
 {lineup && n>1 && items.map((item,i)=>{
   let offset=i-index;
   if(Math.abs(offset)>n/2)offset-=Math.sign(offset)*n;
   if(Math.abs(offset)!==1)return null;
   return <button key={i} type="button" className="ks-side-product"
     style={{left:offset<0?0:"73%"}} aria-label={"Show "+(item.alt||"product "+(i+1))}
     onClick={()=>go(i)}/>;
 })}
 <header className="ks-label"><span>{heading}</span><span>{index+1} / {n}</span></header>
 <div className="ks-info" key={index} aria-live={scroll?"off":"polite"}><small>{shot.group}</small><h2>{shot.alt}</h2><p>{shot.copy}</p></div>
 <div className="ks-nav">
 {n>1&&<><button type="button" aria-label="Previous scene" onClick={()=>go(index-1)}>←</button>
 <select aria-label="Go to scene" value={index} onChange={e=>go(Number(e.target.value))}>{items.map((s,i)=><option key={i} value={i}>{s.alt||"Scene "+(i+1)}</option>)}</select>
 <button type="button" aria-label="Next scene" onClick={()=>go(index+1)}>→</button></>}
 {mode==="timeline"&&!editor&&!reduced&&<button type="button" onClick={()=>{const y=host.current!.getBoundingClientRect().top;pause(!manual);setStep(index);requestAnimationFrame(()=>{if(y<=0)host.current?.scrollIntoView({behavior:"instant"});if(manual){const b=host.current!.getBoundingClientRect();window.scrollTo({top:window.scrollY+b.top+(b.height-window.innerHeight)*(index+.001)/n,behavior:"instant"})}})}}>{manual?"Scroll":"Manual"}</button>}
 </div></div></section>
}