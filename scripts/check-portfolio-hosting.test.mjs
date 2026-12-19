import {test} from "node:test";
import assert from "node:assert/strict";
import {check} from "./check-portfolio-hosting.mjs";
for(const [status,body,expected] of [[402,"DEPLOYMENT_DISABLED","DEPLOYMENT_DISABLED"],[503,"DEPLOYMENT_PAUSED","DEPLOYMENT_PAUSED"],[503,"db unavailable","CHECK_RESPONSE"],[302,"","REVIEW_REDIRECT"],[200,"ok","HTML_REACHABLE"]]){
 test(expected+" "+status,async()=>{
   const r=await check("site","https://example.com",async()=>new Response(body,{status,headers:{"content-type":"text/html"}}));
   assert.equal(r.result,expected);
 });
}
test("edge headers and request IDs survive",async()=>{
 const r=await check("site","https://example.com",async()=>new Response("",{status:403,headers:{"x-vercel-error":"DEPLOYMENT_BLOCKED","x-vercel-id":"trace"}}));
 assert.equal(r.result,"DEPLOYMENT_BLOCKED");assert.equal(r.id,"trace");
});
test("network failure is not mislabeled as billing",async()=>{
 assert.equal((await check("site","https://example.com",async()=>{throw Error()})).result,"NETWORK_ERROR");
});
