import { notFound } from "next/navigation";
import { SpaceOrbitFixture } from "./space-orbit-fixture";

export const dynamic = "force-dynamic";

/** Isolated D34 published-visitor orbit gate. */
export default function SpaceOrbitQaPage() {
  if (process.env.NODE_ENV !== "development" && process.env.VERCEL_ENV !== "preview") notFound();
  return <SpaceOrbitFixture />;
}
