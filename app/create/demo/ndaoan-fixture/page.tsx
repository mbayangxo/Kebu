import { notFound } from "next/navigation";
import { NdaoanFixture } from "./ndaoan-fixture";

/** Dev-only: NDAOAN House's 3D screening room. Local channel art only (the film stills live on NDAOAN's own host). */
export default function NdaoanFixturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <NdaoanFixture />;
}
