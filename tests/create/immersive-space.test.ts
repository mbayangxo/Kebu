import { describe, expect, it } from "vitest";
import {
  cameraBetween,
  cameraFlight,
  expandSpace,
  fuselageSection,
  kdirectionAircraft,
  lookAround,
  parseImmersiveSpace,
  restaurantRoom,
  type ImmersiveSpace,
} from "@/lib/create/immersive-space";

describe("immersive space spec", () => {
  it("both presets are valid and every hotspot points at a real object", () => {
    for (const make of [kdirectionAircraft, restaurantRoom]) {
      const r = parseImmersiveSpace(make());
      expect(r.ok, r.ok ? "" : r.error).toBe(true);
    }
  });

  it("round-trips through JSON (what Studio saves and Builder stores)", () => {
    const space = kdirectionAircraft();
    const again = parseImmersiveSpace(JSON.parse(JSON.stringify(space)));
    expect(again).toEqual({ ok: true, space });
  });

  it("expands the aircraft layout into named seats, consoles, windows and a door", () => {
    const ids = expandSpace(kdirectionAircraft()).map((o) => o.id);
    expect(ids).toEqual(expect.arrayContaining(["seat-1a", "seat-1d", "seat-3d", "console-2d", "window-5r", "door"]));
    expect(ids.filter((i) => i.startsWith("seat-"))).toHaveLength(6);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("changing the layout is an edit, not code: rows and windows regenerate", () => {
    const space = kdirectionAircraft();
    space.layout = { ...space.layout, kind: "aircraft", rows: 2, windowsPerSide: 3 } as ImmersiveSpace["layout"];
    space.stops = space.stops.filter((s) => s.hotspot?.objectId !== "console-3d");
    const objects = expandSpace(space);
    expect(objects.filter((o) => o.type === "seat")).toHaveLength(4);
    expect(objects.filter((o) => o.type === "window")).toHaveLength(6);
    expect(parseImmersiveSpace(space).ok).toBe(true);
  });

  it("refuses a stop whose hotspot points at an object that no longer exists", () => {
    const space = kdirectionAircraft();
    space.layout = { ...space.layout, kind: "aircraft", rows: 1 } as ImmersiveSpace["layout"];
    const r = parseImmersiveSpace(space);
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.error).toMatch(/console-3d/);
  });

  it("rejects non-https links and malformed colours", () => {
    const space = kdirectionAircraft();
    space.stops[1]!.link = { label: "x", href: "http://example.com" };
    expect(parseImmersiveSpace(space).ok).toBe(false);
    const bad = kdirectionAircraft();
    bad.materials.wood = { ...bad.materials.wood!, color: "brown" };
    expect(parseImmersiveSpace(bad).ok).toBe(false);
  });

  it("keeps seats on the floor and windows on the inner wall of the fuselage", () => {
    const space = kdirectionAircraft();
    const s = fuselageSection(space.shell.width, space.shell.height);
    for (const o of expandSpace(space)) {
      if (o.type === "seat") expect(Math.abs(o.position[0]) + 0.33).toBeLessThan(s.floorHalfWidth);
      if (o.type === "window") {
        expect(Math.abs(Math.abs(o.position[0]) - s.halfWidthAt(o.position[1]))).toBeLessThan(0.02);
        // Normal points into the cabin.
        expect(Math.sign(o.normal![0])).toBe(-Math.sign(o.position[0]));
      }
    }
  });

  it("camera paths start and end exactly on the stops and lift mid-flight", () => {
    const [a, b] = kdirectionAircraft().stops.map((s) => s.camera);
    expect(cameraBetween(a!, b!, 0)).toEqual({ position: a!.position, target: a!.target, fov: a!.fov });
    const end = cameraBetween(a!, b!, 1);
    end.position.forEach((v, i) => expect(v).toBeCloseTo(b!.position[i]!));
    const mid = cameraBetween(a!, b!, 0.5);
    expect(mid.position[1]).toBeGreaterThan((a!.position[1] + b!.position[1]) / 2);
  });

  it("look-around is a no-op at rest and turns left/right symmetrically", () => {
    const pose = kdirectionAircraft().stops[0]!.camera;
    const still = lookAround(pose, { x: 0, y: 0 });
    still.target.forEach((v, i) => expect(v).toBeCloseTo(pose.target[i]!));
    const left = lookAround(pose, { x: -1, y: 0 }), right = lookAround(pose, { x: 1, y: 0 });
    expect(left.target[0] + right.target[0]).toBeCloseTo(2 * pose.target[0], 4);
  });
});

import { sectionPropsSchemas } from "@/lib/create/website-schema";
import { resolveSectionSpace } from "@/app/components/create/space-section";

describe("3D space as a Builder section", () => {
  it("the gallery section accepts layout 'space' with a saved space or a Build It For Me preset", () => {
    const saved = sectionPropsSchemas.gallery.parse({ layout: "space", space: kdirectionAircraft() });
    expect(saved.layout).toBe("space");
    expect(sectionPropsSchemas.gallery.parse({ layout: "space", spacePreset: "restaurant" }).spacePreset).toBe("restaurant");
    expect(sectionPropsSchemas.gallery.safeParse({ layout: "space", spacePreset: "spaceship" }).success).toBe(false);
  });

  it("a damaged saved space never breaks the site: it is kept and flagged where it renders", () => {
    const parsed = sectionPropsSchemas.gallery.parse({ layout: "space", space: { version: 9 } });
    expect(parsed.space).toEqual({ version: 9 });
    expect(resolveSectionSpace(parsed.space)).toMatchObject({ ok: false });
    expect(resolveSectionSpace(undefined, "aircraft")).toMatchObject({ ok: true, space: { name: "K-Direction KD001 cabin" } });
    expect(resolveSectionSpace(undefined)).toMatchObject({ ok: true, space: { layout: { kind: "room" } } });
  });
});

import { quadMatrix3d, screeningRoom, expandSpace as expand2 } from "@/lib/create/immersive-space";

describe("screening room and screen mapping", () => {
  it("the screening room preset is valid and has one television", () => {
    expect(parseImmersiveSpace(screeningRoom()).ok).toBe(true);
    expect(expand2(screeningRoom()).filter((o) => o.type === "television")).toHaveLength(1);
    expect(sectionPropsSchemas.gallery.parse({ layout: "television-3d", items: [{ src: "https://x.test/a.jpg" }] }).layout).toBe("television-3d");
  });

  it("quadMatrix3d maps the element's corners exactly onto the projected quad", () => {
    const quad: [number, number][] = [[100, 80], [520, 100], [500, 400], [90, 380]];
    const m = quadMatrix3d(640, 490, quad)!;
    const v = m.slice(9, -1).split(",").map(Number);
    const apply = (x: number, y: number) => {
      const X = v[0]! * x + v[4]! * y + v[12]!, Y = v[1]! * x + v[5]! * y + v[13]!, W = v[3]! * x + v[7]! * y + v[15]!;
      return [X / W, Y / W];
    };
    [[0, 0], [640, 0], [640, 490], [0, 490]].forEach(([x, y], i) => {
      const [px, py] = apply(x!, y!);
      expect(px).toBeCloseTo(quad[i]![0], 2);
      expect(py).toBeCloseTo(quad[i]![1], 2);
    });
    expect(quadMatrix3d(640, 490, [[0, 0], [0, 0], [0, 0], [0, 0]])).toBeNull();
  });
});

import { boardLayout } from "@/app/components/create/campaign-board";

describe("campaign board layout", () => {
  it("is deterministic, keeps cards inside the board, and never stacks cards in a column", () => {
    const a = boardLayout(12), b = boardLayout(12);
    expect(a).toEqual(b);
    for (const c of a.cards) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x + c.w).toBeLessThanOrEqual(a.width);
      expect(c.y + c.h).toBeLessThanOrEqual(a.height);
      expect(Math.abs(c.r)).toBeLessThanOrEqual(3);
    }
    for (const c of a.cards) for (const d of a.cards) {
      if (c === d) continue;
      const overlapX = c.x < d.x + d.w && d.x < c.x + c.w, overlapY = c.y < d.y + d.h && d.y < c.y + c.h;
      expect(overlapX && overlapY, `${c.i} and ${d.i}`).toBe(false);
    }
    expect(boardLayout(9, { columns: 2 }).width).toBeLessThan(boardLayout(9).width);
  });
});

it("camera rails hit their endpoints and midpoint, with legacy motion preserved", () => {
  const [a,b,c] = kdirectionAircraft().stops.map(stop => stop.camera);
  expect(cameraFlight(a,c,[],0.4)).toEqual(cameraBetween(a,c,0.4));
  expect(cameraFlight(a,c,[b],0)).toEqual(a);
  expect(cameraFlight(a,c,[b],0.5)).toEqual(b);
  expect(cameraFlight(a,c,[b],1)).toEqual(c);
  const room = restaurantRoom();
  room.stops[0].waypoints = [a,b,c];
  room.stops[0].flightSeconds = 4;
  expect(parseImmersiveSpace(JSON.parse(JSON.stringify(room)))).toEqual({ok:true,space:room});
  room.stops[0].waypoints = Array(13).fill(a);
  expect(parseImmersiveSpace(room).ok).toBe(false);
});
