import Link from "next/link";
import { InventoryLots } from "./inventory-lots";

export const metadata = { title: "Inventory Lots · KEBU", robots: { index: false, follow: false } };

export default async function InventoryLotsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 text-[#16142b]">
      <Link href={`/business/${id}`} className="text-sm underline">
        Back to company
      </Link>
      <div>
        <p className="text-sm font-semibold">KEBU · Private company workspace</p>
        <h1 className="mt-1 text-4xl font-semibold tracking-tight">Inventory Lots</h1>
        <p className="mt-2 text-sm">
          Record what you receive and produce, by lot, with expiration dates — and trace a lot forward if it ever needs to be recalled.
        </p>
      </div>
      <InventoryLots id={id} />
    </main>
  );
}
