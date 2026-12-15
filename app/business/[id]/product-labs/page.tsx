import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";

export const metadata = { title: "Product Labs · Kebu", robots: { index: false, follow: false } };
const text = (max: number) => z.string().trim().min(1).max(max);
const labInput = z.object({ name: text(120), brief: z.string().trim().max(2000) });
const trialInput = z.object({
  lab_id: z.string().uuid(), product: text(120), version: text(60), notes: text(6000),
  status: z.enum(["planned", "testing", "approved"]),
  batch_units: z.coerce.number().int().min(1).max(1000000),
  batch_cost: z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/),
  currency: z.enum(["USD", "XOF", "EUR"]),
});
const field = "block w-full rounded-lg border border-stone-300 bg-white px-3 py-2";
const button = "rounded-full bg-stone-900 px-5 py-2 font-semibold text-white";
const notices: Record<string, string> = {
  created: "Lab created.", recorded: "Trial recorded.", invalid: "Check the required fields and try again.",
  duplicate: "That name or product version is already in use.",
  failed: "The record could not be saved. Check your access and try again.",
};
const headings = { planned: "Planned", testing: "Testing", approved: "Approved" };

async function workspace(id: string) {
  if (!z.string().uuid().safeParse(id).success) notFound();
  const auth = await requireUser();
  if ("error" in auth) redirect(`/login?next=/business/${id}/product-labs`);
  const { data, error } = await auth.supabase.from("business_members").select("role")
    .eq("business_id", id).eq("user_id", auth.user.id).eq("status", "active")
    .in("role", ["founder", "cofounder"]).maybeSingle();
  if (error) throw new Error("Could not verify access to this business.");
  if (!data) notFound();
  return auth.supabase;
}

export default async function ProductLabs({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ lab?: string; notice?: string }>;
}) {
  const { id } = await params;
  const { lab, notice } = await searchParams;
  const href = `/business/${id}/product-labs`;
  const supabase = await workspace(id);
  const { data: labs, error } = await supabase.from("business_product_labs")
    .select("id,name,brief").eq("business_id", id).order("name");
  if (error || !labs) return <main className="mx-auto max-w-4xl p-6"><Link href={`/business/${id}`}>Back to business</Link><h1>Product Labs</h1><p>Product Labs could not load for this business.</p></main>;
  const selected = lab ? labs.find(item => item.id === lab) : labs[0];
  if (lab && !selected) notFound();
  const trials = selected ? await supabase.from("business_product_lab_trials")
    .select("id,product,version,status,notes,batch_units,batch_cost,currency")
    .eq("business_id", id).eq("lab_id", selected.id).order("created_at", { ascending: false }).limit(100) : null;

  async function createLab(form: FormData) {
    "use server";
    const input = labInput.safeParse({ name: form.get("name"), brief: form.get("brief") });
    if (!input.success) redirect(href + "?notice=invalid");
    const db = await workspace(id);
    const result = await db.from("business_product_labs").insert({ business_id: id, ...input.data }).select("id").single();
    if (result.error || !result.data) redirect(href + "?notice=" + (result.error?.code === "23505" ? "duplicate" : "failed"));
    revalidatePath(href);
    redirect(href + "?lab=" + result.data.id + "&notice=created");
  }

  async function recordTrial(form: FormData) {
    "use server";
    const db = await workspace(id);
    const input = trialInput.safeParse(Object.fromEntries(form));
    const current = selected ? href + "?lab=" + selected.id : href;
    const separator = selected ? "&" : "?";
    if (!input.success || input.data.lab_id !== selected?.id) redirect(current + separator + "notice=invalid");
    const result = await db.from("business_product_lab_trials").insert({ business_id: id, ...input.data });
    revalidatePath(href);
    redirect(current + separator + "notice=" + (result.error?.code === "23505" ? "duplicate" : result.error ? "failed" : "recorded"));
  }

  return <main className="mx-auto max-w-6xl space-y-8 px-5 py-9 text-stone-900">
    <Link className="underline" href={`/business/${id}`}>Back to business</Link>
    <header><h1 className="text-4xl font-semibold">Product Labs</h1><p className="mt-2">Develop products privately, compare trials, and track batch and unit costs.</p></header>
    {notice && Object.hasOwn(notices, notice) && <p role="status">{notices[notice]}</p>}
    <div className="grid gap-8 lg:grid-cols-[18rem_1fr]">
      <aside className="space-y-5">
        <nav aria-label="Labs" className="grid gap-2">{labs.map(item => <Link key={item.id}
          aria-current={selected?.id === item.id ? "page" : undefined}
          className="rounded-lg border p-3 aria-[current=page]:bg-stone-100" href={href + "?lab=" + item.id}>{item.name}</Link>)}</nav>
        <form action={createLab} className="grid gap-3 rounded-2xl border p-4">
          <h2 className="text-xl font-semibold">Create a lab</h2>
          <label>Lab name<input className={field} name="name" maxLength={120} required placeholder="Example: Frozen Dessert Lab" /></label>
          <label>What are you developing?<textarea className={field} name="brief" maxLength={2000} rows={3} /></label>
          <button className={button}>Create lab</button>
        </form>
      </aside>
      {selected && <section className="space-y-6">
        <div><h2 className="text-3xl font-semibold">{selected.name}</h2><p className="whitespace-pre-wrap">{selected.brief}</p></div>
        <form key={selected.id} action={recordTrial} className="grid gap-4 rounded-2xl border p-5 sm:grid-cols-2">
          <h3 className="text-xl font-semibold sm:col-span-2">Record a trial</h3>
          <input type="hidden" name="lab_id" value={selected.id} />
          <label>Product<input className={field} name="product" maxLength={120} required /></label>
          <label>Version<input className={field} name="version" maxLength={60} required placeholder="V1" /></label>
          <label>Stage<select className={field} name="status" defaultValue="testing"><option value="planned">Planned</option><option value="testing">Testing</option><option value="approved">Approved</option></select></label>
          <label>Units produced<input className={field} name="batch_units" type="number" min={1} max={1000000} required /></label>
          <label>Total batch cost<input className={field} name="batch_cost" inputMode="decimal" pattern="[0-9]{1,12}(\.[0-9]{1,2})?" required /></label>
          <label>Currency<select className={field} name="currency"><option>USD</option><option>XOF</option><option>EUR</option></select></label>
          <label className="sm:col-span-2">Formula, method, and results<textarea className={field} name="notes" maxLength={6000} rows={4} required /></label>
          <button className={button}>Save trial</button>
        </form>
        {trials?.error && <p role="status">Trial history could not load.</p>}
        {trials?.data?.map(trial => {
          const money = new Intl.NumberFormat("en", { style: "currency", currency: trial.currency });
          return <article key={trial.id} className="rounded-2xl border p-5">
            <h3 className="text-xl font-semibold">{trial.product} · {trial.version}</h3>
            <p>{headings[trial.status as keyof typeof headings]} · {trial.batch_units} units · {money.format(Number(trial.batch_cost))} per batch · {money.format(Number(trial.batch_cost) / trial.batch_units)} per unit</p>
            <p className="mt-3 whitespace-pre-wrap break-words">{trial.notes}</p>
          </article>;
        })}
      </section>}
    </div>
  </main>;
}
