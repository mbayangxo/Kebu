import { describe, expect, it } from "vitest";
import { advanceWalkCamera, parseImmersiveSpace, restaurantRoom, SPACE_PRESETS, type CameraPose } from "@/lib/create/immersive-space";
import { annexOrigin, annexStopCamera, clampConnectedMove, inAnnexDoorway } from "@/lib/create/space-rooms";

const kitchen = {
  id: "kitchen",
  name: "Kitchen",
  attach: "north" as const,
  length: 6,
  width: 6,
  height: 3.2,
  doorwayWidth: 1.4,
  doorwayHeight: 2.2,
};

function twoRooms() {
  return {
    ...restaurantRoom(),
    layout: { kind: "room" as const, tableRows: 0, tableCols: 0, chairsPerTable: 0, pendants: false, windowsOnBackWall: 0, counter: false },
    objects: [],
    stops: [{ id: "room", title: "Room", heading: "Welcome", body: "Walk through.", camera: { position: [0, 1.6, 2] as [number, number, number], target: [0, 1.4, -8] as [number, number, number], fov: 55 } }],
    annexes: [kitchen],
  };
}

describe("space adjoining rooms", () => {
  it("older spaces without annexes still parse", () => {
    const parsed = parseImmersiveSpace(restaurantRoom());
    expect(parsed.ok, parsed.ok ? "" : parsed.error).toBe(true);
    if (parsed.ok) expect(parsed.space.annexes ?? []).toEqual([]);
  });

  it("accepts a connected kitchen and round-trips JSON", () => {
    const first = parseImmersiveSpace(twoRooms());
    expect(first.ok, first.ok ? "" : first.error).toBe(true);
    const again = parseImmersiveSpace(JSON.parse(JSON.stringify(first.ok ? first.space : null)));
    expect(again).toEqual(first);
    if (first.ok) expect(first.space.annexes?.[0]?.name).toBe("Kitchen");
  });

  it("places the kitchen flush against the front wall", () => {
    const origin = annexOrigin(restaurantRoom().shell, kitchen);
    expect(origin[2]).toBeCloseTo(-(12 / 2 + 6 / 2));
  });

  it("lets a centred visitor stand in the doorway and keeps an off-centre visitor in the main room", () => {
    const shell = restaurantRoom().shell;
    expect(inAnnexDoorway([0, 1.6, -6], shell, kitchen)).toBe(true);
    const blocked = clampConnectedMove([2.2, 1.6, -5.2], [2.2, 1.6, -6.4], shell, [kitchen]);
    expect(blocked[2]).toBeGreaterThanOrEqual(-(shell.length / 2 - 0.3) - 1e-6);
    const through = clampConnectedMove([0, 1.6, -5.2], [0, 1.6, -7.2], shell, [kitchen]);
    expect(through[2]).toBeLessThan(-6.3);
  });

  it("walks through the doorway into the kitchen and still stops at a solid wall", () => {
    const shell = restaurantRoom().shell;
    const lookingNorth: CameraPose = { position: [0, 1.6, 2], target: [0, 1.6, -8], fov: 55 };
    let current = lookingNorth;
    for (let i = 0; i < 80; i++) current = advanceWalkCamera(current, { forward: 1, strafe: 0, rise: 0 }, 0.1, shell, 1.6, [], undefined, [kitchen]);
    expect(current.position[2]).toBeLessThan(-6.4);

    const lookingWall: CameraPose = { position: [2.4, 1.6, 2], target: [2.4, 1.6, -8], fov: 55 };
    let side = lookingWall;
    for (let i = 0; i < 80; i++) side = advanceWalkCamera(side, { forward: 1, strafe: 0, rise: 0 }, 0.1, shell, 1.6, [], undefined, [kitchen]);
    expect(side.position[2]).toBeGreaterThanOrEqual(-(shell.length / 2 - 0.3) - 1e-6);
  });

  it("frames a chapter camera inside the kitchen", () => {
    const camera = annexStopCamera(restaurantRoom().shell, kitchen);
    expect(camera.position[2]).toBeLessThan(-6.4);
    expect(camera.target[2]).toBeLessThan(camera.position[2]);
  });

  it("walks back from the kitchen into the main room", () => {
    const shell = restaurantRoom().shell;
    const lookingNorth: CameraPose = { position: [0, 1.6, 2], target: [0, 1.6, -8], fov: 55 };
    let current = lookingNorth;
    for (let i = 0; i < 80; i++) current = advanceWalkCamera(current, { forward: 1, strafe: 0, rise: 0 }, 0.1, shell, 1.6, [], undefined, [kitchen]);
    expect(current.position[2]).toBeLessThan(-6.4);
    for (let i = 0; i < 80; i++) current = advanceWalkCamera(current, { forward: -1, strafe: 0, rise: 0 }, 0.1, shell, 1.6, [], undefined, [kitchen]);
    expect(current.position[2]).toBeGreaterThan(-5);
  });

  it("rejects annexes on a fuselage and two rooms on the same wall", () => {
    const cabin = parseImmersiveSpace({ ...SPACE_PRESETS.aircraft(), annexes: [kitchen] });
    expect(cabin.ok).toBe(false);
    const doubled = twoRooms();
    doubled.annexes = [kitchen, { ...kitchen, id: "pantry" }];
    expect(parseImmersiveSpace(doubled).ok).toBe(false);
  });
});
