import "server-only";
import {createClient} from "@supabase/supabase-js";
import {loadPublicDeployment} from "./public-site-loader";
import {campaignFrames,houseFilms} from "./house-catalogue";

export async function ownerGallery(key:"ndaoan"|"dklns"){
 const cinema=key==="ndaoan";
 const layout=cinema?"cinema":"campaign-wall";
 const fallback={layout,heading:cinema?"NDAOAN House":"Campaign wall",items:cinema?houseFilms:campaignFrames};
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL, secret=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!secret)return fallback;
 const db=createClient(url,secret,{auth:{persistSession:false}});
 const {data:may}=await db.from("projects").select("owner_id").eq("id","c11f9749-2d33-46d1-9649-8d762db4ce25").maybeSingle();
 if(!may?.owner_id)return fallback;
 const {data:site}=await db.from("projects").select("id,subdomain,site_password_enabled,status").eq("owner_id",may.owner_id).ilike("description","portfolio:"+key+"%").limit(1).maybeSingle();
 if(!site?.subdomain)return fallback;
 if(site.site_password_enabled)return null;
 const live=await loadPublicDeployment(site.subdomain);
 if(!live||live.projectId!==site.id)return fallback;
 if(live.billingSuspended)return null;
 const gallery=live.definition.pages.find(p=>p.slug===(cinema?"films":"creative"))?.sections.find(s=>s.type==="gallery"&&s.props.layout===layout);
 if(!gallery||gallery.props.hidden||!Array.isArray(gallery.props.items))return null;
 return {layout,heading:String(gallery.props.heading||fallback.heading),items:gallery.props.items as typeof houseFilms};
}