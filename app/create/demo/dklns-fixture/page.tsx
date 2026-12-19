import { notFound } from "next/navigation";
import { DklnsFixture } from "./dklns-fixture";

/** Dev-only: DKLNS campaign board with local, owned media only. */
export default function DklnsFixturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <DklnsFixture />;
}
