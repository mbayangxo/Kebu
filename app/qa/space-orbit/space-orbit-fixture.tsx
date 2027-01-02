"use client";

import { SpaceSection } from "@/app/components/create/space-section";
import { restaurantRoom, type ImmersiveSpace } from "@/lib/create/immersive-space";

function orbitRoom(): ImmersiveSpace {
  const base = restaurantRoom();
  return {
    ...base,
    name: "Orbit room",
    layout: { kind: "room", tableRows: 0, tableCols: 0, chairsPerTable: 0, pendants: false, windowsOnBackWall: 0, counter: false },
    objects: [],
    stops: [{ id: "room", title: "Room", heading: "Welcome", body: "Orbit around this view.", camera: { position: [0, 1.6, 2], target: [0, 1.4, -2], fov: 55 } }],
    surfaces: [],
    timelines: [],
    state: {},
    interactions: [],
  };
}

export function SpaceOrbitFixture() {
  return (
    <main data-space-orbit-fixture style={{ padding: 16 }}>
      <p style={{ fontSize: 12 }}>Visitor orbit QA fixture (ledger D34). Use Orbit, then Orbit right. Not shown to customers.</p>
      <SpaceSection value={orbitRoom()} heading="Orbit room" showPose />
    </main>
  );
}
