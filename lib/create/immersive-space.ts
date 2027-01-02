import { z } from "zod";
import { easeProgress, normalizeEasing } from "@/lib/create/motion-core";
import { interactivityFieldsSchema, lintInteractivity, pruneInteractivity, SCREEN_OBJECT_TYPES, type Interactivity } from "./space-interactions";
import { ANNEX_WALLS, annexWallSpan, clampBuildingMove, clampConnectedMove, type SpaceAnnex } from "./space-rooms";

export type { SpaceAnnex };

/**
 * KEBU immersive space — an editable, JSON-serialisable description of a 3D
 * environment (an aircraft cabin, a restaurant, a hotel lobby, a gallery).
 *
 * The spec is the source of truth: Studio edits it, Builder stores it in a
 * site section, and lib/create/immersive-space-three.ts turns it into a
 * three.js scene with original procedural geometry and materials — no
 * downloaded models or reference art. Layout generators (seat rows, window
 * runs, table grids) expand into plain objects, and authors can add their
 * own primitives, so the same engine serves any business, not one site.
 *
 * Units are metres. Axes: x across (left negative), y up, z along the space
 * (front/bulkhead at negative z, entrance/rear at positive z).
 */

const vec3 = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
/** Exported so other modules (e.g. lib/yande/immersive-space-edit.ts) validate the same hex
 * color shape rather than duplicating this regex and risking drift. */
export const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/**
 * A stable key for one vertex-position GROUP on an imported model's own
 * geometry, shared by `immersive-space-three.ts` (applies the edit at
 * render time) and the vertex editor UI (lists/selects groups the same
 * way). Grouping by the model's OWN original (rounded, un-edited) local
 * position — not by raw buffer/vertex index — keeps an edit valid across
 * a re-export or re-parse of the same file (glTF gives no stable per-
 * vertex index guarantee) and keeps every duplicate vertex that glTF
 * export commonly places at a shared corner (one per face) moving
 * together, so a corner edit doesn't tear the mesh apart into a crack.
 */
export function vertexGroupKey(x: number, y: number, z: number): string {
  const r = (n: number) => (Number.isFinite(n) ? n.toFixed(4) : "0.0000");
  return `${r(x)},${r(y)},${r(z)}`;
}

export const MATERIAL_KEYS = ["shell", "trim", "floor", "upholstery", "accent", "wood", "metal", "light"] as const;
export type MaterialKey = (typeof MATERIAL_KEYS)[number];

export const materialSchema = z.object({
  color: hex,
  roughness: z.number().min(0).max(1),
  metalness: z.number().min(0).max(1),
  /** Procedural surface pattern drawn at build time (no image files). */
  pattern: z.enum(["none", "quilted", "grain", "carpet", "panel", "terrazzo"]).default("none"),
});
export type SpaceMaterial = z.infer<typeof materialSchema>;

export const TIMES_OF_DAY = ["day", "sunset", "night"] as const;
export type TimeOfDay = (typeof TIMES_OF_DAY)[number];

// Exported (alongside `hex` above) so other modules — e.g. lib/yande/immersive-space-edit.ts —
// build a patch schema from these exact bounds via .partial(), rather than duplicating them and
// risking drift.
export const aircraftLayout = z.object({
  kind: z.literal("aircraft"),
  rows: z.number().int().min(1).max(8),
  /** Distance between seat rows. */
  rowPitch: z.number().min(1).max(2.6),
  /** Seats face the rear (club style, toward the entrance camera) or the front. */
  facing: z.enum(["aft", "forward"]),
  windowsPerSide: z.number().int().min(0).max(12),
  consoles: z.boolean(),
  door: z.boolean(),
});

export const roomLayout = z.object({
  kind: z.literal("room"),
  tableRows: z.number().int().min(0).max(6),
  tableCols: z.number().int().min(0).max(6),
  chairsPerTable: z.number().int().min(0).max(4),
  pendants: z.boolean(),
  windowsOnBackWall: z.number().int().min(0).max(8),
  counter: z.boolean(),
});

export const PRIMITIVE_TYPES = ["box", "cylinder", "sphere", "plane", "arch"] as const;

/**
 * An object's authored animation: ordinary position/rotation keyframes on a
 * loop, the same shape and easing as Studio's video/scene keyframes
 * (lib/studio/keyframes.ts, lib/create/scene-tracks.ts) — no parallel
 * interpolation system. A keyframe that omits `position` or `rotationY`
 * inherits whichever the previous keyframe (or the object's own static
 * field, for the first one) resolved to, same as those other systems'
 * "inherit a missing field" convention.
 */
export const objectKeyframeSchema = z.object({
  timeMs: z.number().int().min(0).max(60_000),
  position: vec3.optional(),
  rotationY: z.number().finite().optional(),
  /**
   * `linear`/`ease_in`/`ease_out`/`ease_in_out` match Studio's own video-
   * keyframe naming (the quadratic curves `normalizeEasing` already maps
   * them to). `smooth` (smoothstep — a gentler, more "organic" ease than
   * the quadratic `ease_in_out`) and `hold` (snaps instantly at this
   * keyframe's own time, no interpolation in) are the SAME shared
   * `motion-core.ts` curves scene tracks already use under those exact
   * names — previously defined there but never reachable from an object
   * animation keyframe, a real gap now closed rather than left silently
   * unavailable.
   */
  easing: z.enum(["linear", "ease_in", "ease_out", "ease_in_out", "smooth", "hold"]).default("linear"),
});
export type ObjectKeyframe = z.infer<typeof objectKeyframeSchema>;

/**
 * A GLB/glTF the author uploaded elsewhere in KEBU (the same validated
 * "Model import" asset pipeline — size-capped, signature-checked at upload —
 * not a new, separate upload path) and is placing inside this space.
 */
const modelUrlSchema = z.string().max(600).refine((u) => u.startsWith("https://") || (u.startsWith("/") && !u.startsWith("//")), "Use an https:// or /path link.");

/**
 * An https:// or /path link, same convention as every other asset URL in
 * this schema, OR a small embedded `data:audio/` URI — unlike an image or a
 * 3D model, a short interaction sound (a click, a chime) is often tiny
 * enough to author inline without a trip through the asset library, and it
 * keeps this field self-contained for anyone testing or previewing a space
 * offline.
 */
const audioUrlSchema = z.string().max(4000).refine((u) => u.startsWith("https://") || u.startsWith("data:audio/") || (u.startsWith("/") && !u.startsWith("//")), "Use an https://, /path or data:audio/ link.");

/**
 * Real positional (3D) audio for this object: the sound plays from the
 * object's own place in the room, and a visitor's browser attenuates and
 * pans it by the real distance/direction from the camera (three.js's
 * PositionalAudio, a thin wrapper over the actual Web Audio PannerNode —
 * not a flat/ambient "background track"). Absent = this object stays
 * silent, exactly as before this field existed. Playback is gated behind a
 * real visitor gesture (the space's own sound toggle): browsers refuse to
 * start audio before one, so this is a fact about the runtime, not an
 * authoring restriction.
 */
export const spaceAudioSchema = z.object({
  /** Absent = turned on but no sound file chosen yet (plays nothing) — the same "half-configured, still a valid document" state a placed "model" object with no modelUrl allows. */
  url: audioUrlSchema.optional(),
  /** 0 = silent, 1 = unattenuated at/inside refDistance. */
  volume: z.number().min(0).max(1).default(1),
  /** Loops for as long as the space's sound is on; off = plays once per enable. */
  loop: z.boolean().default(true),
  /** Metres from the object within which it plays at full `volume`. */
  refDistance: z.number().min(0.1).max(50).default(2),
  /** Metres from the object beyond which it is inaudible. */
  maxDistance: z.number().min(1).max(200).default(30),
});
export type SpaceAudio = z.infer<typeof spaceAudioSchema>;

/**
 * A real, continuously-emitting particle system placed at this object's own position (sparkle,
 * dust, smoke, confetti, embers — any small drifting flourish). A bounded, native capability
 * like every other object field: no arbitrary shader/script, a capped particle count, and the
 * same "absent = none of this object's rendering changes" convention `audio`/`physics` already
 * use. Kept deliberately CPU-side (plain position/velocity math updated once a frame, not a
 * GPU shader) — simple, debuggable, and avoids the one real, documented performance risk this
 * engine already has evidence for (a synchronous GPU pixel-readback — e.g. a screenshot —
 * competing with an expensive per-frame GPU workload under this sandbox's software/SwiftShader
 * WebGL, per the rig-blend flake's own root-cause writeup); this system never reads pixels back,
 * so it doesn't trigger that failure mode at all, regardless of how it's rendered or verified.
 */
export const spaceParticlesSchema = z.object({
  count: z.number().int().min(1).max(200).default(40),
  /** Hex colour (no theme-token reference here; this is a raw 3D material, not a themed UI element). */
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#ffffff"),
  /** Point sprite size, in metres. */
  size: z.number().min(0.005).max(2).default(0.05),
  /** Average outward speed, metres/second. */
  speed: z.number().min(0).max(10).default(0.6),
  /** Cone half-angle particles emit within, degrees. 180 = every direction (a full sphere burst). */
  spreadDeg: z.number().min(0).max(180).default(45),
  /** Seconds a particle lives before it's recycled back to the emitter. */
  lifetimeSeconds: z.number().min(0.2).max(10).default(2.5),
  /** Downward acceleration, metres/second². Negative = drifts upward instead (embers, bubbles). */
  gravity: z.number().min(-5).max(5).default(0.3),
});
export type SpaceParticles = z.infer<typeof spaceParticlesSchema>;

/**
 * One particle's position after `elapsed` seconds of its own life, given its own fixed random
 * draw (`seed`, 0–1, resolved once per particle so replays are deterministic) and the emitter
 * config — pure math, no THREE/DOM dependency, so the real update rule is unit-testable
 * headlessly (the renderer re-applies this same function every frame, never a second copy of
 * the math). Loops: a particle past its own lifetime wraps to a fresh launch, forever, like a
 * continuous fountain rather than a one-shot burst.
 */
export function particlePoseAt(
  particles: SpaceParticles,
  seed: { direction: [number, number, number]; speedScale: number; phase: number },
  elapsed: number,
): { position: [number, number, number]; alive: boolean } {
  const life = particles.lifetimeSeconds;
  const t = ((elapsed + seed.phase * life) % life + life) % life;
  const speed = particles.speed * (0.5 + 0.5 * seed.speedScale);
  const [dx, dy, dz] = seed.direction;
  const x = dx * speed * t;
  const y = dy * speed * t - 0.5 * particles.gravity * t * t;
  const z = dz * speed * t;
  return { position: [x, y, z], alive: Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) };
}

/** A deterministic, well-spread direction inside the emitter's cone for particle index `i` of `count` (golden-angle spiral — even coverage with no RNG, so two renders of the same object always match). */
export function particleSeedDirection(i: number, count: number, spreadDeg: number): [number, number, number] {
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const spreadRad = (Math.min(180, Math.max(0, spreadDeg)) * Math.PI) / 180;
  const frac = count <= 1 ? 0 : i / (count - 1);
  const theta = spreadRad * Math.sqrt(frac);
  const phi = i * goldenAngle;
  const sinT = Math.sin(theta);
  return [sinT * Math.cos(phi), Math.cos(theta), sinT * Math.sin(phi)];
}

export const spaceObjectSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/i),
    type: z.enum(["seat", "window", "door", "console", "table", "chair", "pendant", "counter", "television", "sofa", "rug", "floor-lamp", "shelf", "phone", "laptop", "billboard", "cinema-screen", "frame", "model", ...PRIMITIVE_TYPES]),
    position: vec3,
    /** Rotation around the vertical axis, in degrees. */
    rotationY: z.number().finite().default(0),
    /** Size for primitives (width, height, depth); ignored by built-in fixtures. */
    size: vec3.optional(),
    /** Closed-form vertical drop/bounce onto whatever real geometry is beneath this object. */
    drop: z.object({
      height: z.number().min(0.05).max(8),
      restitution: z.number().min(0).max(0.9),
      delay: z.number().min(0).max(20),
      collide: z.boolean().optional(),
    }).optional(),
    material: z.enum(MATERIAL_KEYS).optional(),
    /** Faces inward on a curved wall (windows): the wall normal, filled by the generator. */
    normal: vec3.optional(),
    label: z.string().max(80).optional(),
    /** Required when `type` is "model": the uploaded GLB/glTF to place. */
    modelUrl: modelUrlSchema.optional(),
    /** Uniform size multiplier for an imported model, applied on top of its own authored (metres) scale. Ignored by every other type. */
    scale: z.number().min(0.05).max(20).optional(),
    /**
     * Material edits on an imported model, keyed by the GLB/glTF's OWN
     * material name (as authored in the file — Studio reads these names
     * back from the model itself; it does not invent slot ids). Ignored by
     * every other type. A key with no matching material in the file is
     * simply never applied — not an error, since different authors' models
     * use different material names and the override list travels with the
     * object, not with a specific upload. This is a colour/finish edit, not
     * geometry/vertex editing (moving or sculpting the mesh itself), which
     * this spec does not support.
     */
    materialOverrides: z
      .record(
        z.string().min(1).max(80),
        z.object({ color: hex.optional(), roughness: z.number().min(0).max(1).optional(), metalness: z.number().min(0).max(1).optional() }),
      )
      .optional(),
    /**
     * Part-level visibility on an imported model: the GLB/glTF's own named
     * nodes (Studio reads these names back from the file, same convention
     * as `materialOverrides`) that are hidden on this placement. Ignored by
     * every other type. A name with no matching node in the file is simply
     * never applied. Still not geometry/vertex editing — this hides a whole
     * authored part, it does not reshape or move its mesh.
     */
    hiddenParts: z.array(z.string().min(1).max(80)).max(64).optional(),
    /**
     * Morph-target (blend-shape) weights on an imported model, keyed by the
     * GLB/glTF's OWN morph target name (Studio reads these names back from
     * the file, same convention as `materialOverrides`/`hiddenParts` — it
     * never invents slot ids). A weight blends linearly from the mesh's
     * base shape (0) to that target's fully-applied shape (1); a name with
     * no matching target in the file is simply never applied. A static,
     * author-set pose, like every other model-editing field here — not
     * animated over time (that would need its own keyframe/clip mechanism,
     * which this does not attempt). Unlike `vertexEdits`, this moves a
     * target's OWN authored deformation, not an arbitrary vertex the author
     * picks — a sculptor's "visemes"/expressions use case, not free-form
     * reshaping.
     */
    morphTargets: z.record(z.string().min(1).max(80), z.number().min(0).max(1)).optional(),
    /**
     * Geometry-level edits on an imported model: a moved vertex-position
     * GROUP, keyed by `"<part name>::" + vertexGroupKey(x,y,z)` — the
     * nearest named part/node (same name `hiddenParts` uses) PLUS that
     * group's ORIGINAL (un-edited) local position, holding the [dx,dy,dz]
     * OFFSET applied on top of it (not the new absolute position, so
     * re-reading the model's own un-edited vertices and looking up a
     * group's key always finds the right entry regardless of how many
     * times it has already been moved). The part-name prefix matters: two
     * different parts of the same model (e.g. two identical legs on one
     * table, or any two meshes sharing a geometry asset) commonly share
     * the exact same LOCAL vertex coordinates — grouping by position alone
     * would wrongly move every matching corner of every such part at
     * once. This is real geometry/vertex editing (unlike
     * `materialOverrides`/`hiddenParts`, which only tint or hide what the
     * file already authored) — it reshapes the mesh itself.
     */
    vertexEdits: z.record(z.string().max(150), vec3).optional(),
    /**
     * Rigged (skinned-mesh) playback on an imported model: an index into
     * the GLB/glTF's OWN animation-clip list (Studio reads the clip names
     * back from the file, same convention as `materialOverrides`/
     * `hiddenParts`). Plays looping/ambient, like every other object
     * animation here — there is no "scene start" in a static space
     * otherwise. An index with no matching clip in the file is simply
     * never applied. Ignored by every other type, and by a model with no
     * skeleton/animations at all.
     */
    animationClip: z.number().int().min(0).max(63).optional(),
    /**
     * A SECOND clip layered on top of `animationClip` and blended by
     * weight — both play simultaneously, looping together (or pausing
     * together, see `animationScrub`), each at their own native speed.
     * `weight` is this second clip's own share (0 = indistinguishable
     * from `animationClip` alone, 1 = fully this clip instead); the
     * primary clip's own effective weight is `1 - weight`, so the two
     * always sum to a real crossfade-style blend, not an additive pile-up.
     * Ignored if `animationClip` isn't set (nothing to blend with) or if
     * its own `clip` index has no match in the file. This is a fixed,
     * author-set blend — NOT a live crossfade when switching which clip
     * is selected (the whole scene rebuilds on every edit here, same as
     * every other field, so there is no "previous frame" to transition
     * from; a true live crossfade would need different infrastructure).
     */
    animationBlend: z.object({ clip: z.number().int().min(0).max(63), weight: z.number().min(0).max(1) }).optional(),
    /**
     * Pauses `animationClip` (and `animationBlend`, if set) at an exact
     * point in its own timeline — seconds from the clip's own start,
     * wrapped to its duration — instead of looping. Lets an author freeze
     * a rig on one specific, deliberately chosen pose (e.g. a flag at
     * full extension) rather than only ever an ambient loop. Ignored if
     * `animationClip` isn't set.
     */
    animationScrub: z.number().min(0).max(600).optional(),
    /**
     * Optional ambient animation: position/rotation keyframes that loop
     * continuously over the last keyframe's `timeMs` (an authored swing, spin
     * or drift, not a one-shot triggered by a scene event — there is no
     * "scene start" in a static space otherwise). Absent or empty = this
     * object never moves, exactly as before this field existed.
     */
    animation: z.array(objectKeyframeSchema).max(32).optional(),
    /**
     * Real rigid-body physics for this object: falls under gravity, and
     * collides with the room's own floor/walls/ceiling (approximated as the
     * shell's flat outer bounding box — a curved fuselage wall is not
     * matched exactly) and with every other physics-enabled object, using a
     * real physics engine (cannon-es: an actual mass/gravity/collision
     * simulation), not a cosmetic preset. Supported on the "box", "sphere"
     * and "cylinder" primitives (their own authored `size` is the collision
     * shape) and on "model" objects (the imported mesh's own computed
     * footprint, scaled by `scale`) — ignored on every other type, since a
     * built-in fixture or a "plane"/"arch" primitive has no well-defined
     * solid shape to derive a collision body from. When present, physics
     * owns this object's position/rotation every tick from its authored
     * `position` onward (the SIMULATION'S STARTING pose, not a fixed one);
     * it does not combine with `animation` — an object is either keyframed
     * or physically simulated, never both, since only one mechanism can own
     * its transform at once (physics wins when both are set).
     */
    physics: z
      .object({
        /** kg. 0 = a static/immovable body other physics objects still collide with, but gravity never moves it and a tether would have nothing to swing against. */
        mass: z.number().min(0).max(500).default(1),
        /** Bounciness of a collision: 0 = none (default), 1 = near-perfectly elastic. */
        restitution: z.number().min(0).max(1).optional(),
        /** Surface friction against the floor/walls/other bodies; 0 = frictionless. */
        friction: z.number().min(0).max(1).optional(),
        /**
         * A fixed anchor point (room-local metres) this object is tethered
         * to by a real distance constraint, instead of falling freely —
         * lets it hang and swing under gravity like a physical pendulum.
         * Ignored when mass is 0 (a static body has nothing to swing).
         */
        tetherTo: vec3.optional(),
      })
      .optional(),
    /** Positional sound this object plays from its own place in the room (see `spaceAudioSchema`). Independent of `physics`/`animation` — a sound source can also fall, swing or spin. */
    audio: spaceAudioSchema.optional(),
    /** A continuous particle emitter at this object's own place in the room (see `spaceParticlesSchema`). Independent of every other field — an object can emit particles while also falling, spinning or playing a sound. */
    particles: spaceParticlesSchema.optional(),
  })
  .superRefine((o, ctx) => {
    if (o.type === "model" && !o.modelUrl) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["modelUrl"], message: "A model object needs a modelUrl." });
    }
  });
export type SpaceObject = z.infer<typeof spaceObjectSchema>;

/** `animation`, sorted by time, with every keyframe's position/rotationY fully resolved (missing fields inherited from the previous point or the object's own static field). */
function resolvedObjectKeyframes(obj: SpaceObject): { timeMs: number; position: Vec3; rotationY: number; easing: ObjectKeyframe["easing"] }[] {
  const pts = [...(obj.animation ?? [])].sort((a, b) => a.timeMs - b.timeMs);
  let prevPosition = obj.position;
  let prevRotationY = obj.rotationY;
  return pts.map((p) => {
    const position = p.position ?? prevPosition;
    const rotationY = p.rotationY ?? prevRotationY;
    prevPosition = position;
    prevRotationY = rotationY;
    return { timeMs: p.timeMs, position, rotationY, easing: p.easing };
  });
}

/**
 * This object's position/rotation at `timeMs`, looping over its own
 * animation's total duration (the last keyframe's `timeMs`) so an authored
 * ambient motion repeats indefinitely. An object with no animation always
 * returns its own static position/rotationY unchanged — this is purely
 * additive over the pre-existing static behavior.
 */
export function objectPoseAtTime(obj: SpaceObject, timeMs: number): { position: Vec3; rotationY: number } {
  const pts = resolvedObjectKeyframes(obj);
  if (!pts.length) return { position: obj.position, rotationY: obj.rotationY };
  const total = pts[pts.length - 1]!.timeMs;
  // Wrap into [0, total): an exact multiple of `total` (other than literal
  // 0) is the END of a completed cycle, not the start of the next one — so
  // it resolves to the LAST keyframe's value, not back to the first. Without
  // this, a plain non-looping-matched ramp (e.g. 0° to 90°, not a seamless
  // swing) would snap back to its start value at the exact instant it
  // should be holding its end value.
  let local = total > 0 ? ((timeMs % total) + total) % total : 0;
  if (total > 0 && local === 0 && timeMs !== 0) local = total;
  if (local <= pts[0]!.timeMs) return { position: pts[0]!.position, rotationY: pts[0]!.rotationY };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    if (local <= b.timeMs) {
      const span = Math.max(1, b.timeMs - a.timeMs);
      const t = easeProgress((local - a.timeMs) / span, normalizeEasing(b.easing));
      const position: Vec3 = [0, 1, 2].map((i) => a.position[i]! + (b.position[i]! - a.position[i]!) * t) as Vec3;
      const rotationY = a.rotationY + (b.rotationY - a.rotationY) * t;
      return { position, rotationY };
    }
  }
  const last = pts[pts.length - 1]!;
  return { position: last.position, rotationY: last.rotationY };
}

export const spaceStopSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/),
  title: z.string().min(1).max(40),
  heading: z.string().min(1).max(80),
  body: z.string().max(400),
  link: z.object({ label: z.string().min(1).max(60), href: z.string().url().refine((u) => u.startsWith("https://"), "Links must be https") }).optional(),
  camera: z.object({ position: vec3, target: vec3, fov: z.number().min(20).max(90) }),
  flightSeconds: z.number().min(0).max(30).optional(),
  /** A multi-stop camera flight through this stop's own waypoints, instead of one fixed shot. */
  waypoints: z.array(z.object({ position: vec3, target: vec3, fov: z.number().min(20).max(90) })).max(12).optional(),
  /** Optional framing for tall screens (phones in portrait); falls back to `camera`. */
  portraitCamera: z.object({ position: vec3, target: vec3, fov: z.number().min(20).max(90) }).optional(),
  /** Clickable marker pinned to an object (by id) with an optional offset. */
  hotspot: z.object({ objectId: z.string(), offset: vec3.default([0, 0, 0]), label: z.string().min(1).max(80) }).optional(),
});
export type SpaceStop = z.infer<typeof spaceStopSchema>;

const stillUrl = z.string().max(600).refine((u) => u.startsWith("https://") || (u.startsWith("/") && !u.startsWith("//")), "Use an https:// or /path image link.");

const characterId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/i);

/** One spoken line. Rendered as text, never as HTML. */
export const dialogueLineSchema = z.object({
  id: characterId,
  text: z.string().min(1).max(280),
});

/**
 * A person standing in the room. Clicking them starts their dialogue.
 * Procedural figure only — no downloaded character mesh is required.
 */
export const spaceCharacterSchema = z.object({
  id: characterId,
  name: z.string().min(1).max(60),
  position: vec3,
  rotationY: z.number().finite().default(0),
  color: hex.default("#c4a574"),
  lines: z.array(dialogueLineSchema).min(1).max(12),
});
export type SpaceCharacter = z.infer<typeof spaceCharacterSchema>;

/**
 * An adjoining room on a box shell. Optional so older saved spaces stay valid.
 * Aircraft fuselages cannot take annexes — a curved tube has no flat wall to cut.
 */
export const spaceAnnexSchema = z.object({
  id: characterId,
  name: z.string().min(1).max(60),
  attach: z.enum(ANNEX_WALLS),
  length: z.number().min(3).max(24),
  width: z.number().min(2).max(20),
  height: z.number().min(1.8).max(8),
  doorwayWidth: z.number().min(0.8).max(4).default(1.4),
  doorwayHeight: z.number().min(1.8).max(4).default(2.2),
});

const immersiveSpaceCoreObject = z.object({
  version: z.literal(1),
  name: z.string().min(1).max(80),
  shell: z.object({
    kind: z.enum(["fuselage", "box", "building", "outdoor"]),
    length: z.number().min(3).max(40),
    width: z.number().min(2).max(30),
    height: z.number().min(1.8).max(8),
  }),
  materials: z.record(z.enum(MATERIAL_KEYS), materialSchema),
  time: z.enum(TIMES_OF_DAY),
  lighting: z.object({
    /** Warm interior fixtures (strips, downlights, pendants). */
    interior: z.number().min(0).max(3),
    /** Daylight coming through the windows. */
    daylight: z.number().min(0).max(3),
    sunDirection: z.number().min(-180).max(180).optional(),
    sunElevation: z.number().min(5).max(85).optional(),
    exposure: z.number().min(0.3).max(2.5),
  }),
  layout: z.discriminatedUnion("kind", [aircraftLayout, roomLayout]),
  /** Author-placed objects, added on top of the generated layout. */
  objects: z.array(spaceObjectSchema).max(120),
  stops: z.array(spaceStopSchema).min(1).max(12),
  /**
   * Rendered stills per chapter (stop id → landscape/portrait image), made in
   * the editor's Render panel and saved to the site's library. Shown to
   * visitors who get the lightweight view (no 3D, Data Saver, slow devices).
   */
  stills: z.record(z.string().max(40), z.object({ landscape: stillUrl.optional(), portrait: stillUrl.optional() })).optional(),
  /** People a visitor can talk to. Absent on older saved spaces. */
  characters: z.array(spaceCharacterSchema).max(12).optional(),
  /** Adjoining rooms connected by a doorway. Absent on older saved spaces. */
  annexes: z.array(spaceAnnexSchema).max(4).optional(),
}).merge(interactivityFieldsSchema.partial());

/** A space without nested connected worlds — used for each saved world. */
export const immersiveSpaceCoreSchema = immersiveSpaceCoreObject;
export type ImmersiveSpaceCore = z.infer<typeof immersiveSpaceCoreSchema>;

/**
 * A saved space may carry other complete spaces a visitor can enter.
 * Worlds cannot nest further worlds. Absent on older saved spaces.
 */
export const immersiveSpaceSchemaWithWorlds = immersiveSpaceCoreSchema.extend({
  worlds: z.record(characterId, immersiveSpaceCoreSchema).optional(),
});
/** Saved-space schema, including optional connected worlds. */
export const immersiveSpaceSchema = immersiveSpaceSchemaWithWorlds;
export type ImmersiveSpace = z.infer<typeof immersiveSpaceSchemaWithWorlds>;

export type Vec3 = [number, number, number];

/** Fuselage cross-section: an ellipse whose lower part is cut by a flat floor at y = 0. */
export function fuselageSection(width: number, height: number) {
  const a = width / 2 + 0.1;
  const b = height * 0.6;
  const cy = height - b;
  /** Half-width of the wall at height y (inner surface). */
  const halfWidthAt = (y: number) => {
    const s = Math.max(-1, Math.min(1, (y - cy) / b));
    return a * Math.sqrt(1 - s * s);
  };
  /** Inward-facing unit normal of the left (-x) wall at height y. */
  const leftNormalAt = (y: number): Vec3 => {
    const s = Math.max(-0.999, Math.min(0.999, (y - cy) / b));
    const c = Math.sqrt(1 - s * s);
    const nx = c / a, ny = s / b;
    const len = Math.hypot(nx, ny);
    return [nx / len, -ny / len, 0];
  };
  return { a, b, cy, halfWidthAt, leftNormalAt, floorHalfWidth: halfWidthAt(0) };
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Generated layout + author objects → the concrete list the builder draws. */
export function expandSpace(space: ImmersiveSpace): SpaceObject[] {
  const out: SpaceObject[] = [];
  const { length, width, height } = space.shell;
  const front = -length / 2;
  const L = space.layout;

  if (L.kind === "aircraft") {
    const section = fuselageSection(width, height);
    const seatX = Math.min(section.floorHalfWidth - 0.38, width * 0.26);
    for (let r = 0; r < L.rows; r++) {
      const zRow = round(front + 1.6 + r * L.rowPitch);
      const rot = L.facing === "aft" ? 0 : 180;
      out.push({ id: `seat-${r + 1}a`, type: "seat", position: [round(-seatX), 0, zRow], rotationY: rot, label: `Seat ${r + 1}A` });
      out.push({ id: `seat-${r + 1}d`, type: "seat", position: [round(seatX), 0, zRow], rotationY: rot, label: `Seat ${r + 1}D` });
      if (L.consoles) {
        const cx = round(section.halfWidthAt(0.55) - 0.2);
        out.push({ id: `console-${r + 1}a`, type: "console", position: [-cx, 0, round(zRow + 0.05)], rotationY: 0 });
        out.push({ id: `console-${r + 1}d`, type: "console", position: [cx, 0, round(zRow + 0.05)], rotationY: 0 });
      }
    }
    const wy = round(height * 0.53);
    const wx = section.halfWidthAt(wy) - 0.012;
    const n = section.leftNormalAt(wy);
    const span = length - 2.4;
    for (let i = 0; i < L.windowsPerSide; i++) {
      const wz = round(front + 1.2 + (L.windowsPerSide === 1 ? span / 2 : (i * span) / (L.windowsPerSide - 1)));
      out.push({ id: `window-${i + 1}l`, type: "window", rotationY: 0, position: [round(-wx), wy, wz], normal: [round(n[0]), round(n[1]), 0] });
      out.push({ id: `window-${i + 1}r`, type: "window", rotationY: 0, position: [round(wx), wy, wz], normal: [round(-n[0]), round(n[1]), 0] });
    }
    if (L.door) out.push({ id: "door", type: "door", position: [0, 0, round(front + 0.02)], rotationY: 0, label: "Cabin door" });
  } else {
    const usableW = width - 2;
    const usableL = length - 3;
    for (let r = 0; r < L.tableRows; r++) {
      for (let c = 0; c < L.tableCols; c++) {
        const x = round(-usableW / 2 + (L.tableCols === 1 ? usableW / 2 : (c * usableW) / (L.tableCols - 1)));
        const zt = round(front + 1.5 + (L.tableRows === 1 ? usableL / 2 : (r * usableL) / (L.tableRows - 1)));
        const id = `table-${r + 1}-${c + 1}`;
        out.push({ id, type: "table", position: [x, 0, zt], rotationY: 0, label: `Table ${r * L.tableCols + c + 1}` });
        const offsets: [number, number, number][] = [[0, 0, 0.62], [0, 0, -0.62], [0.62, 0, 0], [-0.62, 0, 0]];
        for (let k = 0; k < L.chairsPerTable; k++) {
          const [dx, , dz] = offsets[k]!;
          out.push({ id: `${id}-chair-${k + 1}`, type: "chair", position: [round(x + dx), 0, round(zt + dz)], rotationY: [180, 0, 270, 90][k]! });
        }
        if (L.pendants) out.push({ id: `${id}-pendant`, type: "pendant", position: [x, round(height - 0.05), zt], rotationY: 0 });
      }
    }
    for (let i = 0; i < L.windowsOnBackWall; i++) {
      const x = round(-width / 2 + ((i + 1) * width) / (L.windowsOnBackWall + 1));
      out.push({ id: `window-${i + 1}`, type: "window", rotationY: 0, position: [x, round(height * 0.5), round(front + 0.015)], normal: [0, 0, 1] });
    }
    if (L.counter) out.push({ id: "counter", type: "counter", position: [round(width / 2 - 0.6), 0, round(length / 2 - 1.8)], rotationY: 90, label: "Counter" });
  }

  const taken = new Set(out.map((o) => o.id));
  for (const o of space.objects) if (!taken.has(o.id)) out.push(o);
  return out;
}

function nestedWorldsIn(input: unknown): boolean {
  return Boolean(input && typeof input === "object" && "worlds" in input && (input as { worlds?: unknown }).worlds && typeof (input as { worlds?: unknown }).worlds === "object" && Object.keys((input as { worlds: object }).worlds).length);
}

/** Validate and report the first problem in plain words (Studio shows it next to the field). */
export function parseImmersiveSpace(input: unknown): { ok: true; space: ImmersiveSpace } | { ok: false; error: string } {
  const parsed = immersiveSpaceSchemaWithWorlds.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: `${issue?.path.join(".") || "space"}: ${issue?.message ?? "invalid"}` };
  }
  const space = parsed.data;
  const core = validateSpaceCore(space);
  if (!core.ok) return core;
  const worlds = space.worlds ?? {};
  const worldIds = Object.keys(worlds);
  if (worldIds.length > 6) return { ok: false, error: "worlds: use up to six connected spaces" };
  if (input && typeof input === "object" && "worlds" in input && (input as { worlds?: unknown }).worlds && typeof (input as { worlds?: unknown }).worlds === "object") {
    for (const [id, world] of Object.entries((input as { worlds: Record<string, unknown> }).worlds)) {
      if (id === "home") return { ok: false, error: "worlds.home: home is reserved for this space" };
      if (nestedWorldsIn(world)) return { ok: false, error: `worlds.${id}: a connected space cannot contain further connected spaces` };
      const nested = parseImmersiveSpace(world);
      if (!nested.ok) return { ok: false, error: `worlds.${id}: ${nested.error}` };
    }
  }
  return { ok: true, space };
}

function validateSpaceCore(space: ImmersiveSpaceCore): { ok: true } | { ok: false; error: string } {
  for (const key of MATERIAL_KEYS) if (!space.materials[key]) return { ok: false, error: `materials.${key}: missing` };
  const objects = expandSpace(space);
  const ids = new Set(objects.map((o) => o.id));
  if (ids.size !== objects.length) return { ok: false, error: "Objects need unique names." };
  if (space.objects.filter((o) => o.type === "model").length > 6) return { ok: false, error: "Use up to six imported models per room." };
  // modelUrl presence/format and scale range for a "model" object are already
  // enforced by the schema itself (modelUrlSchema's HTTPS/path refine + the
  // superRefine requiring modelUrl + scale's z.number().min(0.05).max(20))
  // above — not re-checked here against the older size-based shape.
  for (const object of space.objects) {
    if (!object.drop) continue;
    const height = object.size?.[object.type === "sphere" ? 0 : 1] ?? 0.5;
    if (
      !["sphere", "box", "cylinder", "model"].includes(object.type) ||
      object.position[1] < 0 ||
      object.position[1] + height + object.drop.height > space.shell.height + 1e-6
    ) {
      return { ok: false, error: "Keep the drop between the floor and ceiling." };
    }
  }
  for (const s of space.stops) {
    if (s.hotspot && !ids.has(s.hotspot.objectId)) return { ok: false, error: `stops.${s.id}: hotspot points at "${s.hotspot.objectId}", which is not in the space` };
  }
  if (new Set(space.stops.map((s) => s.id)).size !== space.stops.length) return { ok: false, error: "stops: ids must be unique" };
  const characters = space.characters ?? [];
  if (new Set(characters.map((c) => c.id)).size !== characters.length) return { ok: false, error: "characters: ids must be unique" };
  for (const character of characters) {
    if (ids.has(character.id)) return { ok: false, error: `characters.${character.id}: that name is already used by an object` };
    if (new Set(character.lines.map((line) => line.id)).size !== character.lines.length) {
      return { ok: false, error: `characters.${character.id}: line ids must be unique` };
    }
  }
  const annexes = space.annexes ?? [];
  if (annexes.length && space.shell.kind !== "box" && space.shell.kind !== "building") {
    return { ok: false, error: "annexes: adjoining rooms need a box or a building" };
  }
  if (space.shell.kind === "building" && annexes.some((annex) => annex.attach === "north")) {
    return { ok: false, error: "annexes: a building's front wall is the door outside, not an adjoining room" };
  }
  if (new Set(annexes.map((a) => a.id)).size !== annexes.length) return { ok: false, error: "annexes: ids must be unique" };
  if (new Set(annexes.map((a) => a.attach)).size !== annexes.length) return { ok: false, error: "annexes: only one adjoining room per wall" };
  for (const annex of annexes) {
    if (ids.has(annex.id) || characters.some((c) => c.id === annex.id)) {
      return { ok: false, error: `annexes.${annex.id}: that name is already used` };
    }
    const span = annexWallSpan(space.shell, annex.attach);
    const annexSpan = annex.attach === "north" || annex.attach === "south" ? annex.width : annex.length;
    if (annexSpan > span + 1e-6) return { ok: false, error: `annexes.${annex.id}: the adjoining room is wider than the wall it joins` };
    if (annex.doorwayWidth > annexSpan - 0.4) return { ok: false, error: `annexes.${annex.id}: the doorway is too wide for that room` };
    if (annex.doorwayHeight > Math.min(space.shell.height, annex.height) - 0.1) {
      return { ok: false, error: `annexes.${annex.id}: the doorway is taller than the rooms` };
    }
  }
  const issues = lintInteractivity(interactivityOf(space), interactivityContext(space));
  if (issues.length) return { ok: false, error: issues[0]! };
  return { ok: true };
}

export function interactivityOf(space: ImmersiveSpace): Interactivity {
  return { surfaces: space.surfaces ?? [], interactions: space.interactions ?? [], timelines: space.timelines ?? [], state: space.state ?? {} };
}

/** What rules may point at in this space: objects, objects with a screen, chapters. */
export function interactivityContext(space: ImmersiveSpace) {
  const objects = expandSpace(space);
  const characterIds = (space.characters ?? []).map((c) => c.id);
  return {
    objectIds: new Set([...objects.map((o) => o.id), ...characterIds]),
    screenObjectIds: new Set(objects.filter((o) => (SCREEN_OBJECT_TYPES as readonly string[]).includes(o.type)).map((o) => o.id)),
    stopIds: new Set(space.stops.map((st) => st.id)),
  };
}

/** Remove references to things that no longer exist (use after deleting). */
export function pruneSpace(space: ImmersiveSpace): ImmersiveSpace {
  return { ...space, ...pruneInteractivity(interactivityOf(space), interactivityContext(space)) };
}

export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export type CameraPose = { position: Vec3; target: Vec3; fov: number };

/**
 * Camera between two stops. The path lifts slightly mid-flight so the camera
 * glides over seats instead of through them.
 */
export function cameraBetween(from: CameraPose, to: CameraPose, t: number): CameraPose {
  const e = easeInOutCubic(Math.max(0, Math.min(1, t)));
  const position = lerp3(from.position, to.position, e);
  position[1] += Math.sin(Math.PI * e) * Math.min(0.35, Math.hypot(to.position[2] - from.position[2], to.position[0] - from.position[0]) * 0.06);
  return { position, target: lerp3(from.target, to.target, e), fov: lerp(from.fov, to.fov, e) };
}

/** Look-around: rotate the target around the camera by a normalised offset (-1..1). */
export function lookAround(pose: CameraPose, look: { x: number; y: number }, range = { yaw: 0.42, pitch: 0.22 }): CameraPose {
  const [px, py, pz] = pose.position;
  const dx = pose.target[0] - px, dy = pose.target[1] - py, dz = pose.target[2] - pz;
  const dist = Math.hypot(dx, dy, dz) || 1;
  const yaw = Math.atan2(dx, dz) - look.x * range.yaw;
  const pitch = Math.asin(Math.max(-1, Math.min(1, dy / dist))) - look.y * range.pitch;
  const flat = Math.cos(pitch) * dist;
  return { ...pose, target: [px + Math.sin(yaw) * flat, py + Math.sin(pitch) * dist, pz + Math.cos(yaw) * flat] };
}

/* ---------------- free navigation (ledger D34 — queue #14 §5.1) ----------------
 *
 * Every chapter so far is a fixed, authored CameraPose; `cameraBetween` only
 * flies between two of them, and `lookAround` only rotates the view at a
 * fixed position. Confirmed by reading this file and the render loop in
 * `app/components/create/immersive-space-stage.tsx` in full: neither K-Direction's
 * cabin nor NDAOAN House's screening room — nor the shared engine underneath
 * either — has any camera TRANSLATION capability at all. The three pure
 * functions below are that real, reusable addition: walking (flat movement,
 * ignoring pitch, so looking up or down never sinks the visitor into the
 * floor or lifts them through the ceiling), flying (full 3D movement along
 * the actual view direction, plus independent rise/fall), and orbiting
 * (rotating around a fixed pivot, reusing the exact same yaw/pitch
 * spherical-coordinate math `lookAround` already established, for
 * consistency rather than inventing a second convention).
 *
 * Deliberately a first, honestly-scoped slice: bounded against the room's
 * own real `shell` dimensions (a simple box/footprint clamp), not against
 * individual furniture or imported-model geometry — real per-object
 * collision is a separate, larger, not-yet-built piece (see
 * docs/KEBU_UNIVERSAL_IMMERSIVE_ENVIRONMENT_AUDIT.md). Not yet wired into
 * `ImmersiveSpaceStage`'s render loop or either flagship site in this
 * batch — that loop also drives chapter transitions, hotspot projection,
 * and still/video recording, and safely extending it needs real browser
 * verification this sandbox cannot perform; the exact integration point
 * (where the render loop finalises `s.pose` before calling `lookAround`) is
 * named as the next real sub-slice rather than guessed at here.
 *
 * Reduced motion is deliberately NOT handled inside these functions: the
 * same convention `cameraBetween`'s own caller already uses (jumping
 * straight to `to` instead of easing) — whoever drives continuous movement
 * decides whether to call these at all under `prefers-reduced-motion`, not
 * these pure functions themselves.
 */

/** Continuous per-frame input, each axis normalised -1..1 (0 = not held) — the same convention `look` already uses. */
export type FreeNavigationInput = { forward: number; strafe: number; rise: number };

/** Clamps a position to the room's own real footprint and height — a real, simple bound (not per-object collision, a separate, named next piece). `margin` keeps the camera from clipping through a wall at its very edge. */
export function clampToShell(position: Vec3, shell: { length: number; width: number; height: number }, margin = 0.3): Vec3 {
  const halfWidth = Math.max(0, shell.width / 2 - margin), halfLength = Math.max(0, shell.length / 2 - margin);
  return [
    Math.max(-halfWidth, Math.min(halfWidth, position[0])),
    Math.max(margin, Math.min(Math.max(margin, shell.height - margin), position[1])),
    Math.max(-halfLength, Math.min(halfLength, position[2])),
  ];
}

/**
 * A real solid obstacle a walking/flying camera can collide with — the
 * "separate, named next piece" `clampToShell` above explicitly deferred.
 * Derived from a real `SpaceObject` by `collidableObstaclesOf`, from two
 * real, documented sources — never invented:
 *
 *   1. An explicit, authored `size` on a `"box"`/`"cylinder"`/`"sphere"`
 *      primitive — the exact same scope `physics` above already documents
 *      for object-object collision, reused here rather than re-derived.
 *   2. A built-in furniture fixture (`"seat"`/`"console"`/`"table"`/
 *      `"chair"`/`"counter"`/`"television"`/`"sofa"`/`"floor-lamp"`) whose
 *      `size` field the renderer (`immersive-space-three.ts`) ignores
 *      entirely in favour of its own fixed, hand-authored geometry — so
 *      `DEFAULT_FIXTURE_FOOTPRINT` below is read directly off that real
 *      geometry's own dimensions, not guessed, and an author-set `size` is
 *      correctly never consulted for these types either (using it would
 *      silently diverge from what the visitor actually sees). `"shelf"` is
 *      a third, narrower case: unlike those eight, the renderer DOES use
 *      its own `size ?? [2, 0.5, 0.4]` fallback for both the visible mesh
 *      and here, so the two always agree.
 *
 *   3. An imported `"model"`. The renderer (`immersive-space-three.ts`)
 *      floor-anchors the loaded mesh and scales it by `scale` (default 1).
 *      `collidableObstaclesOf` uses that measured footprint when the caller
 *      supplies it, keyed by `modelUrl`. Until the mesh has loaded, or if
 *      it fails to load, the renderer draws a 0.4m placeholder box and this
 *      function uses that same box — never the unused author `size`, which
 *      the renderer ignores for models.
 *
 * Deliberately still out of scope, named rather than silently assumed
 * solid: `"plane"`/`"arch"` (no well-defined solid shape), and the remaining
 * built-in fixtures that are either not real floor obstacles at a
 * visitor's height (`"window"`, `"door"`, `"pendant"` hangs near the
 * ceiling, `"phone"`/`"laptop"` sit on a table rather than the floor) or
 * are wall-mounted display surfaces this module's XZ-only, height-agnostic
 * collision test would wrongly treat as full-height floor obstacles
 * (`"frame"`, `"billboard"`, `"cinema-screen"`) — a real limitation of this
 * simple model, not evaluated as safe to add blind.
 *
 * Giving built-in fixtures a real footprint here is only safe in
 * combination with the spawn-exemption mechanism below
 * (`initialSpawnExemptions`/`updateSpawnExemptions`) — see that doc comment
 * for the real regression this combination fixes, found and root-caused
 * before either piece shipped.
 */
export type SolidObstacle = { id: string; kind: "box" | "cylinder" | "sphere"; position: Vec3; rotationY: number; size: Vec3 };

/** Measured model bounds from the loaded mesh, before the object's own `scale`. */
export type ModelCollisionFootprint = { min: Vec3; max: Vec3 };

const MODEL_PLACEHOLDER_SIZE: Vec3 = [0.4, 0.4, 0.4];

/**
 * Real default footprints for built-in furniture fixtures with no author
 * `size` field of their own, read directly off `immersive-space-three.ts`'s
 * own hard-coded geometry for each case (the real widest span on each axis
 * across every part that case builds), not estimated:
 *   - seat: side-arm boxes span x=[-0.42,0.42] (0.84 wide), 0.64 deep.
 *   - console: a single 0.3 × 0.7 cabinet box.
 *   - table: a real cylinder, 0.5m radius top → 1m diameter.
 *   - chair: a 0.44 × 0.44 seat (the four corner legs sit within that span).
 *   - counter: a 2.4 × 0.6 cabinet box.
 *   - television: a 1.02 × 0.56 cabinet box (legs splay within that span).
 *   - sofa: side-arm boxes span x=[-1.1,1.1] (2.2 wide), 0.9 deep.
 *   - floor-lamp: a real cylinder, 0.18m base radius → 0.36m diameter.
 * Height (`size[1]`) is each case's own real approximate overall height —
 * unused by the XZ-only collision math, kept only so this map is a
 * complete, honest footprint rather than a 2D-only shorthand.
 */
const DEFAULT_FIXTURE_FOOTPRINT: Partial<Record<SpaceObject["type"], { kind: "box" | "cylinder"; size: Vec3 }>> = {
  seat: { kind: "box", size: [0.84, 1.3, 0.64] },
  console: { kind: "box", size: [0.3, 0.6, 0.7] },
  table: { kind: "cylinder", size: [1, 0.74, 1] },
  chair: { kind: "box", size: [0.44, 0.8, 0.44] },
  counter: { kind: "box", size: [2.4, 1.1, 0.6] },
  television: { kind: "box", size: [1.02, 0.9, 0.56] },
  sofa: { kind: "box", size: [2.2, 0.75, 0.9] },
  "floor-lamp": { kind: "cylinder", size: [0.36, 1.7, 0.36] },
};

/** Real collidable obstacles for a space: the real, already-built object list (`expandSpace` — procedural furniture plus custom objects), filtered to this module's documented collision scope (see `SolidObstacle`'s own doc comment for the two real sources and what's deliberately still excluded). */
export function collidableObstaclesOf(space: ImmersiveSpace, modelFootprints: ReadonlyMap<string, ModelCollisionFootprint> = new Map()): SolidObstacle[] {
  const out: SolidObstacle[] = [];
  for (const o of expandSpace(space)) {
    if ((o.type === "box" || o.type === "cylinder" || o.type === "sphere") && o.size) {
      out.push({ id: o.id, kind: o.type, position: o.position, rotationY: o.rotationY, size: o.size });
      continue;
    }
    if (o.type === "shelf") {
      out.push({ id: o.id, kind: "box", position: o.position, rotationY: o.rotationY, size: o.size ?? [2, 0.5, 0.4] });
      continue;
    }
    if (o.type === "model") {
      const scale = Number.isFinite(o.scale) && (o.scale ?? 0) > 0 ? o.scale! : 1;
      const measured = o.modelUrl ? modelFootprints.get(o.modelUrl) : undefined;
      const size: Vec3 = measured
        ? [
            Math.max(0.04, (measured.max[0] - measured.min[0]) * scale),
            Math.max(0.04, (measured.max[1] - measured.min[1]) * scale),
            Math.max(0.04, (measured.max[2] - measured.min[2]) * scale),
          ]
        : MODEL_PLACEHOLDER_SIZE;
      out.push({ id: o.id, kind: "box", position: o.position, rotationY: o.rotationY, size });
      continue;
    }
    const builtin = DEFAULT_FIXTURE_FOOTPRINT[o.type];
    if (builtin) out.push({ id: o.id, kind: builtin.kind, position: o.position, rotationY: o.rotationY, size: builtin.size });
  }
  return out;
}

/**
 * The real world-space push vector to clear `position` (a visitor, treated
 * as a vertical cylinder of `radius`) out of `obstacle` — `null` when there
 * is no overlap at all. Shared by `resolveObjectCollision` (which applies
 * the push) and the spawn-exemption pair below (which only ever need to
 * know WHETHER a specific obstacle is still overlapped, never push against
 * it) — one real overlap test, not two that could silently drift apart.
 *
 * A box obstacle is tested in its own rotated LOCAL frame (the three.js
 * `rotation.y` convention this engine already uses everywhere else:
 * `(rotationY * Math.PI) / 180` fed straight into `mesh.rotation.y`), so a
 * turned table or shelf collides along its real edges, not its
 * world-axis-aligned footprint; `cylinder`/`sphere` are rotationally
 * symmetric around Y and need no such transform.
 */
/** Contact rounding: a resolved pose can land a few ulps inside the documented clearance and must not count as still overlapping. */
const CONTACT_EPS = 1e-6;

function obstaclePush(position: Vec3, obstacle: SolidObstacle, radius: number): [number, number] | null {
  const dx = position[0] - obstacle.position[0];
  const dz = position[2] - obstacle.position[2];
  if (obstacle.kind === "cylinder" || obstacle.kind === "sphere") {
    const obstacleRadius = Math.max(obstacle.size[0], obstacle.size[2]) / 2;
    const minDist = obstacleRadius + radius;
    const dist = Math.hypot(dx, dz);
    if (dist > 0 && dist < minDist - CONTACT_EPS) {
      const push = minDist - dist;
      return [(dx / dist) * push, (dz / dist) * push];
    }
    return null;
  }
  const rad = (obstacle.rotationY * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  // World-to-local: the inverse of this engine's own local-to-world Y-rotation convention.
  const localX = dx * cos - dz * sin;
  const localZ = dx * sin + dz * cos;
  const halfX = obstacle.size[0] / 2, halfZ = obstacle.size[2] / 2;
  const clampedX = Math.max(-halfX, Math.min(halfX, localX));
  const clampedZ = Math.max(-halfZ, Math.min(halfZ, localZ));
  const insideX = localX - clampedX, insideZ = localZ - clampedZ;
  const insideDist = Math.hypot(insideX, insideZ);
  if (insideDist >= radius - CONTACT_EPS) return null;
  let normX: number, normZ: number, push: number;
  if (insideDist > 1e-6) {
    normX = insideX / insideDist;
    normZ = insideZ / insideDist;
    push = radius - insideDist;
  } else {
    // The visitor's own centre sits exactly inside the box footprint (a real, if rare,
    // case — e.g. clipping in from outside the room). Push out toward the nearer edge.
    const distToEdgeX = halfX - Math.abs(localX), distToEdgeZ = halfZ - Math.abs(localZ);
    if (distToEdgeX < distToEdgeZ) { normX = localX >= 0 ? 1 : -1; normZ = 0; push = distToEdgeX + radius; }
    else { normX = 0; normZ = localZ >= 0 ? 1 : -1; push = distToEdgeZ + radius; }
  }
  // Local-to-world, same rotation matrix as every other use in this engine.
  const worldNormX = normX * cos + normZ * sin;
  const worldNormZ = -normX * sin + normZ * cos;
  return [worldNormX * push, worldNormZ * push];
}

const NO_EXEMPTIONS: ReadonlySet<string> = new Set();

/**
 * Pushes `position` out of the first non-exempt obstacle it would now be
 * inside (see `obstaclePush` for the real per-kind math). `exempt` — real
 * obstacle ids this call must never push against, however deep the overlap
 * — is how the spawn-exemption mechanism below stays a real, universal fix
 * rather than a one-time audit of today's authored camera stops: a stop (or
 * any other non-collision-aware teleport) that happens to spawn the visitor
 * already inside a real obstacle is handled correctly by construction for
 * ANY future preset or user-authored room, not by hand-checking this
 * preset's own coordinates. Resolves at most ONE non-exempt obstacle per
 * call used to leave a second overlap unresolved, so a visitor could clip
 * between two obstacles closer together than twice the visitor radius.
 * This now pushes out of every non-exempt overlap, repeating until the
 * position is clear or a short pass limit is reached. Walk and fly then
 * refuse a step that is still overlapping, so a gap too narrow to enter
 * blocks instead of oscillating the visitor through it.
 */
export function resolveObjectCollision(position: Vec3, obstacles: SolidObstacle[], radius = 0.35, exempt: ReadonlySet<string> = NO_EXEMPTIONS): Vec3 {
  let current = position;
  for (let pass = 0; pass < 8; pass++) {
    let pushed = false;
    for (const obstacle of obstacles) {
      if (exempt.has(obstacle.id)) continue;
      const push = obstaclePush(current, obstacle, radius);
      if (!push) continue;
      current = [current[0] + push[0], current[1], current[2] + push[1]];
      pushed = true;
    }
    if (!pushed) return current;
  }
  return current;
}

/** True when `position` still overlaps a non-exempt obstacle. */
export function overlapsCollidableObstacle(position: Vec3, obstacles: SolidObstacle[], radius = 0.35, exempt: ReadonlySet<string> = NO_EXEMPTIONS): boolean {
  for (const obstacle of obstacles) {
    if (exempt.has(obstacle.id)) continue;
    if (obstaclePush(position, obstacle, radius)) return true;
  }
  return false;
}

function settleCollisionMove(from: Vec3, proposed: Vec3, obstacles: SolidObstacle[], exempt: ReadonlySet<string>): Vec3 {
  const resolved = resolveObjectCollision(proposed, obstacles, undefined, exempt);
  if (overlapsCollidableObstacle(resolved, obstacles, undefined, exempt) && !overlapsCollidableObstacle(from, obstacles, undefined, exempt)) return from;
  return resolved;
}

/**
 * The real fix for "a camera position spawned inside/overlapping an
 * obstacle has no defined resolution" (found the hard way: giving built-in
 * furniture a real default footprint made `restaurantRoom()`'s own
 * authored stop-0 camera — chosen for cinematic framing long before
 * collision existed — spawn already overlapping a real chair, blocking all
 * forward movement). Auditing every preset's own stop coordinates is a
 * one-time patch that breaks again the moment anyone adds a preset or
 * places furniture near their own camera stop in a user-authored room; this
 * is the universal, reusable mechanism instead, safe by construction for
 * any future furniture/stop combination:
 *
 *   1. `initialSpawnExemptions` — call ONCE at the exact moment collision
 *      starts being enforced for a pose that was NOT reached by this
 *      module's own collision-aware movement (entering walk/fly mode, or
 *      any other teleport while already in it): every obstacle the camera
 *      already overlaps right then is exempted.
 *   2. `resolveObjectCollision`'s own `exempt` parameter never pushes
 *      against an exempted obstacle, so a cinematic stop's visual position
 *      is NEVER altered by this mechanism — zero change to any existing
 *      preset.
 *   3. `updateSpawnExemptions` — call after every real movement update:
 *      once the visitor has moved far enough, through their own real
 *      movement (never a push this mechanism itself applied, since an
 *      exempt obstacle is never pushed against), to no longer overlap a
 *      given exempted obstacle, ITS OWN exemption is dropped — never
 *      globally, never on a timer. A future return to that exact same
 *      obstacle is blocked normally, exactly like any other obstacle the
 *      visitor never spawned inside; every OTHER obstacle was never exempt
 *      in the first place and blocks normally from the very first frame.
 */
export function initialSpawnExemptions(position: Vec3, obstacles: SolidObstacle[], radius = 0.35): Set<string> {
  const exempt = new Set<string>();
  for (const obstacle of obstacles) if (obstaclePush(position, obstacle, radius)) exempt.add(obstacle.id);
  return exempt;
}

/** See `initialSpawnExemptions`'s own doc comment — step 3. Returns the SAME `exempt` reference when nothing changed, so a caller can cheaply skip updating its own stored reference on every frame. */
export function updateSpawnExemptions(position: Vec3, obstacles: SolidObstacle[], exempt: ReadonlySet<string>, radius = 0.35): Set<string> {
  if (exempt.size === 0) return exempt as Set<string>;
  let changed = false;
  const next = new Set<string>();
  for (const id of exempt) {
    const obstacle = obstacles.find((o) => o.id === id);
    // An obstacle the space edit removed entirely can no longer be overlapped either —
    // correctly drop its exemption rather than holding a reference to nothing.
    if (obstacle && obstaclePush(position, obstacle, radius)) next.add(id);
    else changed = true;
  }
  return changed ? next : (exempt as Set<string>);
}

/**
 * Advances a walking camera: moves along the FLAT (yaw-only) forward/strafe
 * directions implied by the current view, ignoring pitch and `rise` — a
 * visitor looking up or down while walking stays at the same eye height,
 * exactly like walking in a real room. Clamped to the room's own shell, then
 * (when `obstacles` is given — additive and optional, so every existing
 * caller/test is byte-for-byte unchanged) pushed back out of any real
 * furniture it would otherwise have walked through. `exempt` — see
 * `initialSpawnExemptions`'s own doc comment — carries real obstacle ids
 * this call must never push against, however deep the overlap.
 */
export function advanceWalkCamera(pose: CameraPose, input: FreeNavigationInput, dtSeconds: number, shell: { length: number; width: number; height: number; kind?: string }, speed = 1.6, obstacles: SolidObstacle[] = [], exempt: ReadonlySet<string> = NO_EXEMPTIONS, annexes: readonly SpaceAnnex[] = []): CameraPose {
  const [px, py, pz] = pose.position;
  const dx = pose.target[0] - px, dz = pose.target[2] - pz;
  const flat = Math.hypot(dx, dz) || 1;
  const forwardX = dx / flat, forwardZ = dz / flat;
  const rightX = forwardZ, rightZ = -forwardX; // perpendicular to forward, in the ground plane
  const rawX = forwardX * input.forward + rightX * input.strafe, rawZ = forwardZ * input.forward + rightZ * input.strafe;
  const rawLen = Math.hypot(rawX, rawZ);
  // Cap combined forward+strafe at the same top speed as either alone, so a diagonal hold doesn't move faster.
  const magnitude = Math.min(1, Math.hypot(input.forward, input.strafe));
  const moveX = rawLen > 0 ? (rawX / rawLen) * magnitude : 0, moveZ = rawLen > 0 ? (rawZ / rawLen) * magnitude : 0;
  const distance = speed * Math.max(0, dtSeconds);
  const next = [px + moveX * distance, py, pz + moveZ * distance] as Vec3;
  const from: Vec3 = [px, py, pz];
  const shellClamped = shell.kind === "building" ? clampBuildingMove(from, next, shell, annexes) : annexes.length ? clampConnectedMove(from, next, shell, annexes) : clampToShell(next, shell);
  const nextPosition = obstacles.length ? settleCollisionMove(from, shellClamped, obstacles, exempt) : shellClamped;
  const delta: Vec3 = [nextPosition[0] - px, nextPosition[1] - py, nextPosition[2] - pz];
  return { ...pose, position: nextPosition, target: [pose.target[0] + delta[0], pose.target[1] + delta[1], pose.target[2] + delta[2]] };
}

/**
 * Advances a flying camera: moves along the FULL 3D view direction
 * (including pitch, so looking up and moving forward actually climbs),
 * plus an independent `rise` for pure up/down, like a drone. Clamped to the
 * room's own shell, then (when `obstacles` is given) pushed back out of any
 * real furniture — see `advanceWalkCamera`'s own doc comment, `exempt` included.
 */
export function advanceFlyCamera(pose: CameraPose, input: FreeNavigationInput, dtSeconds: number, shell: { length: number; width: number; height: number; kind?: string }, speed = 2.2, obstacles: SolidObstacle[] = [], exempt: ReadonlySet<string> = NO_EXEMPTIONS, annexes: readonly SpaceAnnex[] = []): CameraPose {
  const [px, py, pz] = pose.position;
  const dx = pose.target[0] - px, dy = pose.target[1] - py, dz = pose.target[2] - pz;
  const dist3 = Math.hypot(dx, dy, dz) || 1;
  const forwardX = dx / dist3, forwardY = dy / dist3, forwardZ = dz / dist3;
  const flatLen = Math.hypot(forwardX, forwardZ) || 1;
  const rightX = forwardZ / flatLen, rightZ = -forwardX / flatLen; // flat right vector — no roll
  const distance = speed * Math.max(0, dtSeconds);
  const delta: Vec3 = [
    (forwardX * input.forward + rightX * input.strafe) * distance,
    (forwardY * input.forward + input.rise) * distance,
    (forwardZ * input.forward + rightZ * input.strafe) * distance,
  ];
  const next: Vec3 = [px + delta[0], py + delta[1], pz + delta[2]];
  const from: Vec3 = [px, py, pz];
  const shellClamped = shell.kind === "building" ? clampBuildingMove(from, next, shell, annexes) : annexes.length ? clampConnectedMove(from, next, shell, annexes) : clampToShell(next, shell);
  const nextPosition = obstacles.length ? settleCollisionMove(from, shellClamped, obstacles, exempt) : shellClamped;
  const actualDelta: Vec3 = [nextPosition[0] - px, nextPosition[1] - py, nextPosition[2] - pz];
  return { ...pose, position: nextPosition, target: [pose.target[0] + actualDelta[0], pose.target[1] + actualDelta[1], pose.target[2] + actualDelta[2]] };
}

/**
 * Orbits the camera around a fixed pivot (a chapter's own target, or a
 * single showcased object) — the same yaw/pitch spherical-coordinate math
 * `lookAround` already uses, rotated around `pivot` instead of the camera's
 * own position, plus a zoom input for distance. `pitchDelta` is clamped so
 * the camera can approach, but never cross, straight up/down.
 */
export function advanceOrbitCamera(pose: CameraPose, pivot: Vec3, input: { yawDelta: number; pitchDelta: number; zoom: number }, dtSeconds: number, bounds = { min: 1, max: 12 }, speed = 1.2): CameraPose {
  const [px, py, pz] = pose.position;
  const dx = px - pivot[0], dy = py - pivot[1], dz = pz - pivot[2];
  const dist = Math.hypot(dx, dy, dz) || 1;
  const dt = Math.max(0, dtSeconds);
  const yaw = Math.atan2(dx, dz) + input.yawDelta * speed * dt;
  const pitch = Math.max(-1.3, Math.min(1.3, Math.asin(Math.max(-1, Math.min(1, dy / dist))) + input.pitchDelta * speed * dt));
  const nextDistance = Math.max(bounds.min, Math.min(bounds.max, dist - input.zoom * speed * dt));
  const flat = Math.cos(pitch) * nextDistance;
  const position: Vec3 = [pivot[0] + Math.sin(yaw) * flat, pivot[1] + Math.sin(pitch) * nextDistance, pivot[2] + Math.cos(yaw) * flat];
  return { ...pose, position, target: pivot };
}

const wood: SpaceMaterial = { color: "#6b3a1f", roughness: 0.38, metalness: 0, pattern: "grain" };

/** K-Direction's own aircraft: original geometry and palette (navy leather, walnut, brass). */
export function kdirectionAircraft(): ImmersiveSpace {
  const space: ImmersiveSpace = {
    version: 1,
    name: "K-Direction KD001 cabin",
    shell: { kind: "fuselage", length: 10, width: 2.5, height: 2 },
    materials: {
      shell: { color: "#f3e9d8", roughness: 0.55, metalness: 0, pattern: "panel" },
      trim: { color: "#c9a25a", roughness: 0.28, metalness: 1, pattern: "none" },
      floor: { color: "#14214a", roughness: 0.95, metalness: 0, pattern: "carpet" },
      upholstery: { color: "#15224f", roughness: 0.5, metalness: 0, pattern: "quilted" },
      accent: { color: "#d8c9ae", roughness: 0.5, metalness: 0, pattern: "none" },
      wood,
      metal: { color: "#d6b26a", roughness: 0.22, metalness: 1, pattern: "none" },
      light: { color: "#ffe3b0", roughness: 1, metalness: 0, pattern: "none" },
    },
    time: "day",
    lighting: { interior: 1.2, daylight: 1.1, exposure: 1.05 },
    layout: { kind: "aircraft", rows: 3, rowPitch: 1.9, facing: "aft", windowsPerSide: 5, consoles: true, door: true },
    objects: [],
    stops: [
      {
        id: "cabin", title: "Cabin", heading: "Welcome aboard",
        body: "Flight KD001. Look around, then pick a seat, a window or the cabin door.",
        camera: { position: [0, 1.32, 4.4], target: [0, 1.05, -5], fov: 58 },
      },
      {
        id: "artists", title: "Artists", heading: "May Lècor",
        body: "Seat 1A · New York → Dakar · KD001. Your boarding pass is printing.",
        link: { label: "Enter May’s world", href: "https://www.maylecor.com/" },
        camera: { position: [0.12, 1.22, -2.05], target: [-0.62, 0.72, -3.45], fov: 48 },
        hotspot: { objectId: "seat-1a", offset: [0, 1.05, -0.1], label: "Seat 1A: May Lècor" },
      },
      {
        id: "destinations", title: "Destinations", heading: "New York → Dakar",
        body: "Independent music between two cities. The label’s route, in both directions.",
        link: { label: "About the label", href: "https://www.k-direction.com/about" },
        camera: { position: [0.5, 1.2, 1.15], target: [-1.2, 1.06, 0], fov: 44 },
        hotspot: { objectId: "window-3l", offset: [0, 0, 0], label: "Window: destinations" },
      },
      {
        id: "label", title: "The label", heading: "K Direction",
        body: "Independent music from New York to Dakar. Meet the label behind the artists.",
        link: { label: "About the label", href: "https://www.k-direction.com/about" },
        camera: { position: [0, 1.28, -2.2], target: [0, 1.05, -5], fov: 50 },
        hotspot: { objectId: "door", offset: [0, 1.1, 0.05], label: "Cabin door: the label" },
      },
      {
        id: "contact", title: "Contact", heading: "Get in touch",
        body: "Bookings, press and partnerships.",
        link: { label: "Contact the team", href: "https://www.k-direction.com/contact" },
        camera: { position: [-0.15, 1.22, 2.75], target: [1.0, 0.55, 0.45], fov: 46 },
        hotspot: { objectId: "console-3d", offset: [0, 0.62, 0.15], label: "Side console: contact" },
      },
    ],
  };
  return space;
}

/** Same engine, different business: a restaurant dining room (proves the space is not aircraft-only). */
export function restaurantRoom(): ImmersiveSpace {
  return {
    version: 1,
    name: "Dining room",
    shell: { kind: "box", length: 12, width: 9, height: 3.4 },
    materials: {
      shell: { color: "#e9ddc8", roughness: 0.85, metalness: 0, pattern: "none" },
      trim: { color: "#2f4a3a", roughness: 0.6, metalness: 0, pattern: "none" },
      floor: { color: "#b9a58a", roughness: 0.7, metalness: 0, pattern: "terrazzo" },
      upholstery: { color: "#a6452b", roughness: 0.55, metalness: 0, pattern: "none" },
      accent: { color: "#f6f0e4", roughness: 0.4, metalness: 0, pattern: "none" },
      wood: { ...wood, color: "#8a5a35" },
      metal: { color: "#c49a52", roughness: 0.3, metalness: 1, pattern: "none" },
      light: { color: "#ffd9a0", roughness: 1, metalness: 0, pattern: "none" },
    },
    time: "sunset",
    lighting: { interior: 1.3, daylight: 0.8, exposure: 1 },
    layout: { kind: "room", tableRows: 2, tableCols: 3, chairsPerTable: 4, pendants: true, windowsOnBackWall: 3, counter: true },
    objects: [],
    stops: [
      { id: "room", title: "Room", heading: "Welcome", body: "Pick a table.", camera: { position: [0, 1.6, 5.4], target: [0, 1.1, -5], fov: 60 } },
      {
        id: "table", title: "Table 1", heading: "Table for four", body: "By the window.",
        camera: { position: [-1.2, 1.5, -1.2], target: [-3.5, 0.75, -4.5], fov: 50 },
        hotspot: { objectId: "table-1-1", offset: [0, 0.9, 0], label: "Table 1" },
      },
      {
        id: "counter", title: "Counter", heading: "Order at the counter", body: "Pickup and takeaway.",
        camera: { position: [1, 1.5, 2], target: [3.9, 1, 4.2], fov: 50 },
        hotspot: { objectId: "counter", offset: [0, 1.2, 0], label: "Counter" },
      },
    ],
  };
}

/**
 * A screening room around an original vintage television (walnut cabinet,
 * curved glass, chrome knobs, rabbit-ear antenna). The TV's screen can show
 * channels from the section's gallery (see TelevisionRoom).
 */
export function screeningRoom(): ImmersiveSpace {
  return {
    version: 1,
    name: "Screening room",
    shell: { kind: "box", length: 7, width: 6, height: 3 },
    materials: {
      shell: { color: "#3a2a22", roughness: 0.9, metalness: 0, pattern: "panel" },
      trim: { color: "#17120f", roughness: 0.35, metalness: 0.2, pattern: "none" },
      floor: { color: "#5b3d29", roughness: 0.55, metalness: 0, pattern: "grain" },
      upholstery: { color: "#7a2f22", roughness: 0.7, metalness: 0, pattern: "none" },
      accent: { color: "#c9a46a", roughness: 0.8, metalness: 0, pattern: "carpet" },
      wood: { color: "#5a3119", roughness: 0.32, metalness: 0, pattern: "grain" },
      metal: { color: "#d9d4c8", roughness: 0.18, metalness: 1, pattern: "none" },
      light: { color: "#ffc98a", roughness: 1, metalness: 0, pattern: "none" },
    },
    time: "night",
    lighting: { interior: 1.1, daylight: 0.4, exposure: 1.2 },
    layout: { kind: "room", tableRows: 0, tableCols: 0, chairsPerTable: 0, pendants: false, windowsOnBackWall: 0, counter: false },
    objects: [
      { id: "rug", type: "rug", position: [0, 0, -0.6], rotationY: 0, size: [3.2, 0.01, 2.4], material: "accent" },
      { id: "shelf", type: "shelf", position: [0, 0, -3.2], rotationY: 0, size: [2.4, 0.5, 0.45], material: "wood" },
      { id: "tv", type: "television", position: [0, 0.5, -3.05], rotationY: 0, label: "Television" },
      { id: "lamp", type: "floor-lamp", position: [-1.9, 0, -2.6], rotationY: 0, label: "Lamp" },
      { id: "sofa", type: "sofa", position: [0, 0, 1.4], rotationY: 180, label: "Sofa" },
    ],
    stops: [
      {
        id: "room", title: "Room", heading: "Now showing",
        body: "Pick a channel with the knob, or open the guide.",
        camera: { position: [0.2, 1.35, 1.2], target: [0, 1.05, -3.1], fov: 46 },
        portraitCamera: { position: [0.05, 1.2, 0.6], target: [0, 0.82, -3.1], fov: 52 },
        hotspot: { objectId: "tv", offset: [0.33, 0.61, 0.3], label: "Channel knob" },
      },
      {
        id: "screen", title: "Up close", heading: "Up close",
        body: "The screen fills the room.",
        camera: { position: [-0.3, 1.14, -1.3], target: [-0.5, 1.02, -3.1], fov: 42 },
        portraitCamera: { position: [-0.1, 1.05, -1.55], target: [-0.13, 0.86, -3.1], fov: 46 },
      },
    ],
  };
}

/**
 * Media gallery: every kind of screen object with surfaces, rules and
 * timelines already wired — a starting point to restyle, not a fixed scene.
 * All artwork and the reel are original procedural pieces.
 */
export function mediaGallery(): ImmersiveSpace {
  const art = (n: number) => `/templates/spaces/media/work-${n}.svg`;
  return {
    version: 1,
    name: "Media gallery",
    shell: { kind: "box", length: 10, width: 8, height: 4.2 },
    materials: {
      shell: { color: "#ece7df", roughness: 0.92, metalness: 0, pattern: "panel" },
      trim: { color: "#1c1c1e", roughness: 0.4, metalness: 0.3, pattern: "none" },
      floor: { color: "#9a8f83", roughness: 0.45, metalness: 0, pattern: "grain" },
      upholstery: { color: "#4a1d2a", roughness: 0.8, metalness: 0, pattern: "none" },
      accent: { color: "#f5f1ea", roughness: 0.9, metalness: 0, pattern: "none" },
      wood: { color: "#6b4a2f", roughness: 0.35, metalness: 0, pattern: "grain" },
      metal: { color: "#c9ccd1", roughness: 0.25, metalness: 1, pattern: "none" },
      light: { color: "#fff3df", roughness: 1, metalness: 0, pattern: "none" },
    },
    time: "day",
    lighting: { interior: 1.2, daylight: 0.7, exposure: 1.05 },
    layout: { kind: "room", tableRows: 0, tableCols: 0, chairsPerTable: 0, pendants: false, windowsOnBackWall: 0, counter: false },
    objects: [
      { id: "cinema", type: "cinema-screen", position: [0, 0, -4.85], rotationY: 0, size: [4.4, 2.2, 0.1], label: "Cinema screen" },
      { id: "art-left", type: "frame", position: [-3.95, 0, -1.6], rotationY: 90, size: [0.9, 1.1, 0.04], material: "wood", label: "Harmattan" },
      { id: "art-left-2", type: "frame", position: [-3.95, 0, 0.6], rotationY: 90, size: [0.9, 1.1, 0.04], material: "wood", label: "Tide line" },
      { id: "billboard", type: "billboard", position: [3.9, 0, -1.2], rotationY: -90, size: [2.6, 1.3, 0.2], label: "Billboard" },
      { id: "desk", type: "table", position: [0.9, 0, 0.6], rotationY: 0, label: "Desk" },
      { id: "laptop", type: "laptop", position: [0.9, 0.76, 0.6], rotationY: 0, label: "Laptop" },
      { id: "plinth", type: "table", position: [-1.2, 0, 0.9], rotationY: 0, label: "Plinth" },
      { id: "phone", type: "phone", position: [-1.2, 0.76, 0.9], rotationY: 0, label: "Phone" },
      { id: "bench", type: "sofa", position: [0, 0, 2.9], rotationY: 180, label: "Bench" },
    ],
    stops: [
      {
        id: "hall", title: "Hall", heading: "The gallery",
        body: "Click the cinema to pause it, the phone to swipe, the frames to change the work.",
        camera: { position: [0.4, 1.6, 3.6], target: [0, 1.3, -2], fov: 58 },
        portraitCamera: { position: [0.2, 1.5, 3.9], target: [0, 1.2, -2], fov: 72 },
        hotspot: { objectId: "cinema", offset: [0, 3.2, 0.1], label: "Cinema" },
      },
      {
        id: "desk", title: "Desk", heading: "Desk",
        body: "The laptop plays the reel; the phone turns as you scroll.",
        camera: { position: [-0.15, 1.5, 2.75], target: [-0.15, 0.95, 0.7], fov: 48 },
        portraitCamera: { position: [-0.15, 1.6, 3.3], target: [-0.15, 0.95, 0.7], fov: 66 },
        hotspot: { objectId: "laptop", offset: [0, 0.32, -0.1], label: "Laptop" },
      },
      {
        id: "wall", title: "Wall", heading: "Wall works",
        body: "Two frames, one rule each.",
        camera: { position: [-0.2, 1.6, -0.5], target: [-3.9, 1.45, -0.5], fov: 52 },
        portraitCamera: { position: [-0.6, 1.5, -0.5], target: [-3.9, 1.5, -0.5], fov: 66 },
      },
      {
        id: "outside", title: "Billboard", heading: "Billboard",
        body: "Rotates the campaign every few seconds.",
        camera: { position: [0.4, 1.7, -0.9], target: [3.9, 2.9, -1.2], fov: 56 },
        portraitCamera: { position: [-0.2, 1.6, -1.1], target: [3.9, 2.9, -1.2], fov: 72 },
      },
    ],
    surfaces: [
      { id: "cinema-feed", objectId: "cinema", fit: "cover", look: "clean", items: [{ src: art(5), videoSrc: "/templates/spaces/media/reel.mp4", title: "Reel" }], playback: { autoplay: true, loop: true, muted: true, sync: "none" } },
      { id: "laptop-feed", objectId: "laptop", fit: "cover", look: "clean", items: [{ src: art(6), videoSrc: "/templates/spaces/media/reel.mp4" }], playback: { autoplay: false, loop: true, muted: true, sync: "scroll" } },
      { id: "phone-feed", objectId: "phone", fit: "cover", look: "clean", items: [{ src: art(1) }, { src: art(2) }, { src: art(3) }, { src: art(4) }], playback: { autoplay: true, loop: true, muted: true, sync: "none" } },
      { id: "left-work", objectId: "art-left", fit: "cover", look: "clean", items: [{ src: art(1) }, { src: art(3) }], playback: { autoplay: true, loop: true, muted: true, sync: "none" } },
      { id: "left-work-2", objectId: "art-left-2", fit: "cover", look: "clean", items: [{ src: art(2) }, { src: art(4) }], playback: { autoplay: true, loop: true, muted: true, sync: "none" } },
      { id: "billboard-feed", objectId: "billboard", fit: "cover", look: "led", items: [{ src: art(5) }, { src: art(6) }], playback: { autoplay: true, loop: true, muted: true, sync: "none" } },
    ],
    interactions: [
      { id: "cinema-pause", name: "Click cinema: play / pause", trigger: { type: "click", target: "cinema" }, conditions: [], actions: [{ type: "toggle-play", surfaceId: "cinema-feed" }] },
      { id: "phone-swipe", name: "Click phone: next picture", trigger: { type: "click", target: "phone" }, conditions: [], actions: [{ type: "next-item", surfaceId: "phone-feed" }] },
      { id: "frame-1", name: "Click left frame: swap work", trigger: { type: "click", target: "art-left" }, conditions: [], actions: [{ type: "next-item", surfaceId: "left-work" }] },
      { id: "frame-2", name: "Click second frame: swap work", trigger: { type: "click", target: "art-left-2" }, conditions: [], actions: [{ type: "next-item", surfaceId: "left-work-2" }] },
      { id: "laptop-desk", name: "Click laptop: go to the desk", trigger: { type: "click", target: "laptop" }, conditions: [], actions: [{ type: "go-to-chapter", stopId: "desk" }] },
      { id: "billboard-rotate", name: "Every 5 s: next campaign", trigger: { type: "timer", every: 5 }, conditions: [], actions: [{ type: "next-item", surfaceId: "billboard-feed" }] },
      { id: "key-n", name: "Key N: next phone picture", trigger: { type: "key", key: "n" }, conditions: [], actions: [{ type: "next-item", surfaceId: "phone-feed" }] },
    ],
    timelines: [
      { id: "phone-turn", name: "Phone turns with scroll", duration: 1, drive: "scroll", loop: false, autoplay: false, tracks: [{ objectId: "phone", property: "rotationY", keys: [{ t: 0, value: -35, ease: "in-out" }, { t: 1, value: 35, ease: "in-out" }] }] },
    ],
    state: {},
  };
}

/** Open ground with sky, no walls. A visitor can walk the plot and fly up to the shell height. */
export function courtyardPlot(): ImmersiveSpace {
  return {
    version: 1,
    name: "Courtyard",
    shell: { kind: "outdoor", length: 24, width: 18, height: 8 },
    materials: {
      shell: { color: "#d7c4a3", roughness: 0.9, metalness: 0, pattern: "none" },
      trim: { color: "#6b5a45", roughness: 0.7, metalness: 0, pattern: "none" },
      floor: { color: "#c4b49a", roughness: 0.85, metalness: 0, pattern: "none" },
      upholstery: { color: "#3f5c4a", roughness: 0.7, metalness: 0, pattern: "none" },
      accent: { color: "#efe6d6", roughness: 0.8, metalness: 0, pattern: "none" },
      wood: { color: "#6a4630", roughness: 0.45, metalness: 0, pattern: "grain" },
      metal: { color: "#c8c2b6", roughness: 0.3, metalness: 0.8, pattern: "none" },
      light: { color: "#ffe2b0", roughness: 1, metalness: 0, pattern: "none" },
    },
    time: "day",
    lighting: { interior: 0.2, daylight: 1.4, exposure: 1.05 },
    layout: { kind: "room", tableRows: 0, tableCols: 0, chairsPerTable: 0, pendants: false, windowsOnBackWall: 0, counter: false },
    objects: [
      { id: "bench", type: "box", position: [4.2, 0, -2], rotationY: 0, size: [2.2, 0.45, 0.5], material: "wood", label: "Bench" },
    ],
    stops: [
      { id: "yard", title: "Courtyard", heading: "Outside", body: "Walk the open ground. There are no walls.", camera: { position: [0, 1.6, 6], target: [0, 1.4, -4], fov: 58 } },
    ],
  };
}

/** A small building with a front door onto an outdoor apron. */
export function smallBuilding(): ImmersiveSpace {
  return {
    version: 1,
    name: "Small building",
    shell: { kind: "building", length: 10, width: 8, height: 3.4 },
    materials: {
      shell: { color: "#e4d3bc", roughness: 0.82, metalness: 0, pattern: "panel" },
      trim: { color: "#3d4a40", roughness: 0.55, metalness: 0, pattern: "none" },
      floor: { color: "#b7a48c", roughness: 0.65, metalness: 0, pattern: "terrazzo" },
      upholstery: { color: "#8c4030", roughness: 0.6, metalness: 0, pattern: "none" },
      accent: { color: "#f4efe6", roughness: 0.7, metalness: 0, pattern: "none" },
      wood: { color: "#6b442c", roughness: 0.4, metalness: 0, pattern: "grain" },
      metal: { color: "#d0cbc2", roughness: 0.25, metalness: 0.85, pattern: "none" },
      light: { color: "#ffe6c2", roughness: 1, metalness: 0, pattern: "none" },
    },
    time: "day",
    lighting: { interior: 1, daylight: 1.1, exposure: 1.05 },
    layout: { kind: "room", tableRows: 0, tableCols: 0, chairsPerTable: 0, pendants: false, windowsOnBackWall: 0, counter: false },
    objects: [
      { id: "table", type: "table", position: [2.6, 0, 0.4], rotationY: 0, label: "Table" },
    ],
    stops: [
      { id: "inside", title: "Inside", heading: "The room", body: "The front door opens onto the courtyard.", camera: { position: [0, 1.6, 2.2], target: [0, 1.4, -6], fov: 55 } },
    ],
  };
}

export const SPACE_PRESETS = { aircraft: kdirectionAircraft, restaurant: restaurantRoom, screening: screeningRoom, gallery: mediaGallery, courtyard: courtyardPlot, building: smallBuilding } as const;

/**
 * CSS matrix3d that maps a w×h element onto a projected quad (TL, TR, BR, BL
 * in pixels) — how live HTML (a channel picture, a video) sits exactly on a
 * 3D screen with correct perspective. Use with transform-origin 0 0.
 */
export function quadMatrix3d(w: number, h: number, q: [number, number][]): string | null {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q as [[number, number], [number, number], [number, number], [number, number]];
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  if (!Number.isFinite(den) || Math.abs(den) < 1e-9) return null;
  const g = (dx3 * dy2 - dx2 * dy3) / den;
  const hh = (dx1 * dy3 - dx3 * dy1) / den;
  const a = x1 - x0 + g * x1, b = x3 - x0 + hh * x3, c = x0;
  const d = y1 - y0 + g * y1, e = y3 - y0 + hh * y3, f = y0;
  const m = [a / w, d / w, 0, g / w, b / h, e / h, 0, hh / h, 0, 0, 1, 0, c, f, 0, 1];
  if (m.some((v) => !Number.isFinite(v))) return null;
  return `matrix3d(${m.map((v) => +v.toFixed(8)).join(",")})`;
}
