import { notFound } from "next/navigation";
import { ProductStudio } from "@/app/components/studio/product-studio";
import { SpaceFixture } from "./space-fixture";

/** Dev-only: the Builder "3D space" block and its inspector side by side, no DB or auth. */
export default async function SpaceFixturePage({ searchParams }: { searchParams: Promise<{ mode?: string; bench?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { mode, bench } = await searchParams;
  if (bench) {
    return <ProductStudio draftScope={{
      userId: bench === "other-account" ? "fixture-other" : "fixture-user",
      businessId: bench === "business" ? "fixture-business" : null,
    }} />;
  }
  return <SpaceFixture dataMode={mode === "ultra" ? "ultra" : "normal"} />;
}
