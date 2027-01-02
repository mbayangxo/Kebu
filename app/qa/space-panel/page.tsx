import { notFound } from "next/navigation";
import { SpacePanelFixture } from "../builder-appearance/space-panel-fixture";

export const dynamic = "force-dynamic";

/** Isolated D34 form/document-on-a-3D-screen gate. */
export default function SpacePanelQaPage() {
  if (process.env.NODE_ENV !== "development" && process.env.VERCEL_ENV !== "preview") notFound();
  return (
    <main style={{ padding: 16 }}>
      <SpacePanelFixture />
    </main>
  );
}
