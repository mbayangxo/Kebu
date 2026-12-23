import { notFound } from "next/navigation";
import { SpaceStillFixture } from "./space-still-fixture";

/** Dev-only: renders one chapter of a space full-frame so scripts/render-space-stills.mjs can save it. */
export default function SpaceStillFixturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <SpaceStillFixture />;
}
