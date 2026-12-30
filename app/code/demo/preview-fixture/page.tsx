import { notFound } from "next/navigation";
import { KebuCodePreviewFixture } from "./preview-fixture";

/** Dev-only: real-browser verification fixture for Kebu Code's isolated,
 * script-executing preview (lib/kebu-code/preview.ts). Original fixture
 * source only — no real customer app code. */
export default function KebuCodePreviewFixturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <KebuCodePreviewFixture />;
}
