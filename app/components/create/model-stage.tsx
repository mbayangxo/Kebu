"use client";
import {useEffect,useRef,useState} from "react";
import {stage} from "./webgl-stage";
type V=[number,number,number];
export function mesh(data:string){
 const vertices:V[]=[],faces:number[][]=[];
 for(const line of data.split("\n")){
 const [kind,...parts]=line.trim().split(/\s+/);
 if(kind==="v"){
 const v=parts.slice(0,3).map(Number);
 if(v.length!==3||v.some(n=>!Number.isFinite(n)||Math.abs(n)>1e8)||vertices.length>=20000)throw Error();
 vertices.push(v as V);
 }
 if(kind==="f"){
 const ids=parts.map(p=>Number(p.split("/")[0])).map(n=>n<0?vertices.length+n:n-1);
 if(ids.length<3||ids.some(i=>!Number.isInteger(i)||!vertices[i]))throw Error();
 for(let i=2;i<ids.length;i++){
 if(faces.length>=6000)throw Error();
 faces.push([ids[0],ids[i-1],ids[i]]);
 }
 }
 }
 if(!faces.length)throw Error();
 const center=[0,1,2].map(i=>{const a=vertices.map(v=>v[i]);return (Math.max(...a)+Math.min(...a))/2});
 let radius=0;
 for(const v of vertices){for(let j=0;j<3;j++)v[j]-=center[j];radius=Math.max(radius,Math.hypot(...v))}
 if(!radius)throw Error();
 return {vertices:vertices.map(v=>v.map(n=>n/radius) as V),faces};
}
type Shape=ReturnType<typeof mesh>;
export function ModelStage({url,progress,light=65,path="orbit",motion="still",tempo=850}:{url:string;progress:number|null;light?:number;path?:string;motion?:string;tempo?:number}){
 const gpu=useRef<ReturnType<typeof stage>>(undefined);
 const canvas=useRef<HTMLCanvasElement>(null);
 const [model,load]=useState<Shape>(),[error,fail]=useState(false);
 const entered=useRef(false),start=useRef(0),[angle,rotate]=useState(0);
 const [contextVersion,setContextVersion]=useState(0);
 useEffect(()=>{
 const abort=new AbortController();
 async function get(){
 const r=await fetch(url,{signal:abort.signal,credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});
 if(!r.ok||!r.body)throw Error();
 const reader=r.body.getReader(),decoder=new TextDecoder();let text="",size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;
 if((size+=value.length)>2000000){await reader.cancel();throw Error()}
 text+=decoder.decode(value,{stream:true})}
 if(!abort.signal.aborted)load(mesh(text+decoder.decode()));
 }
 get().catch(()=>{if(!abort.signal.aborted)fail(true)});
 return ()=>abort.abort();
 },[url]);
 useEffect(()=>{
 // GPU buffers persist across scroll and pointer updates.
 const el=canvas.current;if(!el||!model)return;
 function restore(){try{gpu.current=stage(el!,model!);setContextVersion(v=>v+1)}catch{fail(true)}}
 function lost(e:Event){e.preventDefault();gpu.current=undefined}
 restore();el.addEventListener("webglcontextlost",lost);el.addEventListener("webglcontextrestored",restore);
 return ()=>{el.removeEventListener("webglcontextlost",lost);el.removeEventListener("webglcontextrestored",restore);gpu.current?.dispose();gpu.current=undefined};
 },[model]);
 useEffect(()=>{
 const el=canvas.current,ctx=gpu.current?null:el?.getContext("2d");
 if(!el||(!ctx&&!gpu.current)||!model)return;
 let frame=0;
 const reduced=(progress===null&&(entered.current||angle!==0))||matchMedia("(prefers-reduced-motion: reduce)").matches;
 const begin=performance.now();
 const paint=(time:number)=>{
 const t=reduced||tempo<=0?1:progress??Math.min(1,(time-begin)/tempo);
 if(t===1)entered.current=true;
 const u=t*t*(3-2*t);
 const yaw=angle+(path==="orbit"?u*2.3:path==="sweep"?u-.5:0)+(motion==="turn"?u*Math.PI*2:0);
 const tilt=path==="rise"?u*1.35-.7:-.18;
 const zoom=path==="push"?0.62+.38*u:1;
 if(gpu.current)gpu.current.draw(yaw,tilt,zoom,motion==="lift"?.25*(u-1):0,light);
 else if(ctx){
 const pts=model.vertices.map(([x,y,z])=>{
 const a=x*Math.cos(yaw)+z*Math.sin(yaw),b=z*Math.cos(yaw)-x*Math.sin(yaw);
 const depth=y*Math.sin(tilt)+b*Math.cos(tilt);
 const scale=1140*zoom/(3.3-depth);
 return [400+a*scale,400-(y*Math.cos(tilt)-b*Math.sin(tilt))*scale-(motion==="lift"?100*(u-1):0),depth];
 });
 ctx.clearRect(0,0,800,800);
 const order=model.faces.map(ids=>({ids,z:ids.reduce((s,i)=>s+pts[i][2],0)})).sort((a,b)=>a.z-b.z);
 for(const {ids} of order){
 const [a,b,c]=ids.map(i=>pts[i]);
 const x=b[0]-a[0],y=b[1]-a[1],z=(b[2]-a[2])*300;
 const p=c[0]-a[0],q=c[1]-a[1],r=(c[2]-a[2])*300;
 const nx=y*r-z*q,ny=z*p-x*r,nz=x*q-y*p;
 const shade=Math.abs(-.55*nx-.62*ny+.55*nz)/(Math.hypot(nx,ny,nz)||1);
 ctx.fillStyle=ctx.strokeStyle="hsl(38 38% "+(13+light*.25+shade*light*.58)+"%)";
 ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.lineTo(c[0],c[1]);ctx.closePath();ctx.fill();ctx.stroke();
 }
 }
 if(progress===null&&t<1)frame=requestAnimationFrame(paint);
 };
 paint(begin);return ()=>cancelAnimationFrame(frame);
 },[model,progress,light,path,motion,angle,tempo,contextVersion]);
 if(error)return <small className="ks-model-error" role="status">Model unavailable · Showing the cover</small>;
 return <canvas width="800" height="800" ref={canvas} aria-label="Rotate model" role="slider" aria-valuemin={0} aria-valuemax={360} aria-valuenow={Math.round((angle*180/Math.PI%360+360)%360)} tabIndex={0}
 onPointerDown={e=>{e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);start.current=e.clientX-angle*100}}
 onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))rotate((e.clientX-start.current)/100)}}
 onKeyDown={e=>{if(["ArrowLeft","ArrowRight"].includes(e.key)){e.stopPropagation();e.preventDefault();rotate(angle+(e.key==="ArrowRight" ? .15 : -.15))}}}
 className="ks-model"/>;
}