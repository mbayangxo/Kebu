"use client";

import { useEffect, useRef, useState } from "react";
import { ImmersiveSpaceStage, type SpaceStageHandle } from "@/app/components/create/immersive-space-stage";
import { restaurantRoom, type FreeNavigationInput } from "@/lib/create/immersive-space";

const ZERO: FreeNavigationInput = { forward: 0, strafe: 0, rise: 0 };
const ZERO_ORBIT = { yawDelta: 0, pitchDelta: 0, zoom: 0 };

/**
 * Real-browser proof for ledger D34's free walk/fly/orbit navigation wiring
 * (lib/create/immersive-space.ts's advanceWalkCamera/advanceFlyCamera/
 * advanceOrbitCamera, wired into ImmersiveSpaceStage's render loop via the
 * new opt-in `navigationMode`/`navInput`/`orbitInput` props). Development-
 * only fixture, no customer data — reuses the real restaurant preset.
 *
 * Exposes the live camera pose (via the stage's own `currentPose()` handle,
 * the same one "use this view" authoring already relies on) so a real
 * Playwright test can assert the camera actually moved, by how much, and in
 * the right direction — not merely that a button exists.
 */
export function FreeNavigationFixture() {
  const stageRef = useRef<SpaceStageHandle>(null);
  const [mode, setMode] = useState<"chapters" | "walk" | "fly" | "orbit">("chapters");
  const [navInput, setNavInput] = useState<FreeNavigationInput>(ZERO);
  const [orbitInput, setOrbitInput] = useState(ZERO_ORBIT);
  const [pose, setPose] = useState<string>("(not ready)");
  const [space] = useState(() => restaurantRoom());

  useEffect(() => {
    const id = setInterval(() => {
      const p = stageRef.current?.currentPose();
      setPose(p ? JSON.stringify({ position: p.position.map((v) => Math.round(v * 1000) / 1000), target: p.target.map((v) => Math.round(v * 1000) / 1000) }) : "(not ready)");
    }, 100);
    return () => clearInterval(id);
  }, []);

  function hold(axis: keyof FreeNavigationInput, value: number) {
    return {
      onPointerDown: () => setNavInput((n) => ({ ...n, [axis]: value })),
      onPointerUp: () => setNavInput((n) => ({ ...n, [axis]: 0 })),
      onPointerLeave: () => setNavInput((n) => ({ ...n, [axis]: 0 })),
    };
  }
  function holdOrbit(axis: keyof typeof ZERO_ORBIT, value: number) {
    return {
      onPointerDown: () => setOrbitInput((n) => ({ ...n, [axis]: value })),
      onPointerUp: () => setOrbitInput((n) => ({ ...n, [axis]: 0 })),
      onPointerLeave: () => setOrbitInput((n) => ({ ...n, [axis]: 0 })),
    };
  }

  return (
    <div data-free-navigation-fixture style={{ padding: 12 }}>
      <p style={{ fontSize: 12 }}>Free navigation QA fixture (ledger D34). Not shown to customers.</p>
      <div role="group" aria-label="Navigation mode" style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        {(["chapters", "walk", "fly", "orbit"] as const).map((m) => (
          <button key={m} type="button" data-testid={`mode-${m}`} aria-pressed={mode === m} onClick={() => { setMode(m); setNavInput(ZERO); setOrbitInput(ZERO_ORBIT); }}>
            {m}
          </button>
        ))}
      </div>
      {mode === "walk" || mode === "fly" ? (
        <div role="group" aria-label="Move" style={{ display: "flex", gap: 6, marginBottom: 8 }}>
          <button type="button" data-testid="nav-forward" {...hold("forward", 1)}>Forward</button>
          <button type="button" data-testid="nav-back" {...hold("forward", -1)}>Back</button>
          <button type="button" data-testid="nav-left" {...hold("strafe", -1)}>Strafe left</button>
          <button type="button" data-testid="nav-right" {...hold("strafe", 1)}>Strafe right</button>
          {mode === "fly" ? (
            <>
              <button type="button" data-testid="nav-up" {...hold("rise", 1)}>Rise</button>
              <button type="button" data-testid="nav-down" {...hold("rise", -1)}>Descend</button>
            </>
          ) : null}
        </div>
      ) : null}
      {mode === "orbit" ? (
        <div role="group" aria-label="Orbit" style={{ display: "flex", gap: 6, marginBottom: 8 }}>
          <button type="button" data-testid="nav-orbit-left" {...holdOrbit("yawDelta", -1)}>Orbit left</button>
          <button type="button" data-testid="nav-orbit-right" {...holdOrbit("yawDelta", 1)}>Orbit right</button>
          <button type="button" data-testid="nav-orbit-in" {...holdOrbit("zoom", 1)}>Zoom in</button>
          <button type="button" data-testid="nav-orbit-out" {...holdOrbit("zoom", -1)}>Zoom out</button>
        </div>
      ) : null}
      <pre data-testid="free-nav-pose" style={{ fontSize: 11 }}>{pose}</pre>
      <div style={{ width: 480, height: 320, position: "relative" }}>
        <ImmersiveSpaceStage
          ref={stageRef}
          space={space}
          stop={0}
          look={{ x: 0, y: 0 }}
          reducedMotion={false}
          label="Free navigation QA fixture"
          navigationMode={mode}
          navInput={navInput}
          orbitInput={orbitInput}
        />
      </div>
    </div>
  );
}
