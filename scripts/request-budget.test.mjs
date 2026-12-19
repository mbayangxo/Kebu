import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {budget,business} from "./request-budget.mjs";

const request={host:"www.maylecor.com",path:"/",environment:"production"};
test("budget groups environments without disclosing URL parameters",()=>{
  const meter=budget(100);
  meter.add({...request,path:"/music?private=secret",count:49});
  assert.deepEqual(meter.report().thresholds,[]);
  meter.add({...request,environment:"preview"});
  const data=meter.report();
  assert.deepEqual(data.thresholds,[50]);
  assert.equal(data.groups["preview · May"],1);
  assert.equal(JSON.stringify(data).includes("secret"),false);
});
test("boundaries and exceeded limits",()=>{
  const meter=budget(100);
  for(const n of [50,70,85,95,100,105]){
    meter.add({...request,count:n-(n===50?0:meter.report().total)});
    assert.equal(meter.report().thresholds.at(-1),Math.min(100,n));
  }
  assert.equal(meter.report().remaining,0);
});
test("invalid data cannot be mistaken for spare capacity",()=>{
 assert.throws(()=>budget(0));
 const meter=budget(100);
 assert.throws(()=>meter.report());
 assert.throws(()=>meter.add({...request,count:-2}));
 assert.throws(()=>meter.add({...request,environment:"other"}));
});
test("exact host and route boundaries",()=>{
 assert.equal(business("www.maylecor.com.bad","/"),"Unattributed");
 assert.equal(business("alkebulan-platform.vercel.app","/dklns-studio/2"),"DKLNS");
 assert.equal(business("alkebulan-platform.vercel.app","/ndaoan-house-other"),"Platform / shared");
 assert.equal(business("maylecor.com","/templates/maylecor/for-the-mayjor-good.html?x=1"),"Mayjor");
});
function worker(){
 const events={},removed=[];
 runInNewContext(readFileSync(new URL("../public/sw-site.js",import.meta.url),"utf8"),{
  self:{addEventListener:(type,fn)=>events[type]=fn,clients:{claim(){}},location:{origin:"https://example.test"}},
  caches:{keys:async()=>["kebu-site-html-v3","kebu-site-v3","kebu-app-static-v1","other"],delete:k=>removed.push(k)},
  URL,Response,fetch:async()=>{throw Error("offline")}
 });
 return {events,removed};
}
test("site activation leaves app and third-party caches alone",async()=>{
 const {events,removed}=worker();
 await events.activate({waitUntil:p=>p});
 assert.deepEqual(removed,["kebu-site-html-v3","kebu-site-v3"]);
});
test("range requests bypass worker and offline navigation never reveals saved content",async()=>{
 const {events}=worker();
 const request={method:"GET",url:"https://example.test/sites/demo",mode:"cors"};
 events.fetch({request,respondWith:()=>assert.fail()});
 let pending;
 events.fetch({request:{...request,mode:"navigate"},respondWith:p=>pending=p});
 assert.equal((await pending).status,503);
 assert.equal((await pending).headers.get("cache-control"),"no-store");
});
