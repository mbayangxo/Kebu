/**
 * Connected adjoining rooms for a box-shell immersive space (ledger D34).
 * Pure geometry: origin, doorway corridor, and the walk/fly clamp that lets
 * a visitor pass through a doorway without leaving the building.
 *
 * Axes match immersive-space.ts: x across, y up, z along the space
 * (front/north at negative z, rear/south at positive z).
 */

export const ANNEX_WALLS = ["north", "south", "east", "west"] as const;
export type AnnexWall = (typeof ANNEX_WALLS)[number];

export type SpaceAnnex = {
  id: string;
  name: string;
  attach: AnnexWall;
  length: number;
  width: number;
  height: number;
  doorwayWidth: number;
  doorwayHeight: number;
};

export type RoomShell = { length: number; width: number; height: number; kind?: string };
export type Vec3 = [number, number, number];

const DEFAULT_MARGIN = 0.3;

/** Outdoor apron in front of a building, in metres. The front wall opens onto it. */
export const BUILDING_APRON_DEPTH = 8;
export const BUILDING_DOOR_WIDTH = 1.6;
export const BUILDING_DOOR_HEIGHT = 2.2;

/** A chapter camera standing just inside an adjoining room, looking toward its far wall. */
export function annexStopCamera(shell: RoomShell, annex: Pick<SpaceAnnex, "attach" | "length" | "width" | "height">): { position: Vec3; target: Vec3; fov: number } {
  const [ox, , oz] = annexOrigin(shell, annex);
  const eye = Math.min(1.6, Math.max(1.2, annex.height * 0.48));
  if (annex.attach === "north") return { position: [ox, eye, oz + annex.length / 2 - 1.1], target: [ox, eye - 0.2, oz - annex.length / 2 + 0.6], fov: 55 };
  if (annex.attach === "south") return { position: [ox, eye, oz - annex.length / 2 + 1.1], target: [ox, eye - 0.2, oz + annex.length / 2 - 0.6], fov: 55 };
  if (annex.attach === "east") return { position: [ox - annex.width / 2 + 1.1, eye, oz], target: [ox + annex.width / 2 - 0.6, eye - 0.2, oz], fov: 55 };
  return { position: [ox + annex.width / 2 - 1.1, eye, oz], target: [ox - annex.width / 2 + 0.6, eye - 0.2, oz], fov: 55 };
}

/** Floor-centre of an adjoining room, sitting flush against the named main-room wall. */
export function annexOrigin(shell: RoomShell, annex: Pick<SpaceAnnex, "attach" | "length" | "width">): Vec3 {
  const halfL = shell.length / 2;
  const halfW = shell.width / 2;
  if (annex.attach === "north") return [0, 0, -(halfL + annex.length / 2)];
  if (annex.attach === "south") return [0, 0, halfL + annex.length / 2];
  if (annex.attach === "east") return [halfW + annex.width / 2, 0, 0];
  return [-(halfW + annex.width / 2), 0, 0];
}

function clampY(y: number, height: number, margin: number): number {
  return Math.max(margin, Math.min(Math.max(margin, height - margin), y));
}

function clampBox(position: Vec3, minX: number, maxX: number, minZ: number, maxZ: number, height: number, margin: number): Vec3 {
  return [
    Math.max(minX, Math.min(maxX, position[0])),
    clampY(position[1], height, margin),
    Math.max(minZ, Math.min(maxZ, position[2])),
  ];
}

function inRange(n: number, min: number, max: number): boolean {
  return n >= min - 1e-9 && n <= max + 1e-9;
}

function doorwayHalf(annex: SpaceAnnex): number {
  return Math.max(0.2, annex.doorwayWidth / 2 - 0.08);
}

/** True when the visitor is in the opening that joins the main room to this annex. */
export function inAnnexDoorway(position: Vec3, shell: RoomShell, annex: SpaceAnnex, margin = DEFAULT_MARGIN): boolean {
  const half = doorwayHalf(annex);
  const yOk = inRange(position[1], margin, Math.max(margin, Math.min(shell.height, annex.height) - margin));
  if (!yOk) return false;
  const halfL = shell.length / 2;
  const halfW = shell.width / 2;
  const pad = margin + 0.08;
  if (annex.attach === "north") {
    return Math.abs(position[0]) <= half && inRange(position[2], -halfL - pad, -halfL + pad);
  }
  if (annex.attach === "south") {
    return Math.abs(position[0]) <= half && inRange(position[2], halfL - pad, halfL + pad);
  }
  if (annex.attach === "east") {
    return Math.abs(position[2]) <= half && inRange(position[0], halfW - pad, halfW + pad);
  }
  return Math.abs(position[2]) <= half && inRange(position[0], -halfW - pad, -halfW + pad);
}

function clampDoorway(position: Vec3, shell: RoomShell, annex: SpaceAnnex, margin: number): Vec3 {
  const half = doorwayHalf(annex);
  const height = Math.min(shell.height, annex.height);
  const halfL = shell.length / 2;
  const halfW = shell.width / 2;
  const pad = margin + 0.08;
  if (annex.attach === "north" || annex.attach === "south") {
    const zMin = annex.attach === "north" ? -halfL - pad : halfL - pad;
    const zMax = annex.attach === "north" ? -halfL + pad : halfL + pad;
    return [Math.max(-half, Math.min(half, position[0])), clampY(position[1], height, margin), Math.max(zMin, Math.min(zMax, position[2]))];
  }
  const xMin = annex.attach === "west" ? -halfW - pad : halfW - pad;
  const xMax = annex.attach === "west" ? -halfW + pad : halfW + pad;
  return [Math.max(xMin, Math.min(xMax, position[0])), clampY(position[1], height, margin), Math.max(-half, Math.min(half, position[2]))];
}

function insideMain(position: Vec3, shell: RoomShell, margin: number): boolean {
  const halfW = Math.max(0, shell.width / 2 - margin);
  const halfL = Math.max(0, shell.length / 2 - margin);
  return inRange(position[0], -halfW, halfW) && inRange(position[2], -halfL, halfL);
}

function annexBounds(shell: RoomShell, annex: SpaceAnnex, margin: number) {
  const [ox, , oz] = annexOrigin(shell, annex);
  return {
    minX: ox - annex.width / 2 + margin,
    maxX: ox + annex.width / 2 - margin,
    minZ: oz - annex.length / 2 + margin,
    maxZ: oz + annex.length / 2 - margin,
  };
}

function insideAnnex(position: Vec3, shell: RoomShell, annex: SpaceAnnex, margin: number): boolean {
  const b = annexBounds(shell, annex, margin);
  return inRange(position[0], b.minX, b.maxX) && inRange(position[2], b.minZ, b.maxZ);
}

/**
 * Clamp a camera into the main room, a doorway, or an adjoining room.
 * With no annexes this is the same footprint clamp as a single shell.
 */
export function clampToConnectedSpace(position: Vec3, shell: RoomShell, annexes: readonly SpaceAnnex[] = [], margin = DEFAULT_MARGIN): Vec3 {
  if (!annexes.length) {
    return clampBox(
      position,
      -(shell.width / 2 - margin),
      shell.width / 2 - margin,
      -(shell.length / 2 - margin),
      shell.length / 2 - margin,
      shell.height,
      margin,
    );
  }
  for (const annex of annexes) {
    if (inAnnexDoorway(position, shell, annex, margin)) return clampDoorway(position, shell, annex, margin);
  }
  if (insideMain(position, shell, margin)) {
    return [position[0], clampY(position[1], shell.height, margin), position[2]];
  }
  for (const annex of annexes) {
    if (insideAnnex(position, shell, annex, margin)) {
      const b = annexBounds(shell, annex, margin);
      return clampBox(position, b.minX, b.maxX, b.minZ, b.maxZ, annex.height, margin);
    }
  }
  return clampBox(
    position,
    -(shell.width / 2 - margin),
    shell.width / 2 - margin,
    -(shell.length / 2 - margin),
    shell.length / 2 - margin,
    shell.height,
    margin,
  );
}

function regionOf(position: Vec3, shell: RoomShell, annexes: readonly SpaceAnnex[], margin: number): "main" | "door" | string {
  for (const annex of annexes) {
    if (inAnnexDoorway(position, shell, annex, margin)) return "door";
  }
  if (insideMain(position, shell, margin)) return "main";
  for (const annex of annexes) {
    if (insideAnnex(position, shell, annex, margin)) return annex.id;
  }
  return "main";
}

function buildingDoorHalf(): number {
  return Math.max(0.2, BUILDING_DOOR_WIDTH / 2 - 0.08);
}

/** True when the visitor is in the building's front doorway. */
export function inBuildingDoorway(position: Vec3, shell: RoomShell, margin = DEFAULT_MARGIN): boolean {
  const half = buildingDoorHalf();
  const yOk = inRange(position[1], margin, Math.max(margin, Math.min(shell.height, BUILDING_DOOR_HEIGHT) - margin));
  if (!yOk) return false;
  const halfL = shell.length / 2;
  const pad = margin + 0.08;
  return Math.abs(position[0]) <= half && inRange(position[2], -halfL - pad, -halfL + pad);
}

function insideApron(position: Vec3, shell: RoomShell, margin: number): boolean {
  const halfW = Math.max(0, shell.width / 2 - margin);
  const halfL = shell.length / 2;
  return inRange(position[0], -halfW, halfW) && inRange(position[2], -halfL - BUILDING_APRON_DEPTH + margin, -halfL + 1e-6);
}

function clampBuildingDoorway(position: Vec3, shell: RoomShell, margin: number): Vec3 {
  const half = buildingDoorHalf();
  const halfL = shell.length / 2;
  const pad = margin + 0.08;
  const height = Math.min(shell.height, BUILDING_DOOR_HEIGHT);
  return [
    Math.max(-half, Math.min(half, position[0])),
    clampY(position[1], height, margin),
    Math.max(-halfL - pad, Math.min(-halfL + pad, position[2])),
  ];
}

function clampApron(position: Vec3, shell: RoomShell, margin: number): Vec3 {
  const halfW = Math.max(0, shell.width / 2 - margin);
  const halfL = shell.length / 2;
  return clampBox(position, -halfW, halfW, -halfL - BUILDING_APRON_DEPTH + margin, -halfL, shell.height, margin);
}

function crossesOutsideBuildingDoor(from: Vec3, to: Vec3, shell: RoomShell): boolean {
  const half = buildingDoorHalf();
  const wall = -shell.length / 2;
  if ((from[2] - wall) * (to[2] - wall) > 0) return false;
  const span = to[2] - from[2];
  if (Math.abs(span) < 1e-9) return Math.abs(from[0]) > half || from[1] > BUILDING_DOOR_HEIGHT - DEFAULT_MARGIN;
  const t = (wall - from[2]) / span;
  const x = from[0] + (to[0] - from[0]) * t;
  const y = from[1] + (to[1] - from[1]) * t;
  return Math.abs(x) > half || y > BUILDING_DOOR_HEIGHT - DEFAULT_MARGIN;
}

/**
 * Clamp into a building, its front doorway, the outdoor apron, or an adjoining room.
 * Adjoining rooms on a building do not use the front wall; that wall is the door outside.
 */
export function clampToBuilding(position: Vec3, shell: RoomShell, annexes: readonly SpaceAnnex[] = [], margin = DEFAULT_MARGIN): Vec3 {
  if (inBuildingDoorway(position, shell, margin)) return clampBuildingDoorway(position, shell, margin);
  for (const annex of annexes) {
    if (annex.attach === "north") continue;
    if (inAnnexDoorway(position, shell, annex, margin)) return clampDoorway(position, shell, annex, margin);
  }
  if (insideMain(position, shell, margin)) {
    return [position[0], clampY(position[1], shell.height, margin), position[2]];
  }
  for (const annex of annexes) {
    if (annex.attach === "north") continue;
    if (insideAnnex(position, shell, annex, margin)) {
      const b = annexBounds(shell, annex, margin);
      return clampBox(position, b.minX, b.maxX, b.minZ, b.maxZ, annex.height, margin);
    }
  }
  if (insideApron(position, shell, margin)) return clampApron(position, shell, margin);
  if (position[2] < -shell.length / 2) return clampApron(position, shell, margin);
  return clampBox(
    position,
    -(shell.width / 2 - margin),
    shell.width / 2 - margin,
    -(shell.length / 2 - margin),
    shell.length / 2 - margin,
    shell.height,
    margin,
  );
}

/** Move inside a building without walking through a solid wall or skipping the front door. */
export function clampBuildingMove(from: Vec3, to: Vec3, shell: RoomShell, annexes: readonly SpaceAnnex[] = [], margin = DEFAULT_MARGIN): Vec3 {
  if (crossesOutsideBuildingDoor(from, to, shell)) {
    if (from[2] < -shell.length / 2) return clampApron(to, shell, margin);
    return clampToConnectedSpace(to, shell, annexes.filter((a) => a.attach !== "north"), margin);
  }
  for (const annex of annexes) {
    if (annex.attach === "north") continue;
    if (crossesOutsideDoorway(from, to, shell, annex)) {
      const stay = regionOf(from, shell, annexes, margin);
      if (stay === annex.id) {
        const b = annexBounds(shell, annex, margin);
        return clampBox(to, b.minX, b.maxX, b.minZ, b.maxZ, annex.height, margin);
      }
      return clampToBuilding(to, shell, [], margin);
    }
  }
  return clampToBuilding(to, shell, annexes, margin);
}

function crossesOutsideDoorway(from: Vec3, to: Vec3, shell: RoomShell, annex: SpaceAnnex): boolean {
  const half = doorwayHalf(annex);
  const halfL = shell.length / 2;
  const halfW = shell.width / 2;
  if (annex.attach === "north" || annex.attach === "south") {
    const wall = annex.attach === "north" ? -halfL : halfL;
    if ((from[2] - wall) * (to[2] - wall) > 0) return false;
    const span = to[2] - from[2];
    if (Math.abs(span) < 1e-9) return Math.abs(from[0]) > half;
    const t = (wall - from[2]) / span;
    const x = from[0] + (to[0] - from[0]) * t;
    return Math.abs(x) > half;
  }
  const wall = annex.attach === "west" ? -halfW : halfW;
  if ((from[0] - wall) * (to[0] - wall) > 0) return false;
  const span = to[0] - from[0];
  if (Math.abs(span) < 1e-9) return Math.abs(from[2]) > half;
  const t = (wall - from[0]) / span;
  const z = from[2] + (to[2] - from[2]) * t;
  return Math.abs(z) > half;
}

/**
 * Move from `from` toward `to` without walking through a solid wall.
 * A large step may land inside an adjoining room; that is allowed only when
 * the path crosses the shared wall inside the doorway.
 */
export function clampConnectedMove(from: Vec3, to: Vec3, shell: RoomShell, annexes: readonly SpaceAnnex[] = [], margin = DEFAULT_MARGIN): Vec3 {
  if (!annexes.length) return clampToConnectedSpace(to, shell, annexes, margin);
  for (const annex of annexes) {
    if (crossesOutsideDoorway(from, to, shell, annex)) {
      const stay = regionOf(from, shell, annexes, margin);
      if (stay === annex.id) {
        const b = annexBounds(shell, annex, margin);
        return clampBox(to, b.minX, b.maxX, b.minZ, b.maxZ, annex.height, margin);
      }
      return clampToConnectedSpace(to, shell, [], margin);
    }
  }
  return clampToConnectedSpace(to, shell, annexes, margin);
}

/** Wall span the doorway must fit inside, in metres. */
export function annexWallSpan(shell: RoomShell, attach: AnnexWall): number {
  return attach === "north" || attach === "south" ? shell.width : shell.length;
}
