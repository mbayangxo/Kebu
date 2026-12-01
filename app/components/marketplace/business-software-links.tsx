import Link from "next/link";
import { requireUser } from "@/lib/create/auth";

export async function BusinessSoftwareLinks(){
  const auth=await requireUser();
  const links="error" in auth ? null : await auth.supabase.from("business_members")
    .select("business_id,businesses(legal_name)").eq("user_id",auth.user.id)
    .eq("status","active").in("role",["founder","cofounder"]);
  return <section className="space-y-3 rounded-[20px] border border-black/10 bg-white p-5">
    <p className="text-xs font-semibold uppercase tracking-wider text-[#5c5348]">Business software</p>
    <h2 className="text-xl font-bold">Private monthly offers</h2>
    <p className="text-sm">Send or review a private monthly offer through your business.</p>
    {links?.error ? <p className="text-sm">Could not load your businesses.</p> : links?.data?.length ? (
      <div className="flex flex-wrap gap-2">
        {links.data.map(m=>{
          const business=Array.isArray(m.businesses)?m.businesses[0]:m.businesses;
          return <Link key={m.business_id} href={"/business/"+m.business_id+"/software"}
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-black/15 bg-white px-4 py-2 text-sm font-semibold hover:bg-[#fff8f2] focus-visible:outline-2 focus-visible:outline-offset-2">
            {business?.legal_name || m.business_id} · Software offers
          </Link>;
        })}
      </div>
    ) : <p className="text-sm">{links?"Offers are available to business founders and cofounders.":<Link className="font-semibold underline" href="/login?next=/app-store">Sign in to see your business offers</Link>}</p>}
  </section>;
}
