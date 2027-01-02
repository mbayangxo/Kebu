"use client";

import { SpaceSection } from "@/app/components/create/space-section";
import { restaurantRoom, type ImmersiveSpace } from "@/lib/create/immersive-space";

function walkRoom(): ImmersiveSpace {
  const base = restaurantRoom();
  return {
    ...base,
    name: "Walk rooms",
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

export function SpaceWalkFixture() {
  return (
    <main data-space-walk-fixture style={{ padding: 16 }}>
      <p style={{ fontSize: 12 }}>Visitor walk QA fixture (ledger D34). Use Walk, then Forward, to enter the Kitchen. Not shown to customers.</p>
      <SpaceSection value={walkRoom()} heading="Walk rooms" showPose />
    </main>
  );
}
