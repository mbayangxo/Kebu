import { describe, expect, it } from "vitest";
import { advanceFlyCamera, advanceWalkCamera, courtyardPlot, parseImmersiveSpace, smallBuilding, type CameraPose } from "@/lib/create/immersive-space";
import { BUILDING_APRON_DEPTH, clampBuildingMove, inBuildingDoorway } from "@/lib/create/space-rooms";

describe("outdoor and building shells", () => {
  it("parses the courtyard and the small building and round-trips JSON", () => {
    for (const space of [courtyardPlot(), smallBuilding()]) {
      const first = parseImmersiveSpace(space);
      expect(first.ok, first.ok ? "" : first.error).toBe(true);
      const again = parseImmersiveSpace(JSON.parse(JSON.stringify(first.ok ? first.space : null)));
      expect(again).toEqual(first);
    }
  });

  it("rejects annexes outdoors and on a building front wall", () => {
    const kitchen = { id: "kitchen", name: "Kitchen", attach: "north" as const, length: 6, width: 6, height: 3.2, doorwayWidth: 1.4, doorwayHeight: 2.2 };
    expect(parseImmersiveSpace({ ...courtyardPlot(), annexes: [kitchen] }).ok).toBe(false);
    expect(parseImmersiveSpace({ ...smallBuilding(), annexes: [kitchen] }).ok).toBe(false);
    const side = parseImmersiveSpace({ ...smallBuilding(), annexes: [{ ...kitchen, attach: "east" }] });
    expect(side.ok, side.ok ? "" : side.error).toBe(true);
  });

  it("lets a visitor walk across the outdoor plot and stops at the plot edge", () => {
    const shell = courtyardPlot().shell;
    let pose: CameraPose = { position: [0, 1.6, 6], target: [0, 1.6, -4], fov: 58 };
    for (let i = 0; i < 200; i++) pose = advanceWalkCamera(pose, { forward: 1, strafe: 0, rise: 0 }, 0.1, shell);
    expect(pose.position[2]).toBeLessThan(-4);
    expect(pose.position[2]).toBeGreaterThanOrEqual(-(shell.length / 2 - 0.3) - 1e-6);
  });

  it("lets a flying visitor rise above a room ceiling outdoors, up to the plot height", () => {
    const shell = courtyardPlot().shell;
    let pose: CameraPose = { position: [0, 1.6, 2], target: [0, 1.6, -2], fov: 58 };
    for (let i = 0; i < 80; i++) pose = advanceFlyCamera(pose, { forward: 0, strafe: 0, rise: 1 }, 0.1, shell);
    expect(pose.position[1]).toBeGreaterThan(4);
    expect(pose.position[1]).toBeLessThanOrEqual(shell.height - 0.3 + 1e-6);
  });

  it("walks out the building door onto the courtyard and back inside", () => {
    const shell = smallBuilding().shell;
    expect(inBuildingDoorway([0, 1.6, -5], shell)).toBe(true);
    const through = clampBuildingMove([0, 1.6, -4.2], [0, 1.6, -6.4], shell);
    expect(through[2]).toBeLessThan(-5.4);
    const blocked = clampBuildingMove([2.4, 1.6, -4.2], [2.4, 1.6, -6.4], shell);
    expect(blocked[2]).toBeGreaterThanOrEqual(-(shell.length / 2 - 0.3) - 1e-6);

    let pose: CameraPose = { position: [0, 1.6, 2.2], target: [0, 1.6, -8], fov: 55 };
    for (let i = 0; i < 80; i++) pose = advanceWalkCamera(pose, { forward: 1, strafe: 0, rise: 0 }, 0.1, shell);
    expect(pose.position[2]).toBeLessThan(-(shell.length / 2 + 0.4));
    expect(pose.position[2]).toBeGreaterThan(-(shell.length / 2 + BUILDING_APRON_DEPTH));
    for (let i = 0; i < 80; i++) pose = advanceWalkCamera(pose, { forward: -1, strafe: 0, rise: 0 }, 0.1, shell);
    expect(pose.position[2]).toBeGreaterThan(-4);
  });
});
