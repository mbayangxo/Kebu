import { notFound } from "next/navigation";
import { SpaceGroundsFixture } from "./space-grounds-fixture";

export const dynamic = "force-dynamic";

/** Isolated D34 outdoor and building shell gate. */
export default function SpaceGroundsQaPage() {
  if (process.env.NODE_ENV !== "development" && process.env.VERCEL_ENV !== "preview") notFound();
  return <SpaceGroundsFixture />;
}
