import {InteractiveGallery} from "@/app/components/create/interactive-gallery";
import {ownerGallery} from "@/lib/create/owner-gallery";
import {notFound} from "next/navigation";
export const dynamic="force-dynamic";
export const metadata={title:"DKLNS · Campaign wall"};
export default async function Page(){
 const gallery=await ownerGallery("dklns");
 if(!gallery)notFound();
 return <main style={{background:"#e0ff21",color:"#141414",minHeight:"100svh"}}>
 <header style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:18,padding:"24px 6vw",borderBottom:"1px solid currentColor"}}>
 <h1 style={{font:"900 clamp(56px,12vw,220px)/.85 Arial",letterSpacing:"-.085em"}}>DKLNS</h1>
 <div><strong>ARTIST MANAGEMENT　/　CREATIVE</strong><br/><a href="https://www.maylecor.com/">May Lècor ↗</a></div>
 </header><InteractiveGallery {...gallery}/></main>
}