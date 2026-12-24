import { notFound } from "next/navigation";
import { AdConceptsFixture } from "./ad-concepts-fixture";

export const dynamic = "force-dynamic";

export default function StudioAdsQaPage() {
  // Never expose the fixture on a production deployment, or read customer data.
  if (process.env.NODE_ENV !== "development" && process.env.VERCEL_ENV !== "preview") notFound();
  return <AdConceptsFixture />;
}
