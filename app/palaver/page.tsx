import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Palaver renamed to Halat. */
export default function PalaverRedirect() {
  redirect("/halat");
}
