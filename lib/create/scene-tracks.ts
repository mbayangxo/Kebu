import { physicalMotion } from "./physical-motion";
import { easeProgress } from "./motion-core";
import { z } from "zod";

const percent = z.number().min(0).max(100);
/** Shared with `trigger.open` — same safety rule as a track's own `url`. */
const safeDestination = /^(?:https:\/\/|\/(?!\/)|#)[^\s\\]*$/i;
const frameSchema = z.object({
  at: percent,
  x: percent,
  y: percent,
  rotation: z.number().min(-720).max(720),
  scale: z.number().min(.1).max(4),
  opacity: percent,
  /** How much a track's mask has revealed (100 = fully shown). Interpolates
   * like every other field; only visible when the track has a `mask` shape.
   * Named separately from the track-level `reveal` (text entrance mode)
   * above, which is a different concept. Optional (defaults to 100, fully
   * shown, the same "legacy data" way x/y/scale/etc. already fall back to
   * the previous frame in `pose()`) so every frame saved — or authored in
   * code — before this field existed keeps rendering exactly as it did,
   * with no call site needing to change. */
  maskReveal: percent.optional(),
  /** An optional control point this frame's motion curves toward on its way
   * to the next frame's x/y — a authored, non-linear path instead of a
   * straight line. Absent = the existing straight-line behavior. */
  curve: z.object({ x: percent, y: percent }).optional(),
  ease: z.enum(["linear", "smooth", "in", "out", "hold","settle","bounce"]),
});
export const tracksSchema = z.array(z.object({
  /** A stable id so another track's trigger condition can reference this
   * layer across edits/reorders. Optional — a layer saved before conditions
   * existed simply can't be referenced as one until it is recreated. */
  id: z.string().max(64).optional(),
  kind: z.enum(["image","text","link"]),
  sticker:z.object({shape:z.enum(["pill","ticket","seal"]),fill:z.string().regex(/^#[0-9a-f]{6}$/i)}).optional(),
  reveal:z.enum(["words","letters"]).optional(),
  trigger: z.object({
    on:z.enum(["click","hover"]),
    goto:percent,
    /** A second action pair alongside the scene jump every trigger already does:
     * once the condition resolves (met, or an unconditional trigger), also
     * navigate here — e.g. a gated CTA that unlocks into a real destination,
     * not just a different scroll position. Hover triggers ignore it (a
     * pointer entering a layer should never navigate the page away). */
    open: z.string().max(500).refine(value => !value || safeDestination.test(value)).optional(),
    /** A condition: this trigger only acts on another layer's own trigger
     * being currently active/inactive. Met → use `goto`. Not met → jump to
     * `otherwise` if given (a real branch), or do nothing at all — locked —
     * if not (a guided, progressive-disclosure reveal). */
    requires: z.object({
      track: z.string().max(64),
      state: z.enum(["active","inactive"]),
      otherwise: percent.optional(),
    }).optional(),
  }).optional(),
  /** Reveals the layer through a shape, animated by each frame's `maskReveal`. */
  mask: z.object({ shape: z.enum(["circle","rect-left","rect-right","rect-up","rect-down","diamond"]) }).optional(),
  label: z.string().max(80),
  url: z.string().max(500).refine(value => !value || safeDestination.test(value)),
  frames: z.array(frameSchema).min(1).max(20).refine(fs => fs.every((f,i)=> !i || f.at>fs[i-1].at)),
}).refine(t=>(!t.trigger&&!t.mask)||t.kind!=="link","Links navigate directly.")
  .refine(t=>!t.trigger?.requires||t.trigger.requires.track!==t.id,"A trigger's condition cannot reference its own layer."))
  .max(8)
  .superRefine((tracks, ctx) => {
    tracks.forEach((t, i) => {
      const requires = t.trigger?.requires;
      if (requires && !tracks.some((o) => o.id === requires.track)) {
        ctx.addIssue({ code: "custom", message: "A trigger's condition must reference an existing layer.", path: [i, "trigger", "requires", "track"] });
      }
    });
  });

export type Track = z.infer<typeof tracksSchema>[number];
export type Frame = Track["frames"][number];

const FIELDS = ["x", "y", "scale", "rotation", "opacity", "maskReveal"] as const;
/** `pose()`'s actual result: every FIELDS member, `maskReveal` included, is
 * always a concrete number — only authored frames may leave it unset
 * (legacy data). */
export type PosedFrame = Frame & Record<(typeof FIELDS)[number], number>;
const DEFAULT_FRAME: PosedFrame = { at: 0, x: 50, y: 50, rotation: 0, scale: 1, opacity: 100, maskReveal: 100, ease: "linear" };

/** Quadratic Bézier through p0 (u=0), control (u=.5 strength) and p2 (u=1). */
function bezier(p0: number, control: number, p2: number, u: number): number {
  const v = 1 - u;
  return v * v * p0 + 2 * v * u * control + u * u * p2;
}

/**
 * Pose of a layer at scene progress `at` (0–100). The segment's curve comes from
 * the frame it starts on ("Motion to next frame"). A frame missing a property
 * (malformed or legacy data) inherits it from the previous frame, so one bad
 * field can't snap a layer back to the default.
 * With `reducedMotion`, the final composition is shown without interpolation.
 */
export function pose(frames: Frame[], at: number, reducedMotion = false): PosedFrame {
  at = Number.isFinite(at) ? Math.max(0, Math.min(100, at)) : 0;
  if (!frames.length) return { ...DEFAULT_FRAME, at };
  let previous: PosedFrame = DEFAULT_FRAME;
  // Every FIELDS key is a guaranteed number after the loop below (missing
  // ones are filled in from the previous frame, same as pre-existing data).
  const full = frames.map((f) => {
    // `curve` is a per-frame authored choice, not a numeric fallback field —
    // never let it leak in from a neighbor the way a missing x/y/etc. does.
    const next = { ...previous, ...f, curve: f.curve } as PosedFrame;
    for (const k of FIELDS) if (!Number.isFinite(next[k])) next[k] = previous[k];
    if (!next.ease) next.ease = "linear";
    previous = next;
    return next;
  });
  if (reducedMotion) return full[full.length - 1];
  const j = full.findIndex((f) => f.at >= at);
  if (j < 0) return full[full.length - 1];
  const b = full[j];
  if (!j || b.at === at) return b;
  const a = full[j - 1];
  const fraction = (at - a.at) / (b.at - a.at);
  const u = a.ease==="settle" || a.ease==="bounce"
    ? physicalMotion(a.ease,fraction) : easeProgress(fraction,a.ease);
  const mix = (key: (typeof FIELDS)[number]) => a[key] + (b[key] - a[key]) * u;
  const along = (key: "x" | "y") => a.curve ? bezier(a[key], a.curve[key], b[key], u) : mix(key);
  return { at, x: along("x"), y: along("y"), scale: mix("scale"), rotation: mix("rotation"), opacity: mix("opacity"), maskReveal: mix("maskReveal"), ease: a.ease };
}

export function splitTitle(label:string,mode:"words"|"letters"){
  if(mode==="words")return label.split(/(\s+)/u).filter(Boolean);
  if(typeof Intl.Segmenter!=="function")return [label];
  return Array.from(new Intl.Segmenter(undefined,{granularity:"grapheme"}).segment(label),s=>s.segment);
}

/**
 * Resolves what a trigger actually does right now, given which track index
 * (if any) is the shot's currently active one. No `requires` → always
 * `goto`. With `requires`: met → `goto`; not met → `otherwise` if given (a
 * real branch) or `null` (locked — the trigger does nothing at all).
 */
export function triggerTarget(tracks: Track[], trigger: NonNullable<Track["trigger"]>, activeIndex: number | null): number | null {
  const requires = trigger.requires;
  if (!requires) return trigger.goto;
  const refIndex = tracks.findIndex((t) => t.id === requires.track);
  const refActive = refIndex >= 0 && refIndex === activeIndex;
  const met = requires.state === "active" ? refActive : !refActive;
  if (met) return trigger.goto;
  return requires.otherwise ?? null;
}

export function retime(frames:Frame[],from:number,to:number){
 const i=frames.findIndex(f=>f.at===from);
 if(i<0||!Number.isFinite(to)||to<0||to>100||
   (i>0&&to<=frames[i-1].at)||(i+1<frames.length&&to>=frames[i+1].at))return frames;
 return frames.map((f,j)=>j===i?{...f,at:to}:f);
}

export type MaskShape = NonNullable<Track["mask"]>["shape"];

/** CSS clip-path for a track's mask at a given reveal percent (0 hidden, 100 fully shown). */
export function maskClipPath(shape: MaskShape, reveal: number): string {
  const r = Number.isFinite(reveal) ? Math.max(0, Math.min(100, reveal)) : 100;
  const hidden = 100 - r;
  switch (shape) {
    case "rect-left": return `inset(0 ${hidden}% 0 0)`;
    case "rect-right": return `inset(0 0 0 ${hidden}%)`;
    case "rect-up": return `inset(${hidden}% 0 0 0)`;
    case "rect-down": return `inset(0 0 ${hidden}% 0)`;
    case "diamond": {
      const h = r / 2;
      return `polygon(50% ${50 - h}%, ${50 + h}% 50%, 50% ${50 + h}%, ${50 - h}% 50%)`;
    }
    default: return `circle(${r}% at 50% 50%)`;
  }
}

export function stickerInk(hex:string){
 const values=[1,3,5].map(start=>parseInt(hex.slice(start,start+2),16)/255)
   .map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
 return values[0]*.2126+values[1]*.7152+values[2]*.0722>.179?"#000000":"#ffffff";
}
