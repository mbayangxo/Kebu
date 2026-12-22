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
 *  - Clip position/scale/rotation/opacity/volume are the clip's own static
 *    fields, not interpolated per-keyframe in the server render yet (keyframed
 *    motion already renders correctly in the browser preview/export — porting
 *    that interpolation into the ffmpeg filter graph is tracked separately,
 *    consistent with the existing "Not full NLE" status note).
 *  - designLayer shapes "rect" render as real drawn boxes. "ellipse", "line",
 *    "icon" and "frame" designLayer kinds are not yet drawn by the server
 *    renderer — such clips are skipped and reported back in `warnings` rather
 *    than silently misrendered as the wrong shape.
 *  - Embedded audio on video/image clips sitting on a "video"/"overlay" track
 *    IS probed and mixed in (not only dedicated "audio"/"music" tracks).
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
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

function trackKindFor(composition: StudioComposition, clip: CompositionClip) {
  return composition.tracks.find((t) => t.id === clip.trackId)?.kind ?? null;
}

const UNSUPPORTED_SHAPE_KINDS = new Set(["ellipse", "line", "icon", "frame"]);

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

export async function renderCompositionToVideoFile(
  composition: StudioComposition,
  opts: RenderOptions,
): Promise<RenderResult> {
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
  const motionKeyframes = composition.keyframes.filter((k) => k.property !== "volume");
  if (motionKeyframes.length) {
    warnings.push("Keyframed motion and camera moves are not in the server MP4 yet; clips use their resting position. Use Export video in the editor to keep them.");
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
  const mediaByClip = new Map<string, { path: string; probe: ProbeInfo; isImageExt: boolean }>();
  for (const clip of active) {
    const kind = trackKindFor(composition, clip);
    const needsMedia =
      Boolean(clip.sourceUrl) &&
      (clip.designLayer ? clip.designLayer.type === "image" || clip.designLayer.type === "video" : kind === "video" || kind === "overlay");
    if (!needsMedia) continue;
    const resolved = await opts.resolveSource(clip);
    if ("error" in resolved) return { ok: false, error: resolved.error };
    const info = await probe(ffprobePath, resolved.path);
    const isImageExt = !info.hasVideo && !info.durationSec; // still image probes with no video/audio stream duration semantics we use
    mediaByClip.set(clip.id, { path: resolved.path, probe: info, isImageExt: isImageExt && info.width > 0 ? isImageExt : isImageExt });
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

    if (clip.designLayer && UNSUPPORTED_SHAPE_KINDS.has(clip.designLayer.type)) {
      warnings.push(`"${clip.name || clip.designLayer.type}" (${clip.designLayer.type}) is not yet drawn by the server renderer and was skipped.`);
      continue;
    }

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
        `${current}drawtext=text='${text}':${align}:y=${y}:fontsize=${fontSize}:fontcolor=${color}@${clamp(clip.opacity, 0, 1)}:enable='${enable}'[${label}]`,
      );
      current = `[${label}]`;
      continue;
    }

    if (clip.designLayer?.type === "rect") {
      const layer = clip.designLayer;
      const color = (layer.fill ?? "#FFFFFF").replace("#", "0x");
      const w = Math.max(1, Math.round(clip.designWidth ?? 200));
      const h = Math.max(1, Math.round(clip.designHeight ?? 100));
      const label = nextLabel();
      filterParts.push(
        `${current}drawbox=x=${Math.round(clip.x)}:y=${Math.round(clip.y)}:w=${w}:h=${h}:color=${color}@${clamp(clip.opacity, 0, 1)}:t=fill:enable='${enable}'[${label}]`,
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
        `${current}drawtext=text='${text}':x=(w-text_w)/2:y=h-${size + 60}:fontsize=${size}:fontcolor=white:box=1:boxcolor=black@0.72:boxborderw=14:enable='${enable}'[${label}]`,
      );
      current = `[${label}]`;
      continue;
    }

    // Plain or semantic image/video media clip.
    const media = mediaByClip.get(clip.id);
    if (!media) {
      warnings.push(`"${clip.name || clip.id}" has no usable media and was skipped.`);
      continue;
    }
    const isImage = !media.probe.hasVideo;
    const idx = inputIndex;
    inputIndex += 1;
    if (isImage) {
      inputArgs.push("-loop", "1", "-t", localDurSec.toFixed(3), "-i", media.path);
    } else {
      const sourceInSec = clip.sourceInMs / 1000;
      inputArgs.push("-ss", sourceInSec.toFixed(3), "-t", (localDurSec * clip.speed).toFixed(3), "-i", media.path);
    }

    const boxW = Math.max(1, Math.round(clip.designWidth ?? W));
    const boxH = Math.max(1, Math.round(clip.designHeight ?? H));
    const chain: string[] = [];
    if (!isImage && clip.speed !== 1) chain.push(`setpts=(PTS-STARTPTS)/${clip.speed}`);
    else chain.push(`setpts=PTS-STARTPTS`);
    chain.push(`scale=${boxW}:${boxH}:force_original_aspect_ratio=decrease`);
    chain.push("format=rgba");
    if (clip.rotation) {
      chain.push(`rotate=${(clip.rotation * Math.PI) / 180}:fillcolor=black@0.0:ow=rotw(${(clip.rotation * Math.PI) / 180}):oh=roth(${(clip.rotation * Math.PI) / 180})`);
    }
    if (clip.opacity < 1) chain.push(`colorchannelmixer=aa=${clamp(clip.opacity, 0, 1)}`);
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

    const designX = clip.designLayer ? Math.round(clip.x) : null;
    const designY = clip.designLayer ? Math.round(clip.y) : null;
    const baseOverlayX = designX ?? `(W/2+${Math.round(clip.x)}-w/2)`;
    const overlayY = designY ?? `(H/2+${Math.round(clip.y)}-h/2)`;
    const slideTerms: string[] = [];
    if (incomingTransition?.kind === "slide") slideTerms.push(slideOffsetTerm(startSec, incomingTransition.durationMs, "in"));
    if (outgoingTransition?.kind === "slide") {
      const ownEndSec = startSec + clip.durationMs / 1000;
      slideTerms.push(slideOffsetTerm(ownEndSec - outgoingTransition.durationMs / 1000, outgoingTransition.durationMs, "out"));
    }
    const overlayX = slideTerms.length ? `(${baseOverlayX})+(${slideTerms.join("+")})` : baseOverlayX;
    const evalFrame = slideTerms.length ? ":eval=frame" : "";
    const label = nextLabel();
    // x/y must be quoted whenever they can contain a comma (the slide expression
    // does): ffmpeg's filtergraph syntax splits on bare commas to separate chained
    // filters, so an unquoted comma inside the expression gets misread as the end
    // of this filter and the start of a bogus new one ("No such filter: '0'").
    filterParts.push(`${current}[${srcLabel}]overlay=x='${overlayX}':y='${overlayY}':enable='${enable}'${evalFrame}[${label}]`);
    current = `[${label}]`;

    videoLabels.push({ label: srcLabel, clip, startMs: clip.startMs, endMs: clip.startMs + clip.durationMs });
    if (media.probe.hasAudio && clip.volume > 0) {
      const sourceInSec = clip.sourceInMs / 1000;
      const achain: string[] = [`atrim=start=${sourceInSec.toFixed(3)}:duration=${(localDurSec * clip.speed).toFixed(3)}`, "asetpts=PTS-STARTPTS"];
      if (clip.speed !== 1) achain.push(atempoChain(clip.speed));
      achain.push("aformat=channel_layouts=stereo");
      achain.push(`volume=${clamp(clip.volume, 0, 2)}`);
      if (clip.fadeInMs > 0) achain.push(`afade=t=in:st=0:d=${(clip.fadeInMs / 1000).toFixed(3)}`);
      if (clip.fadeOutMs > 0) {
        const fadeStart = Math.max(0, localDurSec - clip.fadeOutMs / 1000);
        achain.push(`afade=t=out:st=${fadeStart.toFixed(3)}:d=${(clip.fadeOutMs / 1000).toFixed(3)}`);
      }
      achain.push(`adelay=${Math.round(startSec * 1000)}|${Math.round(startSec * 1000)}`);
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
    if (clip.volume <= 0) continue;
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
    achain.push(`volume=${clamp(clip.volume, 0, 2)}`);
    if (clip.fadeInMs > 0) achain.push(`afade=t=in:st=0:d=${(clip.fadeInMs / 1000).toFixed(3)}`);
    if (clip.fadeOutMs > 0) {
      const fadeStart = Math.max(0, localDurSec - clip.fadeOutMs / 1000);
      achain.push(`afade=t=out:st=${fadeStart.toFixed(3)}:d=${(clip.fadeOutMs / 1000).toFixed(3)}`);
    }
    achain.push(`adelay=${Math.round(startSec * 1000)}|${Math.round(startSec * 1000)}`);
    const alabel = `a${idx}`;
    filterParts.push(`[${idx}:a]${achain.join(",")}[${alabel}]`);
    audioLabels.push(alabel);
  }

  // Guarantee at least one audio stream so the mux always has an audio track.
  inputArgs.push("-f", "lavfi", "-t", String(durationSec), "-i", "anullsrc=channel_layout=stereo:sample_rate=48000");
  const silentIdx = inputIndex;
  inputIndex += 1;
  audioLabels.unshift(`${silentIdx}:a`);

  const masterVolume = clamp(composition.masterVolume, 0, 2);
  filterParts.push(
    `${audioLabels.map((l) => `[${l}]`).join("")}amix=inputs=${audioLabels.length}:duration=longest:dropout_transition=0,volume=${masterVolume}[aout]`,
  );

  filterParts.push(`${current}format=yuv420p[vout]`);

  const name = (opts.outputName ?? "render").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 100) || "render";
  const outputPath = join(opts.outputDir, `${name}.mp4`);

  const args = [
    "-y",
    ...inputArgs,
    "-filter_complex",
    filterParts.join(";"),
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

  const { code, stderr } = await run(ffmpegPath, args);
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
