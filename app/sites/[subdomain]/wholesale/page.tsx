import { notFound } from "next/navigation";
import { isPublicSite } from "@/lib/create/site-visibility-access";
import { WholesaleEntrance } from "./wholesale-entrance";

export const metadata = { title: "Wholesale access", robots: { index: false, follow: false } };

export default async function WholesalePage({ params }: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  if (!(await isPublicSite(subdomain))) notFound();
  return <WholesaleEntrance subdomain={subdomain} />;
}
