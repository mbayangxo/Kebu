import Link from "next/link";
import { requireUser } from "@/lib/create/auth";

export async function BusinessSoftwareLinks(){
  const auth=await requireUser();
  const links="error" in auth ? null : await auth.supabase.from("business_members")
    .select("business_id,businesses(legal_name)").eq("user_id",auth.user.id)
    .eq("status","active").in("role",["founder","cofounder"]);
  return <section className="space-y-3 rounded-2xl border p-5">
    <h2 className="text-xl font-bold">Business software</h2>
    <p>Send or review a private monthly offer through your business.</p>
    {links?.error ? <p>Could not load your businesses.</p> : links?.data?.length ? links.data.map(m=>{
      const business=Array.isArray(m.businesses)?m.businesses[0]:m.businesses;
      return <Link className="block underline" key={m.business_id} href={"/business/"+m.business_id+"/software"}>{business?.legal_name || m.business_id} · Software offers</Link>;
    }): <p>{links?"Offers are available to business founders and cofounders.":<Link href="/login?next=/app-store">Sign in to see your business offers</Link>}</p>}
  </section>;
}
