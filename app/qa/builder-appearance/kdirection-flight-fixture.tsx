"use client";

/**
 * Real-browser QA fixture for K-Direction's real live home — the
 * "K-Direction Airlines / KD001 / Taking flight." hero with the real native
 * 3D cabin (<Cabin/>, procedural geometry/materials, chapters, look-around),
 * boarding pass, departures and artist-feature section.
 *
 * Proves the fix for a real gap found during recovery: this exact design
 * (www.k-direction.com today) used to be rendered by a component hardcoded to
 * one literal projectId+sectionId in site-renderer.tsx, with zero props and
 * zero schema — the Builder editor for that same project showed a completely
 * different, stale "classic" collage design. `KdirectionHomeLayout` now reads
 * `props.layout === "flight"` and renders the exact same `KdirectionFlightLayout`
 * component in both editor and live mode, from real Builder props.
 *
 * Both panes below render from the SAME `KdirectionHomeProps` state — one in
 * editor mode (onPatchSection wired to this fixture's own state, exactly like
 * a real Builder session), one in live mode (no editor) — so a real edit made
 * on the left is visibly identical on the right once committed, closing the
 * editor/live mismatch for good.
 */
import { useState } from "react";
import { KdirectionHomeLayout, type KdirectionHomeProps } from "@/app/components/create/kdirection-layout";
import { defaultKdirectionFlightHomeProps } from "@/lib/create/kdirection-defaults";

export function KdirectionFlightFixture() {
  const [props, setProps] = useState<KdirectionHomeProps>(
    defaultKdirectionFlightHomeProps() as unknown as KdirectionHomeProps,
  );
  const [feedback, setFeedback] = useState(
    "K-Direction's real live home (KD001 / Taking flight / 3D cabin), now editable through real Builder props.",
  );

  function onPatchSection(_sectionId: string, patch: Record<string, unknown>) {
    setProps((prev) => ({ ...prev, ...patch }) as KdirectionHomeProps);
    setFeedback(`Fixture edit applied: ${Object.keys(patch).join(", ")}.`);
  }

  return (
    <section aria-label="K-Direction flight home fixture" data-testid="kdirection-flight-fixture" className="space-y-3">
      <p className="text-xs">K-Direction — the real live Airlines/KD001 home, editor and live side by side.</p>
      <p role="status" className="text-xs">
        {feedback}
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <div>
          <p className="text-[10px] uppercase tracking-wide">Editor mode (real onPatchSection)</p>
          <div data-testid="kdirection-flight-editor" style={{ position: "relative", minHeight: 400 }}>
            <KdirectionHomeLayout
              props={props}
              sectionId="kd-home-fixture"
              editor={{ onPatchSection }}
              projectId="kd-flight-fixture-project"
            />
          </div>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-wide">Live mode (what a visitor sees)</p>
          <div data-testid="kdirection-flight-live" style={{ position: "relative", minHeight: 400 }}>
            <KdirectionHomeLayout props={props} />
          </div>
        </div>
      </div>
    </section>
  );
}
