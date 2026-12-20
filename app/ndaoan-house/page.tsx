import {InteractiveGallery} from "@/app/components/create/interactive-gallery";
import {TelevisionRoom} from "@/app/components/create/television-room";
import {ownerGallery} from "@/lib/create/owner-gallery";
import {notFound} from "next/navigation";
export const dynamic="force-dynamic";
export const metadata={title:"NDAOAN House · Screening room and film catalogue"};
/**
 * NDAOAN House: an original 3D screening room (vintage TV playing the house's
 * catalogue as channels) above the searchable film catalogue. Both read the
 * same saved gallery, so editing the catalogue in Builder updates the TV.
 */
export default async function Page(){
 const gallery=await ownerGallery("ndaoan");
 if(!gallery)notFound();
 return <main style={{background:"#130f0c",color:"#ffe0bc",minHeight:"100svh"}}>
 <header style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:18,padding:"24px 6vw",borderBottom:"1px solid currentColor"}}>
 <h1 style={{font:"bold 13px monospace",letterSpacing:".16em"}}>NDAOAN HOUSE　/　SCREENING ROOM</h1>
 <a href="#catalogue">Film catalogue ↓</a>
 </header>
 <div style={{padding:"16px clamp(8px,2vw,24px)"}}><TelevisionRoom heading="Now showing" channels={gallery.items}/></div>
 <div id="catalogue"><InteractiveGallery {...gallery}/></div></main>
}
