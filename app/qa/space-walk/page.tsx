import { notFound } from "next/navigation";
import { SpaceWalkFixture } from "./space-walk-fixture";

export const dynamic = "force-dynamic";

/** Isolated D34 published-visitor walk gate. */
export default function SpaceWalkQaPage() {
  if (process.env.NODE_ENV !== "development" && process.env.VERCEL_ENV !== "preview") notFound();
  return <SpaceWalkFixture />;
}
