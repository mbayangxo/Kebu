/**
 * Builds a three.js scene from an ImmersiveSpace spec. The shell and every
 * built-in fixture are original procedural geometry and canvas-drawn surface
 * patterns — no downloaded models, photos or textures — so KEBU owns every
 * pixel of the room itself. The one sanctioned exception is an author's OWN
 * uploaded mesh placed as a "model" object (type "model"): the same
 * validated, size-capped GLB/glTF pipeline the standalone Model Import
 * surface already uses, not a new asset concept and not a downloaded
 * third-party model baked into a built-in fixture.
 *
 * Client-only (imports three lazily through the caller). Each mesh carries
 * userData.objectId so hotspots and clicks map back to the editable spec.
 */
import * as CANNON from "cannon-es";
import type * as Three from "three";
import {
  expandSpace,
  fuselageSection,
  objectPoseAtTime,
  particlePoseAt,
  particleSeedDirection,
  vertexGroupKey,
  type ImmersiveSpace,
  type MaterialKey,
  type SpaceAnnex,
  type SpaceCharacter,
  type SpaceMaterial,
  type SpaceObject,
  type TimeOfDay,
  type Vec3,
} from "@/lib/create/immersive-space";
import { annexOrigin, BUILDING_APRON_DEPTH, BUILDING_DOOR_HEIGHT, BUILDING_DOOR_WIDTH } from "@/lib/create/space-rooms";
import { dropHeight } from "@/lib/create/space-physics";

type T = typeof Three;

export type BuiltSpace = {
  root: Three.Group;
  /** World-space anchor per object id (centre of its bounds). */
  anchors: Map<string, Three.Vector3>;
  /** Screen corners (world space, TL TR BR BL) of any object with a screen, for overlaying live content. */
  screenCorners: (objectId: string) => Three.Vector3[] | undefined;
  /** Ids of objects that have a screen. */
  screenIds: string[];
  /**
   * Move an object relative to where the spec placed it (timelines): x/y/z
   * offsets in metres, extra rotationY in degrees, scale multiplier.
   */
  pose: (objectId: string, p: Partial<Record<"x" | "y" | "z" | "rotationY" | "scale", number>>) => boolean;
  /** Show or hide the room itself (shell, walls, floor, windows, built-in lights) — for product renders on a transparent background. */
  setStructureVisible: (visible: boolean) => void;
  /**
   * Advance ambient sky drift, authored fixture animation and rigged model
   * playback; returns true if something changed. `suppressAmbient` skips
   * only the passive sky drift (for a renderer that has fallen back to a
   * lower frame rate to protect its budget) — authored content the viewer
   * is meant to actually watch (fixture animation, a selected rig clip)
   * keeps playing either way, since silently freezing it would be a worse
   * regression than a static sky.
   */
  tick: (seconds: number, suppressAmbient?: boolean) => boolean;
  /**
   * Starts or stops every object's positional sound. Real browsers refuse
   * to start audio before a user gesture, so the caller is expected to call
   * this `true` only from inside a real click/tap handler — calling it
   * before one is harmless (the browser just keeps the context suspended
   * until a gesture happens), never an error. A no-op when `opts.listener`
   * was not given to `buildSpace` (no audio was ever wired up).
   */
  setAudioEnabled: (enabled: boolean) => void;
  /** A snapshot of every live particle's current position for one object (null if it has no
   * particle emitter) — genuine debug/QA introspection of the real, currently-rendered CPU-side
   * particle buffer, not a recomputation. */
  particleSample: (objectId: string) => [number, number, number][] | null;
  dispose: () => void;
  /** Non-fatal problems (e.g. an imported model that failed to load) — the space still renders. */
  warnings: string[];
  /** Loaded model bounds, keyed by modelUrl, for walk/fly collision. Failed loads are absent so collision uses the same 0.4m placeholder the renderer draws. */
  modelFootprints: Map<string, PlainFootprint>;
};

/**
 * The nearest named part/node an Object3D belongs to — itself if it has a
 * name, otherwise its nearest named ancestor. The same "part" `hiddenParts`
 * already names, used here to scope vertexEdits' own keys so two different
 * parts that share identical local geometry (two legs of one table, two
 * placements of the same asset) never get their vertex edits confused with
 * each other. An unnamed mesh with no named ancestor at all (a single-mesh
 * model exported with no node names) falls back to "", which is still
 * correct and collision-free for that common case — there is only one part.
 */
function nearestPartName(obj: Three.Object3D): string {
  let cur: Three.Object3D | null = obj;
  while (cur) {
    if (cur.name) return cur.name;
    cur = cur.parent;
  }
  return "";
}

/** A model's own computed footprint, in plain numbers (no THREE.Box3 dependency), for `buildPhysicsWorld`'s own object-shape sizing. */
export type PlainFootprint = { min: [number, number, number]; max: [number, number, number] };

/**
 * Builds a real cannon-es physics World for every object in `objects` that
 * has a `physics` field and a type that can derive a collision shape from
 * (box/sphere/cylinder primitives, or a model via its own `footprints`
 * entry) — an actual mass/gravity/collision/constraint simulation, not a
 * cosmetic preset. Exported standalone (no THREE/DOM dependency — cannon-es
 * is pure JS) so its exact geometry/offset/constraint logic can be unit
 * tested headlessly, in addition to being called from `buildSpace` itself;
 * there is one real implementation, not a duplicated one for tests.
 *
 * Every object here (and every built-in fixture/primitive in `buildSpace`)
 * is floor-anchored — its `position` is the point on the floor its visible
 * geometry rises from, not its geometric centre — so each body's shape is
 * added at a local offset of half its own height, matching that same
 * convention: a body's `position` stays the "floor anchor" while upright,
 * and the caller can set a rendered object's transform straight from the
 * body's own position/quaternion with no separate base/offset math.
 *
 * The room itself is approximated as its own flat outer bounding box (floor,
 * ceiling, 4 walls) regardless of shell kind — a curved fuselage wall is
 * NOT matched exactly, a documented scope limit, not a silently pretended
 * one — but every shell is still fully enclosed by its own outer
 * length/width/height, so nothing falls through a wall or the floor.
 *
 * When `annexes` are present the infinite main-room walls would also block
 * the doorway and enclose nothing of the adjoining room, so those planes
 * are replaced with finite walls that match the visual doorway and the
 * annex's own floor-to-ceiling box.
 */
export function buildPhysicsWorld(
  shell: { length: number; width: number; height: number },
  objects: { id: string; type: SpaceObject["type"]; position: Vec3; size?: Vec3; scale?: number; modelUrl?: string; physics: NonNullable<SpaceObject["physics"]> }[],
  footprints: Map<string, PlainFootprint> = new Map(),
  annexes: readonly SpaceAnnex[] = [],
  kind: "fuselage" | "box" | "building" | "outdoor" = "box",
): { world: CANNON.World; bodies: Map<string, CANNON.Body> } {
  const { length: L, width: W, height: H } = shell;
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.allowSleep = true;
  const addStaticPlane = (x: number, y: number, z: number, rx: number, ry: number) => {
    const body = new CANNON.Body({ mass: 0 });
    // Explicitly `world.defaultMaterial`, not left null: a per-object custom
    // restitution/friction below is only ever registered as a ContactMaterial
    // paired against `world.defaultMaterial` specifically — a null-material
    // body matches no registered pair and would silently fall back to
    // cannon-es's own built-in default (0 restitution), meaning an author's
    // "bouncy" setting would never actually apply to the single most common
    // case, bouncing off the room's own floor/walls. (A real bug, found by
    // a failing unit test below — not a hypothetical.)
    body.addShape(new CANNON.Plane());
    body.material = world.defaultMaterial;
    body.quaternion.setFromEuler(rx, ry, 0);
    body.position.set(x, y, z);
    world.addBody(body);
  };
  const addStaticBox = (hx: number, hy: number, hz: number, x: number, y: number, z: number) => {
    const body = new CANNON.Body({ mass: 0 });
    body.addShape(new CANNON.Box(new CANNON.Vec3(Math.max(0.02, hx), Math.max(0.02, hy), Math.max(0.02, hz))));
    body.material = world.defaultMaterial;
    body.position.set(x, y, z);
    world.addBody(body);
  };
  addStaticPlane(0, 0, 0, -Math.PI / 2, 0); // floor, normal +y
  if (kind === "outdoor") {
    addStaticPlane(0, H, 0, Math.PI / 2, 0);
    addStaticPlane(0, H / 2, -L / 2, 0, 0);
    addStaticPlane(0, H / 2, L / 2, 0, Math.PI);
    addStaticPlane(-W / 2, H / 2, 0, 0, Math.PI / 2);
    addStaticPlane(W / 2, H / 2, 0, 0, -Math.PI / 2);
  } else if (kind === "building") {
    const T = 0.1;
    const addWallX = (span: number, height: number, x: number, z: number) => {
      addStaticBox(span / 2, height / 2, T / 2, x, height / 2, z);
    };
    const addWallZ = (span: number, height: number, x: number, z: number) => {
      addStaticBox(T / 2, height / 2, span / 2, x, height / 2, z);
    };
    const addDoorWallX = (span: number, height: number, x: number, z: number, doorW: number, doorH: number) => {
      const side = Math.max(0.05, (span - doorW) / 2);
      addWallX(side, height, x - (doorW / 2 + side / 2), z);
      addWallX(side, height, x + (doorW / 2 + side / 2), z);
      const lintelH = Math.max(0.05, height - doorH);
      addStaticBox(doorW / 2, lintelH / 2, T / 2, x, doorH + lintelH / 2, z);
    };
    const addDoorWallZ = (span: number, height: number, x: number, z: number, doorW: number, doorH: number) => {
      const side = Math.max(0.05, (span - doorW) / 2);
      addWallZ(side, height, x, z - (doorW / 2 + side / 2));
      addWallZ(side, height, x, z + (doorW / 2 + side / 2));
      const lintelH = Math.max(0.05, height - doorH);
      addStaticBox(T / 2, lintelH / 2, doorW / 2, x, doorH + lintelH / 2, z);
    };
    addStaticBox(W / 2, T / 2, L / 2, 0, H + T / 2, 0);
    const wallAnnex = (attach: SpaceAnnex["attach"]) => annexes.find((a) => a.attach === attach);
    const doorH = Math.min(BUILDING_DOOR_HEIGHT, H - 0.05);
    addDoorWallX(W, H, 0, -L / 2 - T / 2, BUILDING_DOOR_WIDTH, doorH);
    const walls: { span: number; x: number; z: number; axis: "x" | "z"; attach: SpaceAnnex["attach"] }[] = [
      { span: W, x: 0, z: L / 2 + T / 2, axis: "x", attach: "south" },
      { span: L, x: -W / 2 - T / 2, z: 0, axis: "z", attach: "west" },
      { span: L, x: W / 2 + T / 2, z: 0, axis: "z", attach: "east" },
    ];
    for (const wall of walls) {
      const annex = wallAnnex(wall.attach);
      if (annex) {
        const annexDoor = Math.min(annex.doorwayHeight, H - 0.05, annex.height - 0.05);
        if (wall.axis === "x") addDoorWallX(wall.span, H, wall.x, wall.z, annex.doorwayWidth, annexDoor);
        else addDoorWallZ(wall.span, H, wall.x, wall.z, annex.doorwayWidth, annexDoor);
      } else if (wall.axis === "x") addWallX(wall.span, H, wall.x, wall.z);
      else addWallZ(wall.span, H, wall.x, wall.z);
    }
    const apronZ = -L / 2 - BUILDING_APRON_DEPTH / 2;
    addWallX(W, H, 0, -L / 2 - BUILDING_APRON_DEPTH - T / 2);
    addWallZ(BUILDING_APRON_DEPTH, H, -W / 2 - T / 2, apronZ);
    addWallZ(BUILDING_APRON_DEPTH, H, W / 2 + T / 2, apronZ);
    const joinFacing: Record<SpaceAnnex["attach"], SpaceAnnex["attach"]> = { north: "south", south: "north", east: "west", west: "east" };
    for (const annex of annexes) {
      if (annex.attach === "north") continue;
      const [ox, , oz] = annexOrigin(shell, annex);
      const aL = annex.length, aW = annex.width, aH = annex.height;
      addStaticBox(aW / 2, T / 2, aL / 2, ox, aH + T / 2, oz);
      const annexWalls: { span: number; x: number; z: number; axis: "x" | "z"; facing: SpaceAnnex["attach"] }[] = [
        { span: aW, x: ox, z: oz - aL / 2 - T / 2, axis: "x", facing: "north" },
        { span: aW, x: ox, z: oz + aL / 2 + T / 2, axis: "x", facing: "south" },
        { span: aL, x: ox - aW / 2 - T / 2, z: oz, axis: "z", facing: "west" },
        { span: aL, x: ox + aW / 2 + T / 2, z: oz, axis: "z", facing: "east" },
      ];
      for (const wall of annexWalls) {
        if (wall.facing === joinFacing[annex.attach]) continue;
        if (wall.axis === "x") addWallX(wall.span, aH, wall.x, wall.z);
        else addWallZ(wall.span, aH, wall.x, wall.z);
      }
    }
  } else if (!annexes.length) {
    addStaticPlane(0, H, 0, Math.PI / 2, 0); // ceiling, normal -y
    addStaticPlane(0, H / 2, -L / 2, 0, 0); // back wall (z = -L/2), normal +z
    addStaticPlane(0, H / 2, L / 2, 0, Math.PI); // front wall (z = +L/2), normal -z
    addStaticPlane(-W / 2, H / 2, 0, 0, Math.PI / 2); // left wall (x = -W/2), normal +x
    addStaticPlane(W / 2, H / 2, 0, 0, -Math.PI / 2); // right wall (x = +W/2), normal -x
  } else {
    const T = 0.1;
    const addWallX = (span: number, height: number, x: number, z: number) => {
      addStaticBox(span / 2, height / 2, T / 2, x, height / 2, z);
    };
    const addWallZ = (span: number, height: number, x: number, z: number) => {
      addStaticBox(T / 2, height / 2, span / 2, x, height / 2, z);
    };
    const addDoorWallX = (span: number, height: number, x: number, z: number, doorW: number, doorH: number) => {
      const side = Math.max(0.05, (span - doorW) / 2);
      addWallX(side, height, x - (doorW / 2 + side / 2), z);
      addWallX(side, height, x + (doorW / 2 + side / 2), z);
      const lintelH = Math.max(0.05, height - doorH);
      addStaticBox(doorW / 2, lintelH / 2, T / 2, x, doorH + lintelH / 2, z);
    };
    const addDoorWallZ = (span: number, height: number, x: number, z: number, doorW: number, doorH: number) => {
      const side = Math.max(0.05, (span - doorW) / 2);
      addWallZ(side, height, x, z - (doorW / 2 + side / 2));
      addWallZ(side, height, x, z + (doorW / 2 + side / 2));
      const lintelH = Math.max(0.05, height - doorH);
      addStaticBox(T / 2, lintelH / 2, doorW / 2, x, doorH + lintelH / 2, z);
    };
    addStaticBox(W / 2, T / 2, L / 2, 0, H + T / 2, 0);
    const wallAnnex = (attach: SpaceAnnex["attach"]) => annexes.find((a) => a.attach === attach);
    const walls: { span: number; x: number; z: number; axis: "x" | "z"; attach: SpaceAnnex["attach"] }[] = [
      { span: W, x: 0, z: -L / 2 - T / 2, axis: "x", attach: "north" },
      { span: W, x: 0, z: L / 2 + T / 2, axis: "x", attach: "south" },
      { span: L, x: -W / 2 - T / 2, z: 0, axis: "z", attach: "west" },
      { span: L, x: W / 2 + T / 2, z: 0, axis: "z", attach: "east" },
    ];
    for (const wall of walls) {
      const annex = wallAnnex(wall.attach);
      if (annex) {
        const doorH = Math.min(annex.doorwayHeight, H - 0.05, annex.height - 0.05);
        if (wall.axis === "x") addDoorWallX(wall.span, H, wall.x, wall.z, annex.doorwayWidth, doorH);
        else addDoorWallZ(wall.span, H, wall.x, wall.z, annex.doorwayWidth, doorH);
      } else if (wall.axis === "x") addWallX(wall.span, H, wall.x, wall.z);
      else addWallZ(wall.span, H, wall.x, wall.z);
    }
    const joinFacing: Record<SpaceAnnex["attach"], SpaceAnnex["attach"]> = { north: "south", south: "north", east: "west", west: "east" };
    for (const annex of annexes) {
      const [ox, , oz] = annexOrigin(shell, annex);
      const aL = annex.length, aW = annex.width, aH = annex.height;
      addStaticBox(aW / 2, T / 2, aL / 2, ox, aH + T / 2, oz);
      const annexWalls: { span: number; x: number; z: number; axis: "x" | "z"; facing: SpaceAnnex["attach"] }[] = [
        { span: aW, x: ox, z: oz - aL / 2 - T / 2, axis: "x", facing: "north" },
        { span: aW, x: ox, z: oz + aL / 2 + T / 2, axis: "x", facing: "south" },
        { span: aL, x: ox - aW / 2 - T / 2, z: oz, axis: "z", facing: "west" },
        { span: aL, x: ox + aW / 2 + T / 2, z: oz, axis: "z", facing: "east" },
      ];
      for (const wall of annexWalls) {
        if (wall.facing === joinFacing[annex.attach]) continue;
        if (wall.axis === "x") addWallX(wall.span, aH, wall.x, wall.z);
        else addWallZ(wall.span, aH, wall.x, wall.z);
      }
    }
  }

  const bodies = new Map<string, CANNON.Body>();
  for (const o of objects) {
    const p = o.physics;
    let shape: CANNON.Shape;
    let offsetY: number;
    if (o.type === "sphere") {
      const [w, h] = o.size ?? [0.4, 0.4, 0.4];
      shape = new CANNON.Sphere(w / 2);
      offsetY = h / 2;
    } else if (o.type === "cylinder") {
      const [w, h] = o.size ?? [0.4, 0.4, 0.4];
      shape = new CANNON.Cylinder(w / 2, w / 2, h, 16);
      offsetY = h / 2;
    } else if (o.type === "model") {
      const scale = Number.isFinite(o.scale) && (o.scale ?? 0) > 0 ? o.scale! : 1;
      const entry = o.modelUrl ? footprints.get(o.modelUrl) : undefined;
      const [hx, hy, hz] = entry
        ? [((entry.max[0] - entry.min[0]) / 2) * scale, ((entry.max[1] - entry.min[1]) / 2) * scale, ((entry.max[2] - entry.min[2]) / 2) * scale]
        : [0.2, 0.2, 0.2];
      shape = new CANNON.Box(new CANNON.Vec3(Math.max(0.02, hx), Math.max(0.02, hy), Math.max(0.02, hz)));
      offsetY = hy;
    } else {
      const [w, h, d] = o.size ?? [0.5, 0.5, 0.5];
      shape = new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2));
      offsetY = h / 2;
    }
    const body = new CANNON.Body({ mass: p.mass });
    body.addShape(shape, new CANNON.Vec3(0, offsetY, 0));
    body.position.set(o.position[0], o.position[1], o.position[2]);
    if (p.restitution !== undefined || p.friction !== undefined) {
      // A real ContactMaterial, registered against `world.defaultMaterial`
      // specifically — the exact material every static room body (floor,
      // walls, ceiling) and every other plain physics object below uses —
      // so this custom restitution/friction genuinely applies to bouncing
      // off the room itself, not just a coincidence of two custom objects
      // happening to collide with each other.
      const mat = new CANNON.Material(`kebu-physics-${o.id}`);
      const contact = new CANNON.ContactMaterial(mat, world.defaultMaterial, {
        friction: p.friction ?? 0.3,
        restitution: p.restitution ?? 0.1,
      });
      world.addContactMaterial(contact);
      body.material = mat;
    } else {
      body.material = world.defaultMaterial;
    }
    world.addBody(body);
    if (p.mass > 0 && p.tetherTo) {
      const anchor = new CANNON.Body({ mass: 0 });
      anchor.position.set(p.tetherTo[0], p.tetherTo[1], p.tetherTo[2]);
      world.addBody(anchor);
      const dist = body.position.distanceTo(anchor.position);
      world.addConstraint(new CANNON.DistanceConstraint(body, anchor, dist));
    }
    bodies.set(o.id, body);
  }
  return { world, bodies };
}

/**
 * Wires up rigged (skinned-mesh) playback on a model's own AnimationMixer:
 * the primary `clip`, an optional second `blend` clip layered on top by
 * weight (a genuine simultaneous blend — three.js's own default
 * NormalAnimationBlendMode weighted-averages whatever properties they
 * share — NOT a live crossfade when the author switches clips; see the
 * schema's own doc comment for why that's a different, unbuilt feature),
 * and an optional `scrub` time that pauses playback at an exact point
 * instead of looping. Exported standalone (no DOM dependency — three.js's
 * AnimationMixer/AnimationAction are plain math/object-graph code) so this
 * exact wiring is unit-testable headlessly, the same reasoning
 * `buildPhysicsWorld` above already uses; `buildSpace()` calls this same
 * function rather than duplicating the logic.
 */
export function setupModelAnimations(
  mixer: Three.AnimationMixer,
  animations: Three.AnimationClip[],
  opts: { clip?: number; blend?: { clip: number; weight: number }; scrub?: number },
): Three.AnimationAction[] {
  if (typeof opts.clip !== "number" || !animations[opts.clip]) return [];
  const primary = mixer.clipAction(animations[opts.clip]);
  const blendClip = opts.blend && animations[opts.blend.clip] ? animations[opts.blend.clip] : undefined;
  const weight = blendClip ? Math.max(0, Math.min(1, opts.blend!.weight)) : 0;
  primary.setEffectiveWeight(blendClip ? 1 - weight : 1);
  primary.play();
  const actions = [primary];
  if (blendClip) {
    const secondary = mixer.clipAction(blendClip);
    secondary.setEffectiveWeight(weight);
    secondary.play();
    actions.push(secondary);
  }
  if (typeof opts.scrub === "number") {
    for (const action of actions) {
      const duration = action.getClip().duration || 1;
      action.time = ((opts.scrub % duration) + duration) % duration;
      action.paused = true;
    }
  }
  return actions;
}

/**
 * Applies morph-target (blend-shape) weights onto every mesh under `root`
 * that has a matching named target, by the GLB/glTF's own target names
 * (GLTFLoader builds `mesh.morphTargetDictionary` from the file's own
 * `extras.targetNames`, same convention `materialOverrides`/`hiddenParts`
 * already use — a name with no match on a given mesh is simply skipped on
 * that mesh). Exported standalone (no DOM dependency — `morphTargetDictionary`/
 * `morphTargetInfluences` are plain object-graph state three.js keeps on
 * the mesh, not something that needs a renderer to read or write) so this
 * exact lookup/clamping logic is unit-testable headlessly; `buildSpace()`
 * calls this same function. Each placement's own clone carries an
 * independent `morphTargetInfluences` array (confirmed directly: neither
 * a plain clone nor `SkeletonUtils.clone()` shares it across instances),
 * so setting weights on one placement never affects another sharing the
 * same `modelUrl`. A weight is clamped to 0–1 defensively, even though the
 * schema already bounds it.
 */
export function applyMorphTargets(root: Three.Object3D, weights: Record<string, number> | undefined): void {
  if (!weights) return;
  const names = Object.entries(weights);
  if (!names.length) return;
  root.traverse((n) => {
    const m = n as Three.Mesh;
    if (!m.isMesh || !m.morphTargetDictionary || !m.morphTargetInfluences) return;
    for (const [name, weight] of names) {
      const idx = m.morphTargetDictionary[name];
      if (idx === undefined || idx >= m.morphTargetInfluences.length) continue;
      m.morphTargetInfluences[idx] = Math.max(0, Math.min(1, weight));
    }
  });
}

/* ---------------- procedural canvas textures ---------------- */

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { c, g: c.getContext("2d")! };
}

function shade(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v + amount * 255)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/** Seeded so the same spec always draws the same pixels (stable screenshots, stable exports). */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function patternTexture(THREE: T, m: SpaceMaterial): { map: Three.Texture; bump?: Three.Texture } | null {
  if (m.pattern === "none") return null;
  const r = rng(m.color.length * 977 + m.pattern.length * 131);
  const { c, g } = canvas(512, 512);
  const b = canvas(512, 512);
  g.fillStyle = m.color;
  g.fillRect(0, 0, 512, 512);
  b.g.fillStyle = "#808080";
  b.g.fillRect(0, 0, 512, 512);

  if (m.pattern === "quilted") {
    // Diamond quilting: light cushions, dark stitched seams.
    const step = 64;
    for (let y = -step; y < 512 + step; y += step / 2) {
      for (let x = -step; x < 512 + step; x += step) {
        const ox = ((y / (step / 2)) % 2) * (step / 2);
        const cx = x + ox, cy = y;
        const grad = b.g.createRadialGradient(cx, cy, 2, cx, cy, step * 0.55);
        grad.addColorStop(0, "#c8c8c8");
        grad.addColorStop(1, "#5a5a5a");
        b.g.fillStyle = grad;
        b.g.beginPath();
        b.g.moveTo(cx, cy - step / 2);
        b.g.lineTo(cx + step / 2, cy);
        b.g.lineTo(cx, cy + step / 2);
        b.g.lineTo(cx - step / 2, cy);
        b.g.closePath();
        b.g.fill();
        const lg = g.createRadialGradient(cx - 6, cy - 8, 2, cx, cy, step * 0.6);
        lg.addColorStop(0, shade(m.color, 0.07));
        lg.addColorStop(1, shade(m.color, -0.08));
        g.fillStyle = lg;
        g.beginPath();
        g.moveTo(cx, cy - step / 2);
        g.lineTo(cx + step / 2, cy);
        g.lineTo(cx, cy + step / 2);
        g.lineTo(cx - step / 2, cy);
        g.closePath();
        g.fill();
      }
    }
    g.strokeStyle = shade(m.color, -0.16);
    g.lineWidth = 2;
    g.setLineDash([5, 4]);
    for (let k = -512; k < 1024; k += step) {
      g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 512, 512); g.stroke();
      g.beginPath(); g.moveTo(k + 512, 0); g.lineTo(k, 512); g.stroke();
    }
  } else if (m.pattern === "grain") {
    // Walnut: long wavy grain lines with occasional darker streaks.
    for (let y = 0; y < 512; y += 2) {
      const wave = Math.sin(y * 0.05 + r() * 0.4) * 6;
      g.strokeStyle = shade(m.color, (r() - 0.5) * 0.12 + (y % 37 === 0 ? -0.1 : 0));
      g.lineWidth = 1 + r() * 2;
      g.beginPath();
      g.moveTo(0, y + wave);
      for (let x = 0; x <= 512; x += 32) g.lineTo(x, y + wave + Math.sin(x * 0.02 + y * 0.01) * 4);
      g.stroke();
    }
    g.globalAlpha = 0.18;
    for (let i = 0; i < 6; i++) {
      g.fillStyle = shade(m.color, 0.12);
      g.beginPath();
      g.ellipse(r() * 512, r() * 512, 60 + r() * 80, 6 + r() * 10, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
  } else if (m.pattern === "carpet") {
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = shade(m.color, (r() - 0.5) * 0.1);
      g.fillRect(r() * 512, r() * 512, 2, 2);
    }
    g.strokeStyle = shade(m.color, 0.08);
    g.lineWidth = 1;
    for (let k = 0; k < 512; k += 32) {
      g.beginPath(); g.arc(k + 16, 256, 10, 0, Math.PI * 2); g.stroke();
    }
  } else if (m.pattern === "panel") {
    g.strokeStyle = shade(m.color, -0.1);
    g.lineWidth = 3;
    for (let x = 0; x <= 512; x += 128) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 512); g.stroke(); }
    for (let i = 0; i < 4000; i++) {
      g.fillStyle = shade(m.color, (r() - 0.5) * 0.04);
      g.fillRect(r() * 512, r() * 512, 3, 3);
    }
  } else if (m.pattern === "terrazzo") {
    for (let i = 0; i < 900; i++) {
      g.fillStyle = [shade(m.color, 0.18), shade(m.color, -0.22), "#f4efe6", "#3b3a36"][Math.floor(r() * 4)]!;
      g.beginPath();
      g.ellipse(r() * 512, r() * 512, 2 + r() * 6, 2 + r() * 4, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  let bump: Three.Texture | undefined;
  if (m.pattern === "quilted") {
    bump = new THREE.CanvasTexture(b.c);
    bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  }
  return { map, bump };
}

/** Sky seen through the windows: day, sunset or night. Tiles horizontally so it can drift. */
function skyTexture(THREE: T, time: TimeOfDay): Three.CanvasTexture {
  const r = rng(time.length * 71 + 5);
  const { c, g } = canvas(1024, 256);
  const grad = g.createLinearGradient(0, 0, 0, 256);
  if (time === "day") { grad.addColorStop(0, "#3f86d9"); grad.addColorStop(0.65, "#9fd0f5"); grad.addColorStop(1, "#e9f4fb"); }
  else if (time === "sunset") { grad.addColorStop(0, "#2f3f8f"); grad.addColorStop(0.5, "#e7837b"); grad.addColorStop(1, "#ffd29a"); }
  else { grad.addColorStop(0, "#030715"); grad.addColorStop(0.7, "#0c1a3d"); grad.addColorStop(1, "#1d2c5c"); }
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 256);
  if (time === "night") {
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(255,255,255,${0.3 + r() * 0.7})`;
      g.fillRect(r() * 1024, r() * 180, r() < 0.1 ? 2 : 1, r() < 0.1 ? 2 : 1);
    }
  }
  // Soft clouds, drawn so the left and right edges meet (seamless drift).
  const cloud = time === "night" ? "rgba(120,140,190,0.18)" : time === "sunset" ? "rgba(255,226,214,0.75)" : "rgba(255,255,255,0.9)";
  for (let i = 0; i < 26; i++) {
    const x = r() * 1024, y = 110 + r() * 130, w = 40 + r() * 120, h = 14 + r() * 26;
    for (const dx of [0, -1024, 1024]) {
      const cg = g.createRadialGradient(x + dx, y, 2, x + dx, y, w);
      cg.addColorStop(0, cloud);
      cg.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = cg;
      g.beginPath();
      g.ellipse(x + dx, y, w, h, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/* ---------------- builder ---------------- */

export async function buildSpace(THREE: T, space: ImmersiveSpace, opts: { motion: boolean; listener?: Three.AudioListener }): Promise<BuiltSpace> {
  const { RoundedBoxGeometry } = await import("three/examples/jsm/geometries/RoundedBoxGeometry.js");
  const disposables: { dispose: () => void }[] = [];
  const keep = <D extends { dispose: () => void }>(d: D) => (disposables.push(d), d);
  const root = new THREE.Group();
  root.name = space.name;
  const anchors = new Map<string, Three.Vector3>();
  // Positional audio: one three.js PositionalAudio (a thin, well-tested
  // wrapper over a real Web Audio PannerNode) per object that authored
  // `audio`, added as a CHILD of that object's own group — so it inherits
  // the object's position automatically every tick (loop pose, drop,
  // physics, timeline offset, whatever is moving it), with zero extra
  // per-frame code here, the same "reuse the object's own transform, don't
  // duplicate it" rule every other per-object feature in this file follows.
  const audioSources: { sound: Three.PositionalAudio; loop: boolean }[] = [];
  let audioEnabled = false;
  // Particle systems: one real THREE.Points per emitting object, added as a child of that
  // object's own group (so it inherits position for free, same rule as audio above). Each
  // particle's position is plain CPU-side math (particlePoseAt) written into the points'
  // own BufferAttribute every tick — never a GPU readback, so this carries none of the
  // documented GPU-stall risk a screenshot-style pixel readback does under this sandbox's
  // software WebGL (see the rig-blend flake's own root-cause writeup).
  const particleSystems: { object: SpaceObject; points: Three.Points; positions: Three.BufferAttribute; seeds: { direction: [number, number, number]; speedScale: number; phase: number }[] }[] = [];
  /** Screen quads in the local space of the group that carries them (they move with it). */
  const screens = new Map<string, { holder: Three.Object3D; local: Three.Vector3[] }>();
  const groups = new Map<string, { g: Three.Group; base: { x: number; y: number; z: number; ry: number } }>();
  const addScreen = (id: string, holder: Three.Object3D, w: number, h: number, cx: number, cy: number, cz: number) =>
    screens.set(id, { holder, local: [[-w / 2, h / 2], [w / 2, h / 2], [w / 2, -h / 2], [-w / 2, -h / 2]].map(([x, y]) => new THREE.Vector3(cx + x!, cy + y!, cz)) });
  // Objects with an authored `animation` get their group's transform updated
  // every tick (see tick() below); hotspots pin to `${id}@origin`, the
  // STATIC authored position, so a moving object never disturbs them.
  const animatedFixtures: { obj: SpaceObject; group: Three.Group }[] = [];
  // Closed-form vertical drop/bounce (lib/create/space-physics.ts): a
  // one-time downward raycast against every non-dropping fixture's real
  // geometry finds a resting height, then (when motion is on) `tick()`
  // drives the same object's loop pose through dropHeight() over time --
  // composing with the authored-animation / timeline offset system above,
  // not a separate transform path.
  const dropTargets: Three.Object3D[] = [];
  const drops: { id: string; drop: NonNullable<SpaceObject["drop"]>; release: number; rest: number }[] = [];
  // Rigged (skinned-mesh) model playback: one real three.js AnimationMixer
  // per placed instance that selected a clip — ambient/looping, like every
  // other object animation here, not an event-triggered one-shot (there is
  // no "scene start" in a static space otherwise).
  const modelMixers: Three.AnimationMixer[] = [];
  const { length: L, width: W, height: H } = space.shell;

  const mats = new Map<MaterialKey, Three.MeshStandardMaterial>();
  const material = (key: MaterialKey, repeat: [number, number] = [1, 1]) => {
    const cacheKey = `${key}:${repeat.join("x")}` as MaterialKey;
    const hit = mats.get(cacheKey);
    if (hit) return hit;
    const spec = space.materials[key]!;
    const m = keep(new THREE.MeshStandardMaterial({ color: spec.color, roughness: spec.roughness, metalness: spec.metalness, envMapIntensity: 0.9 }));
    m.name = key;
    const tex = patternTexture(THREE, spec);
    if (tex) {
      tex.map.repeat.set(repeat[0], repeat[1]);
      m.map = keep(tex.map);
      m.color.set("#ffffff");
      if (tex.bump) {
        tex.bump.repeat.set(repeat[0], repeat[1]);
        m.bumpMap = keep(tex.bump);
        m.bumpScale = 2.2;
      }
    }
    if (key === "light") {
      m.emissive.set(spec.color);
      m.emissiveIntensity = (space.time === "night" ? 0.7 : 0.38) * space.lighting.interior;
    }
    mats.set(cacheKey, m);
    return m;
  };
  const sky = keep(skyTexture(THREE, space.time));
  const skyMat = keep(new THREE.MeshBasicMaterial({ map: sky, toneMapped: false }));
  const box = (w: number, h: number, d: number, r = 0.02) => keep(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2) - 1e-4));
  const mesh = (geo: Three.BufferGeometry, mat: Three.Material, id: string, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    m.userData.objectId = id;
    return m;
  };

  /* shell */
  if (space.shell.kind === "fuselage") {
    const s = fuselageSection(W, H);
    const shape = new THREE.Shape();
    const steps = 64;
    const t0 = Math.asin(Math.max(-1, Math.min(1, (0 - s.cy) / s.b)));
    // Arc from the right floor edge, over the ceiling, down to the left floor edge.
    for (let i = 0; i <= steps; i++) {
      const t = t0 + ((Math.PI - 2 * t0) * i) / steps;
      const x = (s.a + 0.05) * Math.cos(t), y = s.cy + (s.b + 0.05) * Math.sin(t);
      if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
    }
    // Close underneath the floor so the extrusion is a solid tube shell.
    shape.lineTo(-(s.a + 0.05), -0.08);
    shape.lineTo(s.a + 0.05, -0.08);
    shape.closePath();
    const hole = new THREE.Path();
    for (let i = 0; i <= steps; i++) {
      const t = t0 + ((Math.PI - 2 * t0) * i) / steps;
      const x = s.a * Math.cos(t), y = s.cy + s.b * Math.sin(t);
      if (i === 0) hole.moveTo(x, Math.max(0.01, y)); else hole.lineTo(x, Math.max(0.01, y));
    }
    hole.closePath();
    shape.holes.push(hole);
    const shellGeo = keep(new THREE.ExtrudeGeometry(shape, { depth: L, bevelEnabled: false, curveSegments: 48 }));
    shellGeo.translate(0, 0, -L / 2);
    // Re-project UVs along the length so wall panels tile in metres.
    const pos = shellGeo.attributes.position!, uv = shellGeo.attributes.uv!;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getZ(i) + L / 2) / 1.6, (pos.getY(i) * 1.3 + Math.abs(pos.getX(i))) / 1.6);
    const shell = mesh(shellGeo, material("shell"), "shell", false);
    shell.material = material("shell");
    (shell.material as Three.MeshStandardMaterial).side = THREE.DoubleSide;
    root.add(shell);

    // Floor + gold aisle inlays.
    const floor = mesh(keep(new THREE.PlaneGeometry(s.floorHalfWidth * 2, L)), material("floor", [s.floorHalfWidth * 2, L]), "floor", false);
    floor.rotation.x = -Math.PI / 2;
    // Above the shell's under-floor fill (its top sits at y = 0.01).
    floor.position.y = 0.016;
    root.add(floor);
    for (const x of [-0.34, 0.34]) {
      const inlay = mesh(box(0.025, 0.006, L - 0.4, 0.002), material("metal"), "aisle-inlay", false);
      inlay.position.set(x, 0.02, 0);
      root.add(inlay);
    }
    // Ceiling light strips + downlights.
    for (const x of [-0.62, 0.62]) {
      const y = s.cy + s.b * Math.sqrt(Math.max(0, 1 - (x / s.a) ** 2)) - 0.07;
      const strip = mesh(box(0.16, 0.012, L - 0.8, 0.006), material("light"), "light-strip", false);
      strip.position.set(x, y, 0);
      root.add(strip);
    }
    for (let z = -L / 2 + 1; z < L / 2 - 0.5; z += 1.25) {
      const d = mesh(keep(new THREE.CircleGeometry(0.05, 24)), material("light"), "downlight", false);
      d.rotation.x = Math.PI / 2;
      d.position.set(0, H - 0.045, z);
      root.add(d);
    }
    // Cove trim lines along both walls at window sill height.
    for (const side of [-1, 1]) {
      const y = H * 0.37;
      const trim = mesh(box(0.02, 0.025, L - 0.4, 0.008), material("trim"), "trim", false);
      trim.position.set(side * (s.halfWidthAt(y) - 0.02), y, 0);
      root.add(trim);
    }
    // Bulkhead (front) in walnut and a rear wall.
    const wall = new THREE.Shape();
    for (let i = 0; i <= steps; i++) {
      const t = t0 + ((Math.PI - 2 * t0) * i) / steps;
      const x = s.a * Math.cos(t), y = s.cy + s.b * Math.sin(t);
      if (i === 0) wall.moveTo(x, y); else wall.lineTo(x, y);
    }
    wall.closePath();
    const front = mesh(keep(new THREE.ShapeGeometry(wall, 48)), material("wood", [2, 2]), "bulkhead", false);
    front.position.z = -L / 2 + 0.001;
    root.add(front);
    const back = mesh(keep(new THREE.ShapeGeometry(wall, 48)), material("shell"), "rear-wall", false);
    back.rotation.y = Math.PI;
    back.position.z = L / 2 - 0.001;
    root.add(back);
  } else if (space.shell.kind === "outdoor") {
    const ground = mesh(keep(new THREE.PlaneGeometry(W, L)), material("floor", [W / 2, L / 2]), "floor", false);
    ground.rotation.x = -Math.PI / 2;
    root.add(ground);
    const curbH = 0.28;
    const curb = (w: number, d: number, x: number, z: number) => {
      const lip = mesh(box(w, curbH, d, 0.02), material("trim"), "plot-edge", false);
      lip.position.set(x, curbH / 2, z);
      root.add(lip);
    };
    curb(W, 0.12, 0, -L / 2);
    curb(W, 0.12, 0, L / 2);
    curb(0.12, L, -W / 2, 0);
    curb(0.12, L, W / 2, 0);
    const outdoorSky = keep(skyMat.clone());
    outdoorSky.side = THREE.BackSide;
    const dome = mesh(keep(new THREE.SphereGeometry(Math.min(90, Math.max(L, W) + 28), 32, 20)), outdoorSky, "sky", false);
    dome.castShadow = false;
    root.add(dome);
  } else {
    const floor = mesh(keep(new THREE.PlaneGeometry(W, L)), material("floor", [W / 2, L / 2]), "floor", false);
    floor.rotation.x = -Math.PI / 2;
    root.add(floor);
    const ceiling = mesh(keep(new THREE.PlaneGeometry(W, L)), material("accent"), "ceiling", false);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = H;
    root.add(ceiling);
    const annexes = space.annexes ?? [];
    const building = space.shell.kind === "building";
    const wallAnnex = (attach: SpaceAnnex["attach"]) => annexes.find((a) => a.attach === attach);
    const wallMaterial = () => {
      const base = material("shell");
      if (!building) return base;
      const sided = keep(base.clone());
      sided.side = THREE.DoubleSide;
      return sided;
    };
    const addSolidWall = (w: number, h: number, x: number, z: number, ry: number, id: string) => {
      const wm = mesh(keep(new THREE.PlaneGeometry(w, h)), wallMaterial(), id, false);
      wm.position.set(x, h / 2, z);
      wm.rotation.y = ry;
      root.add(wm);
      const skirting = mesh(box(w, 0.12, 0.02, 0.005), material("trim"), "skirting", false);
      skirting.position.set(x, 0.06, z);
      skirting.rotation.y = ry;
      skirting.translateZ(0.011);
      root.add(skirting);
    };
    const addDoorWall = (span: number, h: number, x: number, z: number, ry: number, id: string, doorW: number, doorH: number) => {
      const side = Math.max(0.05, (span - doorW) / 2);
      const left = mesh(keep(new THREE.PlaneGeometry(side, h)), wallMaterial(), id, false);
      left.position.set(x, h / 2, z);
      left.rotation.y = ry;
      left.translateX(-(doorW / 2 + side / 2));
      root.add(left);
      const right = mesh(keep(new THREE.PlaneGeometry(side, h)), wallMaterial(), id, false);
      right.position.set(x, h / 2, z);
      right.rotation.y = ry;
      right.translateX(doorW / 2 + side / 2);
      root.add(right);
      const lintelH = Math.max(0.05, h - doorH);
      const lintel = mesh(keep(new THREE.PlaneGeometry(doorW, lintelH)), wallMaterial(), id, false);
      lintel.position.set(x, doorH + lintelH / 2, z);
      lintel.rotation.y = ry;
      root.add(lintel);
    };
    const walls: { span: number; x: number; z: number; ry: number; attach: SpaceAnnex["attach"]; id: string }[] = [
      { span: W, x: 0, z: -L / 2, ry: 0, attach: "north", id: "wall-1" },
      { span: W, x: 0, z: L / 2, ry: Math.PI, attach: "south", id: "wall-2" },
      { span: L, x: -W / 2, z: 0, ry: Math.PI / 2, attach: "west", id: "wall-3" },
      { span: L, x: W / 2, z: 0, ry: -Math.PI / 2, attach: "east", id: "wall-4" },
    ];
    for (const wall of walls) {
      const annex = wallAnnex(wall.attach);
      if (building && wall.attach === "north") {
        addDoorWall(wall.span, H, wall.x, wall.z, wall.ry, wall.id, BUILDING_DOOR_WIDTH, Math.min(BUILDING_DOOR_HEIGHT, H - 0.05));
      } else if (annex) addDoorWall(wall.span, H, wall.x, wall.z, wall.ry, wall.id, annex.doorwayWidth, Math.min(annex.doorwayHeight, H - 0.05));
      else addSolidWall(wall.span, H, wall.x, wall.z, wall.ry, wall.id);
    }
    if (building) {
      const apronZ = -L / 2 - BUILDING_APRON_DEPTH / 2;
      const apron = mesh(keep(new THREE.PlaneGeometry(W, BUILDING_APRON_DEPTH)), material("floor", [W / 2, BUILDING_APRON_DEPTH / 2]), "apron", false);
      apron.rotation.x = -Math.PI / 2;
      apron.position.set(0, 0.012, apronZ);
      root.add(apron);
      const roof = mesh(box(W + 0.3, 0.16, L + 0.3, 0.02), material("trim"), "roof", false);
      roof.position.set(0, H + 0.1, 0);
      root.add(roof);
      const buildingSky = keep(skyMat.clone());
      buildingSky.side = THREE.BackSide;
      const dome = mesh(keep(new THREE.SphereGeometry(Math.min(90, Math.max(L, W) + BUILDING_APRON_DEPTH + 28), 32, 20)), buildingSky, "sky", false);
      dome.castShadow = false;
      root.add(dome);
    }
    for (const annex of annexes) {
      const [ox, , oz] = annexOrigin(space.shell, annex);
      const aL = annex.length, aW = annex.width, aH = annex.height;
      const floorA = mesh(keep(new THREE.PlaneGeometry(aW, aL)), material("floor", [aW / 2, aL / 2]), `${annex.id}-floor`, false);
      floorA.rotation.x = -Math.PI / 2;
      floorA.position.set(ox, 0.001, oz);
      root.add(floorA);
      const ceilA = mesh(keep(new THREE.PlaneGeometry(aW, aL)), material("accent"), `${annex.id}-ceiling`, false);
      ceilA.rotation.x = Math.PI / 2;
      ceilA.position.set(ox, aH, oz);
      root.add(ceilA);
      const annexWalls: { span: number; x: number; z: number; ry: number; facing: SpaceAnnex["attach"] }[] = [
        { span: aW, x: ox, z: oz - aL / 2, ry: 0, facing: "north" },
        { span: aW, x: ox, z: oz + aL / 2, ry: Math.PI, facing: "south" },
        { span: aL, x: ox - aW / 2, z: oz, ry: Math.PI / 2, facing: "west" },
        { span: aL, x: ox + aW / 2, z: oz, ry: -Math.PI / 2, facing: "east" },
      ];
      const joinFacing: Record<SpaceAnnex["attach"], SpaceAnnex["attach"]> = { north: "south", south: "north", east: "west", west: "east" };
      for (const wall of annexWalls) {
        if (wall.facing === joinFacing[annex.attach]) continue;
        addSolidWall(wall.span, aH, wall.x, wall.z, wall.ry, `${annex.id}-wall`);
      }
      const lamp = new THREE.PointLight(space.materials.light!.color, space.lighting.interior * 1.6, Math.max(aW, aL) * 1.6, 1.4);
      lamp.position.set(ox, aH * 0.62, oz);
      root.add(lamp);
    }
  }

  /*
   * Imported meshes: the shell/fixtures above stay fully procedural (see the
   * module doc comment), but an author can still place their OWN uploaded
   * model (the same validated "Model import" GLB/glTF pipeline every other
   * 3D surface already uses) as an object inside a space. Every "model"
   * object referencing the same modelUrl shares ONE loaded+normalised scene
   * (fetched once, cloned per placement) — loaded up front, before any
   * fixture is built, so addFixture can stay synchronous for every type.
   */
  const objects = expandSpace(space);
  const warnings: string[] = [];
  const modelCache = new Map<string, { scene: Three.Group; footprint: Three.Box3; animations: Three.AnimationClip[] } | null>();
  const modelUrls = [...new Set(objects.filter((o) => o.type === "model" && o.modelUrl).map((o) => o.modelUrl!))];
  // Plain Object3D.clone() does NOT correctly re-bind a SkinnedMesh's bones
  // to a fresh, independent skeleton — every clone would keep pointing at
  // the ORIGINAL cached skeleton's bones, so animating one placed instance
  // would wrongly pose every other instance of the same model too.
  // SkeletonUtils.clone() handles plain (unrigged) objects exactly like
  // Object3D.clone() and additionally re-binds skinned meshes correctly, so
  // it is used for every model placement, not only rigged ones.
  let cloneModel: ((obj: Three.Object3D) => Three.Object3D) | null = null;
  if (modelUrls.length) {
    const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
    const { clone: skeletonClone } = await import("three/examples/jsm/utils/SkeletonUtils.js");
    cloneModel = skeletonClone as (obj: Three.Object3D) => Three.Object3D;
    const { fetchModel } = await import("@/lib/create/model-camera");
    await Promise.all(
      modelUrls.map(async (url) => {
        try {
          const data = await fetchModel(url, new AbortController().signal);
          const base = url.split(/[?#]/)[0].replace(/[^/]*$/, "");
          const gltf = await new GLTFLoader().parseAsync(data, base);
          const scene = gltf.scene;
          // Every geometry/material this model owns is disposed exactly
          // once here, regardless of how many objects place/clone it — the
          // same `keep()` ledger every procedural fixture above uses.
          scene.traverse((n) => {
            const m = n as Three.Mesh;
            if (m.isMesh) {
              keep(m.geometry);
              for (const mat of Array.isArray(m.material) ? m.material : [m.material]) keep(mat);
            }
          });
          const footprint = new THREE.Box3().setFromObject(scene);
          if (!Number.isFinite(footprint.min.x) || footprint.isEmpty()) throw new Error("empty model");
          modelCache.set(url, { scene, footprint, animations: gltf.animations.slice(0, 64) });
        } catch (err) {
          warnings.push(`The imported model "${url}" could not be loaded (${err instanceof Error ? err.message : "unknown error"}) and was replaced with a placeholder box.`);
          modelCache.set(url, null);
        }
      }),
    );
  }

  const addCharacter = (character: SpaceCharacter) => {
    const g = new THREE.Group();
    g.name = character.id;
    g.userData.objectId = character.id;
    g.position.set(...character.position);
    g.rotation.y = ((character.rotationY ?? 0) * Math.PI) / 180;
    const cloth = keep(new THREE.MeshStandardMaterial({ color: character.color, roughness: 0.62, metalness: 0.04 }));
    const skin = keep(new THREE.MeshStandardMaterial({ color: "#e0b089", roughness: 0.55, metalness: 0 }));
    const body = mesh(keep(new THREE.CylinderGeometry(0.22, 0.26, 1.05, 16)), cloth, character.id);
    body.position.set(0, 0.58, 0);
    g.add(body);
    const head = mesh(keep(new THREE.SphereGeometry(0.16, 16, 12)), skin, character.id);
    head.position.set(0, 1.28, 0);
    g.add(head);
    root.add(g);
    groups.set(character.id, { g, base: { x: g.position.x, y: g.position.y, z: g.position.z, ry: g.rotation.y } });
    anchors.set(character.id, new THREE.Vector3(character.position[0], character.position[1] + 1.1, character.position[2]));
    anchors.set(`${character.id}@origin`, new THREE.Vector3(...character.position));
  };

  /* fixtures */
  const addFixture = (o: SpaceObject) => {
    const g = new THREE.Group();
    g.name = o.id;
    g.userData.objectId = o.id;
    g.position.set(...o.position);
    g.rotation.y = ((o.rotationY ?? 0) * Math.PI) / 180;
    const part = (geo: Three.BufferGeometry, mat: Three.Material, p: Vec3, cast = true) => {
      const m = mesh(geo, mat, o.id, cast);
      m.position.set(...p);
      g.add(m);
      return m;
    };
    const up = material("upholstery", [0.8, 0.8]);
    switch (o.type) {
      case "seat": {
        part(box(0.66, 0.1, 0.62, 0.03), material("metal"), [0, 0.05, 0]);
        part(box(0.6, 0.2, 0.6, 0.07), up, [0, 0.36, 0.02]);
        part(box(0.58, 0.04, 0.06, 0.02), material("accent"), [0, 0.47, 0.31]); // piping on the cushion edge
        const back = part(box(0.6, 0.78, 0.2, 0.08), up, [0, 0.82, -0.24]);
        back.rotation.x = -0.12;
        part(box(0.42, 0.17, 0.12, 0.06), material("accent"), [0, 1.18, -0.21]); // headrest pillow
        for (const side of [-1, 1]) {
          part(box(0.12, 0.3, 0.64, 0.04), up, [side * 0.36, 0.42, -0.02]);
          part(box(0.13, 0.035, 0.6, 0.012), material("wood", [0.5, 1]), [side * 0.36, 0.585, -0.02]);
        }
        break;
      }
      case "console": {
        part(box(0.3, 0.55, 0.7, 0.03), material("wood", [0.6, 1]), [0, 0.275, 0]);
        part(box(0.31, 0.02, 0.71, 0.008), material("metal"), [0, 0.56, 0]);
        const cup = part(keep(new THREE.TorusGeometry(0.045, 0.008, 10, 28)), material("metal"), [0, 0.572, 0.18]);
        cup.rotation.x = Math.PI / 2;
        part(keep(new THREE.CylinderGeometry(0.018, 0.018, 0.012, 20)), material("light"), [0, 0.57, -0.2], false);
        break;
      }
      case "window": {
        const n = new THREE.Vector3(...(o.normal ?? [0, 0, 1])).normalize();
        g.rotation.set(0, 0, 0);
        g.lookAt(g.position.clone().add(n));
        g.userData.windowFacing = true;
        g.translateZ(0.035); // stand proud of the curved wall so the whole oval shows
        const recess = part(keep(new THREE.CircleGeometry(1, 48)), material("accent"), [0, 0, -0.004], false);
        recess.scale.set(0.27, 0.37, 1);
        const glass = part(keep(new THREE.CircleGeometry(1, 48)), skyMat, [0, 0, 0.001], false);
        glass.scale.set(0.2, 0.29, 1);
        glass.userData.sky = true;
        const ring = part(keep(new THREE.TorusGeometry(1, 0.055, 12, 64)), material("trim"), [0, 0, 0.004], false);
        ring.scale.set(0.215, 0.305, 0.6);
        break;
      }
      case "door": {
        const dw = 0.8, dh = 1.72;
        const arch = (w: number, h: number) => {
          const sh = new THREE.Shape();
          sh.moveTo(-w / 2, 0);
          sh.lineTo(w / 2, 0);
          sh.lineTo(w / 2, h - w / 2);
          sh.absarc(0, h - w / 2, w / 2, 0, Math.PI, false);
          sh.lineTo(-w / 2, 0);
          return sh;
        };
        part(keep(new THREE.ExtrudeGeometry(arch(dw + 0.1, dh + 0.06), { depth: 0.02, bevelEnabled: false })), material("trim"), [0, 0, 0], false);
        part(keep(new THREE.ExtrudeGeometry(arch(dw, dh), { depth: 0.05, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 2 })), material("wood", [1, 2]), [0, 0.02, 0.005], false);
        const porthole = part(keep(new THREE.CircleGeometry(0.13, 40)), skyMat, [0, 1.25, 0.072], false);
        porthole.userData.sky = true;
        part(keep(new THREE.TorusGeometry(0.14, 0.018, 10, 40)), material("metal"), [0, 1.25, 0.074], false);
        const handle = part(keep(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 16)), material("metal"), [0.3, 0.98, 0.085], false);
        handle.rotation.z = Math.PI / 2;
        break;
      }
      case "table": {
        part(keep(new THREE.CylinderGeometry(0.5, 0.5, 0.04, 40)), material("wood", [1, 1]), [0, 0.74, 0]);
        part(keep(new THREE.CylinderGeometry(0.04, 0.05, 0.72, 16)), material("metal"), [0, 0.36, 0]);
        part(keep(new THREE.CylinderGeometry(0.24, 0.26, 0.02, 32)), material("metal"), [0, 0.01, 0]);
        break;
      }
      case "chair": {
        part(box(0.44, 0.06, 0.44, 0.02), up, [0, 0.46, 0]);
        part(box(0.44, 0.45, 0.05, 0.02), material("wood", [0.5, 0.5]), [0, 0.72, -0.2]);
        for (const [x, z] of [[-0.19, -0.19], [0.19, -0.19], [-0.19, 0.19], [0.19, 0.19]] as const) {
          part(keep(new THREE.CylinderGeometry(0.018, 0.015, 0.44, 10)), material("metal"), [x, 0.22, z]);
        }
        break;
      }
      case "pendant": {
        part(keep(new THREE.CylinderGeometry(0.004, 0.004, 0.9, 6)), material("metal"), [0, -0.45, 0], false);
        part(keep(new THREE.ConeGeometry(0.22, 0.22, 32, 1, true)), material("trim"), [0, -0.98, 0], false);
        part(keep(new THREE.SphereGeometry(0.06, 16, 12)), material("light"), [0, -1.05, 0], false);
        break;
      }
      case "counter": {
        part(box(2.4, 1.05, 0.6, 0.03), material("wood", [2, 1]), [0, 0.525, 0]);
        part(box(2.5, 0.05, 0.7, 0.015), material("accent"), [0, 1.07, 0]);
        break;
      }
      case "television": {
        // An original 1960s-style console set: walnut cabinet on tapered legs,
        // rounded glass screen in a dark bezel, speaker grille, chrome knobs, rabbit ears.
        const cw = 1.02, ch = 0.74, cd = 0.56, cy = 0.36 + ch / 2;
        part(box(cw, ch, cd, 0.07), material("wood", [1, 1]), [0, cy, 0]);
        for (const [x, z] of [[-0.42, -0.2], [0.42, -0.2], [-0.42, 0.2], [0.42, 0.2]] as const) {
          const leg = part(keep(new THREE.CylinderGeometry(0.02, 0.012, 0.38, 12)), material("metal"), [x, 0.19, z]);
          leg.rotation.z = x < 0 ? 0.12 : -0.12;
        }
        const sw = 0.6, sh = 0.46, sx = -0.13, sy = cy + 0.02, front = cd / 2;
        const rounded = (w: number, h: number, r: number) => {
          const sh2 = new THREE.Shape();
          sh2.moveTo(-w / 2 + r, -h / 2);
          sh2.lineTo(w / 2 - r, -h / 2); sh2.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
          sh2.lineTo(w / 2, h / 2 - r); sh2.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
          sh2.lineTo(-w / 2 + r, h / 2); sh2.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
          sh2.lineTo(-w / 2, -h / 2 + r); sh2.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
          return sh2;
        };
        const bezelShape = rounded(sw + 0.1, sh + 0.1, 0.07);
        bezelShape.holes.push(rounded(sw, sh, 0.06) as unknown as Three.Path);
        part(keep(new THREE.ExtrudeGeometry(bezelShape, { depth: 0.03, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 3 })), material("trim"), [sx, sy, front - 0.005], false);
        const glassMat = keep(new THREE.MeshPhysicalMaterial({ color: "#0d1110", roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.4 }));
        const glass = part(keep(new THREE.ShapeGeometry(rounded(sw, sh, 0.06), 12)), glassMat, [sx, sy, front + 0.004], false);
        glass.userData.screen = true;
        // Grille and controls on the right.
        part(box(0.26, 0.36, 0.01, 0.01), material("trim"), [0.33, cy + 0.12, front + 0.002], false);
        for (let i = 0; i < 9; i++) part(box(0.22, 0.008, 0.012, 0.002), material("metal"), [0.33, cy + 0.27 - i * 0.034, front + 0.008], false);
        for (const [y, r] of [[cy - 0.12, 0.045], [cy - 0.25, 0.035]] as const) {
          const knob = part(keep(new THREE.CylinderGeometry(r, r * 1.08, 0.04, 28)), material("metal"), [0.33, y, front + 0.02]);
          knob.rotation.x = Math.PI / 2;
          part(box(0.006, r * 1.4, 0.01, 0.002), material("trim"), [0.33, y, front + 0.042], false);
        }
        part(keep(new THREE.SphereGeometry(0.008, 10, 8)), material("light"), [0.42, cy - 0.32, front + 0.006], false);
        // Rabbit ears.
        for (const side of [-1, 1]) {
          const rod = part(keep(new THREE.CylinderGeometry(0.005, 0.005, 0.62, 8)), material("metal"), [side * 0.12, cy + ch / 2 + 0.28, -0.05], false);
          rod.rotation.z = side * -0.42;
          part(keep(new THREE.SphereGeometry(0.014, 10, 8)), material("metal"), [side * 0.25, cy + ch / 2 + 0.56, -0.05], false);
        }
        part(keep(new THREE.SphereGeometry(0.05, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2)), material("trim"), [0, cy + ch / 2, -0.05], false);
        addScreen(o.id, g, sw, sh, sx, sy, front + 0.006);
        break;
      }
      case "phone": {
        // Upright phone on a small stand, screen facing +z.
        const pw = 0.08, ph = 0.165;
        part(box(pw, ph, 0.009, 0.012), material("trim"), [0, 0.11 + ph / 2, 0]);
        part(box(0.06, 0.012, 0.05, 0.004), material("metal"), [0, 0.006, 0.01]);
        const stand = part(box(0.012, 0.11, 0.012, 0.004), material("metal"), [0, 0.06, -0.01]);
        stand.rotation.x = -0.12;
        const glass = keep(new THREE.MeshPhysicalMaterial({ color: "#050506", roughness: 0.05, clearcoat: 1 }));
        part(keep(new THREE.PlaneGeometry(pw - 0.008, ph - 0.014)), glass, [0, 0.11 + ph / 2, 0.0047], false);
        addScreen(o.id, g, pw - 0.008, ph - 0.014, 0, 0.11 + ph / 2, 0.0052);
        break;
      }
      case "laptop": {
        part(box(0.34, 0.014, 0.23, 0.008), material("metal"), [0, 0.007, 0]);
        part(box(0.3, 0.002, 0.1, 0.001), material("trim"), [0, 0.0145, -0.02], false);
        const lid = new THREE.Group();
        lid.position.set(0, 0.014, -0.112);
        lid.rotation.x = -0.18; // opened a little past upright
        g.add(lid);
        const lm = mesh(box(0.34, 0.22, 0.008, 0.008), material("metal"), o.id);
        lm.position.set(0, 0.11, 0);
        lid.add(lm);
        const glass = keep(new THREE.MeshPhysicalMaterial({ color: "#050506", roughness: 0.08, clearcoat: 1 }));
        const gm = mesh(keep(new THREE.PlaneGeometry(0.31, 0.19)), glass, o.id, false);
        gm.position.set(0, 0.112, 0.0045);
        lid.add(gm);
        addScreen(o.id, lid, 0.31, 0.19, 0, 0.112, 0.005);
        break;
      }
      case "billboard": {
        const [bw, bh] = o.size ?? [3, 1.7, 0.2];
        const top = 2.4 + bh;
        for (const x of [-bw * 0.3, bw * 0.3]) part(keep(new THREE.CylinderGeometry(0.06, 0.07, top - bh / 2, 12)), material("metal"), [x, (top - bh / 2) / 2, -0.12]);
        part(box(bw + 0.16, bh + 0.16, 0.16, 0.02), material("trim"), [0, top - bh / 2, -0.05]);
        const glass = keep(new THREE.MeshStandardMaterial({ color: "#020203", roughness: 0.4 }));
        part(keep(new THREE.PlaneGeometry(bw, bh)), glass, [0, top - bh / 2, 0.035], false);
        addScreen(o.id, g, bw, bh, 0, top - bh / 2, 0.04);
        break;
      }
      case "cinema-screen": {
        const [cw, ch] = o.size ?? [5.4, 2.6, 0.1];
        const cy = 0.7 + ch / 2;
        part(box(cw + 0.5, ch + 0.4, 0.06, 0.01), material("trim"), [0, cy, -0.04], false);
        part(keep(new THREE.PlaneGeometry(cw, ch)), keep(new THREE.MeshStandardMaterial({ color: "#151515", roughness: 0.9 })), [0, cy, 0], false);
        for (const side of [-1, 1]) {
          const curtain = part(box(0.6, ch + 0.9, 0.12, 0.04), material("upholstery"), [side * (cw / 2 + 0.35), cy + 0.1, 0.06]);
          curtain.scale.z = 1.2;
        }
        addScreen(o.id, g, cw, ch, 0, cy, 0.005);
        break;
      }
      case "frame": {
        const [fw, fh] = o.size ?? [0.8, 1, 0.04];
        const cy = 1.5;
        part(box(fw + 0.12, fh + 0.12, 0.05, 0.01), material(o.material ?? "wood"), [0, cy, 0]);
        part(keep(new THREE.PlaneGeometry(fw + 0.02, fh + 0.02)), material("accent"), [0, cy, 0.026], false);
        part(keep(new THREE.PlaneGeometry(fw - 0.08, fh - 0.08)), keep(new THREE.MeshStandardMaterial({ color: "#222" })), [0, cy, 0.027], false);
        addScreen(o.id, g, fw - 0.08, fh - 0.08, 0, cy, 0.028);
        break;
      }
      case "sofa": {
        part(box(2.1, 0.42, 0.9, 0.08), up, [0, 0.25, 0]);
        part(box(2.1, 0.5, 0.22, 0.08), up, [0, 0.62, -0.36]);
        for (const side of [-1, 1]) part(box(0.2, 0.62, 0.9, 0.08), up, [side * 1.0, 0.31, 0]);
        for (const x of [-0.5, 0.5]) part(box(0.92, 0.14, 0.66, 0.06), up, [x, 0.52, 0.08]);
        break;
      }
      case "rug": {
        const [w, , d] = o.size ?? [2.4, 0.01, 1.8];
        const rug = part(keep(new THREE.PlaneGeometry(w, d)), material(o.material ?? "accent", [w, d]), [0, 0.012, 0], false);
        rug.rotation.x = -Math.PI / 2;
        break;
      }
      case "floor-lamp": {
        part(keep(new THREE.CylinderGeometry(0.16, 0.18, 0.03, 24)), material("metal"), [0, 0.015, 0]);
        part(keep(new THREE.CylinderGeometry(0.012, 0.012, 1.5, 10)), material("metal"), [0, 0.76, 0]);
        part(keep(new THREE.CylinderGeometry(0.16, 0.24, 0.3, 28, 1, true)), material("accent"), [0, 1.58, 0], false);
        part(keep(new THREE.SphereGeometry(0.05, 12, 10)), material("light"), [0, 1.52, 0], false);
        const glow = new THREE.PointLight(space.materials.light!.color, 1.4 * space.lighting.interior, 4.5, 1.8);
        glow.position.set(0, 1.5, 0);
        g.add(glow);
        break;
      }
      case "shelf": {
        const [w, h, d] = o.size ?? [2, 0.5, 0.4];
        part(box(w, h, d, 0.03), material(o.material ?? "wood", [w, 1]), [0, h / 2, 0]);
        break;
      }
      case "model": {
        const entry = o.modelUrl ? modelCache.get(o.modelUrl) : undefined;
        if (!entry) {
          // No modelUrl, or it failed to load (see the warning pushed above)
          // — an honest, visible placeholder instead of nothing at all, so a
          // broken reference is obvious and fixable in the editor.
          part(box(0.4, 0.4, 0.4, 0.02), material(o.material ?? "accent"), [0, 0.2, 0]);
          break;
        }
        // Floor-anchored, matching every other fixture's own convention: the
        // model's own footprint is re-centred so its lowest point sits at
        // y=0 and its horizontal centre sits at x=0,z=0, both relative to
        // THIS object's `position` — then `scale` (default 1) sizes it,
        // rendered at its own authored (metres) size otherwise, not forced
        // into a unit sphere the way the standalone model viewer does for
        // camera framing (there is no such camera-framing need here).
        const clone = (cloneModel ? cloneModel(entry.scene) : entry.scene.clone(true)) as Three.Group;
        const { footprint } = entry;
        clone.position.set(-(footprint.min.x + footprint.max.x) / 2, -footprint.min.y, -(footprint.min.z + footprint.max.z) / 2);
        const holder = new THREE.Group();
        holder.add(clone);
        const scale = Number.isFinite(o.scale) && (o.scale ?? 0) > 0 ? o.scale! : 1;
        holder.scale.setScalar(scale);
        // Material edits (colour/roughness/metalness), matched by the GLB's
        // OWN material name — not geometry/vertex editing, which this spec
        // does not support (see the schema's own doc comment). Overridden
        // materials are cloned PER PLACEMENT, never mutated in place: the
        // cached original (shared by every other object using this same
        // modelUrl) must stay untouched, so a different object placing the
        // same file with a different — or no — override never sees this
        // one's edit. Each clone is tracked in the same keep() ledger every
        // procedural material already uses, so it is disposed exactly once.
        // Geometry-level edits: a moved vertex-position GROUP (see the
        // schema's own doc comment on vertexEdits) — real reshaping of the
        // mesh, unlike the material/part edits below which only tint or
        // hide what the file already authored. Each affected mesh's
        // geometry is cloned PER PLACEMENT (never mutate the shared cached
        // original: the same discipline materialOverrides already uses),
        // one pass over its own vertex buffer, grouped by `<part name>::`
        // plus the vertex's ORIGINAL (un-edited) local position — the part
        // name matters because two different meshes commonly share the
        // exact same local coordinates (e.g. two identical legs on one
        // table); grouping by position alone would move every matching
        // corner of every such part at once, not just the one selected.
        const vertexEdits = o.vertexEdits;
        if (vertexEdits && Object.keys(vertexEdits).length) {
          holder.traverse((n) => {
            const m = n as Three.Mesh;
            if (!m.isMesh) return;
            const position = m.geometry.getAttribute("position") as Three.BufferAttribute | undefined;
            if (!position) return;
            const partName = nearestPartName(m);
            let changed = false;
            const edited = new Float32Array(position.array.length);
            for (let i = 0; i < position.count; i++) {
              const x = position.getX(i);
              const y = position.getY(i);
              const z = position.getZ(i);
              const delta = vertexEdits[`${partName}::${vertexGroupKey(x, y, z)}`];
              edited[i * 3] = x + (delta?.[0] ?? 0);
              edited[i * 3 + 1] = y + (delta?.[1] ?? 0);
              edited[i * 3 + 2] = z + (delta?.[2] ?? 0);
              if (delta) changed = true;
            }
            if (changed) {
              const newGeo = keep(m.geometry.clone());
              newGeo.setAttribute("position", new THREE.Float32BufferAttribute(edited, 3));
              newGeo.computeVertexNormals();
              newGeo.computeBoundingBox();
              newGeo.computeBoundingSphere();
              m.geometry = newGeo;
            }
          });
        }
        const overrides = o.materialOverrides;
        if (overrides && Object.keys(overrides).length) {
          holder.traverse((n) => {
            const m = n as Three.Mesh;
            if (!m.isMesh) return;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            let changed = false;
            const next = mats.map((mat) => {
              const ov = mat.name ? overrides[mat.name] : undefined;
              if (!ov) return mat;
              changed = true;
              const standard = keep((mat as Three.MeshStandardMaterial).clone());
              if (ov.color) standard.color.set(ov.color);
              if (typeof ov.roughness === "number" && "roughness" in standard) standard.roughness = ov.roughness;
              if (typeof ov.metalness === "number" && "metalness" in standard) standard.metalness = ov.metalness;
              return standard;
            });
            if (changed) m.material = Array.isArray(m.material) ? next : next[0]!;
          });
        }
        // Part-level hide/show, matched by the GLB's OWN node name — not
        // geometry/vertex editing: this hides a whole authored part exactly
        // as the file defined it, it does not reshape or move its mesh.
        // Hiding a node also hides everything under it (three.js skips a
        // whole invisible subtree), which is the intuitive behaviour for a
        // named "part" that may itself be a small group, not only a mesh.
        if (o.hiddenParts?.length) {
          const hidden = new Set(o.hiddenParts);
          holder.traverse((n) => {
            if (hidden.has(n.name)) n.visible = false;
          });
        }
        // Morph-target (blend-shape) weights, matched by the GLB's OWN
        // target names — a static authored pose, not animated over time.
        applyMorphTargets(holder, o.morphTargets);
        holder.traverse((n) => {
          n.userData.objectId = o.id;
          const m = n as Three.Mesh;
          if (m.isMesh) {
            m.castShadow = true;
            m.receiveShadow = true;
          }
        });
        // Rigged (skinned-mesh) animation: a real three.js AnimationMixer
        // bound to THIS placed instance's own (correctly re-bound, via
        // cloneModel above) skeleton — ambient/looping by default, like
        // every other object animation in this engine, with an optional
        // second blended clip and/or an exact paused/scrubbed pose (see
        // `setupModelAnimations` above). An out-of-range clip index is
        // simply ignored (no clip plays), the same "a reference with no
        // match is never applied" convention `hiddenParts`/
        // `materialOverrides` already use.
        if (typeof o.animationClip === "number" && entry.animations[o.animationClip]) {
          const mixer = new THREE.AnimationMixer(clone);
          setupModelAnimations(mixer, entry.animations, { clip: o.animationClip, blend: o.animationBlend, scrub: o.animationScrub });
          modelMixers.push(mixer);
        }
        g.add(holder);
        break;
      }
      default: {
        const [w, h, d] = o.size ?? [0.5, 0.5, 0.5];
        const mat = material(o.material ?? "accent");
        const geo =
          o.type === "cylinder" ? keep(new THREE.CylinderGeometry(w / 2, w / 2, h, 32))
          : o.type === "sphere" ? keep(new THREE.SphereGeometry(w / 2, 32, 20))
          : o.type === "plane" ? keep(new THREE.PlaneGeometry(w, h))
          : o.type === "arch" ? keep(new THREE.TorusGeometry(w / 2, Math.max(0.02, d / 2), 12, 48, Math.PI))
          : box(w, h, d, 0.015);
        part(geo, mat, [0, o.type === "plane" || o.type === "arch" ? 0 : h / 2, 0]);
      }
    }
    root.add(g);
    groups.set(o.id, { g, base: { x: g.position.x, y: g.position.y, z: g.position.z, ry: g.rotation.y } });
    const audioUrl = o.audio?.url;
    if (audioUrl && opts.listener) {
      const sound = new THREE.PositionalAudio(opts.listener);
      sound.setRefDistance(o.audio!.refDistance);
      sound.setMaxDistance(o.audio!.maxDistance);
      sound.setVolume(o.audio!.volume);
      sound.setLoop(o.audio!.loop);
      g.add(sound);
      audioSources.push({ sound, loop: o.audio!.loop });
      // Fire-and-forget: a slow/broken audio URL never blocks the rest of
      // the space from building and rendering (the same "non-fatal, goes
      // into warnings" convention as a broken model URL above), and if
      // sound is enabled before this resolves, play() is called the moment
      // the buffer actually lands, not retried on a timer.
      new THREE.AudioLoader().loadAsync(audioUrl).then((buffer) => {
        sound.setBuffer(buffer);
        if (audioEnabled) sound.play();
      }).catch(() => warnings.push(`Object "${o.id}"'s sound (${audioUrl}) failed to load.`));
    }
    if (o.particles) {
      const config = o.particles;
      const seeds = Array.from({ length: config.count }, (_, i) => ({
        direction: particleSeedDirection(i, config.count, config.spreadDeg),
        // A deterministic (not random) per-particle spread — every object with the same
        // config looks identical on every render, same "no RNG" convention particleSeedDirection
        // itself documents, so two renders of the same space are pixel-for-pixel reproducible.
        speedScale: config.count <= 1 ? 1 : i / (config.count - 1),
        phase: config.count <= 1 ? 0 : i / config.count,
      }));
      const geometry = keep(new THREE.BufferGeometry());
      const positions = new THREE.BufferAttribute(new Float32Array(config.count * 3), 3);
      geometry.setAttribute("position", positions);
      const material = keep(new THREE.PointsMaterial({ color: config.color, size: config.size, sizeAttenuation: true, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
      const points = new THREE.Points(geometry, material);
      g.add(points);
      particleSystems.push({ object: o, points, positions, seeds });
    }
    g.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(g);
    anchors.set(o.id, bounds.getCenter(new THREE.Vector3()));
    // Physics (below) owns the transform of any object that requests it, so
    // an authored `animation` on the same object is never also applied —
    // the two can't both drive the group's position/rotation.
    if (o.animation?.length && !o.physics) animatedFixtures.push({ obj: o, group: g });
    if (o.drop) drops.push({ id: o.id, drop: o.drop, release: g.position.y + o.drop.height, rest: g.position.y });
    else dropTargets.push(g);
  };
  for (const o of objects) addFixture(o);
  for (const character of space.characters ?? []) addCharacter(character);
  // Stable base positions for hotspots that use an offset from the object origin.
  for (const o of objects) anchors.set(`${o.id}@origin`, new THREE.Vector3(...o.position));

  // Static support test against the real triangles of every non-dropping
  // fixture and imported mesh — a one-time resolution; `tick()` below
  // animates from it via `dropHeight()`, not a per-frame physics simulator.
  for (const d of drops) {
    const hit = groups.get(d.id);
    if (!hit || !d.drop.collide) continue;
    const origin = new THREE.Vector3(hit.base.x, d.release, hit.base.z);
    const ray = new THREE.Raycaster(origin, new THREE.Vector3(0, -1, 0), 0, d.drop.height);
    const hitPoint = ray.intersectObjects(dropTargets, true)[0];
    if (hitPoint) d.rest = Math.max(d.rest, hitPoint.point.y);
  }

  /*
   * Physics: a real cannon-es World (see `buildPhysicsWorld` above for the
   * actual shape/offset/constraint logic — shared, not duplicated, with its
   * own headless unit tests), built only when at least one object actually
   * asks for it (no cost otherwise). `g.position`/`g.quaternion` are simply
   * set to each body's own position/quaternion every tick, with no
   * separate base/offset math (see `place()` below, which this
   * deliberately bypasses for physics objects — see `buildPhysicsWorld`'s
   * own doc comment for why that's correct).
   */
  const physicsObjects = objects.filter(
    (o) => o.physics && (o.type === "box" || o.type === "sphere" || o.type === "cylinder" || o.type === "model"),
  );
  let physicsBodies = new Map<string, CANNON.Body>();
  let physicsWorld: CANNON.World | null = null;
  if (physicsObjects.length) {
    const footprints = new Map<string, PlainFootprint>();
    for (const [url, entry] of modelCache) {
      if (entry) footprints.set(url, { min: [entry.footprint.min.x, entry.footprint.min.y, entry.footprint.min.z], max: [entry.footprint.max.x, entry.footprint.max.y, entry.footprint.max.z] });
    }
    const built = buildPhysicsWorld({ length: L, width: W, height: H }, physicsObjects.map((o) => ({ id: o.id, type: o.type, position: o.position, size: o.size, scale: o.scale, modelUrl: o.modelUrl, physics: o.physics! })), footprints, space.annexes ?? [], space.shell.kind);
    physicsWorld = built.world;
    physicsBodies = built.bodies;
  }

  /* lights */
  const time = space.time;
  const interior = space.lighting.interior;
  const daylight = space.lighting.daylight * (time === "night" ? 0.05 : time === "sunset" ? 0.6 : 1);
  const hemi = new THREE.HemisphereLight(time === "night" ? "#1c2340" : "#fff3e0", "#3a2618", time === "night" ? 0.12 : 0.4 + daylight * 0.3);
  root.add(hemi);
  const warm = space.materials.light!.color;
  const count = Math.max(2, Math.round(L / 3));
  for (let i = 0; i < count; i++) {
    const p = new THREE.PointLight(warm, interior * (time === "night" ? 1.6 : 2.4), Math.max(W, 4) * (time === "night" ? 1.1 : 1.8), time === "night" ? 2 : 1.4);
    p.position.set(0, H * 0.62, -L / 2 + ((i + 0.5) * L) / count);
    root.add(p);
  }
  if (daylight > 0.02) {
    const sun = new THREE.DirectionalLight(time === "sunset" ? "#ffb27a" : "#fff6e6", daylight * 1.5);
    const { sunDirection, sunElevation } = space.lighting;
    if (sunDirection === undefined && sunElevation === undefined) {
      sun.position.set(-W * 1.6, H * 2.2, L * 0.15);
    } else {
      const elevation = THREE.MathUtils.degToRad(sunElevation ?? 35);
      const azimuth = THREE.MathUtils.degToRad(sunDirection ?? -80);
      sun.position.setFromSphericalCoords(Math.max(W, L), Math.PI / 2 - elevation, azimuth);
    }
    sun.target.position.set(0, 0, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const half = Math.max(L, W) / 2;
    Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 0.5, far: half * 6 });
    sun.shadow.radius = 5;
    sun.shadow.bias = -0.0006;
    root.add(sun, sun.target);
  }

  // Final transform = the object's looping animation pose (or where the spec
  // placed it) + any timeline/rule offsets layered on top, so both systems
  // can drive the same object without fighting.
  const loopPose = new Map<string, { x: number; y: number; z: number; ry: number }>();
  const offsets = new Map<string, Partial<Record<"x" | "y" | "z" | "rotationY" | "scale", number>>>();
  const place = (id: string) => {
    const hit = groups.get(id);
    if (!hit) return;
    const b = loopPose.get(id) ?? hit.base;
    const p = offsets.get(id) ?? {};
    hit.g.position.set(b.x + (p.x ?? 0), b.y + (p.y ?? 0), b.z + (p.z ?? 0));
    if (!hit.g.userData.windowFacing) hit.g.rotation.y = b.ry + ((p.rotationY ?? 0) * Math.PI) / 180;
    hit.g.scale.setScalar(p.scale ?? 1);
  };

  // Seed every dropped object at its resolved resting position before the
  // first paint, exactly where it will sit once `tick()` finishes animating
  // it there (or immediately, if motion is off) -- never a visible pop.
  for (const d of drops) {
    const hit = groups.get(d.id);
    if (!hit) continue;
    loopPose.set(d.id, { x: hit.base.x, y: d.rest, z: hit.base.z, ry: hit.base.ry });
    place(d.id);
  }

  let last = 0;
  let lastMixerSeconds = 0;
  let lastPhysicsSeconds = 0;
  const modelFootprints = new Map<string, PlainFootprint>();
  for (const [url, entry] of modelCache) {
    if (entry) modelFootprints.set(url, { min: [entry.footprint.min.x, entry.footprint.min.y, entry.footprint.min.z], max: [entry.footprint.max.x, entry.footprint.max.y, entry.footprint.max.z] });
  }
  return {
    root,
    anchors,
    warnings,
    modelFootprints,
    screenIds: [...screens.keys()],
    screenCorners(objectId) {
      const sc = screens.get(objectId);
      if (!sc) return undefined;
      sc.holder.updateWorldMatrix(true, false);
      return sc.local.map((v) => v.clone().applyMatrix4(sc.holder.matrixWorld));
    },
    setStructureVisible(visible) {
      root.traverse((o) => {
        const id = o.userData.objectId as string | undefined;
        const structural = o.userData.sky === true || (typeof id === "string" && !groups.has(id));
        if (structural && (o as Three.Mesh).isMesh) o.visible = visible;
      });
    },
    pose(objectId, p) {
      const hit = groups.get(objectId);
      if (!hit) return false;
      offsets.set(objectId, p);
      place(objectId);
      return true;
    },
    tick(seconds: number, suppressAmbient = false) {
      if (!opts.motion) return false;
      let changed = false;
      // Clouds drift slowly; 15 updates a second is smooth enough and keeps
      // phones cool. A caller under sustained render-cost pressure can also
      // suppress this entirely — it's pure ambient flourish, unlike the
      // fixture/mixer playback below, which the author actually placed.
      if (!suppressAmbient && seconds - last >= 1 / 15) {
        last = seconds;
        sky.offset.x = (seconds * 0.012) % 1;
        changed = true;
      }
      // Authored object animation (pendant swing, slow spin, drift) is smooth
      // motion a viewer is meant to actually watch, so — unlike the sky — it
      // updates every tick, not throttled to 15/s.
      for (const { obj } of animatedFixtures) {
        const pose = objectPoseAtTime(obj, seconds * 1000);
        loopPose.set(obj.id, { x: pose.position[0], y: pose.position[1], z: pose.position[2], ry: (pose.rotationY * Math.PI) / 180 });
        place(obj.id);
        changed = true;
      }
      // Closed-form drop/bounce: exact impact-time solving, not stepped per
      // frame, so it stays correct regardless of a slow device's frame rate.
      for (const d of drops) {
        const hit = groups.get(d.id);
        if (!hit) continue;
        const y = d.rest + dropHeight(d.release - d.rest, seconds - d.drop.delay, d.drop.restitution);
        loopPose.set(d.id, { x: hit.base.x, y, z: hit.base.z, ry: hit.base.ry });
        place(d.id);
        changed = true;
      }
      // Rigged model playback: same full-rate (not throttled) update as the
      // authored object animation above — a running AnimationMixer wants a
      // real per-tick delta, not an absolute time.
      if (modelMixers.length) {
        const delta = seconds - lastMixerSeconds;
        lastMixerSeconds = seconds;
        for (const mixer of modelMixers) mixer.update(delta);
        changed = true;
      }
      // Physics: real content the viewer is meant to watch, same full-rate
      // convention as fixture/mixer playback above. Writes the body's own
      // position/quaternion straight onto the object's group — bypassing
      // `place()`'s base+offset composition entirely, since physics (unlike
      // a timeline pose, which is an offset layered on top of a fixed base)
      // is the sole, absolute authority over this object's transform.
      if (physicsWorld) {
        const delta = Math.min(0.1, Math.max(0, seconds - lastPhysicsSeconds));
        lastPhysicsSeconds = seconds;
        physicsWorld.step(1 / 60, delta, 5);
        for (const [id, body] of physicsBodies) {
          const hit = groups.get(id);
          if (!hit) continue;
          hit.g.position.set(body.position.x, body.position.y, body.position.z);
          hit.g.quaternion.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
        }
        changed = true;
      }
      // Particles: real content the viewer is meant to watch, same full-rate (not
      // throttled to 15/s like the passive sky) convention as every other authored
      // animation above.
      if (particleSystems.length) {
        for (const system of particleSystems) {
          for (let i = 0; i < system.seeds.length; i++) {
            const pose = particlePoseAt(system.object.particles!, system.seeds[i]!, seconds);
            system.positions.setXYZ(i, pose.position[0], pose.position[1], pose.position[2]);
          }
          system.positions.needsUpdate = true;
        }
        changed = true;
      }
      return changed;
    },
    particleSample(objectId: string) {
      const system = particleSystems.find((s) => s.object.id === objectId);
      if (!system) return null;
      const out: [number, number, number][] = [];
      for (let i = 0; i < system.seeds.length; i++) out.push([system.positions.getX(i), system.positions.getY(i), system.positions.getZ(i)]);
      return out;
    },
    setAudioEnabled(enabled: boolean) {
      if (enabled === audioEnabled) return;
      audioEnabled = enabled;
      const listener = opts.listener;
      if (!listener) return;
      if (enabled) {
        // A real gesture already happened (the caller's own contract) —
        // resume is a no-op if the browser already auto-started it.
        void listener.context.resume();
        for (const a of audioSources) {
          // A sound whose buffer hasn't finished loading yet is simply
          // skipped here; the loadAsync().then() above calls play() for it
          // the moment it lands, as long as audioEnabled is still true.
          if (a.sound.buffer && !a.sound.isPlaying) a.sound.play();
        }
      } else {
        for (const a of audioSources) if (a.sound.isPlaying) a.sound.stop();
      }
    },
    dispose() {
      for (const a of audioSources) {
        if (a.sound.isPlaying) a.sound.stop();
        a.sound.disconnect();
      }
      for (const mixer of modelMixers) {
        mixer.stopAllAction();
        mixer.uncacheRoot(mixer.getRoot());
      }
      physicsBodies.clear();
      physicsWorld = null;
      root.traverse((o) => {
        const m = o as Three.Mesh;
        if (m.isMesh) m.geometry?.dispose();
      });
      for (const d of disposables) d.dispose();
    },
  };
}

/** Binary glTF of the built space — opens in Blender, three.js, or any glTF viewer. */
export async function exportSpaceGlb(THREE: T, built: BuiltSpace): Promise<Blob> {
  const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
  const exportRoot = new THREE.Group();
  exportRoot.name = built.root.name;
  exportRoot.add(built.root.clone(true));
  const result = await new GLTFExporter().parseAsync(exportRoot, { binary: true, onlyVisible: true });
  return new Blob([result as ArrayBuffer], { type: "model/gltf-binary" });
}
