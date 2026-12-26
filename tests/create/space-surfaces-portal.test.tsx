// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { useSpaceRuntime } from "@/app/components/create/space-surfaces";
import { restaurantRoom, type ImmersiveSpace } from "@/lib/create/immersive-space";

/**
 * Real coverage for ledger D34's portal effect reaching the ONE hook real
 * sites actually render through (`useSpaceRuntime`, used by the generic,
 * already-shipped `SpaceSection` Builder block — the standalone
 * `SpacePortalStage` built alongside it is a second, deliberately simpler
 * demonstration, not the only real path). Neither this hook nor
 * `SpaceSection` had any test coverage before this change (a pre-existing
 * gap, not introduced here) — this closes it for the piece this round
 * touched.
 */
function spaceWithDoorway(toSpaceId: string): ImmersiveSpace {
  const base = restaurantRoom();
  return {
    ...base,
    objects: [{ id: "portal-surface", type: "plane", position: [0, 1.2, 0], rotationY: 0, size: [1, 2, 0.05] }],
    surfaces: [],
    timelines: [],
    state: {},
    interactions: [
      { id: "doorway", trigger: { type: "click", target: "portal-surface" }, conditions: [], actions: [{ type: "enter-portal", spaceId: toSpaceId, stopId: "welcome" }] },
      { id: "other", trigger: { type: "click", target: "other-thing" }, conditions: [], actions: [{ type: "toggle-state", key: "mode" }] },
    ],
  };
}

describe("useSpaceRuntime — the portal effect reaches a real host callback", () => {
  afterEach(() => cleanup());

  it("calls onPortal with the target space and chapter when the visitor clicks the portal", () => {
    const onPortal = vi.fn();
    const onChapter = vi.fn();
    const space = spaceWithDoorway("artist-world");
    const { result } = renderHook(() => useSpaceRuntime(space, { reducedMotion: false, stop: 0, scroll: 0, onChapter, onPortal }));

    act(() => { result.current.onObjectClick("portal-surface"); });
    expect(onPortal).toHaveBeenCalledWith("artist-world", "welcome");
    expect(onChapter).not.toHaveBeenCalled(); // a portal is not a chapter change in THIS space
  });

  it("clicking anything else never calls onPortal", () => {
    const onPortal = vi.fn();
    const space = spaceWithDoorway("artist-world");
    const { result } = renderHook(() => useSpaceRuntime(space, { reducedMotion: false, stop: 0, scroll: 0, onChapter: vi.fn(), onPortal }));

    act(() => { result.current.onObjectClick("other-thing"); });
    expect(onPortal).not.toHaveBeenCalled();
  });

  it("omitting onPortal is safe — a portal rule is schema-valid but does nothing here, never throws", () => {
    const space = spaceWithDoorway("artist-world");
    const { result } = renderHook(() => useSpaceRuntime(space, { reducedMotion: false, stop: 0, scroll: 0, onChapter: vi.fn() }));
    expect(() => act(() => { result.current.onObjectClick("portal-surface"); })).not.toThrow();
  });
});

function spaceWithKiosk(panelId: string): ImmersiveSpace {
  const base = restaurantRoom();
  return {
    ...base,
    objects: [{ id: "counter", type: "counter", position: [0, 0, 0], rotationY: 0 }],
    surfaces: [],
    timelines: [],
    state: {},
    interactions: [
      { id: "kiosk", trigger: { type: "click", target: "counter" }, conditions: [], actions: [{ type: "open-panel", panelId }] },
      { id: "other", trigger: { type: "click", target: "other-thing" }, conditions: [], actions: [{ type: "toggle-state", key: "mode" }] },
    ],
  };
}

describe("useSpaceRuntime — the panel effect reaches a real host callback (ledger D34 business-workflow integration, D26/D27's structural blocker)", () => {
  afterEach(() => cleanup());

  it("calls onPanel with the panel id when the visitor clicks the kiosk", () => {
    const onPanel = vi.fn();
    const space = spaceWithKiosk("registration");
    const { result } = renderHook(() => useSpaceRuntime(space, { reducedMotion: false, stop: 0, scroll: 0, onChapter: vi.fn(), onPanel }));

    act(() => { result.current.onObjectClick("counter"); });
    expect(onPanel).toHaveBeenCalledWith("registration");
  });

  it("clicking anything else never calls onPanel", () => {
    const onPanel = vi.fn();
    const space = spaceWithKiosk("registration");
    const { result } = renderHook(() => useSpaceRuntime(space, { reducedMotion: false, stop: 0, scroll: 0, onChapter: vi.fn(), onPanel }));

    act(() => { result.current.onObjectClick("other-thing"); });
    expect(onPanel).not.toHaveBeenCalled();
  });

  it("omitting onPanel is safe — an open-panel rule is schema-valid but does nothing here, never throws", () => {
    const space = spaceWithKiosk("registration");
    const { result } = renderHook(() => useSpaceRuntime(space, { reducedMotion: false, stop: 0, scroll: 0, onChapter: vi.fn() }));
    expect(() => act(() => { result.current.onObjectClick("counter"); })).not.toThrow();
  });
});
