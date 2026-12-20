import { notFound } from "next/navigation";
import { CampaignWallFixture } from "./campaign-wall-fixture";

/** Dev-only: the reusable "campaign-wall" gallery layout (Builder block / Build
 * It For Me option, website-schema.ts). Original test-card art only (no real
 * customer campaign photography is invented). */
export default function CampaignWallFixturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <CampaignWallFixture />;
}
