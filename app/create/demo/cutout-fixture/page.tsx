import { notFound } from "next/navigation";
import { CutoutFixtureClient } from "./client";

/**
 * Dev-only fixture: mounts the real Cutout Studio with an in-memory upload so
 * Playwright can drive masking, undo and export without Supabase. Production 404s it.
 */
export default function CutoutFixturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <CutoutFixtureClient />;
}
