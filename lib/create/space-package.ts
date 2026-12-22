import { z } from "zod";
import {
  expandSpace,
  mediaGallery,
  immersiveSpaceSchema,
  parseImmersiveSpace,
  pruneSpace,
  spaceObjectSchema,
  type ImmersiveSpace,
  type SpaceObject,
} from "./immersive-space";
import { interactionSchema, lintInteractivity, SCREEN_OBJECT_TYPES, surfaceSchema, timelineSchema, type Action, type Interaction, type Surface, type Timeline } from "./space-interactions";

/**
 * Reusable 3D pieces customers save to their library and publish through
 * the existing Creative Assets marketplace:
 *
 * - environment: a whole space (shell, materials, objects, chapters, screens,
 *   rules, timelines) → marketplace kind "environment" (human-reviewed);
 * - object: one or more objects plus the screens, rules and timelines that
 *   belong only to them (e.g. a TV with its channel knob rule) → kind "model";
 * - animation: one timeline, re-targetable onto any object → kind "animation".
 *
 * A package is plain JSON validated by the same schemas as a saved space,
 * on upload (server) and again on import (client), so a published package
 * can never carry anything a hand-built space couldn't.
 */
export const SPACE_PACKAGE_FORMAT = "kebu-space-package";
export const SPACE_PACKAGE_MAX_BYTES = 600_000;

export const SPACE_PACKAGE_KINDS = ["environment", "object", "animation"] as const;
export type SpacePackageKind = (typeof SPACE_PACKAGE_KINDS)[number];

/** Which marketplace listing kind each package becomes. */
export const MARKETPLACE_KIND_FOR_PACKAGE: Record<SpacePackageKind, "environment" | "model" | "animation"> = {
  environment: "environment",
  object: "model",
  animation: "animation",
};

const base = { format: z.literal(SPACE_PACKAGE_FORMAT), version: z.literal(1), name: z.string().trim().min(1).max(80) };

export const spacePackageSchema = z.discriminatedUnion("kind", [
  z.object({ ...base, kind: z.literal("environment"), space: immersiveSpaceSchema }),
  z.object({
    ...base,
    kind: z.literal("object"),
    objects: z.array(spaceObjectSchema).min(1).max(40),
    surfaces: z.array(surfaceSchema).max(40).default([]),
    interactions: z.array(interactionSchema).max(60).default([]),
    timelines: z.array(timelineSchema).max(20).default([]),
    state: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
  }),
  z.object({ ...base, kind: z.literal("animation"), timeline: timelineSchema }),
]);
export type SpacePackage = z.infer<typeof spacePackageSchema>;

export function parseSpacePackage(input: unknown): { ok: true; pkg: SpacePackage } | { ok: false; error: string } {
  const parsed = spacePackageSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "This isn't a valid Kebu 3D package." };
  const pkg = parsed.data;
  if (pkg.kind === "environment") {
    const ok = parseImmersiveSpace(pkg.space);
    if (!ok.ok) return { ok: false, error: ok.error };
  }
  if (pkg.kind === "object") {
    // Every reference in the kit must point inside the kit (no silent pruning on import).
    const ids = new Set(pkg.objects.map((o) => o.id));
    const issues = lintInteractivity(
      { surfaces: pkg.surfaces, interactions: pkg.interactions, timelines: pkg.timelines, state: pkg.state },
      { objectIds: ids, screenObjectIds: new Set(pkg.objects.filter((o) => (SCREEN_OBJECT_TYPES as readonly string[]).includes(o.type)).map((o) => o.id)), stopIds: new Set() },
    );
    if (issues.length) return { ok: false, error: issues[0]! };
    // And it must still validate once dropped into a room.
    const probe = mergePackage(emptyRoom(), pkg);
    if (!probe.ok) return probe;
  }
  return { ok: true, pkg };
}

/** Bytes of an upload → a validated package (server side). */
export function parseSpacePackageBytes(bytes: Uint8Array): { ok: true; pkg: SpacePackage } | { ok: false; error: string } {
  if (bytes.byteLength > SPACE_PACKAGE_MAX_BYTES) return { ok: false, error: "3D package is too large (max 600 KB)." };
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { ok: false, error: "3D package is not valid JSON." };
  }
  return parseSpacePackage(json);
}

/* ---------------- packing ---------------- */

export function packEnvironment(space: ImmersiveSpace, name = space.name): SpacePackage {
  return { format: SPACE_PACKAGE_FORMAT, version: 1, kind: "environment", name: name.slice(0, 80), space };
}

const actionRefs = (a: Action) => ({
  surfaceId: "surfaceId" in a ? a.surfaceId : undefined,
  timelineId: "timelineId" in a ? a.timelineId : undefined,
  stopId: a.type === "go-to-chapter" ? a.stopId : undefined,
});

/**
 * The chosen objects plus everything that belongs only to them: screens on
 * them, timelines whose tracks all move them, and rules triggered by them
 * whose actions only touch those screens/timelines (chapter jumps and links
 * are dropped — chapters belong to the destination space).
 */
export function packObjects(space: ImmersiveSpace, objectIds: string[], name?: string): SpacePackage {
  const ids = new Set(objectIds);
  const objects = space.objects.filter((o) => ids.has(o.id));
  const surfaces = (space.surfaces ?? []).filter((s) => ids.has(s.objectId));
  const surfaceIds = new Set(surfaces.map((s) => s.id));
  const timelines = (space.timelines ?? []).filter((t) => t.tracks.length > 0 && t.tracks.every((tr) => ids.has(tr.objectId)));
  const timelineIds = new Set(timelines.map((t) => t.id));
  const interactions = (space.interactions ?? [])
    .filter((r) => (r.trigger.type === "click" || r.trigger.type === "hover") && (ids.has(r.trigger.target) || surfaceIds.has(r.trigger.target)))
    .map((r) => ({
      ...r,
      conditions: [],
      actions: r.actions.filter((a) => {
        const ref = actionRefs(a);
        if (ref.stopId || a.type === "open-link" || a.type === "set-state" || a.type === "toggle-state") return false;
        return (!ref.surfaceId || surfaceIds.has(ref.surfaceId)) && (!ref.timelineId || timelineIds.has(ref.timelineId));
      }),
    }))
    .filter((r) => r.actions.length > 0);
  return {
    format: SPACE_PACKAGE_FORMAT, version: 1, kind: "object",
    name: (name ?? objects.map((o) => o.label ?? o.type).join(" + ")).slice(0, 80) || "Object",
    objects, surfaces, interactions, timelines, state: {},
  };
}

export function packTimeline(space: ImmersiveSpace, timelineId: string, name?: string): SpacePackage | null {
  const t = (space.timelines ?? []).find((x) => x.id === timelineId);
  if (!t) return null;
  return { format: SPACE_PACKAGE_FORMAT, version: 1, kind: "animation", name: (name ?? t.name ?? t.id).slice(0, 80), timeline: t };
}

/* ---------------- importing ---------------- */

/** A bare room (gallery preset emptied) used to check an object kit stands on its own. */
function emptyRoom(): ImmersiveSpace {
  const g = mediaGallery();
  return { ...g, objects: [], surfaces: [], interactions: [], timelines: [], state: {}, stops: g.stops.map((st) => ({ ...st, hotspot: undefined })) };
}

/** A fresh id not used in `taken`, from a readable base. */
function freshId(base: string, taken: Set<string>): string {
  const clean = base.replace(/[^a-z0-9-]/gi, "-").toLowerCase().slice(0, 40) || "item";
  if (!taken.has(clean)) { taken.add(clean); return clean; }
  let k = 2;
  while (taken.has(`${clean}-${k}`)) k++;
  taken.add(`${clean}-${k}`);
  return `${clean}-${k}`;
}

export type MergeOptions = {
  /** Where to put an object kit (its first object lands here; the rest keep their relative layout). */
  at?: [number, number, number];
  /** Object an animation should move (all of its tracks are re-pointed here). */
  targetObjectId?: string;
};

/**
 * Add a package to a space. Ids are renamed when they clash, and every
 * reference (screens, rule targets/actions, timeline tracks, surface sync)
 * follows the rename. An environment replaces the space. The result is
 * validated; nothing is merged if it would be invalid.
 */
export function mergePackage(space: ImmersiveSpace, pkg: SpacePackage, opts: MergeOptions = {}): { ok: true; space: ImmersiveSpace } | { ok: false; error: string } {
  if (pkg.kind === "environment") return parseImmersiveSpace(pkg.space);

  const objectIds = new Set(expandSpace(space).map((o) => o.id));
  const surfaceIds = new Set((space.surfaces ?? []).map((s) => s.id));
  const ruleIds = new Set((space.interactions ?? []).map((r) => r.id));
  const timelineIds = new Set((space.timelines ?? []).map((t) => t.id));

  if (pkg.kind === "animation") {
    const target = opts.targetObjectId;
    if (!target || !objectIds.has(target)) return { ok: false, error: "Choose the object this animation should move." };
    const t: Timeline = { ...pkg.timeline, id: freshId(pkg.timeline.id, timelineIds), tracks: pkg.timeline.tracks.map((tr) => ({ ...tr, objectId: target })) };
    return parseImmersiveSpace({ ...space, timelines: [...(space.timelines ?? []), t] });
  }

  const oMap = new Map<string, string>(), sMap = new Map<string, string>(), tMap = new Map<string, string>();
  for (const o of pkg.objects) oMap.set(o.id, freshId(o.id, objectIds));
  for (const s of pkg.surfaces) sMap.set(s.id, freshId(s.id, surfaceIds));
  for (const t of pkg.timelines) tMap.set(t.id, freshId(t.id, timelineIds));
  const first = pkg.objects[0]!.position;
  const shift = opts.at ? [opts.at[0] - first[0], opts.at[1] - first[1], opts.at[2] - first[2]] : [0, 0, 0];
  const objects: SpaceObject[] = pkg.objects.map((o) => ({
    ...o,
    id: oMap.get(o.id)!,
    position: [o.position[0] + shift[0]!, o.position[1] + shift[1]!, o.position[2] + shift[2]!],
    ...(o.animation ? { animation: o.animation.map((k) => (k.position ? { ...k, position: [k.position[0] + shift[0]!, k.position[1] + shift[1]!, k.position[2] + shift[2]!] as [number, number, number] } : k)) } : {}),
  }));
  const surfaces: Surface[] = pkg.surfaces.map((s) => ({
    ...s,
    id: sMap.get(s.id)!,
    objectId: oMap.get(s.objectId) ?? s.objectId,
    playback: { ...s.playback, timelineId: s.playback.timelineId ? tMap.get(s.playback.timelineId) ?? s.playback.timelineId : undefined },
  }));
  const timelines: Timeline[] = pkg.timelines.map((t) => ({ ...t, id: tMap.get(t.id)!, tracks: t.tracks.map((tr) => ({ ...tr, objectId: oMap.get(tr.objectId) ?? tr.objectId })) }));
  const remapAction = (a: Action): Action => {
    if ("surfaceId" in a) return { ...a, surfaceId: sMap.get(a.surfaceId) ?? a.surfaceId } as Action;
    if ("timelineId" in a) return { ...a, timelineId: tMap.get(a.timelineId) ?? a.timelineId } as Action;
    return a;
  };
  const interactions: Interaction[] = pkg.interactions.map((r) => ({
    ...r,
    id: freshId(r.id, ruleIds),
    trigger: r.trigger.type === "click" || r.trigger.type === "hover" ? { ...r.trigger, target: oMap.get(r.trigger.target) ?? sMap.get(r.trigger.target) ?? r.trigger.target } : r.trigger,
    actions: r.actions.map(remapAction),
  }));
  return parseImmersiveSpace(pruneSpace({
    ...space,
    objects: [...space.objects, ...objects],
    surfaces: [...(space.surfaces ?? []), ...surfaces],
    interactions: [...(space.interactions ?? []), ...interactions],
    timelines: [...(space.timelines ?? []), ...timelines],
    state: { ...pkg.state, ...(space.state ?? {}) },
  }));
}

export function spacePackageFile(pkg: SpacePackage): File {
  const slug = pkg.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || pkg.kind;
  return new File([JSON.stringify(pkg)], `${slug}.kebu-space.json`, { type: "application/json" });
}
