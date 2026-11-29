// Run with PGLITE_MODULE pointing to the installed PGlite ESM entry point, or install @electric-sql/pglite.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const {PGlite}=await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db=new PGlite();
try {
 await db.exec(`create role anon; create role authenticated; create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid')::uuid$$;
 grant usage on schema auth to authenticated;
 create table public.businesses(id uuid primary key,public_kebu_id text unique,legal_name text);
 create table public.business_members(business_id uuid,user_id uuid,status text,role text);
 grant select on public.business_members to authenticated;`);
 await db.exec(await readFile(new URL("../supabase/migrations/20261129060000_exchange_private_software_offers.sql",import.meta.url),"utf8"));
 const ids=[1,2,3,4].map(n=>"00000000-0000-4000-8000-00000000000"+n);
 for(const [i,id] of ids.entries()){
   await db.query("insert into businesses values($1,$2,$2)",[id,"KEBU"+i]);
   await db.query("insert into business_members values($1,$2,'active',$3)",[i===3?ids[1]:id,id,i===3?"employee":"founder"]);
 }
 await db.exec("set role authenticated");
 const login=i=>db.query("select set_config('test.uid',$1,false)",[ids[i]]);
 const create=()=>db.query("select exchange_offer_software($1,'KEBU1','Pickup',5000,'One location, monthly.') as id",[ids[0]]);
 await login(0);
 const offer=(await create()).rows[0].id;
 await assert.rejects(create());
 const decide=(company,action)=>db.query("select exchange_decide_software($1,$2,$3)",[company,offer,action]);
 await assert.rejects(decide(ids[0],"accepted"));
 await assert.rejects(db.query("update exchange_software_offers set state='accepted'"));
 for(const i of [2,3]){
   await login(i); assert.equal((await db.query("select * from exchange_software_offers")).rows.length,0);
   await assert.rejects(decide(ids[1],"accepted"));
 }
 await login(1);
 assert.equal((await db.query("select monthly_xof from exchange_software_offers")).rows[0].monthly_xof,5000);
 await decide(ids[1],"accepted"); await assert.rejects(decide(ids[1],"declined"));
 await login(0); assert.equal((await db.query("select state from exchange_software_offers")).rows[0].state,"accepted");
 await db.exec("set role anon"); await assert.rejects(create());
 console.log("Passed: targeted offer, immutable terms, visibility, founder roles, duplicate and repeat decisions, anonymous denial.");
} finally { await db.close(); }
