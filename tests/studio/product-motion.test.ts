import { expect, test } from "vitest"
import { defaults, productGlb } from "../../lib/studio/product-mesh"
import { lift, moves } from "../../lib/studio/product-motion"
import { validateGlb } from "../../lib/create/glb-validate"

test.each(moves)("exports %s with aligned buffers, a label and valid animation channels", move => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64")
  const file = productGlb({...defaults, move, seconds:7, finish:"Metal"}, png)
  expect(validateGlb(file).ok).toBe(true)
  const size = new DataView(file.buffer).getUint32(12,true)
  const doc = JSON.parse(new TextDecoder().decode(file.slice(20,20+size)))
  expect(doc.materials[0].pbrMetallicRoughness.metallicFactor).toBe(.86)
  expect(doc.images[0].bufferView).toBe(4)
  for(const v of doc.bufferViews){
    expect(v.byteOffset%4).toBe(0)
    expect(v.byteLength+v.byteOffset).toBeLessThanOrEqual(file.length-28-size)
  }
  if(move==="Still"){
    expect(doc.animations).toBeUndefined()
    return
  }
  const clip = doc.animations[0]
  expect(clip.name).toBe(move)
  expect(clip.channels.length).toBe(move==="Turntable"?1:2)
  const samples = (index:number)=>{
    const v = doc.bufferViews[doc.accessors[index].bufferView]
    return new Float32Array(file.buffer,28+size+v.byteOffset,v.byteLength/4)
  }
  const time = samples(clip.samplers[0].input)
  const q = samples(clip.samplers[0].output)
  expect(time[128]).toBe(7)
  for(let i=0;i<=128;i++){
    expect(Math.hypot(...q.slice(i*4,i*4+4))).toBeCloseTo(1,5)
    if(i)expect(time[i]).toBeGreaterThan(time[i-1])
    if(move!=="Turntable")expect(samples(clip.samplers[1].output)[3*i+1]).toBeCloseTo(lift(move,i/128),6)
  }
})
test("bounce loses energy and never crosses the floor",()=>{
  for(const i of [0,64,96,112,120,128])expect(lift("Bounce",i/128)).toBe(0)
  expect(lift("Bounce",.25)).toBeCloseTo(.1)
  expect(lift("Bounce",.625)).toBeCloseTo(.025)
})
