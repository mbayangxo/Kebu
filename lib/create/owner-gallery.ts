import "server-only";
import {createClient} from "@supabase/supabase-js";
import {loadPublicDeployment, type PublicDeployment} from "./public-site-loader";
import {campaignFrames,houseFilms} from "./house-catalogue";
import {NDAOAN_NAV} from "./ndaoan-site";
import {DKLNS_NAV} from "./dklns-site";

/**
 * Find the real published site a "portfolio:<key>" project owns, if one
 * exists — shared by ownerGallery (screening-room/campaign-wall content) and
 * ownerSiteNav (real header nav) so both read the exact same real project
 * instead of each doing its own hardcoded Supabase lookup. Returns null when
 * Supabase isn't configured, no such project exists yet, or it's gated
 * (password-protected / billing-suspended / not actually live) — the caller
 * decides what fallback that means for its own content.
 */
async function findOwnerPortfolioSite(key: "ndaoan" | "dklns"): Promise<PublicDeployment | null | "gated"> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !secret) return null;
  const db = createClient(url, secret, { auth: { persistSession: false } });
  const { data: may } = await db.from("projects").select("owner_id").eq("id", "c11f9749-2d33-46d1-9649-8d762db4ce25").maybeSingle();
  if (!may?.owner_id) return null;
  const { data: site } = await db
    .from("projects")
    .select("id,subdomain,site_password_enabled,status")
    .eq("owner_id", may.owner_id)
    .ilike("description", "portfolio:" + key + "%")
    .limit(1)
    .maybeSingle();
  if (!site?.subdomain) return null;
  if (site.site_password_enabled) return "gated";
  const live = await loadPublicDeployment(site.subdomain);
  if (!live || live.projectId !== site.id) return null;
  if (live.billingSuspended) return "gated";
  return live;
}

export async function ownerGallery(key:"ndaoan"|"dklns"){
 const cinema=key==="ndaoan";
 const layout=cinema?"cinema":"campaign-wall";
 const fallback={layout,heading:cinema?"NDAOAN House":"Campaign wall",items:cinema?houseFilms:campaignFrames};
 const live = await findOwnerPortfolioSite(key);
 if(live===null)return fallback;
 if(live==="gated")return null;
 const gallery=live.definition.pages.find(p=>p.slug===(cinema?"films":"creative"))?.sections.find(s=>s.type==="gallery"&&s.props.layout===layout);
 if(!gallery||gallery.props.hidden||!Array.isArray(gallery.props.items))return null;
 return {layout,heading:String(gallery.props.heading||fallback.heading),items:gallery.props.items as typeof houseFilms};
}

export type OwnerSiteNav = { brand: string; links: { label: string; href: string }[] };

/**
 * The real site's own header nav (brand + links), read from its home page's
 * `navigation` section — the same real saved project `ownerGallery` reads
 * its screening-room/campaign-wall content from. Falls back to the known
 * template defaults (NDAOAN_NAV / DKLNS_NAV — the real nav every page of
 * each site's own `*-site.ts` definition carries) only when no real project
 * exists yet, so a visitor on a hand-built landing route (e.g. /ndaoan-house,
 * /dklns-studio) can actually reach the rest of the real site once one is
 * published, and the header reflects a real edited brand/nav instead of a
 * string frozen in this file.
 */
export async function ownerSiteNav(key: "ndaoan" | "dklns"): Promise<OwnerSiteNav> {
  const fallback: OwnerSiteNav =
    key === "ndaoan"
      ? { brand: "Ndaoan House", links: NDAOAN_NAV.map((l) => ({ ...l })) }
      : { brand: "DkLNS", links: DKLNS_NAV.map((l) => ({ ...l })) };
  const live = await findOwnerPortfolioSite(key);
  if (live === null || live === "gated") return fallback;
  const home = live.definition.pages.find((p) => p.slug === "home");
  const nav = home?.sections.find((s) => s.type === "navigation");
  if (!nav || !Array.isArray(nav.props.links)) return fallback;
  return {
    brand: String(nav.props.brand || fallback.brand),
    links: (nav.props.links as { label?: string; href?: string }[])
      .filter((l) => l?.label && l?.href)
      .map((l) => ({ label: String(l.label), href: String(l.href) })),
  };
}
