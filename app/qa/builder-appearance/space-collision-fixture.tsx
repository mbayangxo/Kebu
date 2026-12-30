"use client";

import { useEffect, useRef, useState } from "react";
import { ImmersiveSpaceStage, type SpaceStageHandle } from "@/app/components/create/immersive-space-stage";
import type { FreeNavigationInput, ImmersiveSpace } from "@/lib/create/immersive-space";

const ZERO: FreeNavigationInput = { forward: 0, strafe: 0, rise: 0 };

const flatMaterial = { color: "#999999", roughness: 0.6, metalness: 0, pattern: "none" as const };

/**
 * Real-browser proof for camera-vs-furniture collision (ledger D34's own
 * "separate, named next piece" — see clampToShell's doc comment in
 * lib/create/immersive-space.ts) AND the spawn-exemption mechanism
 * (`initialSpawnExemptions`/`updateSpawnExemptions`) that makes built-in
 * furniture collision safe to default on at all.
 *
 * Two real obstacles, deliberately placed to prove two different things in
 * one walk-forward run:
 *   - "spawn-chair": positioned exactly at the starting camera's own
 *     spawn point (the real, reproduced regression — a camera position
 *     spawning inside/overlapping a real obstacle, found when built-in
 *     furniture got a real default footprint and `restaurantRoom()`'s own
 *     authored stop-0 camera turned out to already overlap a real chair).
 *     Walking forward must make REAL progress immediately despite this,
 *     proving the spawn exemption works, not just that it exists.
 *   - "crate": a real, NEVER-exempt obstacle further along the same path.
 *     Reaching it proves collision resumes normally once genuinely clear
 *     of the spawn obstacle — the exemption is real and scoped, not a
 *     blanket "collision off for a while" that would let the visitor pass
 *     through unrelated furniture too.
 *
 * Separate fixture/room from free-navigation-fixture.tsx (own testids, own
 * space) so this suite's forward movement can't be read as interfering
 * with that fixture's own distance assertions, and vice versa.
 */
function collisionTestRoom(): ImmersiveSpace {
  return {
    version: 1,
    name: "Collision QA room",
    shell: { kind: "box", length: 14, width: 6, height: 3 },
    materials: {
      shell: flatMaterial, trim: flatMaterial, floor: flatMaterial, upholstery: flatMaterial,
      accent: flatMaterial, wood: flatMaterial, metal: flatMaterial, light: flatMaterial,
    },
    time: "day",
    lighting: { interior: 1, daylight: 1, exposure: 1 },
    layout: { kind: "room", tableRows: 0, tableCols: 0, chairsPerTable: 0, windowsOnBackWall: 0, pendants: false, counter: false },
    objects: [
      // Overlaps the starting camera position exactly (0,_,5) — the real regression case.
      { id: "spawn-chair", type: "box", position: [0, 0.5, 5], rotationY: 0, size: [1.2, 1, 1.2], material: "upholstery", label: "Spawn chair" },
      // A real, never-exempt obstacle further down the same forward path.
      { id: "crate", type: "box", position: [0, 0.5, 2], rotationY: 0, size: [2, 1, 2], material: "wood", label: "Crate" },
    ],
    stops: [{ id: "start", title: "Start", heading: "Collision test", body: "Spawns inside a chair; walk forward into the crate beyond it.", camera: { position: [0, 1.6, 5], target: [0, 1.1, -5], fov: 60 } }],
  };
}

export function SpaceCollisionFixture() {
  const stageRef = useRef<SpaceStageHandle>(null);
  const [navInput, setNavInput] = useState<FreeNavigationInput>(ZERO);
  const [pose, setPose] = useState<string>("(not ready)");
  const [space] = useState(() => collisionTestRoom());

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
    <div data-space-collision-fixture style={{ padding: 12 }}>
      <p style={{ fontSize: 12 }}>Camera-vs-furniture collision QA fixture (ledger D34). Not shown to customers.</p>
      <div role="group" aria-label="Collision move" style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        <button type="button" data-testid="collision-nav-forward" {...hold("forward", 1)}>Forward</button>
        <button type="button" data-testid="collision-nav-strafe-right" {...hold("strafe", 1)}>Strafe right</button>
      </div>
      <pre data-testid="collision-pose" style={{ fontSize: 11 }}>{pose}</pre>
      <div style={{ width: 480, height: 320, position: "relative" }}>
        <ImmersiveSpaceStage
          ref={stageRef}
          space={space}
          stop={0}
          look={{ x: 0, y: 0 }}
          reducedMotion={false}
          label="Collision QA fixture"
          navigationMode="walk"
          navInput={navInput}
        />
      </div>
    </div>
  );
}
