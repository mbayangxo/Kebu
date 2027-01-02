"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import type { FreeNavigationInput } from "@/lib/create/immersive-space";

export const ZERO_NAV: FreeNavigationInput = { forward: 0, strafe: 0, rise: 0 };
export const ZERO_ORBIT = { yawDelta: 0, pitchDelta: 0, zoom: 0 };
export type SpaceNavMode = "chapters" | "walk" | "fly" | "orbit";
export type SpaceOrbitInput = typeof ZERO_ORBIT;

/**
 * Shared published-visitor navigation for any 3D space host — SpaceSection,
 * the K-Direction cabin, and the NDAOAN screening room. Default remains
 * chapter jumps; Walk / Fly / Orbit are opt-in and Chapters returns.
 */
export function useSpaceVisitorNav() {
  const [navMode, setNavMode] = useState<SpaceNavMode>("chapters");
  const [navInput, setNavInput] = useState<FreeNavigationInput>(ZERO_NAV);
  const [orbitInput, setOrbitInput] = useState<SpaceOrbitInput>(ZERO_ORBIT);
  const keys = useRef(new Set<string>());

  const applyKeys = (mode: SpaceNavMode) => {
    const held = keys.current;
    if (mode === "orbit") {
      setOrbitInput({
        yawDelta: (held.has("arrowright") || held.has("e") ? 1 : 0) + (held.has("arrowleft") || held.has("q") ? -1 : 0),
        pitchDelta: (held.has("arrowup") ? 1 : 0) + (held.has("arrowdown") ? -1 : 0),
        zoom: (held.has("=") || held.has("+") ? 1 : 0) + (held.has("-") || held.has("_") ? -1 : 0),
      });
      return;
    }
    setNavInput({
      forward: (held.has("w") || held.has("arrowup") ? 1 : 0) + (held.has("s") || held.has("arrowdown") ? -1 : 0),
      strafe: (held.has("d") || held.has("arrowright") ? 1 : 0) + (held.has("a") || held.has("arrowleft") ? -1 : 0),
      rise: mode === "fly" ? (held.has("r") || held.has("pageup") ? 1 : 0) + (held.has("f") || held.has("pagedown") ? -1 : 0) : 0,
    });
  };

  const enterNav = (mode: SpaceNavMode) => {
    setNavMode(mode);
    setNavInput(ZERO_NAV);
    setOrbitInput(ZERO_ORBIT);
    keys.current.clear();
  };

  const hold = (axis: keyof FreeNavigationInput, value: number) => ({
    onPointerDown: () => setNavInput((n) => ({ ...n, [axis]: value })),
    onPointerUp: () => setNavInput((n) => ({ ...n, [axis]: 0 })),
    onPointerLeave: () => setNavInput((n) => ({ ...n, [axis]: 0 })),
  });
  const holdOrbit = (axis: keyof SpaceOrbitInput, value: number) => ({
    onPointerDown: () => setOrbitInput((n) => ({ ...n, [axis]: value })),
    onPointerUp: () => setOrbitInput((n) => ({ ...n, [axis]: 0 })),
    onPointerLeave: () => setOrbitInput((n) => ({ ...n, [axis]: 0 })),
  });

  const handleKeyDown = (e: KeyboardEvent) => {
    if (navMode === "chapters") return false;
    const key = e.key.toLowerCase();
    const moveKeys = ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"];
    const flyKeys = navMode === "fly" ? ["r", "f", "pageup", "pagedown"] : [];
    const orbitKeys = navMode === "orbit" ? ["q", "e", "=", "+", "-", "_"] : [];
    if ([...moveKeys, ...flyKeys, ...orbitKeys].includes(key)) {
      keys.current.add(key);
      applyKeys(navMode);
      e.preventDefault();
      return true;
    }
    return false;
  };

  const handleKeyUp = (e: KeyboardEvent) => {
    if (navMode === "chapters") return;
    keys.current.delete(e.key.toLowerCase());
    applyKeys(navMode);
  };

  return { navMode, navInput, orbitInput, enterNav, hold, holdOrbit, handleKeyDown, handleKeyUp };
}

export function SpaceVisitorNavTools({
  navMode,
  enterNav,
}: {
  navMode: SpaceNavMode;
  enterNav: (mode: SpaceNavMode) => void;
}) {
  return (
    <>
      <button type="button" aria-pressed={navMode === "walk"} onClick={() => enterNav("walk")}>Walk</button>
      <button type="button" aria-pressed={navMode === "fly"} onClick={() => enterNav("fly")}>Fly</button>
      <button type="button" aria-pressed={navMode === "orbit"} onClick={() => enterNav("orbit")}>Orbit</button>
      {navMode !== "chapters" ? <button type="button" onClick={() => enterNav("chapters")}>Chapters</button> : null}
    </>
  );
}

export function SpaceVisitorNavPads({
  navMode,
  hold,
  holdOrbit,
}: {
  navMode: SpaceNavMode;
  hold: ReturnType<typeof useSpaceVisitorNav>["hold"];
  holdOrbit: ReturnType<typeof useSpaceVisitorNav>["holdOrbit"];
}) {
  if (navMode === "walk" || navMode === "fly") {
    return (
      <div className="kebu-space-walk" role="group" aria-label={navMode === "fly" ? "Fly" : "Walk"}>
        <button type="button" data-testid="space-walk-forward" {...hold("forward", 1)}>Forward</button>
        <button type="button" data-testid="space-walk-back" {...hold("forward", -1)}>Back</button>
        <button type="button" data-testid="space-walk-left" {...hold("strafe", -1)}>Left</button>
        <button type="button" data-testid="space-walk-right" {...hold("strafe", 1)}>Right</button>
        {navMode === "fly" ? (
          <>
            <button type="button" data-testid="space-fly-rise" {...hold("rise", 1)}>Rise</button>
            <button type="button" data-testid="space-fly-descend" {...hold("rise", -1)}>Descend</button>
          </>
        ) : null}
      </div>
    );
  }
  if (navMode === "orbit") {
    return (
      <div className="kebu-space-walk" role="group" aria-label="Orbit">
        <button type="button" data-testid="space-orbit-left" {...holdOrbit("yawDelta", -1)}>Orbit left</button>
        <button type="button" data-testid="space-orbit-right" {...holdOrbit("yawDelta", 1)}>Orbit right</button>
        <button type="button" data-testid="space-orbit-up" {...holdOrbit("pitchDelta", 1)}>Tilt up</button>
        <button type="button" data-testid="space-orbit-down" {...holdOrbit("pitchDelta", -1)}>Tilt down</button>
        <button type="button" data-testid="space-orbit-in" {...holdOrbit("zoom", 1)}>Closer</button>
        <button type="button" data-testid="space-orbit-out" {...holdOrbit("zoom", -1)}>Farther</button>
      </div>
    );
  }
  return null;
}
