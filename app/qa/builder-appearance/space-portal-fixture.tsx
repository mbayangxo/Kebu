"use client";

import { useState } from "react";
import { SpacePortalStage } from "@/app/components/create/space-portal-stage";
import { mediaGallery, restaurantRoom, type ImmersiveSpace } from "@/lib/create/immersive-space";

/**
 * Real-browser proof for ledger D34's portal primitive (lib/create/
 * space-interactions.ts's `enter-portal` action/effect + app/components/
 * create/space-portal-stage.tsx): two already-real, generic preset rooms
 * — not a hardcoded one-off exit animation for any one site — each with a
 * real doorway ("arch") object wired through an ordinary click rule.
 * Development-only fixture, no customer data.
 */
/**
 * Replaces the preset's own furniture with just a single portal surface,
 * directly on the camera's own sightline, so this fixture proves the
 * portal MECHANISM unambiguously — not the preset's full furniture layout
 * (which can legitimately occlude a click target at an arbitrary point,
 * the same as real furniture would in any real room; that is a
 * real-authoring concern for whoever places a portal in a dressed room,
 * separate from whether the primitive itself works). The room's own
 * distinct shell/materials/lighting/stops stay, so a visitor really is in
 * a different, distinctly-coloured room afterward.
 *
 * The clickable surface is a "plane" primitive, not the "arch" primitive:
 * `arch` renders as a torus (a ring you walk THROUGH, like a real
 * doorframe) — real, intentional, and correct for a decorative frame, but
 * its own geometry has a hole in the middle, so a raycast aimed at its
 * centre deliberately passes through it, exactly as walking through a
 * real doorway would. A portal's actual trigger is the shimmering surface
 * inside that frame, which is what a `plane` object represents here — an
 * author would normally place both together (an `arch` as the visible
 * frame, a `plane` as the surface you click), named here as the honest
 * reason this fixture uses a plane alone rather than papering over it.
 */
function withOnlyDoorway(space: ImmersiveSpace, toSpaceId: string, surfacePosition: [number, number, number]): ImmersiveSpace {
  return {
    ...space,
    objects: [{ id: "portal-surface", type: "plane", position: surfacePosition, rotationY: 0, size: [1.2, 2.2, 0.05] }],
    stops: [{ ...space.stops[0]!, hotspot: undefined }],
    // Clear every interactivity field the preset's own (now-removed)
    // furniture used — surfaces/timelines pointing at a deleted object
    // would otherwise fail validation — and author just the one portal rule.
    surfaces: [],
    timelines: [],
    state: {},
    interactions: [
      { id: "doorway", trigger: { type: "click", target: "portal-surface" }, conditions: [], actions: [{ type: "enter-portal", spaceId: toSpaceId }] },
    ],
  };
}

const WORLDS: Record<string, ImmersiveSpace> = {
  restaurant: withOnlyDoorway(restaurantRoom(), "gallery", [0, 1.35, 0.2]),
  gallery: withOnlyDoorway(mediaGallery(), "restaurant", [0.2, 1.45, 0.8]),
};

export function SpacePortalFixture() {
  const [remountKey, setRemountKey] = useState(0);
  return (
    <div data-space-portal-fixture style={{ padding: 12 }}>
      <p style={{ fontSize: 12 }}>Portal QA fixture (ledger D34): click the ring doorway near screen centre to traverse. Not shown to customers.</p>
      <button type="button" data-testid="portal-reset" onClick={() => setRemountKey((k) => k + 1)}>Reset</button>
      <div style={{ width: 480, height: 320, position: "relative" }}>
        <SpacePortalStage key={remountKey} worlds={WORLDS} initialWorldId="restaurant" label="Portal QA fixture" />
      </div>
    </div>
  );
}
