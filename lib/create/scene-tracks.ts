import { physicalMotion } from "./physical-motion";
import { easeProgress } from "./motion-core";
import { z } from "zod";

const percent = z.number().min(0).max(100);
const frameSchema = z.object({
  at: percent,
  bend: z.number().min(-100).max(100).optional(),
  x: percent,
  y: percent,
  rotation: z.number().min(-720).max(720),
  scale: z.number().min(.1).max(4),
  opacity: percent,
  ease: z.enum(["linear", "smooth", "in", "out", "hold","settle","bounce"]),
});
export const tracksSchema = z.array(z.object({
  kind: z.enum(["image","text","link"]),
  sticker:z.object({shape:z.enum(["pill","ticket","seal"]),fill:z.string().regex(/^#[0-9a-f]{6}$/i)}).optional(),
  reveal:z.enum(["words","letters"]).optional(),
  trigger: z.object({on:z.enum(["click","hover"]),goto:percent}).optional(),
  label: z.string().max(80),
  url: z.string().max(500).refine(value => !value || /^(?:https:\/\/|\/(?!\/)|#)[^\s\\]*$/i.test(value)),
  frames: z.array(frameSchema).min(1).max(20).refine(fs => fs.every((f,i)=> !i || f.at>fs[i-1].at)),
}).refine(t=>!t.trigger||t.kind!=="link","Links navigate directly.")).max(8);

export type Track = z.infer<typeof tracksSchema>[number];
export type Frame = Track["frames"][number];

const FIELDS = ["x", "y", "scale", "rotation", "opacity"] as const;
const DEFAULT_FRAME: Frame = { at: 0, x: 50, y: 50, rotation: 0, scale: 1, opacity: 100, ease: "linear" };

/**
 * Pose of a layer at scene progress `at` (0–100). The segment's curve comes from
 * the frame it starts on ("Motion to next frame"). A frame missing a property
 * (malformed or legacy data) inherits it from the previous frame, so one bad
 * field can't snap a layer back to the default.
 * With `reducedMotion`, the final composition is shown without interpolation.
 */
export function pose(frames: Frame[], at: number, reducedMotion = false): Frame {
  at = Number.isFinite(at) ? Math.max(0, Math.min(100, at)) : 0;
  if (!frames.length) return { ...DEFAULT_FRAME, at };
  let previous: Frame = DEFAULT_FRAME;
  const full = frames.map((f) => {
    const next = { ...previous, ...f } as Frame;
    for (const k of FIELDS) if (!Number.isFinite(next[k])) next[k] = previous[k];
    if (f.bend === undefined) delete next.bend;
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
  // Offset the midpoint perpendicular to the segment in canvas coordinates.
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const offset = length ? (a.bend ?? 0) * 4 * u * (1 - u) / length : 0;
  const x = mix("x") - (b.y - a.y) * offset;
  const y = mix("y") + (b.x - a.x) * offset;
  return { at, x, y, scale: mix("scale"), rotation: mix("rotation"), opacity: mix("opacity"), ease: a.ease };
}

export function splitTitle(label:string,mode:"words"|"letters"){
  if(mode==="words")return label.split(/(\s+)/u).filter(Boolean);
  if(typeof Intl.Segmenter!=="function")return [label];
  return Array.from(new Intl.Segmenter(undefined,{granularity:"grapheme"}).segment(label),s=>s.segment);
}

export function retime(frames:Frame[],from:number,to:number){
 const i=frames.findIndex(f=>f.at===from);
 if(i<0||!Number.isFinite(to)||to<0||to>100||
   (i>0&&to<=frames[i-1].at)||(i+1<frames.length&&to>=frames[i+1].at))return frames;
 return frames.map((f,j)=>j===i?{...f,at:to}:f);
}

export function stickerInk(hex:string){
 const values=[1,3,5].map(start=>parseInt(hex.slice(start,start+2),16)/255)
   .map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
 return values[0]*.2126+values[1]*.7152+values[2]*.0722>.179?"#000000":"#ffffff";
}
