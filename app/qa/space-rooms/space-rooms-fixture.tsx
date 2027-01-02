"use client";

import { useEffect, useRef, useState } from "react";
import { ImmersiveSpaceStage, type SpaceStageHandle } from "@/app/components/create/immersive-space-stage";
import { restaurantRoom, type FreeNavigationInput, type ImmersiveSpace } from "@/lib/create/immersive-space";

const ZERO: FreeNavigationInput = { forward: 0, strafe: 0, rise: 0 };

/**
 * Isolated D34 multi-room proof. Empty dining room plus a kitchen through
 * the front doorway. Development-only, no customer data.
 */
function roomsSpace(): ImmersiveSpace {
  const base = restaurantRoom();
  return {
    ...base,
    name: "Two rooms",
    layout: { kind: "room", tableRows: 0, tableCols: 0, chairsPerTable: 0, pendants: false, windowsOnBackWall: 0, counter: false },
    objects: [],
    stops: [{ id: "room", title: "Room", heading: "Welcome", body: "Walk through the front doorway.", camera: { position: [0, 1.6, 2], target: [0, 1.4, -8], fov: 55 } }],
    surfaces: [],
    timelines: [],
    state: {},
    interactions: [],
    annexes: [
      { id: "kitchen", name: "Kitchen", attach: "north", length: 6, width: 6, height: 3.2, doorwayWidth: 1.4, doorwayHeight: 2.2 },
    ],
  };
}

export function SpaceRoomsFixture() {
  const stageRef = useRef<SpaceStageHandle>(null);
  const [mode, setMode] = useState<"chapters" | "walk">("chapters");
  const [navInput, setNavInput] = useState<FreeNavigationInput>(ZERO);
  const [pose, setPose] = useState("(not ready)");
  const [space] = useState(roomsSpace);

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
    <main data-space-rooms-fixture style={{ padding: 16, maxWidth: 880 }}>
      <p style={{ fontSize: 12 }}>Multi-room QA fixture (ledger D34). Walk through the front doorway into the Kitchen. Not shown to customers.</p>
      <div role="group" aria-label="Navigation mode" style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        <button type="button" data-testid="mode-chapters" aria-pressed={mode === "chapters"} onClick={() => { setMode("chapters"); setNavInput(ZERO); }}>chapters</button>
        <button type="button" data-testid="mode-walk" aria-pressed={mode === "walk"} onClick={() => { setMode("walk"); setNavInput(ZERO); }}>walk</button>
      </div>
      {mode === "walk" ? (
        <div role="group" aria-label="Move" style={{ display: "flex", gap: 6, marginBottom: 8 }}>
          <button type="button" data-testid="nav-forward" {...hold("forward", 1)}>Forward</button>
          <button type="button" data-testid="nav-back" {...hold("forward", -1)}>Back</button>
          <button type="button" data-testid="nav-left" {...hold("strafe", -1)}>Strafe left</button>
          <button type="button" data-testid="nav-right" {...hold("strafe", 1)}>Strafe right</button>
        </div>
      ) : null}
      <pre data-testid="rooms-pose" style={{ fontSize: 11 }}>{pose}</pre>
      <div style={{ width: 640, height: 400, position: "relative" }}>
        <ImmersiveSpaceStage
          ref={stageRef}
          space={space}
          stop={0}
          look={{ x: 0, y: 0 }}
          reducedMotion
          navigationMode={mode}
          navInput={navInput}
          label="Two rooms"
        />
      </div>
    </main>
  );
}
