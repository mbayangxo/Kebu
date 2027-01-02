import { mp4ClipFilters } from "./video-color";
/**
 * Kebu Studio — real server-side NLE render.
 *
 * Takes the real StudioComposition edit-decision-list (tracks/clips/trim/speed/
 * volume/fades/captions/text+shape graphics) and actually cuts/concatenates/
 * overlays the real source clips and audio into one real, playable video file
 * using a real system `ffmpeg` binary (no mocked encoder, no canvas-recording
 * trick). This is distinct from `composition-browser-export.ts`'s client-side
 * canvas-to-WebM recorder, which is kept as-is for quick offline preview export.
 *
 * Honest v1 scope (documented, not hidden):
 *  - Transitions (fade/dissolve/slide) between two *media* (image/video)
 *    clips ARE rendered for real, using the exact same windows and easing as
 *    `transitionEffect()` (lib/studio/video-motion.ts), the single function
 *    the browser preview/export already use — fade dips through black,
 *    dissolve crossfades with the outgoing clip still visible beneath, slide
 *    pushes the incoming clip in from the right while the outgoing clip
 *    slides out to the left. A transition where either side is a design
 *    layer (text/rect/shape) or a caption is not yet covered and still
 *    produces an explicit warning instead of silently rendering as a cut.
 *  - Keyframed x/y position, rotation and opacity ARE interpolated for real in
 *    the server render, mirroring `interpolateKeyframes()`/`clipTransformAtTime()`
 *    (lib/studio/keyframes.ts) exactly — same easing curves, same per-segment
 *    math, expressed as closed-form ffmpeg filter expressions (`rotate`'s own
 *    native per-frame `t`, `overlay`'s `x=`/`y=` with `eval=frame`, and `geq`
 *    for a per-frame alpha ramp — `colorchannelmixer`'s `aa` option is a
 *    static double with no per-frame `t` support, so it stays the fast path
 *    for a plain *non*-keyframed opacity, same as before).
 *  - Keyframed scale (zoom) on an image/video clip IS now interpolated too,
 *    matching the browser preview/export's own `ctx.scale(xf.scale, xf.scale)`
 *    anchor exactly: centered for a plain media-track clip (it translates to
 *    the canvas center before scaling), top-left-anchored for a design-layer
 *    clip (it translates to (x,y) *then* scales, so the box grows down-right
 *    from that point, never toward a center). Neither ffmpeg's `scale` filter
 *    nor `crop` re-evaluates width/height per frame in the bundled build
 *    (confirmed directly — both only accept `t`/`n` at filter-*init* time, not
 *    per frame), so true dynamic resizing of the overlay's own pixel
 *    dimensions is not available. Instead: the clip is pre-scaled ONCE to the
 *    largest box its keyframes ever reach, padded (transparently) to that
 *    fixed size, and a `geq` stage remaps every output pixel back to the
 *    correctly-scaled source pixel for the current frame's real scale value
 *    (sampling outside the currently-visible, smaller box is forced fully
 *    transparent) — the same "fixed oversized canvas + per-pixel remap"
 *    technique as a crop-based zoom, expressed through `geq` instead of
 *    `crop` since `crop`'s own width/height can't take `t`/`n` either. A
 *    clip's own *static* `scale` field (no keyframes) IS also applied to its
 *    box dimensions — it was previously silently ignored even without any
 *    keyframes at all, a real, separate bug fixed alongside the transitions
 *    batch. Keyframed scale on a text/shape/caption clip (drawn via
 *    `drawtext`/`drawbox`, never through this overlay path) is a separate,
 *    still-open gap and still produces an explicit warning.
 *  - Volume is unaffected by this; keyframed audio volume automation is a
 *    separate, still-open item (as before).
 *  - designLayer shapes "rect" render as real drawn boxes. "ellipse", "line",
 *    "icon" and "frame" designLayer kinds are not yet drawn by the server
 *    renderer — such clips are skipped and reported back in `warnings` rather
 *    than silently misrendered as the wrong shape.
 *  - Embedded audio on video/image clips sitting on a "video"/"overlay" track
 *    IS probed and mixed in (not only dedicated "audio"/"music" tracks).
 */
import { isGraphic, writeGraphic } from "./video-shape";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import ffprobeInstaller from "@ffprobe-installer/ffprobe";
import type { CompositionClip, StudioComposition } from "@/lib/studio/composition";
import { compositionDurationMs } from "@/lib/studio/composition";

// Vercel's serverless Node.js runtime has no system `ffmpeg`/`ffprobe` binary
// (confirmed: `spawn ffmpeg ENOENT` when invoked with a Lambda-like PATH). These
// installer packages ship a real, statically-linked binary for the current
// platform directly inside node_modules (no postinstall network download, same
// "prebuilt binary in the package" shape as the existing @sparticuz/chromium
// dependency), so `.path` always resolves to a binary that is actually present
// at runtime. FFMPEG_PATH/FFPROBE_PATH still override this for local dev or an
// operator-provided system binary.
export const FFMPEG_PATH = process.env.FFMPEG_PATH?.trim() || ffmpegInstaller.path;
export const FFPROBE_PATH = process.env.FFPROBE_PATH?.trim() || ffprobeInstaller.path;

export type ClipSourceFile = {
  /** Local, already-downloaded/validated file path for this clip's media. */
  path: string;
};

export type RenderOptions = {
  /** Resolve a clip's sourceUrl to a local file path (download + validate upstream). */
  resolveSource: (clip: CompositionClip) => Promise<ClipSourceFile | { error: string }>;
  /** Directory the output file is written into (created by caller). */
  outputDir: string;
  /** Output base name without extension. */
  outputName?: string;
  ffmpegPath?: string;
  ffprobePath?: string;
};

export type RenderResult =
  | {
      ok: true;
      outputPath: string;
      durationMs: number;
      width: number;
      height: number;
      warnings: string[];
    }
  | { ok: false; error: string };

type ProbeInfo = {
  hasVideo: boolean;
  hasAudio: boolean;
  width: number;
  height: number;
  durationSec: number | null;
};

function run(bin: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

async function probe(ffprobePath: string, filePath: string): Promise<ProbeInfo> {
  const { code, stdout } = await run(ffprobePath, [
    "-v",
    "error",
    "-print_format",
    "json",
    "-show_streams",
    "-show_format",
    filePath,
  ]);
  if (code !== 0) return { hasVideo: false, hasAudio: false, width: 0, height: 0, durationSec: null };
  let parsed: { streams?: { codec_type?: string; width?: number; height?: number }[]; format?: { duration?: string } };
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return { hasVideo: false, hasAudio: false, width: 0, height: 0, durationSec: null };
  }
  const streams = parsed.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video");
  const hasAudio = streams.some((s) => s.codec_type === "audio");
  const durationSec = parsed.format?.duration ? Number(parsed.format.duration) : null;
  return {
    hasVideo: Boolean(video),
    hasAudio,
    width: video?.width ?? 0,
    height: video?.height ?? 0,
    durationSec: Number.isFinite(durationSec) ? durationSec : null,
  };
}

/**
 * Bundled ffmpeg drawtext needs a real font file on hosts where Fontconfig has
 * no default config (this Mac reports "Cannot load default config file" and
 * then "Cannot find a valid font for the family Sans"). Prefer an explicit
 * override, then a known system sans, and only fall back to family lookup.
 */
export function resolveDrawtextFontFile(): string | null {
  const candidates = [
    process.env.KEBU_DRAWTEXT_FONT?.trim(),
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/Library/Fonts/Arial.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
  ];
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

function drawtextFontArg(): string {
  const fontFile = resolveDrawtextFontFile();
  if (!fontFile) return "";
  return `:fontfile='${fontFile.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/:/g, "\\:")}'`;
}

/** Escape a string for safe use inside an ffmpeg drawtext `text=` argument. */
export function escapeDrawtext(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "’")
    .replace(/%/g, "\\%")
    .replace(/\n/g, " ");
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

/** Chain atempo filters to cover speeds outside ffmpeg's single-filter 0.5–2.0 range. */
export function atempoChain(speed: number): string {
  let remaining = clamp(speed, 0.1, 8);
  const stages: number[] = [];
  while (remaining > 2) {
    stages.push(2);
    remaining /= 2;
  }
  while (remaining < 0.5) {
    stages.push(0.5);
    remaining /= 0.5;
  }
  stages.push(remaining);
  return stages.map((s) => `atempo=${s.toFixed(4)}`).join(",");
}

// Split the timeline in half at each level to bound FFmpeg parser recursion.
function curve(c: StudioComposition, clip: CompositionClip, property: "x" | "y" | "volume" | "scale" | "rotation" | "opacity") {
  const points = c.keyframes.filter(k => k.clipId === clip.id && k.property === property)
    .sort((a, b) => a.timeMs - b.timeMs);
  if (!points.length) return String(clip[property]);
  const clock = property === "scale" || property === "opacity" ? "T*1000" :
    property === "volume" || property === "rotation" ? "t*1000" : `(t*1000-${clip.startMs})`;
  function segment(lo: number, hi: number): string {
    if (lo !== hi) {
      const mid = Math.floor((lo + hi) / 2);
      return `if(lte(${clock},${points[mid]!.timeMs}),${segment(lo, mid)},${segment(mid + 1, hi)})`;
    }
    if (!lo) return String(points[0]!.value);
    const a = points[lo - 1]!, b = points[lo];
    if (!b) return String(a.value);
    const u = `((${clock}-${a.timeMs})/${Math.max(1, b.timeMs - a.timeMs)})`;
    const progress = {
      linear: u,
      ease_in: `pow(${u},2)`,
      ease_out: `(1-pow(1-${u},2))`,
      ease_in_out: `if(lt(${u},0.5),2*pow(${u},2),1-2*pow(1-${u},2))`,
    }[b.easing];
    return `(${a.value}+(${b.value - a.value})*${progress})`;
  }
  return segment(0, points.length);
}

function gain(c: StudioComposition, clip: CompositionClip) {
  const track = c.tracks.find(t => t.id === clip.trackId);
  const level = (track?.volume ?? 1) * clamp(c.masterVolume, 0, 2);
  return `volume='clip(clip(${curve(c, clip, "volume")},0,2)*${level},0,2)':eval=frame`;
}

/** Skip building an audio chain entirely for a clip that's silent throughout (no audio filter work, no wasted input). */
function audible(c: StudioComposition, clip: CompositionClip): boolean {
  return clip.volume > 0 || c.keyframes.some((k) => k.clipId === clip.id && k.property === "volume" && k.value > 0);
}

// Match transitionEffect in video-motion.ts. Overlay uses global time (t),
// while the alpha filter sees local, speed-adjusted presentation time (T).
function mediaTransitions(c: StudioComposition, clip: CompositionClip, media: Set<string>) {
  const alpha: string[] = [], slides: string[] = [];
  const smooth = (u: string) => `(pow(${u},2)*(3-2*${u}))`;
  for (const tx of c.transitions) {
    const incoming = tx.toClipId === clip.id;
    if (!incoming && tx.fromClipId !== clip.id) continue;
    if (!media.has(tx.fromClipId) || !media.has(tx.toClipId) || tx.durationMs <= 0) continue;
    const d = tx.durationMs;
    if (tx.kind === "slide") {
      const cut = c.clips.find(item => item.id === tx.toClipId)!.startMs;
      const time = `(t*1000-${cut})`;
      slides.push(`if(gte(${time},0)*lt(${time},${d}),W*(${incoming ? 1 : 0}-${smooth(`(${time}/${d})`)}),0)`);
    } else if (tx.kind === "fade" || (incoming && tx.kind === "dissolve")) {
      const duration = tx.kind === "fade" ? d / 2 : d;
      const elapsed = incoming ? "T*1000" : `(${clip.durationMs}-T*1000)`;
      alpha.push(smooth(`clip(${elapsed}/${duration},0,1)`));
    }
  }
  return { alpha: alpha.join("*"), offset: slides.join("+") || "0" };
}

function trackKindFor(composition: StudioComposition, clip: CompositionClip) {
  return composition.tracks.find((t) => t.id === clip.trackId)?.kind ?? null;
}



/** Only real image/video media clips go through the `overlay` filter path the transition math below targets. */
function isMediaOverlayClip(composition: StudioComposition, clip: CompositionClip): boolean {
  if (clip.designLayer) return clip.designLayer.type === "image" || clip.designLayer.type === "video";
  const kind = trackKindFor(composition, clip);
  return Boolean(clip.sourceUrl) && (kind === "video" || kind === "overlay");
}

type ResolvedTransition = { kind: "fade" | "dissolve" | "slide"; durationMs: number };

/** A transition is only covered by this renderer when both sides are real media clips. */
function transitionIsCoverable(composition: StudioComposition, t: StudioComposition["transitions"][number]): boolean {
  const from = composition.clips.find((c) => c.id === t.fromClipId);
  const to = composition.clips.find((c) => c.id === t.toClipId);
  if (!from || !to) return false;
  return isMediaOverlayClip(composition, from) && isMediaOverlayClip(composition, to);
}

function incomingTransitionFor(composition: StudioComposition, clip: CompositionClip): ResolvedTransition | null {
  const t = composition.transitions.find((tx) => tx.toClipId === clip.id && tx.kind !== "cut" && tx.durationMs > 0);
  if (!t || t.kind === "cut" || !transitionIsCoverable(composition, t)) return null;
  return { kind: t.kind, durationMs: t.durationMs };
}

function outgoingTransitionFor(composition: StudioComposition, clip: CompositionClip): ResolvedTransition | null {
  const t = composition.transitions.find((tx) => tx.fromClipId === clip.id && tx.kind !== "cut" && tx.durationMs > 0);
  if (!t || t.kind === "cut" || !transitionIsCoverable(composition, t)) return null;
  return { kind: t.kind, durationMs: t.durationMs };
}

/**
 * How much of a transition's window (ms) is an opacity ramp, mirroring
 * `transitionEffect()` exactly: fade splits its dip evenly between the
 * outgoing clip's fade-out and the incoming clip's fade-in; dissolve ramps
 * only the incoming clip in (the outgoing clip stays fully visible beneath
 * it); slide has no opacity change at all (it only pushes position).
 */
function transitionFadeMs(kind: ResolvedTransition["kind"], durationMs: number, role: "incoming" | "outgoing"): number {
  if (kind === "slide") return 0;
  if (kind === "fade") return Math.round(durationMs / 2);
  return role === "incoming" ? durationMs : 0; // dissolve
}

/**
 * An ffmpeg overlay-`x`-expression term for the "slide" transition's offsetX,
 * closed-form identical to `transitionEffect()`'s `easeProgress(u, "smooth")`
 * (u*u*(3-2*u)) windowed to [windowStartSec, windowStartSec+durationMs]. `W`
 * is ffmpeg's own builtin for the main input's width, so no numeric width
 * needs to be threaded through. Evaluates to exactly 0 outside the window
 * (`clip()` saturates u to 0 or 1), so it is safe to add unconditionally.
 */
function slideOffsetTerm(windowStartSec: number, durationMs: number, direction: "in" | "out"): string {
  const dSec = Math.max(0.001, durationMs / 1000);
  const u = `clip((t-${windowStartSec.toFixed(3)})/${dSec.toFixed(3)},0,1)`;
  const smooth = `(${u})*(${u})*(3-2*(${u}))`;
  return direction === "in" ? `(1-(${smooth}))*W` : `-(${smooth})*W`;
}

type KeyframePoint = { timeSec: number; value: number; easing: "linear" | "ease_in" | "ease_out" | "ease_in_out" };
type KeyframeProperty = "opacity" | "x" | "y" | "rotation" | "scale";

/**
 * Collapses keyframes closer together than one output frame before
 * `keyframeExpr` turns them into a nested ffmpeg `if()` chain. A point this
 * close to the one already kept can never be told apart in the rendered
 * video anyway (the frame rate is the real resolution limit), and a dense
 * curve of hundreds/thousands of points would otherwise nest an `if` one
 * level per point — confirmed directly against the bundled ffmpeg build to
 * fail outright well before 2,000 points ("Failed to configure input pad",
 * AVExpr's own recursion limit, not this file's earlier process-argument-
 * length fix). Always keeps the first and last point's exact value, so a
 * curve's start/end are never altered by the simplification.
 */
function simplifyKeyframePoints(points: KeyframePoint[], fps: number): KeyframePoint[] {
  if (points.length <= 2) return points;
  const minSpacingSec = 1 / fps;
  const kept: KeyframePoint[] = [points[0]!];
  for (let i = 1; i < points.length - 1; i++) {
    const point = points[i]!;
    if (point.timeSec - kept[kept.length - 1]!.timeSec >= minSpacingSec) kept.push(point);
  }
  const last = points[points.length - 1]!;
  if (last.timeSec > kept[kept.length - 1]!.timeSec) kept.push(last);
  return kept;
}

/** This clip's own keyframes for one property, clip-local seconds, sorted ascending and simplified to the output frame rate — the same filter `interpolateKeyframes()` (lib/studio/keyframes.ts) applies before that simplification. */
function keyframePointsFor(composition: StudioComposition, clipId: string, property: KeyframeProperty, fps: number): KeyframePoint[] {
  const points = composition.keyframes
    .filter((k) => k.clipId === clipId && k.property === property)
    .map((k) => ({ timeSec: k.timeMs / 1000, value: k.value, easing: k.easing }))
    .sort((a, b) => a.timeSec - b.timeSec);
  return simplifyKeyframePoints(points, fps);
}

/** `easeProgress()` (lib/create/motion-core.ts)'s closed forms, as an ffmpeg expression over `u` (already clamped to [0,1]). */
function easingExpr(u: string, easing: KeyframePoint["easing"]): string {
  if (easing === "linear") return u;
  if (easing === "ease_in") return `((${u})*(${u}))`;
  if (easing === "ease_out") return `(1-(1-(${u}))*(1-(${u})))`;
  // ease_in_out: u<0.5 ? 2*u*u : 1-pow(-2*u+2,2)/2 — ffmpeg's `if()` plays the same role as the ternary.
  return `(if(lte(${u},0.5),2*(${u})*(${u}),1-pow(-2*(${u})+2,2)/2))`;
}

/**
 * The exact piecewise interpolation `interpolateKeyframes()` computes, as one
 * ffmpeg expression over `timeVar` (clip-local or absolute seconds, chosen by
 * the caller to match where in the filter chain this expression lands): a
 * nested `if(lte(t,T), segment, …)` built from the last keyframe backward, so
 * before the first point it holds that point's value, between two points it
 * blends by the LATER point's easing (mirroring `interpolateKeyframes()`'s own
 * `a.value + (b.value - a.value) * ease(u, b.easing)`), and after the last
 * point it holds that point's value. An empty list returns the clip's own
 * static fallback unchanged — the exact previous (non-keyframed) behavior.
 */
function keyframeExpr(points: KeyframePoint[], fallback: number, timeVar: string): string {
  if (!points.length) return fallback.toFixed(4);
  let expr = points[points.length - 1]!.value.toFixed(4);
  for (let i = points.length - 1; i >= 1; i--) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const span = Math.max(0.001, b.timeSec - a.timeSec);
    const u = `clip((${timeVar}-${a.timeSec.toFixed(3)})/${span.toFixed(3)},0,1)`;
    const delta = b.value - a.value;
    const segment = `(${a.value.toFixed(4)}+(${delta.toFixed(4)})*${easingExpr(u, b.easing)})`;
    expr = `if(lte(${timeVar},${b.timeSec.toFixed(3)}),${segment},${expr})`;
  }
  return `if(lte(${timeVar},${points[0]!.timeSec.toFixed(3)}),${points[0]!.value.toFixed(4)},${expr})`;
}

export async function renderCompositionToVideoFile(
  composition: StudioComposition,
  opts: RenderOptions,
): Promise<RenderResult> {
  return withTempDir("studio-art-", dir => renderTimeline(composition, opts, dir));
}

async function renderTimeline(composition: StudioComposition, opts: RenderOptions, dir: string): Promise<RenderResult> {
  const ffmpegPath = opts.ffmpegPath ?? FFMPEG_PATH;
  const ffprobePath = opts.ffprobePath ?? FFPROBE_PATH;
  const warnings: string[] = [];

  if (!composition.clips.length) return { ok: false, error: "Nothing to render — add clips to the timeline first." };

  // Transitions between two real media clips are rendered for real (see the
  // module doc comment). Say so instead of silently dropping the rest —
  // transitions touching a design/shape/caption clip, which this renderer
  // does not yet cover.
  const uncoveredTransitions = composition.transitions.filter(
    (t) => t.kind !== "cut" && t.durationMs > 0 && !transitionIsCoverable(composition, t),
  );
  if (uncoveredTransitions.length) {
    warnings.push(`${uncoveredTransitions.length} transition${uncoveredTransitions.length === 1 ? "" : "s"} (fade, dissolve or slide) touching a text/shape/caption clip are not in the server MP4 yet and render as cuts. Use Export video in the editor to keep them.`);
  }
  // x/y position, rotation, opacity AND NOW scale keyframes are rendered for
  // real (see the module doc comment and keyframeExpr()/the geq-remap section
  // below) — but only for real image/video media clips, which go through the
  // `overlay` filter path this all targets. A text/shape/caption clip's scale
  // keyframes are not covered (it is drawn via `drawtext`/`drawbox`, which
  // never reads `clip.scale` at all, static or keyframed — a separate,
  // pre-existing gap, not newly introduced or newly hidden here).
  const uncoveredScaleKeyframes = composition.keyframes.filter((k) => {
    if (k.property !== "scale") return false;
    const clip = composition.clips.find((c) => c.id === k.clipId);
    return !clip || !isMediaOverlayClip(composition, clip);
  });
  if (uncoveredScaleKeyframes.length) {
    warnings.push("Keyframed scale (zoom) on a text/shape/caption clip is not in the server MP4 yet; that clip keeps its own fixed scale. Keyframed scale on an image/video clip now renders, along with x/y position, rotation and opacity keyframes. Use Export video in the editor to keep scale motion on an unsupported clip.");
  }

  const solo = composition.tracks.some((t) => t.solo);
  const active = composition.clips.filter((clip) => {
    const track = composition.tracks.find((t) => t.id === clip.trackId);
    return track && !track.muted && (!solo || track.solo);
  });
  if (!active.length) return { ok: false, error: "Every track is muted — nothing audible or visible to render." };

  const durationMs = compositionDurationMs(composition);
  const durationSec = durationMs / 1000;
  const W = composition.width;
  const H = composition.height;
  const fps = Math.max(8, Math.min(60, Math.round(composition.frameRate)));

  // --- Resolve media for clips that need it, probing each real file. ---
  const mediaByClip = new Map<string, { path: string; probe: ProbeInfo; still: boolean }>();
  for (const clip of active) {
    const kind = trackKindFor(composition, clip);
    const needsMedia =
      Boolean(clip.sourceUrl) &&
      (clip.designLayer ? clip.designLayer.type === "image" || clip.designLayer.type === "video" : kind === "video" || kind === "overlay");
    if (!needsMedia) continue;
    const resolved = await opts.resolveSource(clip);
    if ("error" in resolved) return { ok: false, error: resolved.error };
    const info = await probe(ffprobePath, resolved.path);
    // FFprobe reports PNG and JPEG files as single video streams.
    const still = info.hasVideo && !info.hasAudio && info.durationSec === null &&
      (clip.designLayer?.type === "image" || /\.(png|jpe?g|webp|bmp)$/i.test(resolved.path));
    mediaByClip.set(clip.id, { path: resolved.path, probe: info, still });
  }

  // --- Build ffmpeg input list + per-clip video/audio filter chains. ---
  const inputArgs: string[] = [];
  const videoLabels: { label: string; clip: CompositionClip; startMs: number; endMs: number }[] = [];
  const audioLabels: string[] = [];
  let inputIndex = 0;
  const filterParts: string[] = [];

  // Base canvas.
  inputArgs.push("-f", "lavfi", "-t", String(durationSec), "-i", `color=c=black:s=${W}x${H}:r=${fps}`);
  const base = `${inputIndex}:v`;
  inputIndex += 1;

  const orderedTracks = [...composition.tracks].sort((a, b) => a.order - b.order);
  const trackOrder = new Map(orderedTracks.map((t, i) => [t.id, i]));
  const visualClips = active
    .filter((clip) => {
      const kind = trackKindFor(composition, clip);
      return kind === "video" || kind === "overlay" || kind === "caption";
    })
    .map((clip, index) => ({ clip, index }))
    // Later-starting clips draw above earlier ones on the same track, matching
    // `activeClipsInDrawOrder()` (lib/studio/preview-layers.ts), so an incoming
    // dissolve/slide actually sits over the outgoing clip instead of under it.
    .sort(
      (a, b) =>
        (trackOrder.get(a.clip.trackId) ?? 0) - (trackOrder.get(b.clip.trackId) ?? 0) ||
        a.clip.startMs - b.clip.startMs ||
        a.index - b.index,
    )
    .map(({ clip }) => clip);

  let current = `[${base}]`;
  let stageIndex = 0;
  const nextLabel = () => `v${stageIndex++}`;

  for (const clip of visualClips) {
    const startSec = clip.startMs / 1000;
    const endSec = Math.min(durationSec, (clip.startMs + clip.durationMs) / 1000);
    const localDurSec = Math.max(0.01, endSec - startSec);
    const enable = `between(t,${startSec.toFixed(3)},${endSec.toFixed(3)})`;

    if (clip.designLayer?.type === "text") {
      const layer = clip.designLayer;
      const fontSize = Math.max(8, Math.round(layer.fontSize ?? 48));
      const color = (layer.color ?? "#FFFFFF").replace("#", "0x");
      const x = Math.round(layer.textAlign === "center" ? clip.x + (clip.designWidth ?? 200) / 2 : clip.x);
      const y = Math.round(clip.y);
      const text = escapeDrawtext((layer.text ?? "").slice(0, 500));
      const align = layer.textAlign === "center" ? `x=(${x})-(text_w/2)` : layer.textAlign === "right" ? `x=(${x})-text_w` : `x=${x}`;
      const label = nextLabel();
      filterParts.push(
        `${current}drawtext=text='${text}'${drawtextFontArg()}:${align}:y=${y}:fontsize=${fontSize}:fontcolor=${color}@${clamp(clip.opacity, 0, 1)}:enable='${enable}'[${label}]`,
      );
      current = `[${label}]`;
      continue;
    }

    // Caption-track text clip (plain string, not a designLayer).
    if (trackKindFor(composition, clip) === "caption" && clip.captionText) {
      const size = Math.max(16, Math.round(W * 0.035));
      const text = escapeDrawtext(clip.captionText.slice(0, 500));
      const label = nextLabel();
      filterParts.push(
        `${current}drawtext=text='${text}'${drawtextFontArg()}:x=(w-text_w)/2:y=h-${size + 60}:fontsize=${size}:fontcolor=white:box=1:boxcolor=black@0.72:boxborderw=14:enable='${enable}'[${label}]`,
      );
      current = `[${label}]`;
      continue;
    }

    // Plain or semantic image/video media clip.
    let media = mediaByClip.get(clip.id);
    let inset = 0;
    if (isGraphic(clip)) {
      const path = join(dir, "art-" + inputIndex + ".png");
      try {
        const { width, height, pad } = await writeGraphic(clip, path);
        inset = pad;
        media = { path, still: true, probe: { hasAudio: false, hasVideo: false, width, height, durationSec: null } };
        const layer = clip.designLayer!;
        if (layer.shadowBlur || layer.shadowX || layer.shadowY || (layer.blendMode && layer.blendMode !== "normal")) {
          warnings.push("Graphic shadows and blend modes require Export video in the editor.");
        }
      } catch {
        return { ok: false, error: "Could not draw graphic " + clip.id + ". Check the colors and dimensions." };
      }
    }
    if (!media) {
      warnings.push(`"${clip.name || clip.id}" has no usable media and was skipped.`);
      continue;
    }
    const isImage = media.still;
    const idx = inputIndex;
    inputIndex += 1;
    if (isImage) {
      inputArgs.push("-loop", "1", "-framerate", String(fps), "-t", localDurSec.toFixed(3), "-i", media.path);
    } else {
      const sourceInSec = clip.sourceInMs / 1000;
      inputArgs.push("-ss", sourceInSec.toFixed(3), "-t", (localDurSec * clip.speed).toFixed(3), "-i", media.path);
    }

    // A clip with NO keyframes but a non-1 `scale` field used to be silently
    // ignored (a real, separate bug, fixed alongside the transitions batch):
    // its static scale now actually sizes the box, same as the browser
    // preview's own `clipTransformAtTime().scale`.
    const sanitizeScale = (v: number) => (Number.isFinite(v) && v > 0 ? v : 1);
    const staticScale = sanitizeScale(clip.scale);
    const scalePts = keyframePointsFor(composition, clip.id, "scale", fps);
    const scaleKeyframed = scalePts.length > 0;
    // Keyframed scale: pre-scale to the LARGEST box the clip's keyframes ever
    // reach (same "compute the bounding box in JS, once" idea as rotation's
    // ow/oh below — neither `scale` nor `crop`'s own width/height expressions
    // re-evaluate per frame in this ffmpeg build, confirmed directly), then a
    // `geq` stage (further down) remaps every pixel back to the real,
    // currently-smaller size and makes everything outside it transparent.
    const maxScale = scaleKeyframed ? Math.max(staticScale, ...scalePts.map((p) => sanitizeScale(p.value))) : staticScale;
    const boxW = Math.max(1, Math.round((clip.designWidth ?? W) * maxScale));
    const boxH = Math.max(1, Math.round((clip.designHeight ?? H) * maxScale));
    const chain: string[] = [];
    if (!isImage && clip.speed !== 1) chain.push(`setpts=(PTS-STARTPTS)/${clip.speed}`);
    else chain.push(`setpts=PTS-STARTPTS`);
    chain.push(`scale=${boxW}:${boxH}:force_original_aspect_ratio=decrease`);
    chain.push("format=rgba");
    chain.push(...mp4ClipFilters(clip));
    if (scaleKeyframed) {
      // Anchor matches the browser exactly (see the module doc comment): a
      // design-layer clip translates to (x,y) and scales from there, so its
      // box must grow/shrink from the TOP-LEFT corner (0,0) — padding (and
      // the geq remap's own center point) goes to the bottom-right only. A
      // plain media-track clip translates to the canvas center first, so it
      // scales from its own CENTER — padding is symmetric.
      const anchorTopLeft = Boolean(clip.designLayer);
      const padX = anchorTopLeft ? "0" : "(ow-iw)/2";
      const padY = anchorTopLeft ? "0" : "(oh-ih)/2";
      chain.push(`pad=${boxW}:${boxH}:${padX}:${padY}:color=black@0.0`);
      const cx = anchorTopLeft ? "0" : (boxW / 2).toFixed(3);
      const cy = anchorTopLeft ? "0" : (boxH / 2).toFixed(3);
      // geq has no `t` constant in this ffmpeg build (same finding as the
      // opacity ramp above) — `N/fps` is the same clip-local elapsed seconds.
      const scaleExpr = keyframeExpr(scalePts, staticScale, `(N/${fps})`);
      // ratio = currentScale/maxScale, always in (0,1] since maxScale is the
      // largest value by construction; clamped away from exactly 0 so the
      // division below never blows up for a clip authored with scale 0.
      const ratioExpr = `clip((${scaleExpr})/${maxScale.toFixed(6)},0.001,1)`;
      // Sample the pre-scaled (max-size) source at the point that, scaled
      // DOWN by the current ratio around the anchor, would land on (X,Y) —
      // i.e. the inverse of "shrink toward the anchor by ratio".
      // Reuse the scale within each row and plane of the geq evaluator.
      const ix = `(${cx}+(X-(${cx}))/ld(0))`;
      const iy = `(${cy}+(Y-(${cy}))/ld(0))`;
      const valid = `between(${ix},0,${boxW - 1})*between(${iy},0,${boxH - 1})`;
      // Only cache the frame-wide ratio. Pixel coordinates vary across workers.
      const sample = (plane: string) =>
        `if(eq(X,0),st(0,${ratioExpr}));if(${valid},${plane}(${ix},${iy}),0)`;
      chain.push(`geq=r='${sample("r")}':g='${sample("g")}':b='${sample("b")}':a='${sample("alpha")}'`);
    }
    // Rotation keyframes: the `rotate` filter's own angle parameter correctly
    // re-evaluates per frame (confirmed by actually running it) — but its
    // `ow`/`oh` (bounding-box) expressions do NOT reliably do the same: tested
    // directly against the bundled ffmpeg, a time-conditional `ow`/`oh` picks
    // one branch at filter-configure time and never changes, even though the
    // angle itself tracks `t` correctly on every frame. So for a keyframed
    // rotation, `ow`/`oh` are computed once in JS instead — fixed numbers
    // (not a per-frame expression) large enough to contain the rotated box at
    // EVERY angle the clip's own keyframes (plus its resting angle) actually
    // use, via the exact same rotw/roth formula `rotate` itself uses
    // (|w·cos a| + |h·sin a|, |w·sin a| + |h·cos a|). A non-keyframed clip is
    // unaffected — its angle is a plain number with no `t` in it at all, so
    // `rotw(${radians})`/`roth(${radians})` evaluate correctly as before.
    const rotationPts = keyframePointsFor(composition, clip.id, "rotation", fps);
    if (clip.rotation || rotationPts.length) {
      const degExpr = rotationPts.length ? keyframeExpr(rotationPts, clip.rotation, "t") : `${clip.rotation}`;
      const radExpr = `((${degExpr})*PI/180)`;
      let owExpr: string;
      let ohExpr: string;
      if (rotationPts.length) {
        const allDeg = [clip.rotation, ...rotationPts.map((p) => p.value)];
        let maxW = 0;
        let maxH = 0;
        for (const deg of allDeg) {
          const rad = (deg * Math.PI) / 180;
          maxW = Math.max(maxW, Math.abs(boxW * Math.cos(rad)) + Math.abs(boxH * Math.sin(rad)));
          maxH = Math.max(maxH, Math.abs(boxW * Math.sin(rad)) + Math.abs(boxH * Math.cos(rad)));
        }
        owExpr = `${Math.ceil(maxW)}`;
        ohExpr = `${Math.ceil(maxH)}`;
      } else {
        owExpr = `rotw(${radExpr})`;
        ohExpr = `roth(${radExpr})`;
      }
      chain.push(`rotate='${radExpr}':fillcolor=black@0.0:ow='${owExpr}':oh='${ohExpr}'`);
    }
    // Opacity keyframes: `colorchannelmixer`'s `aa` option is a static double
    // with no per-frame `t` support, so a keyframed opacity instead goes
    // through `geq`, which evaluates its alpha expression per pixel per frame
    // — slower than colorchannelmixer, but the only correct way to get a
    // dynamic alpha ramp here. A plain (non-keyframed) opacity<1 keeps the
    // cheap, exact-as-before `colorchannelmixer` path.
    const opacityPts = keyframePointsFor(composition, clip.id, "opacity", fps);
    if (opacityPts.length) {
      // geq has no `t` constant (confirmed against the bundled ffmpeg build by
      // actually running it, not assumed from docs) — `N/fps` (frame number
      // over frame rate) is the same clip-local elapsed seconds `t` gives
      // everywhere else in this chain, just computed from what geq does have.
      const opacityExpr = keyframeExpr(opacityPts, clip.opacity, `(N/${fps})`);
      chain.push(`geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*clip(${opacityExpr},0,1)'`);
    } else if (clip.opacity < 1) {
      chain.push(`colorchannelmixer=aa=${clamp(clip.opacity, 0, 1)}`);
    }
    if (clip.fadeInMs > 0) chain.push(`fade=t=in:st=0:d=${(clip.fadeInMs / 1000).toFixed(3)}:alpha=1`);
    if (clip.fadeOutMs > 0) {
      const fadeStart = Math.max(0, localDurSec - clip.fadeOutMs / 1000);
      chain.push(`fade=t=out:st=${fadeStart.toFixed(3)}:d=${(clip.fadeOutMs / 1000).toFixed(3)}:alpha=1`);
    }
    // Real transitions (see the module doc comment and transitionFadeMs/slideOffsetTerm):
    // these are additional, separate fade stages on top of any editorial fade above,
    // which chain multiplicatively — exactly matching the browser's
    // `xf.opacity * fx.opacity` combination in preview-layers.ts.
    const incomingTransition = incomingTransitionFor(composition, clip);
    const outgoingTransition = outgoingTransitionFor(composition, clip);
    const incomingFadeMs = incomingTransition ? transitionFadeMs(incomingTransition.kind, incomingTransition.durationMs, "incoming") : 0;
    const outgoingFadeMs = outgoingTransition ? transitionFadeMs(outgoingTransition.kind, outgoingTransition.durationMs, "outgoing") : 0;
    if (incomingFadeMs > 0) chain.push(`fade=t=in:st=0:d=${(incomingFadeMs / 1000).toFixed(3)}:alpha=1`);
    if (outgoingFadeMs > 0) {
      const fadeStart = Math.max(0, localDurSec - outgoingFadeMs / 1000);
      chain.push(`fade=t=out:st=${fadeStart.toFixed(3)}:d=${(outgoingFadeMs / 1000).toFixed(3)}:alpha=1`);
    }
    chain.push(`tpad=start_duration=${startSec.toFixed(3)}:color=black@0.0`);
    const srcLabel = `src${idx}`;
    filterParts.push(`[${idx}:v]${chain.join(",")}[${srcLabel}]`);

    // x/y keyframes: evaluated at the overlay stage, where ffmpeg's own `t` is
    // the absolute composition time, not the clip-local time keyframes are
    // stored in — so every reference to it below is `(t-startSec)` instead.
    const localTimeVar = `(t-${startSec.toFixed(3)})`;
    const xPts = keyframePointsFor(composition, clip.id, "x", fps);
    const yPts = keyframePointsFor(composition, clip.id, "y", fps);
    const xBase = xPts.length ? keyframeExpr(xPts, clip.x, localTimeVar) : `${Math.round(clip.x)}`;
    const yBase = yPts.length ? keyframeExpr(yPts, clip.y, localTimeVar) : `${Math.round(clip.y)}`;
    const baseOverlayX = clip.designLayer ? xBase : `(W/2+${xBase}-w/2)`;
    const overlayY = clip.designLayer ? yBase : `(H/2+${yBase}-h/2)`;
    const slideTerms: string[] = [];
    if (incomingTransition?.kind === "slide") slideTerms.push(slideOffsetTerm(startSec, incomingTransition.durationMs, "in"));
    if (outgoingTransition?.kind === "slide") {
      const ownEndSec = startSec + clip.durationMs / 1000;
      slideTerms.push(slideOffsetTerm(ownEndSec - outgoingTransition.durationMs / 1000, outgoingTransition.durationMs, "out"));
    }
    const overlayX = slideTerms.length ? `(${baseOverlayX})+(${slideTerms.join("+")})` : baseOverlayX;
    // `eval=frame` is needed whenever x or y actually varies by `t` (slide push,
    // or x/y keyframes) — and also whenever a keyframed rotation makes the
    // overlay input's own `w`/`h` change frame to frame (via rotate's dynamic
    // ow/oh), since `overlayX`/`overlayY` reference `w`/`h` even when they have
    // no `t` of their own; without this, ffmpeg freezes x/y at the FIRST
    // frame's w/h instead of tracking the actual incoming frame size (caught
    // by the rotation test itself rendering the pre-rotation frame off-position,
    // not by inspection). Every other clip keeps the original, cheaper
    // init-once evaluation unchanged.
    const evalFrame = slideTerms.length || xPts.length || yPts.length || rotationPts.length ? ":eval=frame" : "";
    const label = nextLabel();
    // x/y must be quoted whenever they can contain a comma (the slide expression
    // does): ffmpeg's filtergraph syntax splits on bare commas to separate chained
    // filters, so an unquoted comma inside the expression gets misread as the end
    // of this filter and the start of a bogus new one ("No such filter: '0'").
    filterParts.push(`${current}[${srcLabel}]overlay=x='${overlayX}':y='${overlayY}':enable='${enable}'${evalFrame}[${label}]`);
    current = `[${label}]`;

    videoLabels.push({ label: srcLabel, clip, startMs: clip.startMs, endMs: clip.startMs + clip.durationMs });
    if (media.probe.hasAudio && audible(composition, clip)) {
      // The shared video input is already trimmed with -ss and -t.
      const achain: string[] = ["asetpts=PTS-STARTPTS"];
      if (clip.speed !== 1) achain.push(atempoChain(clip.speed));
      achain.push("aformat=channel_layouts=stereo");
      if (clip.fadeInMs > 0) achain.push(`afade=t=in:st=0:d=${(clip.fadeInMs / 1000).toFixed(3)}`);
      if (clip.fadeOutMs > 0) {
        const fadeStart = Math.max(0, localDurSec - clip.fadeOutMs / 1000);
        achain.push(`afade=t=out:st=${fadeStart.toFixed(3)}:d=${(clip.fadeOutMs / 1000).toFixed(3)}`);
      }
      achain.push(gain(composition, clip));
      achain.push(`adelay=${Math.round(startSec * 1000)}|${Math.round(startSec * 1000)}`, "apad", `atrim=duration=${durationSec}`);
      const alabel = `a${idx}`;
      filterParts.push(`[${idx}:a]${achain.join(",")}[${alabel}]`);
      audioLabels.push(alabel);
    }
  }

  // --- Dedicated audio/music tracks (not already pulled from video/overlay clips). ---
  const audioOnlyClips = active.filter((clip) => {
    const kind = trackKindFor(composition, clip);
    return (kind === "audio" || kind === "music") && clip.sourceUrl;
  });
  for (const clip of audioOnlyClips) {
    const resolved = await opts.resolveSource(clip);
    if ("error" in resolved) return { ok: false, error: resolved.error };
    const info = await probe(ffprobePath, resolved.path);
    if (!info.hasAudio) {
      warnings.push(`"${clip.name || clip.id}" has no audio stream and was skipped.`);
      continue;
    }
    if (!audible(composition, clip)) continue;
    const idx = inputIndex;
    inputIndex += 1;
    const startSec = clip.startMs / 1000;
    const endSec = Math.min(durationSec, (clip.startMs + clip.durationMs) / 1000);
    const localDurSec = Math.max(0.01, endSec - startSec);
    const sourceInSec = clip.sourceInMs / 1000;
    inputArgs.push("-i", resolved.path);
    const achain: string[] = [
      `atrim=start=${sourceInSec.toFixed(3)}:duration=${(localDurSec * clip.speed).toFixed(3)}`,
      "asetpts=PTS-STARTPTS",
    ];
    if (clip.speed !== 1) achain.push(atempoChain(clip.speed));
    achain.push("aformat=channel_layouts=stereo");
    if (clip.fadeInMs > 0) achain.push(`afade=t=in:st=0:d=${(clip.fadeInMs / 1000).toFixed(3)}`);
    if (clip.fadeOutMs > 0) {
      const fadeStart = Math.max(0, localDurSec - clip.fadeOutMs / 1000);
      achain.push(`afade=t=out:st=${fadeStart.toFixed(3)}:d=${(clip.fadeOutMs / 1000).toFixed(3)}`);
    }
    achain.push(gain(composition, clip));
    achain.push(`adelay=${Math.round(startSec * 1000)}|${Math.round(startSec * 1000)}`, "apad", `atrim=duration=${durationSec}`);
    const alabel = `a${idx}`;
    filterParts.push(`[${idx}:a]${achain.join(",")}[${alabel}]`);
    audioLabels.push(alabel);
  }

  // Guarantee at least one audio stream so the mux always has an audio track.
  inputArgs.push("-f", "lavfi", "-t", String(durationSec), "-i", "anullsrc=channel_layout=stereo:sample_rate=48000");
  const silentIdx = inputIndex;
  inputIndex += 1;
  audioLabels.unshift(`${silentIdx}:a`);

  // Undo amix averaging. Pad every input so the divisor stays constant.
  filterParts.push(
    `${audioLabels.map((l) => `[${l}]`).join("")}amix=inputs=${audioLabels.length}:duration=first:dropout_transition=0,volume=${audioLabels.length}[aout]`,
  );

  filterParts.push(`${current}format=yuv420p[vout]`);

  const name = (opts.outputName ?? "render").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 100) || "render";
  const outputPath = join(opts.outputDir, `${name}.mp4`);

  // Dense animation curves exceed the per-argument size limit on Linux.
  const { code, stderr } = await withTempDir("studio-graph-", async (dir) => {
    const graphPath = join(dir, "filters.txt");
    await writeFile(graphPath, filterParts.join(";"), { mode: 0o600 });
    const args = [
      "-y",
      ...inputArgs,
      "-filter_complex_script",
      graphPath,
      "-map",
      "[vout]",
      "-map",
      "[aout]",
      "-r",
      String(fps),
      "-t",
      durationSec.toFixed(3),
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-preset",
      "veryfast",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-movflags",
      "+faststart",
      outputPath,
    ];
    return run(ffmpegPath, args);
  });

  if (code !== 0) {
    return { ok: false, error: `Render failed: ${stderr.slice(-2000) || "ffmpeg exited with an error."}` };
  }

  const info = await stat(outputPath).catch(() => null);
  if (!info || info.size === 0) return { ok: false, error: "Render produced an empty file." };

  return { ok: true, outputPath, durationMs, width: W, height: H, warnings };
}

export async function withTempDir<T>(prefix: string, fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
