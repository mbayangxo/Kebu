import { notFound } from "next/navigation";
import { TrackFixtureClient } from "./client";

/** Dev-only fixture: the real scene layer editor with the library/cutout picker. */
export default function TrackFixturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <TrackFixtureClient />;
}
