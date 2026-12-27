"use client";

import { useEffect, useRef, useState } from "react";
import { ImmersiveSpaceStage, type SpaceStageHandle } from "./immersive-space-stage";
import { interactivityOf, type ImmersiveSpace } from "@/lib/create/immersive-space";
import {
  clickTargetsOf,
  dispatch,
  initialRuntime,
  PORTAL_TRANSITION_MS,
  portalOverlayOpacity,
  type RuntimeState,
} from "@/lib/create/space-interactions";

/**
 * A real, generic portal between two or more saved `ImmersiveSpace`
 * environments — "connected worlds" (ledger D34, queue #14 §5.1), not a
 * hardcoded one-off exit animation for any single site. Any space in
 * `worlds` can carry an `enter-portal` interaction rule (clicking any
 * object — commonly an "arch" doorway — triggers it, same click-dispatch
 * mechanism every other space interaction already uses); this component
 * resolves the target by id, runs a short, real crossfade (hidden-swap at
 * the midpoint, so the environment change itself is never visible), and
 * hands the visitor a fresh runtime for the new space's own rules, state
 * and timelines.
 *
 * Deliberately does not decide where any one site's own UI exposes this —
 * that is each site's own creative-identity decision. This is the reusable
 * primitive underneath it.
 */
export function SpacePortalStage({
  worlds,
  initialWorldId,
  label,
  reducedMotion = false,
}: {
  worlds: Record<string, ImmersiveSpace>;
  initialWorldId: string;
  label: string;
  reducedMotion?: boolean;
}) {
  const [worldId, setWorldId] = useState(initialWorldId);
  const space = worlds[worldId] ?? worlds[initialWorldId]!;
  const [runtime, setRuntime] = useState<RuntimeState>(() => initialRuntime(interactivityOf(space), space.stops));
  const [overlay, setOverlay] = useState(0);
  const stageRef = useRef<SpaceStageHandle>(null);
  const frame = useRef<number | null>(null);

  // A world switched out from under a running transition (e.g. a second
  // portal fired mid-fade) must not also run the first transition's timer.
  useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current); }, []);

  function runTransition(targetWorldId: string, targetStopId?: string) {
    if (!worlds[targetWorldId]) return; // an unresolved target is a real, disclosed gap (see the fixture/test for this), not a silent no-op elsewhere
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    const start = performance.now();
    const totalMs = reducedMotion ? 0 : PORTAL_TRANSITION_MS;
    let swapped = false;
    const tick = (now: number) => {
      const elapsed = now - start;
      setOverlay(portalOverlayOpacity(elapsed, Math.max(1, totalMs)));
      if (!swapped && elapsed >= totalMs / 2) {
        swapped = true;
        const target = worlds[targetWorldId]!;
        const stopIndex = targetStopId ? Math.max(0, target.stops.findIndex((s) => s.id === targetStopId)) : 0;
        setWorldId(targetWorldId);
        setRuntime({ ...initialRuntime(interactivityOf(target), target.stops), stop: stopIndex });
      }
      if (elapsed < totalMs) frame.current = requestAnimationFrame(tick);
      else { frame.current = null; setOverlay(0); }
    };
    if (totalMs === 0) tick(start + 1); // reduced motion: swap at once, still through the same one code path
    else frame.current = requestAnimationFrame(tick);
  }

  function handleObjectClick(objectId: string) {
    const { state, effects } = dispatch(interactivityOf(space), space.stops, runtime, { type: "click", target: objectId });
    setRuntime(state);
    for (const effect of effects) {
      if (effect.type === "portal") runTransition(effect.spaceId, effect.stopId);
      // open-link/chapter effects are an ordinary host's job too; this
      // component only owns the portal-specific crossfade, so it doesn't
      // duplicate handling that belongs to whoever embeds it for real.
    }
  }

  return (
    <div data-testid="space-portal-stage" data-active-world={worldId} style={{ position: "relative", width: "100%", height: "100%" }}>
      <ImmersiveSpaceStage
        ref={stageRef}
        space={space}
        stop={runtime.stop}
        look={{ x: 0, y: 0 }}
        reducedMotion={reducedMotion}
        label={label}
        onObjectClick={handleObjectClick}
        interactiveIds={clickTargetsOf(interactivityOf(space))}
      />
      <div
        data-testid="portal-overlay"
        aria-hidden="true"
        style={{ position: "absolute", inset: 0, background: "black", opacity: overlay, pointerEvents: "none" }}
      />
    </div>
  );
}
