import {createClient} from "@/lib/supabase/server";
import {maylecorAboutMayBlocks} from "@/lib/create/maylecor-about-bio";
import JSZip from "jszip";
export const dynamic="force-dynamic";
export async function GET(){
 const db=await createClient();
 const {data:{user}}=await db.auth.getUser();
 const headers={"Cache-Control":"private, no-store"};
 if(!user?.email_confirmed_at||!user.email)return new Response("Sign in required",{status:401,headers});
 if(user.app_metadata.may_press_email!==user.email){
 const {data}=await db.from("projects").select("owner_id").eq("id","c11f9749-2d33-46d1-9649-8d762db4ce25").single();
 if(data?.owner_id!==user.id)return new Response("Approval required",{status:403,headers});
 }
 const zip=new JSZip();
 zip.file("May-Lecor.txt",maylecorAboutMayBlocks().map(x=>x.heading+"\n"+x.body).join("\n\n"));
 for(const name of ["yaw-laa-taan-cover.png","press-photoshoot.png"]){
 const image=await fetch("https://www.maylecor.com/templates/maylecor/"+name);
 if(!image.ok||!image.headers.get("content-type")?.startsWith("image/"))return new Response("Artwork unavailable",{status:503,headers});
 zip.file(name,await image.arrayBuffer());
 }
 return new Response(await zip.generateAsync({type:"arraybuffer"}),{headers:{...headers,"Content-Type":"application/zip","Content-Disposition":"attachment; filename=May-Lecor-Press.zip"}});
}