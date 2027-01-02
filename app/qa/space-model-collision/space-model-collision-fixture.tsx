"use client";

import { useEffect, useRef, useState } from "react";
import { ImmersiveSpaceStage, type SpaceStageHandle } from "@/app/components/create/immersive-space-stage";
import type { FreeNavigationInput, ImmersiveSpace } from "@/lib/create/immersive-space";

const ZERO: FreeNavigationInput = { forward: 0, strafe: 0, rise: 0 };
const flatMaterial = { color: "#8a8175", roughness: 0.6, metalness: 0, pattern: "none" as const };

/**
 * Walk collision against a real imported GLB. The model sits on the
 * forward path. Collision must use the loaded mesh footprint, not let the
 * visitor pass through the import.
 */
function modelCollisionRoom(): ImmersiveSpace {
  return {
    version: 1,
    name: "Model collision QA room",
    shell: { kind: "box", length: 12, width: 6, height: 3 },
    materials: {
      shell: flatMaterial, trim: flatMaterial, floor: flatMaterial, upholstery: flatMaterial,
      accent: flatMaterial, wood: flatMaterial, metal: flatMaterial, light: flatMaterial,
    },
    time: "day",
    lighting: { interior: 1, daylight: 1, exposure: 1 },
    layout: { kind: "room", tableRows: 0, tableCols: 0, chairsPerTable: 0, windowsOnBackWall: 0, pendants: false, counter: false },
    objects: [
      { id: "imported-box", type: "model", position: [0, 0, 1.5], rotationY: 0, modelUrl: "/demo/3d/textured-box.glb", label: "Imported box" },
    ],
    stops: [{ id: "start", title: "Start", heading: "Model collision", body: "Walk forward into the imported model.", camera: { position: [0, 1.6, 4.2], target: [0, 1.1, 0], fov: 60 } }],
  };
}

export function SpaceModelCollisionFixture() {
  const stageRef = useRef<SpaceStageHandle>(null);
  const [navInput, setNavInput] = useState<FreeNavigationInput>(ZERO);
  const [pose, setPose] = useState<string>("(not ready)");
  const [space] = useState(() => modelCollisionRoom());

  useEffect(() => {
    const id = setInterval(() => {
      const p = stageRef.current?.currentPose();
      setPose(p ? JSON.stringify({ position: p.position.map((v) => Math.round(v * 1000) / 1000) }) : "(not ready)");
    }, 100);
    return () => clearInterval(id);
  }, []);

  return (
    <div data-space-model-collision-fixture style={{ padding: 12 }}>
      <p style={{ fontSize: 12 }}>Imported-model collision QA fixture (ledger D34). Not shown to customers.</p>
      <div role="group" aria-label="Model collision move" style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        <button
          type="button"
          data-testid="model-collision-forward"
          onPointerDown={() => setNavInput((n) => ({ ...n, forward: 1 }))}
          onPointerUp={() => setNavInput((n) => ({ ...n, forward: 0 }))}
          onPointerLeave={() => setNavInput((n) => ({ ...n, forward: 0 }))}
        >
          Forward
        </button>
      </div>
      <pre data-testid="model-collision-pose" style={{ fontSize: 11 }}>{pose}</pre>
      <div style={{ width: 480, height: 320, position: "relative" }}>
        <ImmersiveSpaceStage
          ref={stageRef}
          space={space}
          stop={0}
          look={{ x: 0, y: 0 }}
          reducedMotion={false}
          label="Model collision QA fixture"
          navigationMode="walk"
          navInput={navInput}
        />
      </div>
    </div>
  );
}
