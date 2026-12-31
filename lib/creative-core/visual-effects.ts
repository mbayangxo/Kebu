import { z } from "zod";
import type { PropertyDescriptor } from "./registry";

/** Bounded built-in styles only: no arbitrary CSS, external masks or shader scripts. */
export const visualEffectProps = {
  // "torn" reuses the exact clip-path polygon lib/create/collage-video.ts already ships for
  // its torn-paper video frame shape — one torn-edge mask definition, not a second one.
  mask: z.enum(["none", "ellipse", "diamond", "arch", "torn"]).optional(),
  opacity: z.number().finite().min(0.1).max(1).optional(),
  blur: z.number().finite().min(0).max(20).optional(),
  brightness: z.number().finite().min(0.25).max(2).optional(),
  saturation: z.number().finite().min(0).max(2).optional(),
  shadow: z.enum(["none", "soft", "strong"]).optional(),
};
export const visualEffectProperties: readonly PropertyDescriptor[] = [
  { key: "mask", label: "Mask shape", control: "select", capability: "mask", overridable: true, group: "style", options: [
    { value: "none", label: "None" }, { value: "ellipse", label: "Ellipse" }, { value: "diamond", label: "Diamond" }, { value: "arch", label: "Arch" }, { value: "torn", label: "Torn paper" },
  ] },
  ...([["opacity", "Opacity (0.1–1)"], ["blur", "Blur (px)"], ["brightness", "Brightness (0.25–2)"], ["saturation", "Saturation (0–2)"]] as const).map(([key, label]) => ({ key, label, control: "number" as const, capability: "effects" as const, overridable: true, group: "style" as const })),
  { key: "shadow", label: "Shadow", control: "select", capability: "effects", overridable: true, group: "style", options: [{ value: "none", label: "None" }, { value: "soft", label: "Soft" }, { value: "strong", label: "Strong" }] },
];
export const visualEffectKeys = Object.keys(visualEffectProps);
/** Values reach here only after the native strict schema has validated the whole element. */
// Mirrors lib/create/collage-video.ts's collageVideoClip("torn") byte-for-byte — kept in sync
// deliberately (creative-core cannot import from lib/create; see import-boundary.test.ts) —
// so a visitor sees the identical torn edge whether it came from the legacy collage video
// frame or this native mask control.
//
// Owner complaint (2026-12-31, D80 follow-up): the previous polygon was a perfectly periodic
// sawtooth — every notch the same width and depth, evenly spaced on all four sides — which reads
// as machine-cut, not torn. Replaced with a genuinely irregular perimeter: non-uniform segment
// lengths and non-uniform notch depths per side (deterministically generated once via a seeded
// PRNG, not computed at render time — see the generator kept for reference in this round's own
// commit message — then baked in as a fixed constant, same as before).
const TORN_PAPER_CLIP_PATH =
  "polygon(0% 2%,9.7% 2.9%,19.4% 1.5%,32.7% 1.1%,48.8% 4.1%,60.2% 0.9%,77.4% 1%,89.9% 4.1%,100% 1.5%,97.8% 15.9%,99.1% 27.6%,99% 46%,97.9% 60.7%,98.6% 75.7%,99.2% 93%,97.4% 100%,86.2% 96.1%,71.1% 98.8%,57.2% 100%,42.5% 97.2%,26.9% 99.9%,17.2% 99.1%,2% 97.4%,0% 99.3%,2.1% 82.2%,0.6% 64.8%,0.9% 48.7%,2.1% 35.5%,0.6% 24.8%,0.5% 14.2%,3% 0%)";
export function visualEffectStyle(props: Record<string, unknown>) {
  return {
    clipPath: props.mask === "ellipse" ? "ellipse(50% 50% at 50% 50%)" : props.mask === "diamond" ? "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)" : props.mask === "arch" ? "inset(0 round 50% 50% 0 0)" : props.mask === "torn" ? TORN_PAPER_CLIP_PATH : "none",
    opacity: Number(props.opacity ?? 1),
    filter: `blur(${props.blur ?? 0}px) brightness(${props.brightness ?? 1}) saturate(${props.saturation ?? 1})`,
    boxShadow: props.shadow === "soft" ? "0 4px 16px #00000026" : props.shadow === "strong" ? "0 8px 24px #0000004d" : "none",
  };
}
