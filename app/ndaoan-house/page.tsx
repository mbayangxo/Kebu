import {InteractiveGallery} from "@/app/components/create/interactive-gallery";
import {ownerGallery} from "@/lib/create/owner-gallery";
import {notFound} from "next/navigation";
export const dynamic="force-dynamic";
export const metadata={title:"NDAOAN House · Film catalogue"};
export default async function Page(){
 const gallery=await ownerGallery("ndaoan");
 if(!gallery)notFound();
 return <main style={{background:"#130f0c",color:"#ffe0bc",minHeight:"100svh"}}>
 <header style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:18,padding:"24px 6vw",borderBottom:"1px solid currentColor"}}>
 <h1 style={{font:"bold 13px monospace",letterSpacing:".16em"}}>FILM ARCHIVE　/　01</h1>
 <a href="https://ndaoan-house.genial-wasp-1417.chatgpt.site/">TV screening room ↗</a>
 </header><InteractiveGallery {...gallery}/></main>
}