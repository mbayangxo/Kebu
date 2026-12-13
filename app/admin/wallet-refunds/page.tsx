"use client";

import {useRef,useState} from "react";
import Link from "next/link";

export default function WalletRefunds(){
  const [status,setStatus]=useState("");
  const [busy,setBusy]=useState(false);
  const [uncertain,setUncertain]=useState(false);
  const lock=useRef(false);

  async function submit(form:HTMLFormElement){
    if(lock.current) return;
    const fields=new FormData(form);
    const id=String(fields.get("order")).trim();
    const amountXof=Number(fields.get("amount"));
    const reason=String(fields.get("reason")).trim();
    if(!reason || !Number.isSafeInteger(amountXof) || amountXof<1) return;
    const key="wallet-refund:"+id;
    lock.current=true;
    setBusy(true);
    try{
      const saved=sessionStorage.getItem(key);
      const pending=saved ? JSON.parse(saved) : {requestId:crypto.randomUUID(),amountXof};
      if(pending.amountXof!==amountXof){
        setStatus("Check the pending "+pending.amountXof+" XOF refund for this order first.");
        return;
      }
      if(!window.confirm("Return "+amountXof+" XOF to the original JOKKO wallet for order "+id+"?")) return;
      sessionStorage.setItem(key,JSON.stringify(pending));
      const response=await fetch("/api/admin/shop-orders/"+encodeURIComponent(id)+"/refund",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({wallet:true,amountXof,reason,requestId:pending.requestId}),
      });
      const data=await response.json();
      if(response.status>=500) throw Error();
      if(!response.ok){
        if(response.status===400 || response.status===409)sessionStorage.removeItem(key);
        setUncertain(false);
        setStatus(data.error || "Request declined.");
        return;
      }
      if(!data.ok || !data.receipt) throw Error();
      const r=data.receipt;
      setStatus((r.replayed?"Already credited: ":"Credited: ")+r.credited_cauris+" Cauris. Remaining at this refund: "+r.remaining_xof+" XOF. Receipt "+r.request_id);
      setUncertain(false);
      sessionStorage.removeItem(key);
      form.reset();
    }catch{
      setUncertain(true);
      setStatus("Refund not confirmed. Retry here with the same details before issuing another refund.");
    }finally{lock.current=false;setBusy(false);}
  }
  return <main className="mx-auto max-w-lg space-y-6 p-6">
    <Link href="/admin/fulfillment" className="underline">Fulfillment</Link>
    <h1 className="text-2xl font-bold">JOKKO wallet refunds</h1>
    <p>For KEBU Quick Buy orders only. Enter the full remaining amount or a smaller amount for a partial refund.</p>
    <form className="grid gap-4" onSubmit={e=>{e.preventDefault();void submit(e.currentTarget);}}>
      <label>Order ID<input name="order" className="block w-full rounded border p-3" required pattern="[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}" readOnly={busy||uncertain}/></label>
      <label>Refund amount (XOF)<input name="amount" className="block w-full rounded border p-3" type="number" required min="1" step="1" readOnly={busy||uncertain}/></label>
      <label>Reason<textarea name="reason" className="block w-full rounded border p-3" required maxLength={500} readOnly={busy||uncertain}/></label>
      <button disabled={busy} className="rounded bg-black p-3 text-white">{busy?"Checking…":uncertain?"Retry same refund":"Review refund"}</button>
    </form>
    <p role="status">{status}</p>
  </main>;
}
