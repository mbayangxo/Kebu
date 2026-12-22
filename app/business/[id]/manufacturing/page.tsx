import Link from "next/link";
import { Manufacturing } from "./manufacturing";

export const metadata = { title: "Manufacturing · KEBU", robots: { index: false, follow: false } };

export default async function ManufacturingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 text-[#16142b]">
      <Link href={`/business/${id}`} className="text-sm underline">
        Back to company
      </Link>
      <div>
        <p className="text-sm font-semibold">KEBU · Private company workspace</p>
        <h1 className="mt-1 text-4xl font-semibold tracking-tight">Manufacturing</h1>
        <p className="mt-2 text-sm">
          Run a production batch from a published recipe, consume the specific input lots it used, record yield and packaging cost — and assign the
          packaged output lot to the real customer orders it fulfilled.
        </p>
      </div>
      <Manufacturing id={id} />
    </main>
  );
}
