import { notFound } from "next/navigation";
import { loadPublicDeployment } from "@/lib/create/public-site-loader";
import { definitionHasShop } from "@/lib/create/site-shop";
import { PublicShopReceipt } from "@/app/components/create/public-shop-receipt";

type Params = { params: Promise<{ subdomain: string; orderId: string }> };

export default async function PublicShopReceiptPage({ params }: Params) {
  const { subdomain, orderId } = await params;
  const deployment = await loadPublicDeployment(subdomain);
  if (!deployment) notFound();
  if (!definitionHasShop(deployment.definition)) notFound();
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) notFound();

  return (
    <main className="min-h-screen bg-[#f7f5f2]">
      <PublicShopReceipt subdomain={deployment.subdomain} orderId={orderId} siteTitle={deployment.definition.title} />
    </main>
  );
}
