import {createClient} from "@/lib/supabase/server";
import {createClient as service} from "@supabase/supabase-js";
import {redirect} from "next/navigation";
export const dynamic="force-dynamic";
const id="c11f9749-2d33-46d1-9649-8d762db4ce25";
const bucket="may-press-requests-v1";
async function session(){
 const {data:{user}}=await (await createClient()).auth.getUser();
 if(!user?.email_confirmed_at || !user.email) return null;
 const db=service(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false}});
 const {data}=await db.from("projects").select("owner_id").eq("id",id).single();
 if(!data?.owner_id)throw Error("Press desk unavailable");
 return {user,owner:user.id===data.owner_id,db};
}
async function submit(form:FormData){
 "use server";
 const s=await session();
 if(!s)redirect("/login?next=/may-press");
 const {db,user,owner}=s;
 const action=String(form.get("action"));
 const target=owner?String(form.get("target")):user.id;
 if(!/^[a-f0-9-]{36}$/.test(target))throw Error("Invalid account");
 const store=db.storage.from(bucket);
 const {data:info}=await db.storage.getBucket(bucket);
 if(!info){const {error}=await db.storage.createBucket(bucket,{public:false});if(error)redirect("/may-press?error=1")}
 if(info?.public)throw Error("Private storage required");
 if(!owner && action==="request"){
 const outlet=String(form.get("outlet")||"").trim().slice(0,120);
 if(!outlet)redirect("/may-press?error=1");
 const {error}=await store.upload("requests/"+target+".json",JSON.stringify({outlet,email:user.email,account:user.id}),{contentType:"application/json",upsert:false});
 if(error)redirect("/may-press?error=1");
 }else if(owner && ["approve","revoke"].includes(action)){
 const {data}=await store.download("requests/"+target+".json");
 if(!data)throw Error("Unknown request");
 const record=JSON.parse(await data.text());
 const {data:account}=await db.auth.admin.getUserById(target);
 if(!account.user||record.email!==account.user.email||record.account!==target)throw Error("Account changed");
 const {error}=await db.auth.admin.updateUserById(target,{app_metadata:{may_press_email:action==="approve"?record.email:null}});
 if(error)redirect("/may-press?error=1");
 }
 redirect("/may-press");
}
export default async function Page({searchParams}:{searchParams:Promise<{error?:string;page?:string}>}){
 const s=await session(),query=await searchParams;
 const page=Math.max(0,parseInt(query.page||"0")||0);
 const approved=s&&(s.owner||s.user.app_metadata.may_press_email===s.user.email);
 const storage=s?.db.storage.from(bucket);
 const info=await s?.db.storage.getBucket(bucket);
 const ready=info?.data?.public===false;
 const requested=ready&&s&&!s.owner&&(await storage?.download("requests/"+s.user.id+".json"))?.data;
 const rows=ready&&s?.owner?(await storage?.list("requests",{limit:20,offset:20*page,sortBy:{column:"created_at",order:"desc"}}))?.data||[]:[];
 return <main style={{background:"#fff1eb",color:"#53102b",minHeight:"100svh",padding:"10vh 8vw",lineHeight:1.7}}>
 <style>{".pressDesk a,.pressDesk button{display:inline-block;background:#701039;color:white;padding:12px 20px;margin:10px 8px 10px 0;border-radius:30px;cursor:pointer}.pressDesk input{padding:12px;background:white;border:1px solid;width:min(100%,380px)}"}</style>
 <div className="pressDesk" style={{maxWidth:800,margin:"auto",overflowWrap:"anywhere"}}>
 <strong>MAY LÈCOR　 /　 KEBU</strong><h1 style={{font:"italic clamp(44px,7vw,92px) Georgia"}}>Press desk</h1>
 {query.error&&<p role="alert">We couldn’t save that change. Check the request below before trying again.</p>}
 {!s?<><p>Sign in with a verified email to request the biography, cover and press photograph. After creating your account, return here to apply.</p><a href="/login?next=/may-press">Sign in</a><a href="/signup">Create account</a></>:approved?<a href="/api/may-press">Download press kit · ZIP ↓</a>:requested?<p>Your request is awaiting review. Return here to check access.</p>:<form action={submit}><p>May’s team will see your account email and publication. Approval is required before downloading.</p><label>Publication or assignment<br/><input required name="outlet" maxLength={120}/></label><button name="action" value="request">Request access</button></form>}
 {s?.owner&&<><h2>Review requests</h2>{!rows.length&&<p>No requests on this page.</p>}{await Promise.all(rows.map(async row=>{
 const file=await storage?.download("requests/"+row.name);if(!file?.data)return null;
 const r=JSON.parse(await file.data.text());
 const account=(await s.db.auth.admin.getUserById(r.account)).data.user;
 const granted=account?.app_metadata.may_press_email===r.email;
 return <form key={row.name} action={submit}><input type="hidden" name="target" value={r.account}/><p>{r.outlet} · {r.email}</p><button name="action" value={granted?"revoke":"approve"}>{granted?"Revoke access":"Approve access"}</button></form>
 }))}{page>0&&<a href={"?page="+(page-1)}>Previous</a>}{rows.length===20&&<a href={"?page="+(page+1)}>Next</a>}</>}
 <p><a href="https://www.maylecor.com/press">Return to May Lècor</a></p></div></main>
}