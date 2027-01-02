import { notFound } from "next/navigation";
import { LayoutScaleFixture } from "./layout-scale-fixture";

export const dynamic = "force-dynamic";

export default function LayoutScaleQaPage() {
  if (process.env.NODE_ENV !== "development" && process.env.VERCEL_ENV !== "preview") notFound();
  return <LayoutScaleFixture />;
}
