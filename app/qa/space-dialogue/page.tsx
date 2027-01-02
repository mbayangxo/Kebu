import { notFound } from "next/navigation";
import { SpaceDialogueFixture } from "./space-dialogue-fixture";

export const dynamic = "force-dynamic";

/** Isolated D34 characters/dialogue gate. */
export default function SpaceDialogueQaPage() {
  if (process.env.NODE_ENV !== "development" && process.env.VERCEL_ENV !== "preview") notFound();
  return <SpaceDialogueFixture />;
}
