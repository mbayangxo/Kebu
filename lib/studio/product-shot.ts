import {lift} from "./product-motion"
import {profile,type Product} from "./product-mesh"

export function texture(p:Product,art?:HTMLImageElement){
 const canvas=document.createElement("canvas")
 canvas.width=2048;canvas.height=1024
 const c=canvas.getContext("2d")!
 c.fillStyle=p.paint;c.fillRect(0,0,2048,1024)
 c.fillStyle=p.lid;c.fillRect(0,0,2048,1024*p.cap/100)
 const mid=1024*(1-profile(p)[4][1]/2)
 c.textAlign="center";c.fillStyle=p.ink
 if(art){
  const ratio=Math.min(460/art.naturalWidth,268/art.naturalHeight)
  const w=art.naturalWidth*ratio,h=art.naturalHeight*ratio
  c.drawImage(art,1024-w/2,mid-h/2,w,h)
 }else{
  c.font="italic 106px Georgia,serif";c.fillText(p.name,1024,mid,445)
  c.fillRect(960,mid+38,128,2)
  c.font="bold 25px Arial,sans-serif";c.fillText(p.detail,1024,mid+94,390)
 }
 return canvas
}

// Orthographic turntable. Invert the cylindrical projection for every visible column.
export function drawShot(canvas:HTMLCanvasElement,p:Product,map:HTMLCanvasElement,angle:number){
 const c=canvas.getContext("2d")!,w=canvas.width,h=canvas.height
 const height=Math.min(w*.84,h*.72),x=w/2,y=(h+height)/2,r=height*p.width/200
 const rise=lift(p.move??"Still",angle/360)
 const bg=c.createRadialGradient(w*.33,h*.28,0,x,h*.52,h*.82)
 bg.addColorStop(0,"#fff7ec");bg.addColorStop(.56,p.back);bg.addColorStop(1,p.back)
 c.fillStyle=bg;c.fillRect(0,0,w,h)
 c.save();c.translate(x+r*.18,y);c.globalAlpha=1-rise*6;c.scale(r*(1.8+rise*3),height*.063)
 const shadow=c.createRadialGradient(0,0,0,0,0,1)
 shadow.addColorStop(0,"#220d09aa");shadow.addColorStop(1,"#220d0900")
 c.fillStyle=shadow;c.fillRect(-1,-1,2,2);c.restore()
 const rings=profile(p)
 for(let j=1;j<rings.length;j++){
  const [a,b]=rings[j-1],[d,e]=rings[j]
  if(e===b)continue
  const top=y-(e+rise)*height,bottom=y-(b+rise)*height,wide=Math.max(a,d)*height
  c.save();c.beginPath();c.moveTo(x-a*height,bottom+.6);c.lineTo(x-d*height,top-.6)
  c.lineTo(x+d*height,top-.6);c.lineTo(x+a*height,bottom+.6);c.closePath();c.clip()
  c.fillStyle=j>=11?p.lid:p.paint;c.fillRect(0,0,w,h)
  if(j===4){
   for(let i=-Math.floor(wide);i<wide;i++){
    const u=.5+Math.asin(i/wide)/(2*Math.PI)-angle/360
    c.drawImage(map,Math.min(2046,(u-Math.floor(u))*2048),(1-e)*1024,2,(e-b)*1024,x+i,top,1.1,bottom-top)
   }
  }
  const light=c.createLinearGradient(x-wide,0,x+wide,0)
  for(const [stop,color] of [[0,"#0007"],[.04,"#fff4"],[.085,"#0002"],[.18,"#fff1"],[.26,"#fff6"],[.31,"#fff2"],[.5,"#fff0"],[.84,"#0007"],[.94,"#0009"],[.98,"#fff4"],[1,"#0006"]] as const)light.addColorStop(stop,color)
  if(p.finish==="Metal"){
   light.addColorStop(.36,"#220d0977");light.addColorStop(.67,"#fff9");light.addColorStop(.71,"#fff1")
  }
  if(p.finish==="Matte")c.globalAlpha=.42
  c.fillStyle=light;c.fillRect(0,0,w,h)
  if(a!==d){c.fillStyle=a>d?"#fff3":"#0003";c.fillRect(0,0,w,h)}
  c.restore()
 }
}
