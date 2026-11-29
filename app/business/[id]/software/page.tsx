import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { marketplaceEnabled } from "@/lib/marketplace/server";
import { requireUser } from "@/lib/create/auth";
import { idPattern } from "@/lib/marketplace/model";

export default async function Software({params,searchParams}: {
  params:Promise<{id:string}>; searchParams:Promise<{result?:string}>
}) {
  const {id}=await params;
  if(!marketplaceEnabled() || !idPattern.test(id)) notFound();
  const path="/business/"+id+"/software";
  const auth=await requireUser();
  if("error" in auth) {
    if(auth.error.status===401) redirect("/login?next="+encodeURIComponent(path));
    return <p>Software offers are unavailable. Try again later.</p>;
  }
  const membership=await auth.supabase.from("business_members").select("role").eq("business_id",id).eq("user_id",auth.user.id).eq("status","active").in("role",["founder","cofounder"]).maybeSingle();
  if(membership.error) return <p>Could not verify business access. Try again later.</p>;
  if(!membership.data) notFound();
  const offers=await auth.supabase.from("exchange_software_offers").select("id,seller,seller_label,buyer_label,product,terms,state,monthly_xof").or("buyer.eq."+id+",seller.eq."+id).order("created_at",{ascending:false}).limit(100);
  async function save(form:FormData){
    "use server";
    if(!marketplaceEnabled()) notFound();
    const actor=await requireUser();
    if("error" in actor) redirect(path+"?result=error");
    const decision=form.get("decision");
    const res=decision===null ? await actor.supabase.rpc("exchange_offer_software",{company:id,recipient:form.get("recipient"),title:form.get("product"),monthly:Number(form.get("price")),conditions:form.get("terms")})
      :await actor.supabase.rpc("exchange_decide_software",{company:id,offer:form.get("offer"),decision});
    redirect(path+"?result="+(res.error?"error":"saved"));
  }
  const {result}=await searchParams;
  return <main className="mx-auto max-w-3xl space-y-6 p-6">
    <Link href={"/business/"+id}>← Business workspace</Link>
    <h1 className="text-3xl font-bold">Private software offers</h1>
    <p>Agree on monthly terms with another business. Acceptance records interest only. No payment is taken and software access stays off.</p>
    {result && <p role="status">{result==="saved"?"Offer updated.":"Could not save. Check the buyer’s Kebu ID and whether the offer is still open."}</p>}
    {offers.error ? <p role="alert">Offers could not load. Try again later.</p> : <>
    <form action={save} className="grid gap-3 rounded-xl border p-5">
      <h2 className="text-xl font-semibold">Offer software to a business</h2>
      <label>Buyer’s public Kebu ID <input className="block border p-2" name="recipient" required maxLength={100}/></label>
      <label>Software name <input className="block border p-2" name="product" required minLength={2} maxLength={100}/></label>
      <label>Total monthly price (XOF) <input className="block border p-2" name="price" type="number" required min={1} max={2147483647}/></label>
      <label>Coverage, support and cancellation terms <textarea className="block w-full border p-2" name="terms" required minLength={10} maxLength={1500}/></label>
      <button className="justify-self-start rounded-lg bg-black px-4 py-2 text-white">Send private offer</button>
    </form>
    <h2 className="text-xl font-semibold">Latest offers</h2>
    {!offers.data?.length && <p>No offers yet.</p>}
    {offers.data?.map(o=><article key={o.id} className="space-y-2 rounded-xl border p-4">
      <h3 className="font-bold">{o.product}</h3>
      <p>{o.seller===id?"To "+o.buyer_label:"From "+o.seller_label} · {o.monthly_xof.toLocaleString("en")} XOF/month</p>
      <p className="whitespace-pre-wrap">{o.terms}</p><p>Status: {o.state}</p>
      {o.state==="offered" && <form action={save} className="flex gap-4"><input type="hidden" name="offer" value={o.id}/>
      {(o.seller===id?[["withdrawn","Withdraw offer"]]:[["accepted","Accept terms"],["declined","Decline"]]).map(([v,t])=><button className="rounded border px-3 py-1" key={v} name="decision" value={v}>{t}</button>)}</form>}
    </article>)}</>}
  </main>;
}
