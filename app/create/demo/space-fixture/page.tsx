import { notFound } from "next/navigation";
import { SpaceFixture } from "./space-fixture";

/** Dev-only: the Builder "3D space" block and its inspector side by side, no DB or auth. */
export default function SpaceFixturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <SpaceFixture />;
}
