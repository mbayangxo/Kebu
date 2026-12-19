import { easeProgress } from "./motion-core";
import { z } from "zod";

const percent = z.number().min(0).max(100);
const frameSchema = z.object({
  at: percent,
  x: percent,
  y: percent,
  rotation: z.number().min(-720).max(720),
  scale: z.number().min(.1).max(4),
  opacity: percent,
  ease: z.enum(["linear", "smooth", "in", "out", "hold"]),
});
export const tracksSchema = z.array(z.object({
  kind: z.enum(["image","text","link"]),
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
  const u = easeProgress((at - a.at) / (b.at - a.at), a.ease);
  const mix = (key: (typeof FIELDS)[number]) => a[key] + (b[key] - a[key]) * u;
  return { at, x: mix("x"), y: mix("y"), scale: mix("scale"), rotation: mix("rotation"), opacity: mix("opacity"), ease: a.ease };
}
