import { notFound } from "next/navigation";
import { SpaceFixture } from "./space-fixture";

/** Dev-only: the Builder "3D space" block and its inspector side by side, no DB or auth. `?preset=gallery` etc. */
export default async function SpaceFixturePage({ searchParams }: { searchParams: Promise<{ preset?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { preset } = await searchParams;
  return <SpaceFixture preset={preset} />;
}
