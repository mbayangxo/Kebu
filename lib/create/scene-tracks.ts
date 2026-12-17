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
  label: z.string().max(80),
  url: z.string().max(500).refine(value => !value || /^(?:https:\/\/|\/(?!\/)|#)[^\s\\]*$/i.test(value)),
  frames: z.array(frameSchema).min(1).max(20).refine(fs => fs.every((f,i)=> !i || f.at>fs[i-1].at)),
})).max(8);

export type Track = z.infer<typeof tracksSchema>[number];
export type Frame = Track["frames"][number];

export function pose(frames: Frame[], at: number): Frame {
  at = Number.isFinite(at) ? Math.max(0, Math.min(100, at)) : 0;
  if (!frames.length) return {at,x:50,y:50,rotation:0,scale:1,opacity:100,ease:"linear"};
  const j = frames.findIndex(f=>f.at>=at);
  if(j<0) return frames[frames.length-1];
  const b=frames[j];
  if(!j || b.at===at) return b;
  const a=frames[j-1];
  const t=(at-a.at)/(b.at-a.at);
  const u=a.ease==="smooth"?t*t*(3-2*t):a.ease==="hold"?0:
    a.ease==="in"?t*t:a.ease==="out"?1-(1-t)**2:t;
  const mix=(key:"x"|"y"|"scale"|"rotation"|"opacity")=>a[key]+(b[key]-a[key])*u;
  return {at,x:mix("x"),y:mix("y"),scale:mix("scale"),rotation:mix("rotation"),opacity:mix("opacity"),ease:a.ease};
}
