import {InteractiveGallery} from "@/app/components/create/interactive-gallery";
import {TelevisionRoom} from "@/app/components/create/television-room";
import {ownerGallery,ownerSiteNav} from "@/lib/create/owner-gallery";
import {notFound} from "next/navigation";
export const dynamic="force-dynamic";
export const metadata={title:"NDAOAN House · Screening room and film catalogue"};
/**
 * NDAOAN House: an original 3D screening room (vintage TV playing the house's
 * catalogue as channels) above the searchable film catalogue. Both read the
 * same saved gallery, so editing the catalogue in Builder updates the TV.
 *
 * The header brand and nav are also real — read from the same saved
 * project's own `navigation` section (ownerSiteNav), not a string frozen in
 * this file — so a visitor landing here can actually reach the rest of the
 * real multi-page site (Films, Commercials, Animation, Photography, Studio,
 * Partners, Contact — lib/create/ndaoan-site.ts) once it's published, and an
 * edited brand/nav in the Builder shows up here too. Before this, the header
 * was a hardcoded "NDAOAN HOUSE / SCREENING ROOM" string with a single
 * "Film catalogue ↓" anchor and no way off this one page.
 */
export default async function Page(){
 const [gallery,nav]=await Promise.all([ownerGallery("ndaoan"),ownerSiteNav("ndaoan")]);
 if(!gallery)notFound();
 return <main style={{background:"#130f0c",color:"#ffe0bc",minHeight:"100svh"}}>
 <header style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:18,padding:"24px 6vw",borderBottom:"1px solid currentColor"}}>
 <h1 style={{font:"bold 13px monospace",letterSpacing:".16em"}}>{nav.brand.toUpperCase()}　/　SCREENING ROOM</h1>
 <nav style={{display:"flex",flexWrap:"wrap",gap:16,fontSize:13}} aria-label={nav.brand+" site"}>
 {nav.links.map(l=><a key={l.label+l.href} href={l.href}>{l.label}</a>)}
 <a href="#catalogue">Film catalogue ↓</a>
 </nav>
 </header>
 <div style={{padding:"16px clamp(8px,2vw,24px)"}}><TelevisionRoom heading="Now showing" channels={gallery.items}/></div>
 <div id="catalogue"><InteractiveGallery {...gallery}/></div></main>
}
