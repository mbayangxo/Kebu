/**
 * The real Remotion composition component for a Kebu Studio timeline (`StudioComposition`,
 * `lib/studio/composition.ts`) — see `lib/studio/remotion-program.ts`'s file-level comment for
 * why this exists alongside the already-shipped ffmpeg renderer (`lib/studio/video-render.ts`)
 * rather than instead of it, and for the editable-program/flattened-video distinction this
 * component itself is one half of.
 *
 * Deliberately thin: every real per-frame decision (which clips are visible, their resolved
 * opacity/x/y/scale/rotation after keyframes AND transitions) is delegated to
 * `lib/studio/preview-layers.ts`'s `visualLayersAt()` — the exact same pure function the live
 * Builder/Studio editor preview and the existing browser canvas export already share, so this
 * third real renderer can never silently disagree with the first two about where anything is on
 * screen. This file adds only the DOM/SVG drawing of each layer kind — the part a `<canvas>` and
 * a browser-rendered `<div>` genuinely cannot share code for — and, for the clip kinds
 * `lib/studio/video-shape.ts`'s own `isGraphic()` names as not yet drawable by the server ffmpeg
 * renderer (ellipse/line/icon/frame) plus keyframed scale on any design-layer clip, is this
 * timeline's first and only working renderer for them.
 */
import type { CSSProperties } from "react";
import { AbsoluteFill, Img, OffthreadVideo, useCurrentFrame, useVideoConfig } from "remotion";
import type { CompositionClip, StudioComposition } from "@/lib/studio/composition";
import { visualLayersAt, type VisualLayer } from "@/lib/studio/preview-layers";
import type { KebuStudioRemotionProps } from "@/lib/studio/remotion-program";

/** Pure, DOM-free: the exact frame→timeline-ms mapping this composition uses, so a test can
 * assert it without rendering anything. */
export function frameToMs(frame: number, fps: number): number {
  return Math.round((frame / fps) * 1000);
}

type DesignLayer = NonNullable<CompositionClip["designLayer"]>;

function fillValue(d: DesignLayer): string {
  if (d.fillType === "linear_gradient") {
    return `linear-gradient(${d.gradientAngle ?? 135}deg, ${d.gradientFrom ?? d.fill ?? "#FF6A00"}, ${d.gradientTo ?? "#FF1F1F"})`;
  }
  return d.fill ?? "#E05A2B";
}

/** Each design-layer kind's own box style — the real per-type field mapping `video-shape.ts`'s
 * server-side SVG rasterizer also reads (fill/stroke/cornerRadius/fontSize/…), expressed as CSS
 * instead of SVG since this renders live in a browser frame, not a baked PNG. Exported so a test
 * can assert each kind's real visual mapping without needing a DOM. */
export function designLayerBoxStyle(clip: CompositionClip): CSSProperties {
  const d = clip.designLayer;
  if (!d) return {};
  const width = clip.designWidth ?? 200;
  const height = clip.designHeight ?? Math.max(48, d.fontSize ?? 48);
  switch (d.type) {
    case "text":
      return {
        width, color: d.color ?? "#FFFFFF", fontSize: d.fontSize ?? 48, fontFamily: d.fontFamily ?? "sans-serif",
        fontWeight: d.fontWeight ?? "400", fontStyle: d.fontStyle ?? "normal", textAlign: d.textAlign ?? "left",
        letterSpacing: d.letterSpacing, lineHeight: d.lineHeight ?? undefined, textDecoration: d.textDecoration,
        textTransform: d.textTransform, whiteSpace: "pre-wrap",
        textShadow: d.shadowColor ? `${d.shadowX ?? 0}px ${d.shadowY ?? 0}px ${d.shadowBlur ?? 0}px ${d.shadowColor}` : undefined,
      };
    case "rect":
      return { width, height, background: fillValue(d), border: d.stroke ? `${d.strokeWidth ?? 1}px solid ${d.stroke}` : undefined, borderRadius: d.cornerRadius ?? 0 };
    case "ellipse":
      return { width, height, background: fillValue(d), border: d.stroke ? `${d.strokeWidth ?? 1}px solid ${d.stroke}` : undefined, borderRadius: "50%" };
    case "line":
      return { width, height: Math.max(1, d.strokeWidth ?? 2), background: d.stroke ?? d.fill ?? "#FFFFFF" };
    case "icon":
      return { width, height, display: "flex", alignItems: "center", justifyContent: "center", fontSize: d.fontSize ?? Math.min(width, height), color: d.color ?? "#FFFFFF" };
    case "frame":
      return { width, height, border: `${d.strokeWidth ?? 8}px solid ${d.stroke ?? "#FFFFFF"}`, borderRadius: d.frameStyle === "rounded" ? Math.min(width, height) * 0.08 : 0, boxSizing: "border-box" };
    case "image":
    case "video":
      return { width, height, objectFit: d.objectFit ?? "cover" };
  }
}

function DesignLayer({ clip }: { clip: CompositionClip }) {
  const d = clip.designLayer;
  if (!d) return null;
  const style = designLayerBoxStyle(clip);
  switch (d.type) {
    case "text":
      return <div style={style}>{d.text ?? ""}</div>;
    case "rect":
    case "ellipse":
    case "line":
      return <div style={style} />;
    case "icon":
      return <div style={style}>{(d.text || "★").slice(0, 2)}</div>;
    case "frame":
      return <div style={style} />;
    case "image":
      return d.imageUrl ? <Img src={d.imageUrl} style={style} /> : null;
    case "video":
      return d.videoUrl ? <OffthreadVideo src={d.videoUrl} style={style} /> : null;
  }
}

/** A plain media clip (no `designLayer`) — sized to fit within the composition frame, preserving
 * aspect ratio, centered. The canvas-based browser exporter (`composition-browser-export.ts`)
 * computes this same fit from the media element's OWN loaded natural size; Remotion resolves a
 * video/image's natural size only once it has actually decoded the asset, which this pure style
 * function cannot know ahead of time. Honestly simplified for this first slice: `object-fit:
 * contain` inside a box sized to the full composition gives the same visual fit for the common
 * case (one full-frame background clip) without needing to probe media dimensions; a later slice
 * can thread the asset's known `width`/`height` (already recorded on `CompositionAsset`) through
 * for byte-for-byte parity with the canvas exporter on an off-aspect-ratio clip. */
function mediaBoxStyle(composition: StudioComposition): CSSProperties {
  return { width: composition.width, height: composition.height, objectFit: "contain" };
}

function ClipView({ composition, layer }: { composition: StudioComposition; layer: VisualLayer }) {
  const { clip, media } = layer;
  const style: CSSProperties = {
    position: "absolute",
    left: composition.width / 2 + layer.x,
    top: composition.height / 2 + layer.y,
    transform: `translate(-50%, -50%) rotate(${layer.rotation}deg) scale(${layer.scale})`,
    opacity: layer.opacity,
  };
  if (clip.designLayer) return <div style={style}><DesignLayer clip={clip} /></div>;
  if (!clip.sourceUrl) return null;
  if (media === "video") return <div style={style}><OffthreadVideo src={clip.sourceUrl} style={mediaBoxStyle(composition)} /></div>;
  return <div style={style}><Img src={clip.sourceUrl} style={mediaBoxStyle(composition)} /></div>;
}

/** The caption track's active text at a time, if any — mirrors `composition-browser-export.ts`'s
 * own caption lookup (the first non-muted caption-kind track's active captioned clip). Exported
 * so a test can assert it directly. */
export function activeCaptionAt(composition: StudioComposition, timeMs: number): string | null {
  const solo = composition.tracks.some((t) => t.solo);
  const captionTrack = composition.tracks.find((t) => t.kind === "caption" && !t.muted && (!solo || t.solo));
  if (!captionTrack) return null;
  const clip = composition.clips.find(
    (c) => c.trackId === captionTrack.id && c.captionText && timeMs >= c.startMs && timeMs < c.startMs + c.durationMs,
  );
  return clip?.captionText ?? null;
}

export function KebuStudioComposition({ composition }: KebuStudioRemotionProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const timeMs = frameToMs(frame, fps);
  const layers = visualLayersAt(composition, timeMs);
  const caption = activeCaptionAt(composition, timeMs);
  return (
    <AbsoluteFill style={{ backgroundColor: "#000000" }}>
      {layers.map((layer) => <ClipView key={layer.clip.id} composition={composition} layer={layer} />)}
      {caption ? (
        <div style={{
          position: "absolute", left: "7%", right: "7%", bottom: "8%", textAlign: "center",
          fontSize: Math.max(28, Math.round(composition.width * 0.035)), fontWeight: 700, color: "#FFFFFF",
          background: "rgba(0,0,0,0.72)", padding: "10px 24px", borderRadius: 8, fontFamily: "sans-serif",
        }}>{caption}</div>
      ) : null}
    </AbsoluteFill>
  );
}
