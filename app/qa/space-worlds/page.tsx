import { notFound } from "next/navigation";
import { SpaceWorldsFixture } from "./space-worlds-fixture";

export const dynamic = "force-dynamic";

/** Isolated D34 connected-spaces gate. */
export default function SpaceWorldsQaPage() {
  if (process.env.NODE_ENV !== "development" && process.env.VERCEL_ENV !== "preview") notFound();
  return <SpaceWorldsFixture />;
}
