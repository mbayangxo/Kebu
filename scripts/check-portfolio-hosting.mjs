import {pathToFileURL} from "node:url";

const targets = {
  "Kebu": "https://alkebulan-platform.vercel.app/",
  "May Lècor": "https://www.maylecor.com/",
  "K Direction": "https://www.k-direction.com/",
  "NDAOAN House": "https://alkebulan-platform.vercel.app/ndaoan-house",
  "DKLNS": "https://alkebulan-platform.vercel.app/dklns-studio",
  "For The Mayjor Good": "https://www.maylecor.com/templates/maylecor/for-the-mayjor-good.html"
};
export async function check(name,url,request=fetch){
  try {
    const r=await request(url,{signal:AbortSignal.timeout(15000),redirect:"manual",cache:"no-store"});
    const code=r.headers.get("x-vercel-error")||"";
    const id=r.headers.get("x-vercel-id")||"";
    let detail="";
    if(!code && [402,403,503].includes(r.status)){
      const reader=r.body?.getReader();
      if(reader){
        try{detail=new TextDecoder().decode((await reader.read()).value?.slice(0,4096))}
        finally{await reader.cancel()}
      }
    }else await r.body?.cancel();
    const error=(code||detail).match(/\bDEPLOYMENT_(PAUSED|DISABLED|BLOCKED)\b/)?.[0];
    const result=error || code || (r.status>=300&&r.status<400?"REVIEW_REDIRECT":
      r.status===200&&r.headers.get("content-type")?.includes("text/html")?"HTML_REACHABLE":"CHECK_RESPONSE");
    return {name,url,status:r.status,result,id};
  }catch(e){
    return {name,url,status:0,result:e.name==="TimeoutError"?"TIMEOUT":"NETWORK_ERROR",id:""};
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const checks=await Promise.all(Object.entries(targets).map(([name,url])=>check(name,url)));
  console.log(JSON.stringify({checkedAt:new Date().toISOString(),checks},null,2));
  if(checks.some(c=>c.result!=="HTML_REACHABLE"))process.exitCode=1;
}
