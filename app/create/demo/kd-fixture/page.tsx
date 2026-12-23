import { notFound } from "next/navigation";
import { LabelFlight } from "@/app/components/create/label-flight";

/** Dev-only fixture: K-Direction's label flight page and cabin, no DB or auth. */
export default function KdFixturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <div data-fixture="kd"><LabelFlight /></div>;
}
