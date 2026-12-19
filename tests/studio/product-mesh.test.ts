import {expect,it} from "vitest"
import {makeMesh,defaults,productGlb} from "../../lib/studio/product-mesh"

it("preserves outward winding, unit normals and valid UVs across supported proportions",()=>{
 for(const p of [defaults,{...defaults,neck:100,width:90,cap:16,shoulder:76},{...defaults,neck:20,width:28,cap:5,shoulder:40}]){
  const {positions:v,normals:n,indices,uv}=makeMesh(p)
  expect(uv.every(x=>x>=0&&x<=1)).toBe(true)
  expect(Math.max(...indices)).toBeLessThan(v.length/3)
  let min=Infinity
  for(let i=0;i<indices.length;i+=3){
   const [a,b,c]=indices.slice(i,i+3).map(k=>k*3)
   const delta=(k:number)=>[0,1,2].map(j=>v[k+j]-v[a+j])
   const [x,y,z]=delta(b),[r,s,t]=delta(c)
   min=Math.min(min,(y*t-z*s)*n[a]+(z*r-x*t)*n[a+1]+(x*s-y*r)*n[a+2])
   if(Math.abs(Math.hypot(n[a],n[a+1],n[a+2])-1)>1e-6)throw Error("Invalid normal")
  }
  expect(min).toBeGreaterThan(0)
 }
})
it("aligns binary chunks and embeds artwork without external references",()=>{
 const bytes=new Uint8Array([137,80,78,71,1])
 const glb=productGlb(defaults,bytes),view=new DataView(glb.buffer)
 const u32=(i:number)=>view.getUint32(i,true)
 expect(u32(0)).toBe(0x46546c67)
 expect(u32(4)).toBe(2)
 expect(u32(8)).toBe(glb.length)
 const end=20+u32(12)
 const json=JSON.parse(new TextDecoder().decode(glb.slice(20,end)))
 expect(u32(end)+end+8).toBe(glb.length)
 expect(JSON.stringify(json)).not.toContain('"uri"')
 for(const entry of json.bufferViews)expect(entry.byteOffset%4).toBe(0)
 const start=end+8+json.bufferViews[json.images[0].bufferView].byteOffset
 expect(glb.slice(start,start+bytes.length)).toEqual(bytes)
})
