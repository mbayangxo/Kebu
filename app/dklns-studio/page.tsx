import {CampaignBoard} from "@/app/components/create/campaign-board";
import {ownerGallery} from "@/lib/create/owner-gallery";
import {notFound} from "next/navigation";
export const dynamic="force-dynamic";
export const metadata={title:"DKLNS · Campaign board"};
/** DKLNS: an experimental, draggable campaign board over the saved campaign gallery. */
export default async function Page(){
 const gallery=await ownerGallery("dklns");
 if(!gallery)notFound();
 return <main style={{background:"#e0ff21",color:"#141414",minHeight:"100svh"}}>
 <header style={{display:"flex",alignItems:"flex-end",justifyContent:"space-between",flexWrap:"wrap",gap:18,padding:"24px clamp(12px,3vw,32px)",borderBottom:"2px solid currentColor"}}>
 <h1 style={{font:"900 clamp(56px,12vw,220px)/.85 Arial",letterSpacing:"-.085em",margin:0}}>DKLNS</h1>
 <div style={{font:"700 13px/1.5 Arial",textTransform:"uppercase"}}><strong>Artist management　/　Creative</strong><br/><a href="https://www.maylecor.com/">May Lècor ↗</a></div>
 </header><CampaignBoard heading={gallery.heading} items={gallery.items}/></main>
}
