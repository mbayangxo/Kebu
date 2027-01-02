import { notFound } from "next/navigation";
import { SpaceModelCollisionFixture } from "./space-model-collision-fixture";

export const dynamic = "force-dynamic";

/** Isolated D34 walk collision against an imported model. */
export default function SpaceModelCollisionQaPage() {
  if (process.env.NODE_ENV !== "development" && process.env.VERCEL_ENV !== "preview") notFound();
  return <SpaceModelCollisionFixture />;
}
