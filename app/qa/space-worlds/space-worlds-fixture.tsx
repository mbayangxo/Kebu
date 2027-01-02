"use client";

import { SpaceSection } from "@/app/components/create/space-section";
import { mediaGallery, restaurantRoom, type ImmersiveSpace } from "@/lib/create/immersive-space";
import { annexStopCamera } from "@/lib/create/space-rooms";

const kitchen = { id: "kitchen", name: "Kitchen", attach: "north" as const, length: 6, width: 6, height: 3.2, doorwayWidth: 1.4, doorwayHeight: 2.2 };

function worldsSpace(): ImmersiveSpace {
  const home = restaurantRoom();
  const gallery = mediaGallery();
  return {
    ...home,
    name: "Dining room",
    layout: { kind: "room", tableRows: 0, tableCols: 0, chairsPerTable: 0, pendants: false, windowsOnBackWall: 0, counter: false },
    objects: [{ id: "portal-surface", type: "plane", position: [0, 1.35, 0.2], rotationY: 0, size: [1.2, 2.2, 0.05] }],
    stops: [
      { id: "room", title: "Room", heading: "Welcome", body: "Enter the gallery, or walk to the kitchen.", camera: { position: [0, 1.6, 2], target: [0, 1.4, -8], fov: 55 } },
      { id: "kitchen", title: "Kitchen", heading: "Kitchen", body: "This chapter stands in the adjoining kitchen.", camera: annexStopCamera(home.shell, kitchen) },
    ],
    surfaces: [],
    timelines: [],
    state: {},
    interactions: [
      { id: "doorway", trigger: { type: "click", target: "portal-surface" }, conditions: [], actions: [{ type: "enter-portal", spaceId: "gallery" }] },
    ],
    annexes: [kitchen],
    worlds: {
      gallery: {
        ...gallery,
        objects: [...gallery.objects, { id: "return-portal", type: "plane", position: [0.2, 1.45, 0.8], rotationY: 0, size: [1.2, 2.2, 0.05] }],
        interactions: [
          ...(gallery.interactions ?? []),
          { id: "return", trigger: { type: "click", target: "return-portal" }, conditions: [], actions: [{ type: "enter-portal", spaceId: "home" }] },
        ],
      },
    },
  };
}

export function SpaceWorldsFixture() {
  return (
    <main data-space-worlds-fixture style={{ padding: 16 }}>
      <p style={{ fontSize: 12 }}>Connected-spaces QA fixture (ledger D34). Enter the gallery, return home, then open the Kitchen chapter. Not shown to customers.</p>
      <SpaceSection value={worldsSpace()} heading="Connected spaces" showPose />
    </main>
  );
}
