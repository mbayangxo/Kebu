/**
 * Native Video Studio motion: transitions and camera moves.
 *
 * One function, transitionEffect(), decides how a clip looks during a transition.
 * The editor preview and the browser export both call it, so what owners see while
 * editing is what they export. Before this, every non-cut transition kind rendered
 * as the same fade-in of the incoming clip, and the editor preview ignored
 * transitions entirely.
 *
 * The transition window sits on the cut between `from` and `to` (to.startMs):
 * - fade      dips through black: the outgoing clip fades out over the last half,
 *             the incoming fades in over the first half.
 * - dissolve  crossfades the incoming clip in over the window. Where the clips
 *             overlap on the timeline, the outgoing clip is still drawn beneath.
 * - slide     pushes the incoming clip in from the right while the outgoing clip
 *             moves out to the left.
 * - cut       no effect.
 */
import { newCompositionId, studioCompositionSchema, type CompositionClip, type StudioComposition } from "@/lib/studio/composition";
import { easeProgress } from "@/lib/create/motion-core";

export type TransitionKind = StudioComposition["transitions"][number]["kind"];
export type TransitionEffect = { opacity: number; offsetX: number };
const NONE: TransitionEffect = { opacity: 1, offsetX: 0 };

/** offsetX is a fraction of the frame width (−1 … 1), so it works at any preview size. */
export function transitionEffect(c: StudioComposition, clip: CompositionClip, timeMs: number): TransitionEffect {
  let opacity = 1, offsetX = 0;
  for (const t of c.transitions) {
    if (t.kind === "cut" || t.durationMs <= 0 || (t.toClipId !== clip.id && t.fromClipId !== clip.id)) continue;
    const to = c.clips.find((x) => x.id === t.toClipId);
    const from = c.clips.find((x) => x.id === t.fromClipId);
    if (!to || !from) continue;
    const d = t.durationMs, cut = to.startMs;
    const incoming = t.toClipId === clip.id;
    if (t.kind === "fade") {
      const half = d / 2;
      if (incoming && timeMs >= cut && timeMs < cut + half) opacity *= easeProgress((timeMs - cut) / half, "smooth");
      if (!incoming) {
        const end = from.startMs + from.durationMs;
        if (timeMs > end - half && timeMs <= end) opacity *= easeProgress((end - timeMs) / half, "smooth");
      }
    } else if (t.kind === "dissolve") {
      if (incoming && timeMs >= cut && timeMs < cut + d) opacity *= easeProgress((timeMs - cut) / d, "smooth");
    } else if (t.kind === "slide") {
      if (timeMs >= cut && timeMs < cut + d) {
        const u = easeProgress((timeMs - cut) / d, "smooth");
        offsetX += incoming ? 1 - u : -u;
      }
    }
  }
  return opacity === 1 && offsetX === 0 ? NONE : { opacity: Math.max(0, Math.min(1, opacity)), offsetX };
}

/** Sets or replaces the transition into the next clip on the same track. */
export function setTransitionToNext(
  c: StudioComposition,
  clipId: string,
  kind: TransitionKind,
  durationMs: number,
): StudioComposition | { error: string } {
  const clip = c.clips.find((x) => x.id === clipId);
  if (!clip) return { error: "Clip not found." };
  const next = c.clips
    .filter((x) => x.trackId === clip.trackId && x.id !== clip.id && x.startMs >= clip.startMs)
    .sort((a, b) => a.startMs - b.startMs)[0];
  if (!next) return { error: "Add a clip after this one on the same track to transition into it." };
  const d = Math.round(Math.max(0, Math.min(5000, durationMs)));
  const shortest = Math.min(clip.durationMs, next.durationMs);
  if (kind !== "cut" && d > shortest) return { error: `Transition is longer than the shorter clip (${shortest} ms). Shorten it.` };
  const others = c.transitions.filter((t) => !(t.fromClipId === clip.id && t.toClipId === next.id));
  const transitions = kind === "cut" ? others : [...others, { id: newCompositionId("tx"), fromClipId: clip.id, toClipId: next.id, kind, durationMs: d }];
  return studioCompositionSchema.parse({ ...c, transitions: transitions.slice(0, 200) });
}

export const CAMERA_MOVES = ["push_in", "pull_out", "pan_left", "pan_right", "rise", "drift"] as const;
export type CameraMove = (typeof CAMERA_MOVES)[number];
export const CAMERA_MOVE_LABELS: Record<CameraMove, string> = {
  push_in: "Push in", pull_out: "Pull out", pan_left: "Pan left", pan_right: "Pan right", rise: "Rise", drift: "Drift",
};

/**
 * Bakes a camera move onto a clip as ordinary x/y/scale keyframes (start and end
 * of the clip), replacing earlier x/y/scale keyframes on that clip. They stay
 * editable in the keyframe tools afterwards. `strength` is 0–1.
 */
export function applyCameraMove(
  c: StudioComposition,
  clipId: string,
  move: CameraMove | "none",
  strength = 0.5,
): StudioComposition | { error: string } {
  const clip = c.clips.find((x) => x.id === clipId);
  if (!clip) return { error: "Clip not found." };
  const s = Math.max(0, Math.min(1, Number.isFinite(strength) ? strength : 0.5));
  const kept = c.keyframes.filter((k) => !(k.clipId === clipId && (k.property === "x" || k.property === "y" || k.property === "scale")));
  if (move === "none") return studioCompositionSchema.parse({ ...c, keyframes: kept });
  const zoom = 1 + 0.3 * s;               // up to 30% zoom
  const travel = 0.12 * s;                // up to 12% of the frame
  const base = { x: clip.x, y: clip.y, scale: clip.scale };
  const plan: Record<CameraMove, [typeof base, typeof base]> = {
    push_in: [base, { ...base, scale: base.scale * zoom }],
    pull_out: [{ ...base, scale: base.scale * zoom }, base],
    // Panning reveals edges unless the frame is enlarged enough to cover the travel.
    pan_left: [{ ...base, scale: base.scale * (1 + 2 * travel), x: base.x + c.width * travel }, { ...base, scale: base.scale * (1 + 2 * travel), x: base.x - c.width * travel }],
    pan_right: [{ ...base, scale: base.scale * (1 + 2 * travel), x: base.x - c.width * travel }, { ...base, scale: base.scale * (1 + 2 * travel), x: base.x + c.width * travel }],
    rise: [{ ...base, scale: base.scale * (1 + 2 * travel), y: base.y + c.height * travel }, { ...base, scale: base.scale * (1 + 2 * travel), y: base.y - c.height * travel }],
    drift: [{ ...base, scale: base.scale * (1 + travel), x: base.x - c.width * travel * 0.4 }, { ...base, scale: base.scale * (1 + travel * 1.6), x: base.x + c.width * travel * 0.4 }],
  };
  const [a, b] = plan[move];
  const end = Math.max(1, clip.durationMs - 1);
  const rows = (["x", "y", "scale"] as const).flatMap((property) => [
    { id: newCompositionId("kf"), clipId, property, timeMs: 0, value: a[property], easing: "linear" as const },
    { id: newCompositionId("kf"), clipId, property, timeMs: end, value: b[property], easing: "ease_in_out" as const },
  ]);
  if (kept.length + rows.length > 2000) return { error: "This video has too many keyframes. Remove some first." };
  return studioCompositionSchema.parse({ ...c, keyframes: [...kept, ...rows] });
}
