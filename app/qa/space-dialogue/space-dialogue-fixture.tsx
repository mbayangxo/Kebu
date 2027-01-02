"use client";

import { SpaceSection } from "@/app/components/create/space-section";
import { restaurantRoom, type ImmersiveSpace } from "@/lib/create/immersive-space";

/**
 * Isolated D34 characters/dialogue proof. Empty room, one person on the
 * camera sightline, two spoken lines. Development-only, no customer data.
 */
function dialogueRoom(): ImmersiveSpace {
  const base = restaurantRoom();
  return {
    ...base,
    name: "Dialogue room",
    layout: { kind: "room", tableRows: 0, tableCols: 0, chairsPerTable: 0, pendants: false, windowsOnBackWall: 0, counter: false },
    objects: [],
    // The restaurant preset's later stops point at tables this empty room
    // no longer generates. A dedicated stop aimed at Amina is required,
    // the same lesson the panel fixture already recorded for its counter.
    stops: [{ id: "room", title: "Room", heading: "Welcome", body: "Click Amina to talk.", camera: { position: [0, 1.55, 4.4], target: [0, 1.15, 2.4], fov: 50 } }],
    surfaces: [],
    timelines: [],
    state: {},
    interactions: [],
    characters: [
      {
        id: "amina",
        name: "Amina",
        position: [0, 0, 2.4],
        rotationY: 180,
        color: "#c4a574",
        lines: [
          { id: "line-1", text: "Welcome in. The kitchen is ready when you are." },
          { id: "line-2", text: "Ask me if you want a table by the window." },
        ],
      },
    ],
  };
}

export function SpaceDialogueFixture() {
  return (
    <main data-space-dialogue-fixture style={{ padding: 16, maxWidth: 880 }}>
      <p style={{ fontSize: 12 }}>Character dialogue QA fixture (ledger D34). Click Amina, or use Talk in the text view. Not shown to customers.</p>
      <SpaceSection value={dialogueRoom()} heading="Dialogue room" />
    </main>
  );
}
