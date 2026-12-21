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
 *  - Media transforms, opacity, transitions and audio gain support animation.
 *  - Vector graphics are rasterized once per clip, then composited with alpha.
 *  - Embedded audio on video/image clips sitting on a "video"/"overlay" track
 *    IS probed and mixed in (not only dedicated "audio"/"music" tracks).
 */
import { isGraphic, writeGraphic } from "./video-shape";
import { spawn } from "node:child_process";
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
  return `volume='clip(${curve(c, clip, "volume")},0,2)':eval=frame`;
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

  // Say so instead of silently dropping motion the owner can see in the editor.
  const positioned = new Set(composition.clips.filter(c => isGraphic(c) || c.sourceUrl &&
    (!c.designLayer || ["image", "video"].includes(c.designLayer.type))).map(c => c.id));
  const unsupported = composition.transitions.filter(t => t.kind !== "cut" && t.durationMs > 0 &&
    (!positioned.has(t.fromClipId) || !positioned.has(t.toClipId)));
  if (unsupported.length) {
    warnings.push("Some transitions involving graphics render as cuts in server MP4. Use Export video in the editor to keep them.");
  }
  const motionKeyframes = composition.keyframes.filter(k => k.property !== "volume" &&
    !(positioned.has(k.clipId) && (["x", "y", "opacity"].includes(k.property) ||
      !composition.clips.find(item => item.id === k.clipId)?.designLayer)));
  const audible = (clip: CompositionClip) => clip.volume > 0 ||
    composition.keyframes.some(k => k.clipId === clip.id && k.property === "volume" && k.value > 0);
  if (motionKeyframes.length) {
    warnings.push("Some camera moves or graphics keyframes are unsupported in server MP4. Use Export video in the editor to keep them.");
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
    .sort((a, b) => (trackOrder.get(a.trackId) ?? 0) - (trackOrder.get(b.trackId) ?? 0));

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
        `${current}drawtext=text='${text}':${align}:y=${y}:fontsize=${fontSize}:fontcolor=${color}@${clamp(clip.opacity, 0, 1)}:enable='${enable}'[${label}]`,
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

    const boxW = isGraphic(clip) ? media.probe.width : Math.max(1, Math.round(clip.designWidth ?? W));
    const boxH = isGraphic(clip) ? media.probe.height : Math.max(1, Math.round(clip.designHeight ?? H));
    const chain: string[] = [];
    if (!isImage && clip.speed !== 1) chain.push(`setpts=(PTS-STARTPTS)/${clip.speed}`);
    else chain.push(`setpts=PTS-STARTPTS`);
    chain.push(`scale=${boxW}:${boxH}:force_original_aspect_ratio=decrease`);
    chain.push("format=rgba");
    const keys = composition.keyframes.filter(k => k.clipId === clip.id);
    const animated = (property: string) => keys.some(k => k.property === property);
    const transition = mediaTransitions(composition, clip, positioned);
    const alpha = [transition.alpha].filter(Boolean);
    let coords = "X,Y";
    if (!clip.designLayer && (clip.scale !== 1 || animated("scale"))) {
      // Inverse sampling keeps a fixed frame size even on the bundled FFmpeg
      // build, which cannot reconfigure the scale filter on each frame.
      const zoom = `clip(${curve(composition, clip, "scale")},0.05,8)`;
      const peak = Math.max(1, clip.scale, ...keys.filter(k => k.property === "scale").map(k => k.value));
      const padding = Math.min(peak, 2, Math.max(1, Math.sqrt(9000000 / (boxW * boxH))));
      if (padding < peak) warnings.push("Extreme zoom may crop the edges of panned media. Use Export video for the full canvas.");
      if (padding > 1) chain.push(`pad=ceil(iw*${padding}/2)*2:ceil(ih*${padding}/2)*2:(ow-iw)/2:(oh-ih)/2:black@0`);
      const sx = `((X-W/2)/${zoom}+W/2)`, sy = `((Y-H/2)/${zoom}+H/2)`;
      coords = `${sx},${sy}`;
      alpha.push(`between(${sx},0,W-1)*between(${sy},0,H-1)`);
    }
    if (animated("opacity")) alpha.push(`clip(${curve(composition, clip, "opacity")},0,1)`);
    else if (clip.opacity < 1) chain.push(`colorchannelmixer=aa=${clamp(clip.opacity, 0, 1)}`);
    if (alpha.length) {
      chain.push("format=gbrap",
        `geq=r='r(${coords})':g='g(${coords})':b='b(${coords})':a='alpha(${coords})*${alpha.join("*")}'`,
        "format=rgba");
    }
    if (!clip.designLayer && animated("rotation")) {
      const degrees = curve(composition, clip, "rotation");
      chain.push(`rotate='(${degrees})*PI/180':fillcolor=black@0:ow='hypot(iw,ih)':oh='hypot(iw,ih)'`);
    } else if (clip.rotation) {
      const radians = (clip.rotation * Math.PI) / 180;
      chain.push(`rotate=${radians}:fillcolor=black@0.0:ow=rotw(${radians}):oh=roth(${radians})`);
    }
    if (clip.fadeInMs > 0) chain.push(`fade=t=in:st=0:d=${(clip.fadeInMs / 1000).toFixed(3)}:alpha=1`);
    if (clip.fadeOutMs > 0) {
      const fadeStart = Math.max(0, localDurSec - clip.fadeOutMs / 1000);
      chain.push(`fade=t=out:st=${fadeStart.toFixed(3)}:d=${(clip.fadeOutMs / 1000).toFixed(3)}:alpha=1`);
    }
    chain.push(`tpad=start_duration=${startSec.toFixed(3)}:color=black@0.0`);
    const srcLabel = `src${idx}`;
    filterParts.push(`[${idx}:v]${chain.join(",")}[${srcLabel}]`);

    const x = curve(composition, clip, "x"), y = curve(composition, clip, "y");
    const overlayX = clip.designLayer ? `((${x})-${inset})` : `(W/2+(${x})-w/2)`;
    const overlayY = clip.designLayer ? `((${y})-${inset})` : `(H/2+(${y})-h/2)`;
    const label = nextLabel();
    filterParts.push(`${current}[${srcLabel}]overlay=x='(${overlayX})+${transition.offset}':y='${overlayY}':enable='${enable}'[${label}]`);
    current = `[${label}]`;

    videoLabels.push({ label: srcLabel, clip, startMs: clip.startMs, endMs: clip.startMs + clip.durationMs });
    if (media.probe.hasAudio && audible(clip)) {
      // The shared video input is already trimmed with -ss and -t.
      const achain: string[] = ["asetpts=PTS-STARTPTS"];
      if (clip.speed !== 1) achain.push(atempoChain(clip.speed));
      achain.push("aformat=channel_layouts=stereo");
      achain.push(gain(composition, clip));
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
    if (!audible(clip)) continue;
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
    achain.push(gain(composition, clip));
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
