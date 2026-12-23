import { notFound } from "next/navigation";
import { loadPublicDeployment } from "@/lib/create/public-site-loader";
import { PublicSiteView } from "@/app/components/create/public-site-view";
import { SiteBillingSuspendedView } from "@/app/components/create/site-billing-suspended";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ subdomain: string }> };

// No generateMetadata here on purpose: the home page's full, correct metadata
// (favicon, canonical URL, Open Graph image, Twitter card/creator, Google
// verification, keywords — see lib/create/site-seo.ts's siteMetadataFromDefinition)
// already comes from this segment's layout.tsx. Next.js metadata merging is
// shallow per key (see node_modules/next/dist/docs/.../generate-metadata.md,
// "Merging" — a key an inner segment sets entirely replaces the outer one's,
// it is not deep-merged), so a page-level generateMetadata that only sets a
// bare { title, description, openGraph: {...}, twitter: {...} } would silently
// drop the layout's openGraph.images/url/siteName and twitter.creator/site/images
// for this one page — exactly the kind of "it runs but the result is wrong"
// bug this project's rules ask to catch. Every other page of a published site
// (app/sites/[subdomain]/[pageSlug]/page.tsx) already relies on the layout this
// same way; the home page had its own, incomplete copy left over, fixed here.

export default async function PublicSitePage({ params }: Params) {
  const { subdomain } = await params;
  const deployment = await loadPublicDeployment(subdomain);
  if (!deployment) notFound();

  if (deployment.billingSuspended) {
    return (
      <SiteBillingSuspendedView subdomain={deployment.subdomain} projectId={deployment.projectId} />
    );
  }

  const siteBase = deployment.customDomainUrl ? "" : `/sites/${deployment.subdomain}`;

  return (
      <PublicSiteView
        definition={deployment.definition}
        nativeDocument={deployment.nativeDocument}
        subdomain={deployment.subdomain}
        pageSlug="home"
        projectId={deployment.projectId}
        siteBase={siteBase}
      />
  );
}
