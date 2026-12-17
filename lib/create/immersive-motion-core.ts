/** Shared, serializable motion primitives for editor and published renderer. */
export type MotionPose = { x: number; y: number; scale: number; rotation: number; opacity: number };
export type MotionKeyframe = { at: number; pose: Partial<MotionPose>; easing?: "linear" | "ease-in" | "ease-out" | "ease-in-out" };
export const identityPose: MotionPose = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
const clamp = (n: number) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
function ease(t: number, mode: MotionKeyframe["easing"]) {
  switch (mode) {
    case "ease-in": return t*t;
    case "ease-out": return 1-(1-t)*(1-t);
    case "ease-in-out": return t*t*(3-2*t);
    default: return t;
  }
}
export function sampleMotion(frames: readonly MotionKeyframe[], progress: number, reducedMotion = false): MotionPose {
  const keys = frames.filter(f => Number.isFinite(f.at)).map(f => ({...f, at: clamp(f.at)})).sort((a,b)=>a.at-b.at);
  if (!keys.length) return {...identityPose};
  let previous = {...identityPose};
  const poses = keys.map(k => {
    const pose = {...previous};
    for (const field of Object.keys(pose) as (keyof MotionPose)[]) {
      const value = k.pose[field];
      if (typeof value === "number" && Number.isFinite(value)) pose[field] = value;
    }
    pose.opacity = clamp(pose.opacity);
    previous = pose;
    return {...k, pose};
  });
  const p = reducedMotion ? 0 : clamp(progress);
  const right = poses.findIndex(k => k.at > p);
  if (right === 0) return poses[0].pose;
  if (right === -1) return poses[poses.length-1].pose;
  const a = poses[right-1], b = poses[right];
  const t = ease(clamp((p-a.at)/(b.at-a.at)), b.easing);
  const result = {...identityPose};
  for (const field of Object.keys(result) as (keyof MotionPose)[]) result[field] = a.pose[field]+(b.pose[field]-a.pose[field])*t;
  return result;
}
export function scrollProgress(scroll: number, start: number, end: number): number {
  if (![scroll,start,end].every(Number.isFinite) || end <= start) return 0;
  return clamp((scroll-start)/(end-start));
}
export function videoTime(progress: number, duration: number): number {
  return Number.isFinite(duration) && duration > 0 ? clamp(progress)*duration : 0;
}
