"use client";

import { useEffect, useRef, useState } from "react";
import { ImmersiveSpaceStage, type SpaceStageHandle } from "@/app/components/create/immersive-space-stage";
import { SpaceSection } from "@/app/components/create/space-section";
import { courtyardPlot, smallBuilding, type FreeNavigationInput, type ImmersiveSpace } from "@/lib/create/immersive-space";

const ZERO: FreeNavigationInput = { forward: 0, strafe: 0, rise: 0 };

/**
 * Outdoor plot and building-to-courtyard proof. Development-only, no customer data.
 */
export function SpaceGroundsFixture() {
  const stageRef = useRef<SpaceStageHandle>(null);
  const [place, setPlace] = useState<"outdoor" | "building">("outdoor");
  const [mode, setMode] = useState<"walk" | "fly">("walk");
  const [navInput, setNavInput] = useState<FreeNavigationInput>(ZERO);
  const [pose, setPose] = useState("(not ready)");
  const space: ImmersiveSpace = place === "outdoor" ? courtyardPlot() : smallBuilding();

  useEffect(() => {
    const id = setInterval(() => {
      const p = stageRef.current?.currentPose();
      setPose(p ? JSON.stringify({ position: p.position.map((v) => Math.round(v * 1000) / 1000) }) : "(not ready)");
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

  return (
    <main data-space-grounds-fixture style={{ padding: 16, maxWidth: 880 }}>
      <p style={{ fontSize: 12 }}>Outdoor and building QA fixture (ledger D34). Not shown to customers.</p>
      <div role="group" aria-label="Place" style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        <button type="button" data-testid="place-outdoor" aria-pressed={place === "outdoor"} onClick={() => { setPlace("outdoor"); setNavInput(ZERO); setPose("(not ready)"); }}>Outdoor</button>
        <button type="button" data-testid="place-building" aria-pressed={place === "building"} onClick={() => { setPlace("building"); setNavInput(ZERO); setPose("(not ready)"); }}>Building</button>
      </div>
      <div role="group" aria-label="Navigation mode" style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        <button type="button" data-testid="mode-walk" aria-pressed={mode === "walk"} onClick={() => { setMode("walk"); setNavInput(ZERO); }}>walk</button>
        <button type="button" data-testid="mode-fly" aria-pressed={mode === "fly"} onClick={() => { setMode("fly"); setNavInput(ZERO); }}>fly</button>
      </div>
      <div role="group" aria-label="Move" style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        <button type="button" data-testid="nav-forward" {...hold("forward", 1)}>Forward</button>
        <button type="button" data-testid="nav-back" {...hold("forward", -1)}>Back</button>
        <button type="button" data-testid="nav-right" {...hold("strafe", 1)}>Strafe right</button>
        {mode === "fly" ? <button type="button" data-testid="nav-rise" {...hold("rise", 1)}>Rise</button> : null}
      </div>
      <pre data-testid="grounds-pose" style={{ fontSize: 11 }}>{pose}</pre>
      <div data-testid="grounds-stage" style={{ width: 640, height: 400, position: "relative" }}>
        <ImmersiveSpaceStage
          key={place}
          ref={stageRef}
          space={space}
          stop={0}
          look={{ x: 0, y: 0 }}
          reducedMotion
          navigationMode={mode}
          navInput={navInput}
          label={space.name}
        />
      </div>
      <div style={{ marginTop: 24 }}>
        <SpaceSection value={space} heading={space.name} showPose />
      </div>
    </main>
  );
}
