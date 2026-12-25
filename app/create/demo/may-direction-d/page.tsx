import { notFound } from "next/navigation";
import { MayDirectionFixture } from "../may-direction-fixture";

/** Dev-only: creative-direction hybrid-exploration viewer, not a production route. See may-direction-fixture.tsx. */
export default function MayDirectionDPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <MayDirectionFixture direction="d" />;
}
