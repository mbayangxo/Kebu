import { notFound } from "next/navigation";
import { loadPublicDeployment } from "@/lib/create/public-site-loader";
import { SiteBillingSuspendedView } from "@/app/components/create/site-billing-suspended";
import { PublicShopAccount } from "@/app/components/create/public-shop-account";
import { definitionHasShop } from "@/lib/create/site-shop";

type Params = { params: Promise<{ subdomain: string }>; searchParams: Promise<{ wholesale?: string }> };

export default async function PublicShopAccountPage({ params, searchParams }: Params) {
  const { subdomain } = await params;
  const deployment = await loadPublicDeployment(subdomain);
  if (!deployment) notFound();

  if (deployment.billingSuspended) {
    return <SiteBillingSuspendedView subdomain={deployment.subdomain} projectId={deployment.projectId} />;
  }

  const wholesale = (await searchParams).wholesale === "1";
  if (!wholesale && !definitionHasShop(deployment.definition)) {
    notFound();
  }

  return (
    <main className="min-h-screen bg-[#f7f5f2]">
      {wholesale && <div className="mx-auto max-w-3xl px-4 pt-4"><a className="underline" href={`/sites/${deployment.subdomain}/wholesale`}>Return to wholesale access</a></div>}
      <PublicShopAccount
        subdomain={deployment.subdomain}
        siteTitle={deployment.definition.title}
        commerce={deployment.seo?.commerce ?? null}
      />
    </main>
  );
}
