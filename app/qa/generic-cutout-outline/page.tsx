import { notFound } from "next/navigation";
import { GenericCutoutOutlineFixture } from "../builder-appearance/generic-cutout-outline-fixture";

export const dynamic = "force-dynamic";

/** Isolated D79/D84 outline gate. The stacked appearance page also mounts this
 *  fixture, but that page is too heavy for a reliable browser proof: a phone
 *  iframe remounts the same studio, and the outline checkbox sits below a
 *  720px viewport until the studio aside is scrolled. */
export default function GenericCutoutOutlineQaPage() {
  if (process.env.NODE_ENV !== "development" && process.env.VERCEL_ENV !== "preview") notFound();
  return (
    <main className="min-h-screen bg-white text-black">
      <GenericCutoutOutlineFixture initiallyOpen />
    </main>
  );
}
