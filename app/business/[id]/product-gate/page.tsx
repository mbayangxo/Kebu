import Link from "next/link";
import { ProductGate } from "./product-gate";

export const metadata = { title: "Product Gate · KEBU", robots: { index: false, follow: false } };

export default async function ProductGatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 text-[#16142b]">
      <Link href={`/business/${id}`} className="text-sm underline">
        Back to company
      </Link>
      <div>
        <p className="text-sm font-semibold">KEBU · Private company workspace</p>
        <h1 className="mt-1 text-4xl font-semibold tracking-tight">Product Gate</h1>
        <p className="mt-2 text-sm">
          Submit organic, halal, food-safety and other certificates for a human Kebu reviewer to approve before a product or ingredient is used in a
          recipe or listed for sale. Kebu reviews the document itself — it does not check it against any certifying body&apos;s own registry.
        </p>
      </div>
      <ProductGate id={id} />
    </main>
  );
}
