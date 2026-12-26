import { z } from "zod";
import { compositionClipSchema, keyframeSchema, type StudioComposition } from "@/lib/studio/composition";
import { upsertKeyframe } from "@/lib/studio/keyframes";

const frame = keyframeSchema.omit({ id: true, clipId: true }).extend({
  easing: keyframeSchema.shape.easing.unwrap(),
}).strict();
export const timelinePatch = z.object({ frames: z.array(frame).min(1).max(16) }).strict();
export const timelineState = z.object({
  base: compositionClipSchema.pick({
    durationMs: true, x: true, y: true, scale: true, opacity: true, rotation: true, volume: true,
  }).strict(),
  frames: z.array(frame).max(64),
}).strict();
export type TimelineState = z.infer<typeof timelineState>;

export function timelineContext(comp: StudioComposition, id: string): TimelineState {
  const clip = comp.clips.find(c => c.id === id)!;
  const { durationMs, x, y, scale, opacity, rotation, volume } = clip;
  return {
    base: { durationMs, x, y, scale, opacity, rotation, volume },
    frames: comp.keyframes.filter(k => k.clipId === id).slice(0, 64)
      .map(({ property, timeMs, value, easing }) => ({ property, timeMs, value, easing })),
  };
}

export function suggestFrames(state: TimelineState, patch: z.infer<typeof timelinePatch>) {
  const seen = new Set<string>();
  for (const f of patch.frames) {
    const key = f.property + "/" + f.timeMs;
    const range = compositionClipSchema.shape[f.property];
    if (seen.has(key) || f.timeMs > state.base.durationMs || !range.safeParse(f.value).success) {
      return { ok: false as const, error: "Duplicate or out-of-range keyframe. Try a different motion." };
    }
    seen.add(key);
  }
  return { ok: true as const, state: { ...state, frames: patch.frames } };
}

export function mergeTimeline(comp: StudioComposition, id: string, input: unknown) {
  const clip = comp.clips.find(c => c.id === id);
  if (!clip || !comp.tracks.some(t => t.id === clip.trackId && !t.locked)) return { error: "Select an unlocked clip." };
  const patch = timelinePatch.safeParse(input);
  if (!patch.success) return { error: "Invalid keyframe suggestion." };
  const result = suggestFrames(timelineContext(comp, id), patch.data);
  if (!result.ok) return { error: result.error };
  let next = comp;
  for (const f of result.state.frames) {
    if (next.keyframes.length >= 2000 && !next.keyframes.some(k =>
      k.clipId === id && k.timeMs === f.timeMs && k.property === f.property)) {
      return { error: "This edit exceeds the 2,000 keyframe limit." };
    }
    const updated = upsertKeyframe(next, { ...f, clipId: id });
    if ("error" in updated) return updated;
    next = updated;
  }
  return next;
}
