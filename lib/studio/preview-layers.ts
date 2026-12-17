/**
 * Which picture clips are on screen at a time, in what order and how they look.
 *
 * Shared by the editor preview and the browser export (composition-browser-export),
 * so overlapping clips, overlays and transitions stack and blend the same way in
 * both. The editor used to show only the first clip on the main video track, so
 * overlays, image clips and the outgoing side of an overlapping dissolve were
 * missing from the preview.
 */
import type { CompositionClip, StudioComposition } from "@/lib/studio/composition";
import { clipTransformAtTime } from "@/lib/studio/keyframes";
import { transitionEffect } from "@/lib/studio/video-motion";

export type VisualLayer = {
  clip: CompositionClip;
  media: "video" | "image" | "design";
  /** Final opacity after keyframes, fades and transitions (0–1). */
  opacity: number;
  /** Offset in composition pixels (keyframes + transition push). */
  x: number;
  y: number;
  scale: number;
  rotation: number;
};

function mediaKind(c: StudioComposition, clip: CompositionClip): VisualLayer["media"] | null {
  if (clip.designLayer) return "design";
  const asset = c.assets.find((a) => a.url === clip.sourceUrl);
  if (asset?.kind === "video" || asset?.kind === "image") return asset.kind;
  return null;
}

/** Active clips that draw pictures, bottom to top: track order first, then start time. */
export function activeClipsInDrawOrder(c: StudioComposition, timeMs: number): CompositionClip[] {
  const tracks = [...c.tracks].sort((a, b) => a.order - b.order);
  const solo = tracks.some((t) => t.solo);
  const order = new Map(tracks.map((t, i) => [t.id, i]));
  return c.clips
    .filter((clip) => timeMs >= clip.startMs && timeMs < clip.startMs + clip.durationMs)
    .filter((clip) => {
      const track = tracks.find((t) => t.id === clip.trackId);
      return Boolean(track && !track.muted && (!solo || track.solo));
    })
    .map((clip, index) => ({ clip, index }))
    // Later-starting clips draw above earlier ones on the same track, so an incoming
    // dissolve sits over the outgoing clip. The original index keeps ties stable.
    .sort((a, b) => (order.get(a.clip.trackId) ?? 0) - (order.get(b.clip.trackId) ?? 0) || a.clip.startMs - b.clip.startMs || a.index - b.index)
    .map(({ clip }) => clip);
}

export function visualLayersAt(c: StudioComposition, timeMs: number): VisualLayer[] {
  const out: VisualLayer[] = [];
  for (const clip of activeClipsInDrawOrder(c, timeMs)) {
    const media = mediaKind(c, clip);
    if (!media) continue;
    const xf = clipTransformAtTime(c, clip, timeMs);
    const fx = transitionEffect(c, clip, timeMs);
    const opacity = Math.max(0, Math.min(1, xf.opacity * fx.opacity));
    out.push({ clip, media, opacity, x: xf.x + fx.offsetX * c.width, y: xf.y, scale: xf.scale, rotation: xf.rotation });
  }
  return out;
}
