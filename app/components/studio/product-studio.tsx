"use client"
import {useEffect,useRef,useState} from "react"
import {defaults,productGlb,type Product} from "../../../lib/studio/product-mesh"
import {readProductCloudDraft,saveProductCloudDraft} from "@/lib/studio/product-cloud-draft"
import {readProductDraft,saveProductDraft} from "@/lib/studio/product-draft"
import {texture,drawShot} from "../../../lib/studio/product-shot"

import {moves,type Move} from "../../../lib/studio/product-motion"
const shotFormats = [
  { label: "Square · 1:1", width: 1080, height: 1080 },
  { label: "Portrait · 4:5", width: 1080, height: 1350 },
  { label: "Story · 9:16", width: 1080, height: 1920 },
  { label: "Widescreen · 16:9", width: 1920, height: 1080 },
]
const finishes=["Satin","Matte","Metal"] as const
const ranges=[["width","Body width",28,90],["neck","Neck width",20,100],["shoulder","Shoulder height",40,76],["cap","Cap height",5,16],["seconds","Seconds per turn",3,12]] as const
const shades=[["paint","Body"],["lid","Cap"],["ink","Text"],["back","Set"]] as const
function download(data:Blob,name:string){
 const a=document.createElement("a")
 a.href=URL.createObjectURL(data);a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
function png(canvas:HTMLCanvasElement){
 return new Promise<Blob>((ok,fail)=>canvas.toBlob(blob=>blob?ok(blob):fail()))
}
async function image(src:string){
 if(!/^data:image\/(png|jpeg|webp);base64,/.test(src))throw Error()
 const art=new Image();art.src=src;await art.decode()
 if(art.naturalWidth*art.naturalHeight>24000000)throw Error()
 return art
}
async function fileData(file:File){
 return new Promise<string>((ok,fail)=>{
  const reader=new FileReader();reader.onload=()=>ok(String(reader.result));reader.onerror=fail;reader.readAsDataURL(file)
 })
}
type StudioOptions={
 insert?:(file:File)=>Promise<void>
 draftScope?: Parameters<typeof saveProductDraft>[0]
 cloudDrafts?: boolean
}
export function ProductStudio({insert,draftScope,cloudDrafts}:StudioOptions={}){
 const [open,toggle]=useState(false),[busy,lock]=useState(false)
 return <section style={{maxWidth:1240,margin:"auto",padding:"18px 5%",color:"#321714"}}>
  <button type="button" disabled={busy} aria-expanded={open} onClick={()=>toggle(!open)} style={{display:"flex",justifyContent:"space-between",width:"100%",textAlign:"left",padding:18,background:"#f6e7d9",borderRadius:14,fontWeight:650}}>
   <span>3D product studio · Packaging</span><span>{open?"Close":"Open ↗"}</span>
  </button>
  <div hidden={!open}><Bench insert={insert} draftScope={draftScope} cloudDrafts={cloudDrafts} active={open} busy={busy} lock={lock}/></div>
 </section>
}

function Bench({active,busy,lock,insert,draftScope,cloudDrafts}:StudioOptions & {active:boolean;busy:boolean;lock:(v:boolean)=>void}){
 const [p,set]=useState<Product>({...defaults,move:"Turntable"}),[art,setArt]=useState<HTMLImageElement>()
 const [format,setFormat] = useState(shotFormats[0])
 const [angle,turn]=useState(0),[play,start]=useState(false),[message,say]=useState("")
 const canvas=useRef<HTMLCanvasElement>(null),drag=useRef(0),rec=useRef<MediaRecorder|null>(null)
 const map=useRef<HTMLCanvasElement|null>(null)
 const cloudRevision=useRef<number|null>(null)
 useEffect(()=>{if(!active){start(false);return}
  map.current=texture(p,art)
 },[p,art,active])
 useEffect(()=>{if(active&&canvas.current&&map.current)drawShot(canvas.current,p,map.current,angle)},[active,p,art,angle,format])
 useEffect(()=>{
  if(!play||!active)return
  let last=performance.now(),id=0
  const tick=(now:number)=>{
   const delta=(now-last)*.36/p.seconds;last=now
   turn(a=>(a+delta)%360);id=requestAnimationFrame(tick)
  }
  id=requestAnimationFrame(tick)
  return ()=>cancelAnimationFrame(id)
 },[play,p.seconds,active])
 useEffect(()=>()=>{const r=rec.current;if(r){r.onstop=null;if(r.state!=="inactive")r.stop();r.stream.getTracks().forEach(t=>t.stop())}},[])
 async function load(file:File,project:boolean){
  start(false);lock(true);say("")
  try{
   if(!project){
    if(file.size>6000000)throw Error()
    setArt(await image(await fileData(file)));return
   }
   if(file.size>8100000)throw Error()
   await openProject(await file.text());say("Project opened")
  }catch{say(project?"Could not open this project. Your design is unchanged.":"Use a PNG, JPEG or WebP up to 6 MB and 24 megapixels.")}
  finally{lock(false)}
 }
 function serializeProject(){
  return JSON.stringify({version:1,p,art:art?.src,angle,frame:[format.width,format.height]})
 }
 async function openProject(serialized:string){
  if(serialized.length>8100000)throw Error()
   const data=JSON.parse(serialized)
   if(data.version!==1)throw Error()
   const next:Product={...defaults}
   if(data.p.move!==undefined&&!moves.includes(data.p.move))throw Error()
   if(data.p.finish!==undefined&&!finishes.includes(data.p.finish))throw Error()
   next.move=data.p.move??"Still"
   next.finish=data.p.finish??"Satin"
   for(const [key,,min,max] of ranges){
    const value=data.p[key]
    if(!Number.isInteger(value)||value<min||value>max)throw Error()
    next[key]=value
   }
   for(const [key] of shades){
    if(typeof data.p[key]!=="string"||!/^#[a-f0-9]{6}$/i.test(data.p[key]))throw Error()
    next[key]=data.p[key]
   }
   for(const key of ["name","detail"] as const){
    if(typeof data.p[key]!=="string"||data.p[key].length>40)throw Error()
    next[key]=data.p[key]
   }
   const logo=data.art?await image(data.art):undefined
   const savedAngle = data.angle ?? 0
   const savedFormat = data.frame === undefined ? shotFormats[0] :
     shotFormats.find(f => Array.isArray(data.frame) && f.width === data.frame[0] && f.height === data.frame[1])
   if(!savedFormat || !Number.isFinite(savedAngle) || savedAngle < 0 || savedAngle > 360)throw Error()
   setFormat(savedFormat)
   setArt(logo);set(next);turn(savedAngle)
 }
 async function deviceDraft(action:"save"|"restore"){
  if(!draftScope)return
  start(false);lock(true);say("")
  try{
   if(action==="save"){
    await saveProductDraft(draftScope,serializeProject())
    say("Draft saved on this device.")
    return
   }
   const saved=await readProductDraft(draftScope)
   if(saved===null){say("There is no saved draft for this workspace on this device.");return}
   await openProject(saved)
   say("Draft restored.")
  }catch{say(action==="save"?"Could not save on this device. Save a project file instead.":"Could not restore this draft. Your current design is unchanged.")}
  finally{lock(false)}
 }
 async function cloudDraft(action:"save"|"restore"){
  if(!draftScope)return
  if(action==="restore"&&!window.confirm("Replace the current design with the cloud draft for this workspace?"))return
  start(false);lock(true);say("")
  try{
   if(action==="save"){
    const revision=await saveProductCloudDraft(draftScope,serializeProject(),cloudRevision.current)
    if(revision===null){
     say("A newer cloud draft exists. Save a project file to keep these edits before restoring the cloud draft.")
     return
    }
    cloudRevision.current=revision
    say("Draft saved to your Kebu workspace.")
    return
   }
   const saved=await readProductCloudDraft(draftScope)
   if(saved===null){say("There is no cloud draft for this workspace.");return}
   await openProject(saved.draft)
   cloudRevision.current=saved.revision
   say("Cloud draft restored.")
  }catch{say(action==="save"?"Could not save to the cloud. Save on this device or download your project.":"Could not restore the cloud draft. Your current design is unchanged.")}
  finally{lock(false)}
 }
 async function output(kind:string){
  start(false);say("");lock(true)
  try{
   if(kind==="Project")download(new Blob([serializeProject()],{type:"application/json"}),"product.json")
   if(kind==="Photo")download(await png(canvas.current!),"product.png")
   if(kind==="3D model"||kind==="Insert"){
    const bytes=new Uint8Array(await (await png(map.current!)).arrayBuffer())
    const file=new File([productGlb(p,bytes)],"product.glb",{type:"model/gltf-binary"})
    if(kind==="Insert"&&insert){
     say("Uploading model…")
     await insert(file)
     say("Model added to this scene.")
    }else download(file,file.name)
   }
  }catch{say(kind==="Insert"?"Model could not be added. Save the project file before leaving.":"Export failed. Please try again.")}
  finally{lock(false)}
 }
 function record(){
  let stream:MediaStream|undefined
  try{
   const mimeType=["video/webm;codecs=vp8","video/mp4","video/webm"].find(t=>MediaRecorder.isTypeSupported(t))
   if(!mimeType)throw Error()
   const el=canvas.current!
   stream=el.captureStream(30)
   const r=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:6000000})
   rec.current=r
   const chunks:Blob[]=[]
   let failed=false
   r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
   r.onerror=()=>{failed=true}
   r.onstop=()=>{
    stream?.getTracks().forEach(t=>t.stop())
    rec.current=null;lock(false);start(false)
    if(!chunks.length||failed){say("Recording stopped. Try again with this tab visible.");return}
    say("");download(new Blob(chunks,{type:mimeType}),mimeType.includes("mp4")?"turn.mp4":"turn.webm")
   }
   r.start();lock(true);start(true);say("Recording one turn. Keep this tab visible.")
   const hide=()=>{if(document.hidden&&r.state==="recording"){failed=true;r.stop()}}
   document.addEventListener("visibilitychange",hide)
   setTimeout(()=>{document.removeEventListener("visibilitychange",hide);if(r.state==="recording")r.stop()},p.seconds*1000)
  }catch{stream?.getTracks().forEach(t=>t.stop());say("Video recording is unavailable in this browser. Try Chrome or export a photo.")}
 }
 const button={border:"1px solid #bc9f8c",borderRadius:20,padding:"8px 14px",fontWeight:600}
 return <div style={{fontSize:14,paddingTop:18}}>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,320px),1fr))",gap:24}}>
  <div>
   <canvas ref={canvas} width={format.width} height={format.height} aria-label="Product preview" style={{width:"100%",borderRadius:18,touchAction:"pan-y",cursor:"grab"}}
    onPointerDown={e=>{if(busy)return;start(false);drag.current=e.clientX-angle;e.currentTarget.setPointerCapture(e.pointerId)}}
    onPointerMove={e=>{if(!busy&&e.currentTarget.hasPointerCapture(e.pointerId))turn(((e.clientX-drag.current)%360+360)%360)}}/>
   <div style={{display:"flex",gap:10,alignItems:"center",marginTop:8}}>
    <button type="button" disabled={busy} style={button} onClick={()=>start(!play)}>{play?"Pause":"Spin"}</button>
    <input aria-label="Rotation" style={{flex:1,minWidth:0}} type="range" disabled={busy} max={360} value={angle} onChange={e=>{start(false);turn(+e.target.value)}}/>
    <button type="button" disabled={busy} style={button} onClick={()=>{turn(0);start(false)}}>Front</button>
   </div>
  </div>
  <fieldset disabled={busy} style={{minWidth:0,display:"grid",gap:10}}>
   <h2 style={{font:"italic 32px Georgia"}}>Shape the bottle</h2>
   <label>Photo and video format
    <select style={{display:"block",width:"100%",padding:8}} value={format.label}
      onChange={e=>setFormat(shotFormats[e.target.selectedIndex])}>
      {shotFormats.map(f=><option key={f.label}>{f.label}</option>)}
    </select>
   </label>
   <label>Surface finish
    <select style={{display:"block",width:"100%",padding:8}} value={p.finish??"Satin"} onChange={e=>set({...p,finish:e.target.value as typeof finishes[number]})}>
     {finishes.map(f=><option key={f}>{f}</option>)}
    </select>
   </label>
   <label>3D animation
    <select style={{display:"block",width:"100%",padding:8}} value={p.move??"Still"} onChange={e=>{start(false);turn(0);set({...p,move:e.target.value as Move})}}>
     {moves.map(m=><option key={m}>{m}</option>)}
    </select>
   </label>
   {ranges.map(([key,label,min,max])=><label key={key}>{label} · {p[key]}{key==="seconds"?"s":"%"}
    <input style={{width:"100%",display:"block",accentColor:"#8a3827"}} type="range" min={min} max={max} value={p[key]} onChange={e=>set({...p,[key]:+e.target.value})}/></label>)}
   <div style={{display:"flex",gap:14,flexWrap:"wrap"}}>{shades.map(([key,label])=><label key={key}>{label}<input style={{display:"block",width:48,height:34}} type="color" value={p[key]} onChange={e=>set({...p,[key]:e.target.value})}/></label>)}</div>
   {art?<button type="button" style={button} onClick={()=>setArt(undefined)}>Remove artwork</button>:<div style={{display:"grid",gap:6}}>
   {(["name","detail"] as const).map(k=><label key={k}>{k==="name"?"Brand":"Description"}<input style={{display:"block",width:"100%",borderBottom:"1px solid #bc9f8c",padding:6}} value={p[k]} maxLength={40} onChange={e=>set({...p,[k]:e.target.value})}/></label>)}</div>}
   {["Label artwork","Open project"].map((label,i)=><label key={label}>{label}
    <input type="file" style={{display:"block",width:"100%"}} accept={i?".json":"image/png,image/jpeg,image/webp"} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void load(file,!!i)}}/></label>)}
  </fieldset>
 </div>
 <fieldset disabled={busy} style={{display:"flex",minWidth:0,gap:8,flexWrap:"wrap",margin:"16px 0"}}>
  {["Project","Photo","3D model"].map(k=><button type="button" style={button} key={k} onClick={()=>void output(k)}>Save {k.toLowerCase()}</button>)}
  {draftScope&&<>
   <button type="button" style={button} onClick={()=>void deviceDraft("save")}>Save draft on this device</button>
   <button type="button" style={button} onClick={()=>void deviceDraft("restore")}>Restore saved draft</button>
  </>}
  {draftScope&&cloudDrafts&&<>
   <button type="button" style={button} onClick={()=>void cloudDraft("save")}>Save draft to cloud</button>
   <button type="button" style={button} onClick={()=>void cloudDraft("restore")}>Restore cloud draft</button>
  </>}
  {insert&&<button type="button" style={button} onClick={()=>void output("Insert")}>Upload to scene</button>}
  <button type="button" style={{...button,color:"white",background:"#451b16"}} onClick={record}>Record video</button>
 </fieldset>
 <p role="status">{message}</p>
 <p>{cloudDrafts && draftScope ? "Save a cloud draft to keep the editable shape and artwork in this workspace. Restore the same draft in Studio or in a Builder scene for this workspace." : "Save a project file to edit again."} {insert ? "Upload to scene adds a GLB copy to the site." : "The GLB includes the shape, label and surface finish."} {p.move==="Still"?"Spin and video still let you inspect every side.":"Choose the embedded "+p.move+" clip in the scene editor to play the motion."} Set lighting and background appear in photos and videos.</p>
 </div>
}
