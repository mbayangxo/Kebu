import { notFound } from "next/navigation";
import { SpaceRoomsFixture } from "./space-rooms-fixture";

export const dynamic = "force-dynamic";

/** Isolated D34 multi-room composition gate. */
export default function SpaceRoomsQaPage() {
  if (process.env.NODE_ENV !== "development" && process.env.VERCEL_ENV !== "preview") notFound();
  return <SpaceRoomsFixture />;
}
