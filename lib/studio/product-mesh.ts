import {motionKeys,type Move} from "./product-motion"
export const defaults={width:54,neck:42,shoulder:69,cap:12,paint:"#642018",lid:"#e4b66c",ink:"#ffecc9",back:"#f7dabe",name:"Soleil",detail:"EAU DE PARFUM",seconds:5}
export type Product=typeof defaults & {move?:Move;finish?:"Satin"|"Matte"|"Metal"}
// Profile from foot to lid, in units of total height. Texture runs top to bottom.
export function profile(p:Product){
 const r=p.width/200,n=r*p.neck/100,h=1-p.cap/100,s=Math.min(h-.07,p.shoulder/100)
 return [[0,0],[r*.92,0],[r*.98,.012],[r,.034],[r,s],[r*.99,s+.014],
 [r*.95,s+.025],[n+(r-n)*.12,h-.04],[n,h-.028],[n,h],[n*1.055,h],[n*1.055,.992],[n,1],[0,1]]
}

export function makeMesh(p:Product,steps=96){
 const rings=profile(p),positions:number[]=[],normals:number[]=[],uv:number[]=[],indices:number[]=[]
 for(let j=1;j<rings.length;j++){
  const [r,y]=rings[j-1],[R,Y]=rings[j],base=positions.length/3
  const len=Math.hypot(Y-y,R-r)
  for(let i=0;i<=steps;i++){
   const u=i/steps,a=(u-.5)*Math.PI*2,x=Math.sin(a),z=Math.cos(a)
   for(const [radius,height] of [rings[j-1],rings[j]]){
    positions.push(x*radius,height-.5,z*radius)
    normals.push(x*(Y-y)/len,(r-R)/len,z*(Y-y)/len)
    uv.push(u,1-height)
   }
   if(i<steps){
    const k=base+i*2
    if(r)indices.push(k,k+2,k+1)
    if(R)indices.push(k+1,k+2,k+3)
   }
  }
 }
 return {positions,normals,uv,indices}
}

// Self-contained glTF 2.0, no remote references. Align all binary views to four bytes.
export function productGlb(p:Product,png:Uint8Array){
 const m=makeMesh(p)
 const parts=[new Float32Array(m.positions),new Float32Array(m.normals),new Float32Array(m.uv),new Uint16Array(m.indices),png]
 const move=p.move??"Still"
 const animated=move!=="Still", travel=move==="Bounce"||move==="Float"
 if(animated){
  const [time,rotation,offset]=motionKeys(move,p.seconds)
  parts.push(time,rotation)
  if(travel)parts.push(offset)
 }
 const align=(v:number)=>Math.ceil(v/4)*4
 let length=0
 const bufferViews=parts.map(part=>{
  const byteOffset=length
  length+=align(part.byteLength)
  return {buffer:0,byteOffset,byteLength:part.byteLength}
 })
 const xyz=[0,1,2].map(i=>parts[0].filter((_,j)=>j%3===i))
 const [metallicFactor,roughnessFactor]=p.finish==="Metal"?[.86,.21]:p.finish==="Matte"?[0,.83]:[.12,.32]
 // Image is view 4, with no accessor. Keyframes start at view 5.
 const channels=travel?["rotation","translation"]:["rotation"]
 const json={...(animated?{animations:[{name:move,
  samplers:channels.map((_,i)=>({input:4,output:5+i,interpolation:"LINEAR"})),
  channels:channels.map((path,sampler)=>({sampler,target:{node:0,path}}))
 }]}:{}),asset:{version:"2.0",generator:"Kebu Studio"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
 meshes:[{primitives:[{attributes:{POSITION:0,NORMAL:1,TEXCOORD_0:2},indices:3,material:0}]}],
 materials:[{pbrMetallicRoughness:{baseColorTexture:{index:0},metallicFactor,roughnessFactor}}],
 textures:[{source:0,sampler:0}],samplers:[{wrapS:10497,wrapT:33071}],images:[{bufferView:4,mimeType:"image/png"}],
 buffers:[{byteLength:length}],bufferViews,
 accessors:parts.filter((_,i)=>i!==4).map((part,i)=>({bufferView:i<4?i:i+1,componentType:i===3?5123:5126,
 count:part.length/[3,3,2,1,1,4,3][i],type:["VEC3","VEC3","VEC2","SCALAR","SCALAR","VEC4","VEC3"][i],
 ...(i===4?{min:[0],max:[p.seconds]}:{}),
 ...(i===0?{min:xyz.map(a=>Math.min(...a)),max:xyz.map(a=>Math.max(...a))}:{})}))}
 const text=new TextEncoder().encode(JSON.stringify(json)),size=align(text.length)
 const out=new Uint8Array(28+size+length),view=new DataView(out.buffer)
 const write=(i:number,n:number)=>view.setUint32(i,n,true)
 write(0,0x46546c67);write(4,2);write(8,out.length);write(12,size);write(16,0x4e4f534a)
 out.fill(32,20,20+size);out.set(text,20)
 write(20+size,length);write(24+size,0x004e4942)
 parts.forEach((part,i)=>out.set(new Uint8Array(part.buffer,part.byteOffset,part.byteLength),28+size+bufferViews[i].byteOffset))
 return out
}
