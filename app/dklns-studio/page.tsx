import {CampaignBoard} from "@/app/components/create/campaign-board";
import {ownerGallery,ownerSiteNav} from "@/lib/create/owner-gallery";
import {notFound} from "next/navigation";
export const dynamic="force-dynamic";
export const metadata={title:"DKLNS · Campaign board"};
/**
 * DKLNS: an experimental, draggable campaign board over the saved campaign
 * gallery. The header brand and nav are real — read from the same saved
 * project's own `navigation` section (ownerSiteNav), not a string frozen in
 * this file — so a visitor landing here can actually reach the rest of the
 * real agency site (Artists, Services, Creative, Partners, Contact —
 * lib/create/dklns-site.ts). Before this, the header was a hardcoded "DKLNS"
 * title with a single static "May Lècor ↗" link and no way off this page —
 * the exact same gap NDAOAN House's own landing page had, now fixed the
 * same way for both via the shared ownerSiteNav helper.
 */
export default async function Page(){
 const [gallery,nav]=await Promise.all([ownerGallery("dklns"),ownerSiteNav("dklns")]);
 if(!gallery)notFound();
 return <main style={{background:"#e0ff21",color:"#141414",minHeight:"100svh"}}>
 <header style={{display:"flex",alignItems:"flex-end",justifyContent:"space-between",flexWrap:"wrap",gap:18,padding:"24px clamp(12px,3vw,32px)",borderBottom:"2px solid currentColor"}}>
 <h1 style={{font:"900 clamp(56px,12vw,220px)/.85 Arial",letterSpacing:"-.085em",margin:0}}>{nav.brand.toUpperCase()}</h1>
 <div style={{font:"700 13px/1.5 Arial",textTransform:"uppercase"}}>
 <strong>Artist management　/　Creative</strong>
 <nav style={{display:"flex",flexWrap:"wrap",gap:14,marginTop:6}} aria-label={nav.brand+" site"}>
 {nav.links.map(l=><a key={l.label+l.href} href={l.href}>{l.label}</a>)}
 <a href="https://www.maylecor.com/">May Lècor ↗</a>
 </nav>
 </div>
 </header><CampaignBoard heading={gallery.heading} items={gallery.items}/></main>
}
