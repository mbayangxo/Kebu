import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { marketplaceEnabled } from "@/lib/marketplace/server";
import { requireUser } from "@/lib/create/auth";
import { idPattern } from "@/lib/marketplace/model";
import { decideSoftwareOffer, listSoftwarePaymentLedger } from "@/lib/marketplace/exchange-software";
import { createServiceClient } from "@/lib/opportunity/admin";

const field="min-h-11 w-full rounded-xl border border-black/20 bg-white px-3 py-2 text-base";
const mainButton="inline-flex min-h-11 items-center justify-center rounded-full bg-[#ff5500] px-4 py-2 text-sm font-semibold text-black hover:bg-[#ff7733] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40";
const altButton="inline-flex min-h-11 items-center justify-center rounded-full border border-black/15 bg-white px-4 py-2 text-sm font-semibold hover:bg-[#fff8f2] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40";

function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL || "").replace(/\/$/, "");
}

export default async function Software({params,searchParams}: {
  params:Promise<{id:string}>; searchParams:Promise<{result?:string}>
}) {
  const {id}=await params;
  if(!marketplaceEnabled() || !idPattern.test(id)) notFound();
  const path="/business/"+id+"/software";
  const auth=await requireUser();
  if("error" in auth) {
    if(auth.error.status===401) redirect("/login?next="+encodeURIComponent(path));
    return <p className="mx-auto max-w-3xl p-6 text-sm">Software offers are unavailable. Try again later.</p>;
  }
  const membership=await auth.supabase.from("business_members").select("role").eq("business_id",id).eq("user_id",auth.user.id).eq("status","active").in("role",["founder","cofounder"]).maybeSingle();
  if(membership.error) return <p className="mx-auto max-w-3xl p-6 text-sm">Could not verify business access. Try again later.</p>;
  if(!membership.data) notFound();
  const offers=await auth.supabase.from("exchange_software_offers")
    .select("id,seller,buyer,seller_label,buyer_label,product,terms,state,monthly_xof,is_free,payment_status,access_granted_at")
    .or("buyer.eq."+id+",seller.eq."+id).order("created_at",{ascending:false}).limit(100);
  const ledger=await listSoftwarePaymentLedger(auth.supabase,id);
  const productByOffer=new Map((offers.data??[]).map(o=>[o.id,o.product]));
  async function save(form:FormData){
    "use server";
    if(!marketplaceEnabled()) notFound();
    const actor=await requireUser();
    if("error" in actor) redirect(path+"?result=error");
    const decision=form.get("decision");
    if(decision===null){
      const free=form.get("free")==="on";
      const res=await actor.supabase.rpc("exchange_offer_software",{
        company:id,recipient:form.get("recipient"),title:form.get("product"),
        monthly:free?0:Number(form.get("price")),conditions:form.get("terms"),free,
      });
      redirect(path+"?result="+(res.error?"error":"saved"));
    }
    const admin=createServiceClient();
    if(!admin) redirect(path+"?result=error");
    const outcome=await decideSoftwareOffer({
      supabase:actor.supabase, admin, companyId:id, offerId:String(form.get("offer")),
      decision:decision as "accepted"|"declined"|"withdrawn", appUrl:appUrl(), customerEmail:actor.user.email,
    });
    if(outcome.ok && outcome.paymentUrl) redirect(outcome.paymentUrl);
    redirect(path+"?result="+(outcome.ok?"saved":"error"));
  }
  const {result}=await searchParams;
  return <main className="mx-auto max-w-3xl space-y-6 p-6">
    <Link href={"/business/"+id} className="text-sm font-semibold text-[#5c5348] hover:text-black">← Business workspace</Link>
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wider text-[#5c5348]">Business software · Exchange</p>
      <h1 className="text-3xl font-bold">Private software offers</h1>
      <p className="text-sm text-[#5c5348]">Agree on monthly terms with another business. A free offer unlocks access the moment it&apos;s accepted — no charge is ever attempted. A priced offer is charged for real (Paystack or Stripe, whichever this server has configured) and access only turns on once that payment is confirmed.</p>
    </div>
    {result==="cancelled" && <p role="status" className="rounded-xl border border-black/15 bg-white p-4 text-sm">Payment was cancelled. The offer is still accepted — you can retry payment below.</p>}
    {result && result!=="cancelled" && <p role="status" className="rounded-xl border border-black/15 bg-white p-4 text-sm">{result==="saved"?"Offer updated.":"Could not save. Check the buyer’s Kebu ID and whether the offer is still open."}</p>}
    {offers.error ? <p role="alert" className="rounded-xl border border-black/15 bg-white p-4 text-sm">Offers could not load. Try again later.</p> : <>
    <form action={save} className="grid gap-4 rounded-[20px] border border-black/10 bg-white p-5">
      <h2 className="text-xl font-bold">Offer software to a business</h2>
      <label className="grid gap-1 text-sm font-semibold">Buyer’s public Kebu ID
        <input className={field} name="recipient" required maxLength={100}/>
      </label>
      <label className="grid gap-1 text-sm font-semibold">Software name
        <input className={field} name="product" required minLength={2} maxLength={100}/>
      </label>
      <label className="grid gap-1 text-sm font-semibold">Total monthly price (XOF)
        <input className={field} name="price" type="number" min={0} max={2147483647} defaultValue={0}/>
      </label>
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" name="free" className="h-5 w-5"/> Free — grant access immediately, never charge
      </label>
      <label className="grid gap-1 text-sm font-semibold">Coverage, support and cancellation terms
        <textarea className={field+" min-h-24"} name="terms" required minLength={10} maxLength={1500}/>
      </label>
      <button className={mainButton+" justify-self-start"}>Send private offer</button>
    </form>
    <div className="space-y-3">
      <h2 className="text-xl font-bold">Latest offers</h2>
      {!offers.data?.length && <p className="text-sm text-[#5c5348]">No offers yet.</p>}
      {offers.data?.map(o=>{
        const accessActive = o.state==="accepted" && Boolean(o.access_granted_at);
        const awaitingPayment = o.state==="accepted" && !o.is_free && o.payment_status==="awaiting_payment";
        const failedPayment = o.state==="accepted" && !o.is_free && o.payment_status==="failed";
        return <article key={o.id} className="space-y-2 rounded-[20px] border border-black/10 bg-white p-5">
        <h3 className="text-lg font-bold">{o.product}</h3>
        <p className="text-sm text-[#5c5348]">{o.seller===id?"To "+o.buyer_label:"From "+o.seller_label} · {o.is_free?"Free":o.monthly_xof.toLocaleString("en")+" XOF/month"}</p>
        <p className="whitespace-pre-wrap text-sm">{o.terms}</p>
        <p className="text-xs font-semibold uppercase tracking-wider text-[#5c5348]">
          Status: {o.state}
          {accessActive && " · Access granted"}
          {awaitingPayment && " · Awaiting payment"}
          {failedPayment && " · Payment failed"}
        </p>
        {o.state==="offered" && <form action={save} className="flex flex-wrap gap-2 pt-1"><input type="hidden" name="offer" value={o.id}/>
        {(o.seller===id?[["withdrawn","Withdraw offer"]]:[["accepted","Accept terms"],["declined","Decline"]]).map(([v,t])=>
          <button className={v==="accepted"?mainButton:altButton} key={v} name="decision" value={v}>{t}</button>
        )}</form>}
        {o.buyer===id && failedPayment && <form action={save} className="flex flex-wrap gap-2 pt-1"><input type="hidden" name="offer" value={o.id}/>
          <button className={mainButton} name="decision" value="accepted">Retry payment</button>
        </form>}
      </article>;})}
    </div>
    <div className="space-y-3">
      <h2 className="text-xl font-bold">Payment history</h2>
      {!ledger.ok && <p role="alert" className="rounded-xl border border-black/15 bg-white p-4 text-sm">Payment history could not load. Try again later.</p>}
      {ledger.ok && !ledger.events.length && <p className="text-sm text-[#5c5348]">No payment events yet.</p>}
      {ledger.ok && ledger.events.length>0 && <ul className="space-y-2">
        {ledger.events.map(e=>
          <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-black/10 bg-white p-3 text-sm">
            <span>
              <span className={e.event_type==="paid"?"font-semibold text-[#1a7a3a]":"font-semibold text-[#b42318]"}>{e.event_type==="paid"?"Paid":"Failed"}</span>
              {" · "}{productByOffer.get(e.offer_id) ?? "Software offer"}
              {" · "}{e.amount_xof.toLocaleString("en")} XOF
              {e.provider && " · "+e.provider}
              {e.event_type==="failed" && e.meta?.reason && " · "+e.meta.reason}
            </span>
            <span className="text-xs text-[#5c5348]">{new Date(e.created_at).toLocaleString("en")}</span>
          </li>
        )}
      </ul>}
    </div></>}
  </main>;
}
