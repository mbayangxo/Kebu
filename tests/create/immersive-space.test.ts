import { describe, expect, it } from "vitest";
import {
  cameraBetween,
  expandSpace,
  fuselageSection,
  kdirectionAircraft,
  objectPoseAtTime,
  lookAround,
  parseImmersiveSpace,
  restaurantRoom,
  vertexGroupKey,
  type ImmersiveSpace,
  type SpaceObject,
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
    const first = parseImmersiveSpace(space);
    const again = parseImmersiveSpace(JSON.parse(JSON.stringify(first.ok ? first.space : null)));
    expect(again).toEqual(first);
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

  describe("imported mesh objects (type \"model\")", () => {
    it("requires a modelUrl, and accepts one with an optional scale", () => {
      const space = kdirectionAircraft();
      const withoutUrl = { ...space, objects: [...space.objects, { id: "my-model", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0 }] };
      const missing = parseImmersiveSpace(withoutUrl);
      expect(missing.ok).toBe(false);
      expect(!missing.ok && missing.error).toMatch(/modelUrl/);

      const withUrl = {
        ...space,
        objects: [...space.objects, { id: "my-model", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/chair.glb", scale: 1.5 }],
      };
      const ok = parseImmersiveSpace(withUrl);
      expect(ok.ok, ok.ok ? "" : ok.error).toBe(true);
      expect(ok.ok && ok.space.objects.find((o) => o.id === "my-model")).toMatchObject({ modelUrl: "https://example.com/chair.glb", scale: 1.5 });
    });

    it("rejects a non-https/non-path modelUrl and an out-of-range scale, same as every other bounded field", () => {
      const space = kdirectionAircraft();
      const badUrl = { ...space, objects: [...space.objects, { id: "my-model", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "ftp://example.com/chair.glb" }] };
      expect(parseImmersiveSpace(badUrl).ok).toBe(false);
      const badScale = { ...space, objects: [...space.objects, { id: "my-model", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/chair.glb", scale: 100 }] };
      expect(parseImmersiveSpace(badScale).ok).toBe(false);
    });

    it("round-trips through JSON alongside the built-in objects", () => {
      const space = kdirectionAircraft();
      space.objects.push({ id: "my-model", type: "model", position: [0.5, 0, -1], rotationY: 45, modelUrl: "/library/chair.glb", scale: 2 });
      const first = parseImmersiveSpace(space);
      expect(first.ok).toBe(true);
      const again = parseImmersiveSpace(JSON.parse(JSON.stringify(first.ok ? first.space : null)));
      expect(again).toEqual(first);
      expect(expandSpace(first.ok ? first.space : space).find((o) => o.id === "my-model")).toMatchObject({ type: "model", modelUrl: "/library/chair.glb" });
    });

    it("material edits are keyed by material name, with bounded colour/roughness/metalness", () => {
      const space = kdirectionAircraft();
      const good = {
        ...space,
        objects: [
          ...space.objects,
          {
            id: "my-model",
            type: "model" as const,
            position: [0, 0, 0] as const,
            rotationY: 0,
            modelUrl: "https://example.com/chair.glb",
            materialOverrides: { Wood: { color: "#8a5a2b", roughness: 0.4, metalness: 0 } },
          },
        ],
      };
      const ok = parseImmersiveSpace(good);
      expect(ok.ok, ok.ok ? "" : ok.error).toBe(true);
      expect(ok.ok && ok.space.objects.find((o) => o.id === "my-model")?.materialOverrides).toEqual({ Wood: { color: "#8a5a2b", roughness: 0.4, metalness: 0 } });

      // A partial override (just colour, say) is valid — an author need not
      // touch every property to tint a material.
      const partial = { ...space, objects: [...space.objects, { id: "my-model", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/chair.glb", materialOverrides: { Wood: { color: "#8a5a2b" } } }] };
      expect(parseImmersiveSpace(partial).ok).toBe(true);

      const badColor = { ...space, objects: [...space.objects, { id: "my-model", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/chair.glb", materialOverrides: { Wood: { color: "brown" } } }] };
      expect(parseImmersiveSpace(badColor).ok).toBe(false);
      const badRoughness = { ...space, objects: [...space.objects, { id: "my-model", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/chair.glb", materialOverrides: { Wood: { roughness: 4 } } }] };
      expect(parseImmersiveSpace(badRoughness).ok).toBe(false);
    });

    it("hiddenParts is a bounded list of the model's own node names, round-trips through JSON, and is not geometry editing", () => {
      const space = kdirectionAircraft();
      const good = {
        ...space,
        objects: [
          ...space.objects,
          { id: "my-model", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/chair.glb", hiddenParts: ["Lid", "Handle"] },
        ],
      };
      const ok = parseImmersiveSpace(good);
      expect(ok.ok, ok.ok ? "" : ok.error).toBe(true);
      expect(ok.ok && ok.space.objects.find((o) => o.id === "my-model")?.hiddenParts).toEqual(["Lid", "Handle"]);
      const again = parseImmersiveSpace(JSON.parse(JSON.stringify(ok.ok ? ok.space : null)));
      expect(again).toEqual(ok);

      // Bounded the same way every other list field in this spec is.
      const tooMany = { ...space, objects: [...space.objects, { id: "my-model", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/chair.glb", hiddenParts: Array.from({ length: 65 }, (_, i) => `part-${i}`) }] };
      expect(parseImmersiveSpace(tooMany).ok).toBe(false);
      const emptyName = { ...space, objects: [...space.objects, { id: "my-model", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/chair.glb", hiddenParts: [""] }] };
      expect(parseImmersiveSpace(emptyName).ok).toBe(false);
    });

    describe("vertexGroupKey", () => {
      it("gives the same key for the same position and different keys for different positions", () => {
        expect(vertexGroupKey(1, 2, 3)).toBe(vertexGroupKey(1, 2, 3));
        expect(vertexGroupKey(1, 2, 3)).not.toBe(vertexGroupKey(1, 2, 3.001));
        expect(vertexGroupKey(0.5, -0.5, 0.5)).not.toBe(vertexGroupKey(-0.5, 0.5, -0.5));
      });

      it("rounds to a fixed precision, so two positions within float noise of each other group together", () => {
        // Real-world case: the same authored corner reaching two different
        // meshes (or a re-export) after floating-point round-trip rarely
        // comes back bit-identical — this is exactly why grouping is by a
        // rounded key, not exact equality.
        expect(vertexGroupKey(0.30000001, 0, 0)).toBe(vertexGroupKey(0.30000002, 0, 0));
      });
    });

    it("morphTargets is a name-keyed 0–1 weight map, optional, bounded, and round-trips through JSON (real influence-setting mechanics are unit-tested directly against applyMorphTargets in immersive-space-morph-targets.test.ts, not here)", () => {
      const space = kdirectionAircraft();
      const withTargets = {
        ...space,
        objects: [
          ...space.objects,
          { id: "face-1", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/face.glb", morphTargets: { Smile: 0.6, Frown: 0 } },
        ],
      };
      const ok = parseImmersiveSpace(withTargets);
      expect(ok.ok, ok.ok ? "" : ok.error).toBe(true);
      expect(ok.ok && ok.space.objects.find((o) => o.id === "face-1")?.morphTargets).toEqual({ Smile: 0.6, Frown: 0 });
      const again = parseImmersiveSpace(JSON.parse(JSON.stringify(ok.ok ? ok.space : null)));
      expect(again).toEqual(ok);

      // Absent by default — a plain model object (no targets authored, or
      // no morph targets in the file at all) is unaffected.
      const plain = { ...space, objects: [...space.objects, { id: "plain-model", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/box.glb" }] };
      const plainOk = parseImmersiveSpace(plain);
      expect(plainOk.ok, plainOk.ok ? "" : plainOk.error).toBe(true);
      expect(plainOk.ok ? plainOk.space.objects.find((o) => o.id === "plain-model") : undefined).not.toHaveProperty("morphTargets");

      // Bounded: a weight outside 0–1 is genuinely rejected, not clamped.
      const tooHigh = { ...space, objects: [...space.objects, { id: "bad-1", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/x.glb", morphTargets: { Smile: 1.5 } }] };
      expect(parseImmersiveSpace(tooHigh).ok).toBe(false);
      const negative = { ...space, objects: [...space.objects, { id: "bad-2", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/x.glb", morphTargets: { Smile: -0.1 } }] };
      expect(parseImmersiveSpace(negative).ok).toBe(false);
    });

    it("vertexEdits is a real geometry edit (not material/visibility), keyed by the model's own original vertex position, and round-trips through JSON", () => {
      const space = kdirectionAircraft();
      const key = vertexGroupKey(0.3, 0.2, -0.3);
      const good = {
        ...space,
        objects: [
          ...space.objects,
          { id: "my-model", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/chair.glb", vertexEdits: { [key]: [0.1, 0, 0] as const } },
        ],
      };
      const ok = parseImmersiveSpace(good);
      expect(ok.ok, ok.ok ? "" : ok.error).toBe(true);
      expect(ok.ok && ok.space.objects.find((o) => o.id === "my-model")?.vertexEdits).toEqual({ [key]: [0.1, 0, 0] });
      const again = parseImmersiveSpace(JSON.parse(JSON.stringify(ok.ok ? ok.space : null)));
      expect(again).toEqual(ok);
    });

    it("animationClip is an index into the model's own clip list, bounded, optional, and round-trips through JSON", () => {
      const space = kdirectionAircraft();
      const withClip = {
        ...space,
        objects: [
          ...space.objects,
          { id: "rigged-model", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/flag.glb", animationClip: 0 },
        ],
      };
      const ok = parseImmersiveSpace(withClip);
      expect(ok.ok, ok.ok ? "" : ok.error).toBe(true);
      expect(ok.ok && ok.space.objects.find((o) => o.id === "rigged-model")?.animationClip).toBe(0);
      const again = parseImmersiveSpace(JSON.parse(JSON.stringify(ok.ok ? ok.space : null)));
      expect(again).toEqual(ok);

      // Absent by default — a plain model object (no clip authored, or no
      // rig in the file at all) is unaffected, never forced to animate.
      const plain = { ...space, objects: [...space.objects, { id: "plain-model", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/box.glb" }] };
      const plainOk = parseImmersiveSpace(plain);
      expect(plainOk.ok, plainOk.ok ? "" : plainOk.error).toBe(true);
      const plainObj = plainOk.ok ? plainOk.space.objects.find((o) => o.id === "plain-model") : undefined;
      expect(plainObj).not.toHaveProperty("animationClip");

      // Bounded: negative or absurdly large indices are rejected outright,
      // not silently clamped — a model only ever has a handful of clips.
      const negative = { ...space, objects: [...space.objects, { id: "bad-1", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/x.glb", animationClip: -1 }] };
      expect(parseImmersiveSpace(negative).ok).toBe(false);
      const tooLarge = { ...space, objects: [...space.objects, { id: "bad-2", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/x.glb", animationClip: 64 }] };
      expect(parseImmersiveSpace(tooLarge).ok).toBe(false);
      const notInt = { ...space, objects: [...space.objects, { id: "bad-3", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/x.glb", animationClip: 1.5 }] };
      expect(parseImmersiveSpace(notInt).ok).toBe(false);
    });

    it("animationBlend (a second clip layered by weight) and animationScrub (pause at an exact time) are bounded, optional, and round-trip through JSON (real mixer blending/pause behavior is unit-tested directly against setupModelAnimations in immersive-space-rig-blend.test.ts, not here)", () => {
      const space = kdirectionAircraft();
      const withBoth = {
        ...space,
        objects: [
          ...space.objects,
          { id: "rigged-model", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/flag.glb", animationClip: 0, animationBlend: { clip: 1, weight: 0.4 }, animationScrub: 1.25 },
        ],
      };
      const ok = parseImmersiveSpace(withBoth);
      expect(ok.ok, ok.ok ? "" : ok.error).toBe(true);
      const obj = ok.ok ? ok.space.objects.find((o) => o.id === "rigged-model") : undefined;
      expect(obj?.animationBlend).toEqual({ clip: 1, weight: 0.4 });
      expect(obj?.animationScrub).toBe(1.25);
      const again = parseImmersiveSpace(JSON.parse(JSON.stringify(ok.ok ? ok.space : null)));
      expect(again).toEqual(ok);

      // Absent by default — a plain animated-clip model never gets a blend
      // or a forced pause.
      const plain = { ...space, objects: [...space.objects, { id: "plain-rig", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/x.glb", animationClip: 0 }] };
      const plainOk = parseImmersiveSpace(plain);
      expect(plainOk.ok, plainOk.ok ? "" : plainOk.error).toBe(true);
      const plainObj = plainOk.ok ? plainOk.space.objects.find((o) => o.id === "plain-rig") : undefined;
      expect(plainObj).not.toHaveProperty("animationBlend");
      expect(plainObj).not.toHaveProperty("animationScrub");

      // Bounded: an out-of-range blend clip index, a weight outside 0–1, or
      // a negative scrub time are genuinely rejected, not clamped.
      const badBlendClip = { ...space, objects: [...space.objects, { id: "bad-1", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/x.glb", animationClip: 0, animationBlend: { clip: 64, weight: 0.5 } }] };
      expect(parseImmersiveSpace(badBlendClip).ok).toBe(false);
      const badWeight = { ...space, objects: [...space.objects, { id: "bad-2", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/x.glb", animationClip: 0, animationBlend: { clip: 0, weight: 1.5 } }] };
      expect(parseImmersiveSpace(badWeight).ok).toBe(false);
      const negativeScrub = { ...space, objects: [...space.objects, { id: "bad-3", type: "model" as const, position: [0, 0, 0] as const, rotationY: 0, modelUrl: "https://example.com/x.glb", animationClip: 0, animationScrub: -1 }] };
      expect(parseImmersiveSpace(negativeScrub).ok).toBe(false);
    });

    it("physics is a mass/restitution/friction/tether spec, bounded, optional, and round-trips through JSON (real engine behavior is unit-tested directly against buildPhysicsWorld in immersive-space-physics.test.ts, not here)", () => {
      const space = kdirectionAircraft();
      const withPhysics = {
        ...space,
        objects: [
          ...space.objects,
          { id: "falling-box", type: "box" as const, position: [0, 2, 0] as const, rotationY: 0, size: [0.5, 0.5, 0.5] as const, physics: { mass: 2, restitution: 0.4, friction: 0.2, tetherTo: [0, 3, 0] as const } },
        ],
      };
      const ok = parseImmersiveSpace(withPhysics);
      expect(ok.ok, ok.ok ? "" : ok.error).toBe(true);
      expect(ok.ok && ok.space.objects.find((o) => o.id === "falling-box")?.physics).toEqual({ mass: 2, restitution: 0.4, friction: 0.2, tetherTo: [0, 3, 0] });
      const again = parseImmersiveSpace(JSON.parse(JSON.stringify(ok.ok ? ok.space : null)));
      expect(again).toEqual(ok);

      // Absent by default — a plain object never gets a physics body.
      const plain = { ...space, objects: [...space.objects, { id: "plain-box", type: "box" as const, position: [0, 0, 0] as const, rotationY: 0, size: [0.4, 0.4, 0.4] as const }] };
      const plainOk = parseImmersiveSpace(plain);
      expect(plainOk.ok, plainOk.ok ? "" : plainOk.error).toBe(true);
      expect(plainOk.ok ? plainOk.space.objects.find((o) => o.id === "plain-box") : undefined).not.toHaveProperty("physics");

      // Bounded: mass/restitution/friction outside their documented ranges
      // are rejected outright, not silently clamped.
      const massTooHigh = { ...space, objects: [...space.objects, { id: "bad-1", type: "box" as const, position: [0, 0, 0] as const, rotationY: 0, physics: { mass: 501 } }] };
      expect(parseImmersiveSpace(massTooHigh).ok).toBe(false);
      const negativeMass = { ...space, objects: [...space.objects, { id: "bad-2", type: "box" as const, position: [0, 0, 0] as const, rotationY: 0, physics: { mass: -1 } }] };
      expect(parseImmersiveSpace(negativeMass).ok).toBe(false);
      const restitutionTooHigh = { ...space, objects: [...space.objects, { id: "bad-3", type: "box" as const, position: [0, 0, 0] as const, rotationY: 0, physics: { mass: 1, restitution: 1.5 } }] };
      expect(parseImmersiveSpace(restitutionTooHigh).ok).toBe(false);
      const frictionNegative = { ...space, objects: [...space.objects, { id: "bad-4", type: "box" as const, position: [0, 0, 0] as const, rotationY: 0, physics: { mass: 1, friction: -0.1 } }] };
      expect(parseImmersiveSpace(frictionNegative).ok).toBe(false);

      // mass alone (no restitution/friction/tether) is valid — every other
      // field is genuinely optional, not a hidden requirement.
      const massOnly = { ...space, objects: [...space.objects, { id: "ok-1", type: "sphere" as const, position: [0, 0, 0] as const, rotationY: 0, physics: { mass: 0 } }] };
      expect(parseImmersiveSpace(massOnly).ok).toBe(true);
    });
  });

  describe("object animation", () => {
    const base: SpaceObject = { id: "pendant-1", type: "pendant", position: [1, 2, 3], rotationY: 10 };

    it("an object with no animation always returns its own static position/rotation, unchanged", () => {
      for (const ms of [0, 500, 5000]) {
        expect(objectPoseAtTime(base, ms)).toEqual({ position: [1, 2, 3], rotationY: 10 });
      }
    });

    it("interpolates linearly between two keyframes and holds the value at both ends", () => {
      const o: SpaceObject = { ...base, animation: [
        { timeMs: 0, rotationY: 0, easing: "linear" },
        { timeMs: 1000, rotationY: 90, easing: "linear" },
      ] };
      expect(objectPoseAtTime(o, 0).rotationY).toBe(0);
      expect(objectPoseAtTime(o, 500).rotationY).toBeCloseTo(45);
      expect(objectPoseAtTime(o, 1000).rotationY).toBe(90);
    });

    it("loops back to the first keyframe's value after the last keyframe's timeMs", () => {
      const o: SpaceObject = { ...base, animation: [
        { timeMs: 0, rotationY: -15, easing: "ease_in_out" },
        { timeMs: 1000, rotationY: 15, easing: "ease_in_out" },
        { timeMs: 2000, rotationY: -15, easing: "ease_in_out" },
      ] };
      // One full loop later, the pose is identical — a seamless, repeating swing.
      expect(objectPoseAtTime(o, 500)).toEqual(objectPoseAtTime(o, 2500));
      expect(objectPoseAtTime(o, 1800)).toEqual(objectPoseAtTime(o, 3800));
      // ease_in_out(0.5) == 0.5 exactly, same closed form as the Studio video
      // keyframe system — the midpoint of each half-swing is the plain average.
      expect(objectPoseAtTime(o, 500).rotationY).toBeCloseTo(0);
    });

    it("'smooth' is a genuinely different, smoothstep curve — not an alias for linear or the quadratic ease_in_out", () => {
      const o: SpaceObject = { ...base, animation: [
        { timeMs: 0, rotationY: 0, easing: "linear" },
        { timeMs: 1000, rotationY: 100, easing: "smooth" },
      ] };
      // At a quarter of the way in, smoothstep(0.25) = 0.25^2*(3-0.5) = 0.15625,
      // a distinct value from linear's 0.25 and the quadratic ease_in_out's
      // 0.125 at the same point — proving this resolves through its own real
      // curve, not a mislabeled copy of either.
      expect(objectPoseAtTime(o, 250).rotationY).toBeCloseTo(15.625, 3);
      expect(objectPoseAtTime(o, 0).rotationY).toBe(0);
      expect(objectPoseAtTime(o, 1000).rotationY).toBe(100);
    });

    it("'hold' snaps instantly at its own keyframe's time, with zero interpolation beforehand", () => {
      const o: SpaceObject = { ...base, animation: [
        { timeMs: 0, rotationY: 0, easing: "linear" },
        { timeMs: 1000, rotationY: 100, easing: "hold" },
      ] };
      // Right up to (but not at) the hold keyframe's own time, the pose stays
      // at the PREVIOUS keyframe's value — no interpolation at all — then
      // snaps exactly at timeMs itself.
      expect(objectPoseAtTime(o, 0).rotationY).toBe(0);
      expect(objectPoseAtTime(o, 500).rotationY).toBe(0);
      expect(objectPoseAtTime(o, 999).rotationY).toBe(0);
      expect(objectPoseAtTime(o, 1000).rotationY).toBe(100);
    });

    it("a keyframe that omits position/rotationY inherits the previous resolved value, not the schema's own defaults", () => {
      const o: SpaceObject = { ...base, animation: [
        { timeMs: 0, position: [0, 0, 0], rotationY: 90, easing: "linear" },
        // Omits position entirely — must inherit [0,0,0] from the point above,
        // not silently reset to some other value.
        { timeMs: 1000, rotationY: 0, easing: "linear" },
      ] };
      expect(objectPoseAtTime(o, 1000).position).toEqual([0, 0, 0]);
    });

    it("a single keyframe produces a constant pose, not a divide-by-zero", () => {
      const o: SpaceObject = { ...base, animation: [{ timeMs: 0, rotationY: 42, easing: "linear" }] };
      expect(objectPoseAtTime(o, 0).rotationY).toBe(42);
      expect(objectPoseAtTime(o, 999).rotationY).toBe(42);
    });

    it("every preset and both built-in spaces still validate with the new optional `animation` field", () => {
      for (const make of [kdirectionAircraft, restaurantRoom]) {
        const r = parseImmersiveSpace(make());
        expect(r.ok, r.ok ? "" : r.error).toBe(true);
      }
      const r = parseImmersiveSpace({
        ...kdirectionAircraft(),
        objects: [{ id: "lamp-1", type: "pendant", position: [0, 1, 0], rotationY: 0, animation: [
          { timeMs: 0, rotationY: 0 },
          { timeMs: 1000, rotationY: 360 },
        ] }],
      });
      expect(r.ok, r.ok ? "" : r.error).toBe(true);
    });

    it("accepts every easing curve the shared motion core offers, including 'smooth' and 'hold' (previously unreachable from an object keyframe), and rejects an unknown name", () => {
      for (const easing of ["linear", "ease_in", "ease_out", "ease_in_out", "smooth", "hold"] as const) {
        const r = parseImmersiveSpace({
          ...kdirectionAircraft(),
          objects: [{ id: "kf-1", type: "pendant", position: [0, 1, 0], rotationY: 0, animation: [{ timeMs: 0, rotationY: 0, easing }, { timeMs: 1000, rotationY: 90, easing }] }],
        });
        expect(r.ok, `${easing}: ${r.ok ? "" : r.error}`).toBe(true);
        expect(r.ok && r.space.objects[0]!.animation![1]!.easing).toBe(easing);
      }
      const bad = parseImmersiveSpace({
        ...kdirectionAircraft(),
        objects: [{ id: "kf-2", type: "pendant", position: [0, 1, 0], rotationY: 0, animation: [{ timeMs: 0, rotationY: 0, easing: "bounce" }] }],
      });
      expect(bad.ok).toBe(false);
    });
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
