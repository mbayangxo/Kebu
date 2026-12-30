"use client";

/**
 * Real-browser QA fixture for OUEST's "The House" portal — the first real
 * slice of the sixth flagship acceptance project (see
 * `docs/product/KEBU-OUEST-ACCEPTANCE-GATE.md`, `lib/create/ouest-defaults.ts`).
 *
 * Same convention as `KdirectionFlightFixture`: both panes render the SAME
 * `OuestHouseLayout` component from the same lifted state, one in editor mode
 * (real `onPatchSection`), one in live mode (no editor affordances) — so a
 * real edit on the left is visibly, provably identical on the right.
 */
import { useState } from "react";
import { OuestHouseLayout, type OuestHouseProps } from "@/app/components/create/ouest-layout";
import { defaultOuestHouseProps } from "@/lib/create/ouest-defaults";

export function OuestHouseFixture() {
  const [props, setProps] = useState<OuestHouseProps>(defaultOuestHouseProps());
  const [feedback, setFeedback] = useState("OUEST — The House, now editable through real Builder props.");

  function onPatchSection(_sectionId: string, patch: Record<string, unknown>) {
    setProps((prev) => ({ ...prev, ...patch }) as OuestHouseProps);
    setFeedback(`Fixture edit applied: ${Object.keys(patch).join(", ")}.`);
  }

  return (
    <section aria-label="OUEST The House fixture" data-testid="ouest-house-fixture" className="space-y-3">
      <p className="text-xs">OUEST — The House portal, editor and live side by side.</p>
      <p role="status" className="text-xs">
        {feedback}
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <div>
          <p className="text-[10px] uppercase tracking-wide">Editor mode (real onPatchSection)</p>
          <div data-testid="ouest-house-editor" style={{ position: "relative", minHeight: 400 }}>
            <OuestHouseLayout props={props} sectionId="ouest-house-fixture" editor={{ onPatchSection }} />
          </div>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-wide">Live mode (what a visitor sees)</p>
          <div data-testid="ouest-house-live" style={{ position: "relative", minHeight: 400 }}>
            <OuestHouseLayout props={props} />
          </div>
        </div>
      </div>
    </section>
  );
}
