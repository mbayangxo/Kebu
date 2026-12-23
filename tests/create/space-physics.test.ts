import { expect, test } from "vitest";
import { dropHeight } from "@/lib/create/space-physics";
import { parseImmersiveSpace, SPACE_PRESETS } from "@/lib/create/immersive-space";

test("a drop waits, falls, loses energy on impact and rests", () => {
  const h = 4.905;
  expect(dropHeight(h, -1, 0.5)).toBe(h);
  expect(dropHeight(h, 0.5, 0.5)).toBeCloseTo(h * 0.75);
  expect(dropHeight(h, 1, 0.5)).toBe(0);
  expect(dropHeight(h, 1.5, 0.5)).toBeCloseTo(h / 4);
  expect(dropHeight(h, 2.25, 0.5)).toBeCloseTo(h / 16);
  expect(dropHeight(h, 10, 0.5)).toBe(0);
  expect(dropHeight(h, 1.25, 0)).toBe(0);
});

test("room validates the drop against both floor and ceiling", () => {
  const space = SPACE_PRESETS.restaurant();
  const drop = { height: 1, restitution: 0.6, delay: 1 };
  space.objects.push({id:"ball", type:"sphere", rotationY:0, position:[0,0,0], drop});
  // Parse once first to get the schema's own normalized shape (it fills in
  // defaults — interactions/state/surfaces/timelines — that the raw preset
  // literal above doesn't carry), then confirm a JSON round-trip of the raw
  // space parses to that exact same normalized result.
  const normalized = parseImmersiveSpace(space);
  expect(normalized.ok).toBe(true);
  expect(parseImmersiveSpace(JSON.parse(JSON.stringify(space)))).toEqual(normalized);
  drop.height = space.shell.height;
  expect(parseImmersiveSpace(space).ok).toBe(false);
  drop.height = 1;
  space.objects.at(-1)!.position[1] = -1;
  expect(parseImmersiveSpace(space).ok).toBe(false);
});
