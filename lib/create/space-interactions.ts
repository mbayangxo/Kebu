import { z } from "zod";

/**
 * Interactive media surfaces, interaction rules and timelines for KEBU 3D
 * spaces — the no-code layer on top of lib/create/immersive-space.ts.
 *
 *  - Surfaces put images, videos or a playlist of items on any object that
 *    has a screen (television, phone, laptop, billboard, cinema screen, frame).
 *  - Interactions are "when TRIGGER, if CONDITIONS, do ACTIONS" rules.
 *  - Timelines keyframe object transforms; they play on time, follow the
 *    page scroll or the current chapter, and can drive video playback.
 *
 * Everything here is plain data plus pure functions (`dispatch`,
 * `sampleTimeline`), so the same rules run in the visitor's browser, in the
 * Builder preview and in tests.
 */

export const SCREEN_OBJECT_TYPES = ["television", "phone", "laptop", "billboard", "cinema-screen", "frame"] as const;
export type ScreenObjectType = (typeof SCREEN_OBJECT_TYPES)[number];

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/i);
const httpsOrPath = z.string().max(2048).refine((u) => u.startsWith("https://") || u.startsWith("/") || u.startsWith("data:image/"), "Use an https link or a site path");

export const surfaceItemSchema = z.object({
  src: httpsOrPath,
  /** Video file (mp4/webm) shown instead of the image when present. */
  videoSrc: httpsOrPath.optional(),
  title: z.string().max(120).optional(),
  body: z.string().max(400).optional(),
  href: httpsOrPath.optional(),
});
export type SurfaceItem = z.infer<typeof surfaceItemSchema>;

export const surfaceSchema = z.object({
  id,
  /** The object whose screen shows this surface. */
  objectId: id,
  items: z.array(surfaceItemSchema).min(1).max(60),
  fit: z.enum(["cover", "contain"]).default("cover"),
  /** Visual treatment on the glass. */
  look: z.enum(["clean", "crt", "led"]).default("clean"),
  playback: z.object({
    autoplay: z.boolean().default(true),
    loop: z.boolean().default(true),
    muted: z.boolean().default(true),
    /** Video time follows: its own clock, the page scroll, or a timeline. */
    sync: z.enum(["none", "scroll", "timeline"]).default("none"),
    timelineId: id.optional(),
  }).default({ autoplay: true, loop: true, muted: true, sync: "none" }),
});
export type Surface = z.infer<typeof surfaceSchema>;

const target = z.string().max(48);
export const triggerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("click"), target }),
  z.object({ type: z.literal("hover"), target }),
  z.object({ type: z.literal("chapter-enter"), target }),
  z.object({ type: z.literal("key"), key: z.string().min(1).max(12) }),
  z.object({ type: z.literal("scroll-past"), at: z.number().min(0).max(1) }),
  z.object({ type: z.literal("timer"), every: z.number().min(0.5).max(600) }),
  z.object({ type: z.literal("load") }),
]);
export type Trigger = z.infer<typeof triggerSchema>;

export const conditionSchema = z.object({
  key: z.string().min(1).max(32),
  op: z.enum(["equals", "not-equals"]),
  value: z.union([z.string().max(64), z.number(), z.boolean()]),
});

export const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("go-to-chapter"), stopId: z.string().max(32) }),
  z.object({ type: z.literal("next-item"), surfaceId: id }),
  z.object({ type: z.literal("previous-item"), surfaceId: id }),
  z.object({ type: z.literal("set-item"), surfaceId: id, index: z.number().int().min(0).max(59) }),
  z.object({ type: z.literal("play"), surfaceId: id }),
  z.object({ type: z.literal("pause"), surfaceId: id }),
  z.object({ type: z.literal("toggle-play"), surfaceId: id }),
  z.object({ type: z.literal("toggle-power"), surfaceId: id }),
  z.object({ type: z.literal("play-timeline"), timelineId: id }),
  z.object({ type: z.literal("reverse-timeline"), timelineId: id }),
  z.object({ type: z.literal("set-state"), key: z.string().min(1).max(32), value: z.union([z.string().max(64), z.number(), z.boolean()]) }),
  z.object({ type: z.literal("toggle-state"), key: z.string().min(1).max(32) }),
  z.object({ type: z.literal("open-link"), href: httpsOrPath }),
  /**
   * Walk/click through into a DIFFERENT saved `ImmersiveSpace` environment —
   * a real portal, not a page navigation. `spaceId` is whatever the host
   * resolves environments by (a saved space's own id/slug); this module
   * stays data-only and never resolves it itself, the same way `open-link`
   * never performs the navigation itself. `stopId` is a chapter id *in the
   * target space* (unvalidated here — it belongs to a document this one
   * doesn't have), falling back to the target's first stop.
   */
  z.object({ type: z.literal("enter-portal"), spaceId: z.string().min(1).max(80), stopId: z.string().max(32).optional() }),
  /**
   * Opens a real 2D overlay — a form, a generated per-visitor document, a
   * checkout, anything a business workflow needs — hosted alongside the 3D
   * scene (ledger D26/D27's structural blocker). `panelId` is whatever the
   * host resolves panels by; this module stays data-only and never
   * renders anything itself, the same way `open-link`/`enter-portal` never
   * perform their own effect. Generic on purpose: a kiosk/counter object
   * wired to this is not K-Direction's ticket counter specifically — any
   * business's 3D environment can host any form or document this way.
   */
  z.object({ type: z.literal("open-panel"), panelId: z.string().min(1).max(80) }),
]);
export type Action = z.infer<typeof actionSchema>;

export const interactionSchema = z.object({
  id,
  name: z.string().max(60).optional(),
  trigger: triggerSchema,
  conditions: z.array(conditionSchema).max(6).default([]),
  actions: z.array(actionSchema).min(1).max(8),
});
export type Interaction = z.infer<typeof interactionSchema>;

export const TIMELINE_PROPERTIES = ["x", "y", "z", "rotationY", "scale"] as const;
export const timelineSchema = z.object({
  id,
  name: z.string().max(60).optional(),
  duration: z.number().min(0.2).max(120),
  /** How the playhead moves: on its own clock, with page scroll, or per chapter. */
  drive: z.enum(["time", "scroll", "chapter"]).default("time"),
  loop: z.boolean().default(false),
  autoplay: z.boolean().default(false),
  tracks: z.array(z.object({
    objectId: id,
    property: z.enum(TIMELINE_PROPERTIES),
    keys: z.array(z.object({ t: z.number().min(0), value: z.number().finite(), ease: z.enum(["linear", "in-out", "out", "step"]).default("in-out") })).min(1).max(40),
  })).max(40),
});
export type Timeline = z.infer<typeof timelineSchema>;

export const interactivityFieldsSchema = z.object({
  surfaces: z.array(surfaceSchema).max(24).default([]),
  interactions: z.array(interactionSchema).max(60).default([]),
  timelines: z.array(timelineSchema).max(20).default([]),
  /** Named values rules can read and write (power, a mode, a counter…). */
  state: z.record(z.string().max(32), z.union([z.string().max(64), z.number(), z.boolean()])).default({}),
});
export type Interactivity = z.infer<typeof interactivityFieldsSchema>;

/* ---------------- runtime (pure) ---------------- */

export type SurfaceState = { index: number; playing: boolean; on: boolean };
export type RuntimeState = {
  stop: number;
  vars: Record<string, string | number | boolean>;
  surfaces: Record<string, SurfaceState>;
  /** Timeline playheads: direction 1 forward, -1 reverse, 0 stopped. */
  timelines: Record<string, { time: number; direction: 1 | -1 | 0 }>;
};

export type Effect = { type: "open-link"; href: string } | { type: "chapter"; index: number } | { type: "portal"; spaceId: string; stopId?: string } | { type: "panel"; panelId: string };

export function initialRuntime(i: Interactivity, stops: { id: string }[]): RuntimeState {
  return {
    stop: 0,
    vars: { ...i.state },
    surfaces: Object.fromEntries(i.surfaces.map((s) => [s.id, { index: 0, playing: s.playback.autoplay, on: true }])),
    timelines: Object.fromEntries(i.timelines.map((t) => [t.id, { time: 0, direction: t.autoplay && t.drive === "time" ? 1 : 0 }])),
  };
  void stops;
}

export type RuntimeEvent =
  | { type: "click"; target: string }
  | { type: "hover"; target: string }
  | { type: "chapter-enter"; stopId: string }
  | { type: "key"; key: string }
  | { type: "scroll"; from: number; to: number }
  | { type: "timer"; elapsed: number; previous: number }
  | { type: "load" };

function matches(t: Trigger, e: RuntimeEvent): boolean {
  switch (t.type) {
    case "click": return e.type === "click" && e.target === t.target;
    case "hover": return e.type === "hover" && e.target === t.target;
    case "chapter-enter": return e.type === "chapter-enter" && e.stopId === t.target;
    case "key": return e.type === "key" && e.key.toLowerCase() === t.key.toLowerCase();
    case "scroll-past": return e.type === "scroll" && e.from < t.at && e.to >= t.at;
    case "timer": return e.type === "timer" && Math.floor(e.elapsed / t.every) > Math.floor(e.previous / t.every);
    case "load": return e.type === "load";
  }
}

const passes = (conds: Interaction["conditions"], vars: RuntimeState["vars"]) =>
  conds.every((c) => (c.op === "equals" ? vars[c.key] === c.value : vars[c.key] !== c.value));

/**
 * Run one event through every rule. Rules run in order; each sees the state
 * left by the previous one. Returns the new state and side effects the host
 * must perform (navigation, chapter change).
 */
export function dispatch(
  i: Interactivity,
  stops: { id: string }[],
  state: RuntimeState,
  event: RuntimeEvent,
): { state: RuntimeState; effects: Effect[] } {
  let s: RuntimeState = { ...state, vars: { ...state.vars }, surfaces: { ...state.surfaces }, timelines: { ...state.timelines } };
  const effects: Effect[] = [];
  for (const rule of i.interactions) {
    if (!matches(rule.trigger, event) || !passes(rule.conditions, s.vars)) continue;
    for (const a of rule.actions) s = apply(i, stops, s, a, effects);
  }
  return { state: s, effects };
}

function apply(i: Interactivity, stops: { id: string }[], s: RuntimeState, a: Action, effects: Effect[]): RuntimeState {
  const surf = (sid: string) => i.surfaces.find((x) => x.id === sid);
  const setSurface = (sid: string, patch: Partial<SurfaceState>) => {
    const cur = s.surfaces[sid];
    if (!cur) return s;
    return { ...s, surfaces: { ...s.surfaces, [sid]: { ...cur, ...patch } } };
  };
  switch (a.type) {
    case "go-to-chapter": {
      const index = stops.findIndex((x) => x.id === a.stopId);
      if (index < 0) return s;
      effects.push({ type: "chapter", index });
      return { ...s, stop: index };
    }
    case "next-item":
    case "previous-item": {
      const def = surf(a.surfaceId), cur = s.surfaces[a.surfaceId];
      if (!def || !cur) return s;
      const n = def.items.length, d = a.type === "next-item" ? 1 : -1;
      return setSurface(a.surfaceId, { index: (((cur.index + d) % n) + n) % n, on: true });
    }
    case "set-item": {
      const def = surf(a.surfaceId);
      if (!def) return s;
      return setSurface(a.surfaceId, { index: Math.min(a.index, def.items.length - 1), on: true });
    }
    case "play": return setSurface(a.surfaceId, { playing: true });
    case "pause": return setSurface(a.surfaceId, { playing: false });
    case "toggle-play": return setSurface(a.surfaceId, { playing: !s.surfaces[a.surfaceId]?.playing });
    case "toggle-power": return setSurface(a.surfaceId, { on: !s.surfaces[a.surfaceId]?.on });
    case "play-timeline":
    case "reverse-timeline": {
      const cur = s.timelines[a.timelineId];
      if (!cur) return s;
      return { ...s, timelines: { ...s.timelines, [a.timelineId]: { ...cur, direction: a.type === "play-timeline" ? 1 : -1 } } };
    }
    case "set-state": return { ...s, vars: { ...s.vars, [a.key]: a.value } };
    case "toggle-state": return { ...s, vars: { ...s.vars, [a.key]: !s.vars[a.key] } };
    case "open-link": effects.push({ type: "open-link", href: a.href }); return s;
    case "enter-portal": effects.push({ type: "portal", spaceId: a.spaceId, stopId: a.stopId }); return s;
    case "open-panel": effects.push({ type: "panel", panelId: a.panelId }); return s;
  }
}

/** Every object/surface id a space's own click rules target — what the host should mark clickable (ImmersiveSpaceStage's `interactiveIds`) so a portal (or any other click rule) is actually reachable. */
export function clickTargetsOf(i: Interactivity): string[] {
  const targets = i.interactions
    .map((r) => r.trigger)
    .filter((t): t is Extract<Trigger, { type: "click" }> => t.type === "click")
    .map((t) => t.target);
  return [...new Set(targets)];
}

/** A portal traversal's real duration (ms): deliberately short — a blink, not a cutscene. */
export const PORTAL_TRANSITION_MS = 700;

/**
 * The portal overlay's opacity over elapsed time (0 = see-through, 1 =
 * fully opaque): ramps up to fully opaque exactly at the midpoint — the
 * moment the host should actually swap the active space, hidden behind the
 * overlay so the swap itself is invisible — then ramps back down. Pure and
 * generic: any host wiring a portal effect uses the same real timing, not a
 * one-off per site.
 */
export function portalOverlayOpacity(elapsedMs: number, totalMs: number = PORTAL_TRANSITION_MS): number {
  const half = Math.max(1, totalMs / 2);
  const clamped = Math.max(0, Math.min(totalMs, elapsedMs));
  return clamped <= half ? clamped / half : 1 - (clamped - half) / half;
}

/** Advance time-driven timelines by dt seconds (stopping or looping at the ends). */
export function advanceTimelines(i: Interactivity, s: RuntimeState, dt: number): RuntimeState {
  let changed = false;
  const timelines = { ...s.timelines };
  for (const t of i.timelines) {
    const cur = timelines[t.id];
    if (!cur || cur.direction === 0 || t.drive !== "time") continue;
    let time = cur.time + dt * cur.direction;
    let direction: 1 | -1 | 0 = cur.direction;
    if (time > t.duration) { if (t.loop) time %= t.duration; else { time = t.duration; direction = 0; } }
    if (time < 0) { if (t.loop) time = t.duration + (time % t.duration); else { time = 0; direction = 0; } }
    timelines[t.id] = { time, direction };
    changed = true;
  }
  return changed ? { ...s, timelines } : s;
}

const ease = (k: "linear" | "in-out" | "out" | "step", x: number) =>
  k === "linear" ? x : k === "out" ? 1 - (1 - x) * (1 - x) : k === "step" ? (x < 1 ? 0 : 1) : x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;

/** Value of each animated property at a time, per object: { objectId: { x: 1.2, rotationY: 30 } }. */
export function sampleTimeline(t: Timeline, time: number): Record<string, Partial<Record<(typeof TIMELINE_PROPERTIES)[number], number>>> {
  const out: Record<string, Partial<Record<(typeof TIMELINE_PROPERTIES)[number], number>>> = {};
  for (const track of t.tracks) {
    const keys = [...track.keys].sort((a, b) => a.t - b.t);
    let v: number;
    if (time <= keys[0]!.t) v = keys[0]!.value;
    else if (time >= keys[keys.length - 1]!.t) v = keys[keys.length - 1]!.value;
    else {
      const k = keys.findIndex((x) => x.t > time);
      const a = keys[k - 1]!, b = keys[k]!;
      v = a.value + (b.value - a.value) * ease(b.ease, (time - a.t) / (b.t - a.t));
    }
    (out[track.objectId] ??= {})[track.property] = v;
  }
  return out;
}

/** Problems an author should fix: dangling ids between rules, surfaces, timelines and the scene. */
export function lintInteractivity(i: Interactivity, ctx: { objectIds: Set<string>; screenObjectIds: Set<string>; stopIds: Set<string> }): string[] {
  const issues: string[] = [];
  const surfaces = new Set(i.surfaces.map((s) => s.id));
  const timelines = new Set(i.timelines.map((t) => t.id));
  for (const s of i.surfaces) if (!ctx.screenObjectIds.has(s.objectId)) issues.push(`Surface “${s.id}” is on “${s.objectId}”, which has no screen.`);
  for (const t of i.timelines) for (const tr of t.tracks) if (!ctx.objectIds.has(tr.objectId)) issues.push(`Timeline “${t.id}” animates “${tr.objectId}”, which is not in the space.`);
  for (const r of i.interactions) {
    const tg = r.trigger;
    if ((tg.type === "click" || tg.type === "hover") && !ctx.objectIds.has(tg.target) && !surfaces.has(tg.target)) issues.push(`Rule “${r.id}” listens to “${tg.target}”, which doesn't exist.`);
    if (tg.type === "chapter-enter" && !ctx.stopIds.has(tg.target)) issues.push(`Rule “${r.id}” waits for chapter “${tg.target}”, which doesn't exist.`);
    for (const a of r.actions) {
      if ("surfaceId" in a && !surfaces.has(a.surfaceId)) issues.push(`Rule “${r.id}” controls surface “${a.surfaceId}”, which doesn't exist.`);
      if ("timelineId" in a && !timelines.has(a.timelineId)) issues.push(`Rule “${r.id}” plays timeline “${a.timelineId}”, which doesn't exist.`);
      if (a.type === "go-to-chapter" && !ctx.stopIds.has(a.stopId)) issues.push(`Rule “${r.id}” goes to chapter “${a.stopId}”, which doesn't exist.`);
    }
  }
  return issues;
}

/**
 * After an object, surface, timeline or chapter is deleted: drop whatever
 * pointed at it (surfaces on missing objects, tracks, actions, rules left
 * with nothing to do) so the space stays valid instead of refusing the edit.
 */
export function pruneInteractivity(i: Interactivity, ctx: { objectIds: Set<string>; screenObjectIds: Set<string>; stopIds: Set<string> }): Interactivity {
  const surfaces = i.surfaces.filter((s) => ctx.screenObjectIds.has(s.objectId));
  const surfaceIds = new Set(surfaces.map((s) => s.id));
  const timelines = i.timelines.map((t) => ({ ...t, tracks: t.tracks.filter((tr) => ctx.objectIds.has(tr.objectId)) }));
  const timelineIds = new Set(timelines.map((t) => t.id));
  const interactions = i.interactions
    .filter((r) => {
      const tg = r.trigger;
      if (tg.type === "click" || tg.type === "hover") return ctx.objectIds.has(tg.target) || surfaceIds.has(tg.target);
      if (tg.type === "chapter-enter") return ctx.stopIds.has(tg.target);
      return true;
    })
    .map((r) => ({
      ...r,
      actions: r.actions.filter((a) =>
        !("surfaceId" in a && !surfaceIds.has(a.surfaceId)) &&
        !("timelineId" in a && !timelineIds.has(a.timelineId)) &&
        !(a.type === "go-to-chapter" && !ctx.stopIds.has(a.stopId))),
    }))
    .filter((r) => r.actions.length > 0);
  return {
    ...i,
    surfaces: surfaces.map((s) => (s.playback.timelineId && !timelineIds.has(s.playback.timelineId) ? { ...s, playback: { ...s.playback, sync: "none", timelineId: undefined } } : s)),
    timelines,
    interactions,
  };
}
