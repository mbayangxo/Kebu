import { notFound } from "next/navigation";
import { MayCutoutOpeningFixture } from "./cutout-opening-fixture";

/** Dev-only viewer for the opening composition built from real extracted cutouts. Not a full page/site. */
export default function MayCutoutOpeningPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <MayCutoutOpeningFixture />;
}
