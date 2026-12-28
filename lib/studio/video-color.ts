import { updateClip, type CompositionClip, type StudioComposition } from "./composition";
import { cssFilterFromGrade, parseHexColor } from "./clip-color";
import { mediaFilterCss, normalizeMediaAdjustments } from "./media-adjustments";

export const videoLooks = {
  Original: { brightness: 0, contrast: 0, saturation: 0, hueDegrees: 0, sepia: 0 },
  Noir: { brightness: -0.04, contrast: 0.35, saturation: -1, hueDegrees: 0, sepia: 0 },
  Amber: { brightness: 0.06, contrast: 0.1, saturation: 0.12, hueDegrees: -6, sepia: 0.35 },
  Faded: { brightness: 0.08, contrast: -0.17, saturation: -0.22, hueDegrees: 0, sepia: 0.12 },
};

export function gradeSources(composition: StudioComposition, targetId: string) {
  const pictureTracks = new Set(composition.tracks.filter(track =>
    track.kind === "video" || track.kind === "overlay").map(track => track.id));
  const target = composition.clips.find(clip => clip.id === targetId);
  if (!target || !pictureTracks.has(target.trackId) ||
    composition.tracks.some(track => track.id === target.trackId && track.locked)) return [];
  return composition.clips.filter(clip => clip.id !== targetId && pictureTracks.has(clip.trackId));
}

/** Copy the explicit grade only. Timing, keying, media and design adjustments stay intact. */
export function matchClipGrade(composition: StudioComposition, targetId: string, sourceId: string) {
  const source = gradeSources(composition, targetId).find(clip => clip.id === sourceId);
  if (!source) return { error: "Choose another picture clip and unlock the destination track." };
  return updateClip(composition, targetId, {
    brightness: source.brightness ?? 0,
    contrast: source.contrast ?? 0,
    saturation: source.saturation ?? 0,
    hueDegrees: source.hueDegrees ?? 0,
    sepia: source.sepia ?? 0,
  });
}

export function clipFilters(clip: CompositionClip) {
  return [clip.designLayer && mediaFilterCss(clip.designLayer), (clip.brightness || clip.contrast || clip.saturation) && cssFilterFromGrade(clip),
    clip.hueDegrees && `hue-rotate(${clip.hueDegrees}deg)`, clip.sepia && `sepia(${clip.sepia})`]
    .filter(Boolean).join(" ") || "none";
}

// Apply a key to a separate source frame, never the composite behind it.
export function keyFramePixels(data: Uint8ClampedArray, clip: CompositionClip) {
  const key = parseHexColor(clip.chromaColor);
  if (!clip.chromaEnabled || !key) return;
  const blend = clip.chromaBlend ?? 0;
  const threshold = 3 * (255 * clip.chromaSimilarity) ** 2;
  for (let i = 0; i < data.length; i += 4) {
    const distance = (data[i] - key.r) ** 2 + (data[i+1] - key.g) ** 2 + (data[i+2] - key.b) ** 2;
    if (distance <= threshold) data[i+3] = 0;
    else if (blend > 0) {
      const coverage = (Math.sqrt(distance / 3) / 255 - clip.chromaSimilarity) / blend;
      data[i+3] = Math.floor(data[i+3] * Math.min(1, coverage));
    }
  }
}

function matrix(coefficients: number[]) {
  const names = ["rr","rg","rb","gr","gg","gb","br","bg","bb"];
  return "colorchannelmixer=" + coefficients.map((v,i) => names[i] + "=" + v.toFixed(7)).join(":");
}

function saturation(amount: number) {
  const weights = [0.213, 0.715, 0.072];
  return matrix(Array.from({length:9}, (_,i) => (1-amount)*weights[i%3] + (i%4 === 0 ? amount : 0)));
}

// Match CSS filter order in RGB. Each stage clips its own output.
export function mp4ClipFilters(clip: CompositionClip) {
  const filters: string[] = [];
  if (clip.chromaEnabled && /^#[0-9a-f]{6}$/i.test(clip.chromaColor)) {
    const blend = clip.chromaBlend ?? 0;
    if (blend > 0) {
      // Older FFmpeg colorkey uses a different distance scale. Evaluate the
      // preview equation directly and retain any existing source transparency.
      const rgb = parseHexColor(clip.chromaColor)!;
      const squares = (["r","g","b"] as const).map(channel => `(${channel}(X,Y)-${rgb[channel]})^2`).join("+");
      const coverage = `clip((sqrt((${squares})/3)/255-${clip.chromaSimilarity})/${blend},0,1)`;
      // geq bilinear sampling clamps the final row and column to their neighbour.
      filters.push("format=gbrap", "pad=iw+1:ih+1:0:0",
        `geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*${coverage}'`, "crop=iw-1:ih-1");
    } else {
      filters.push(`colorkey=0x${clip.chromaColor.slice(1)}:${clip.chromaSimilarity}:0`);
    }
  }
  function grade(b: number, c: number, s: number) {
    const lut = (expr: string) => "lutrgb=" + ["r","g","b"].map(ch => ch + "='" + expr + "'").join(":");
    if (b !== 1) filters.push(lut(`val*${b}`));
    if (c !== 1) filters.push(lut(`(val-127.5)*${c}+127.5`));
    if (s !== 1) filters.push(saturation(s));
  }
  if (clip.designLayer) {
    const d = normalizeMediaAdjustments(clip.designLayer);
    grade(d.brightness, d.contrast, d.saturation);
    if (d.grayscale) filters.push(saturation(1-d.grayscale));
    if (d.blur) filters.push(`gblur=sigma=${d.blur}`);
  }
  grade(1+(clip.brightness ?? 0), 1+(clip.contrast ?? 0), 1+(clip.saturation ?? 0));
  if (clip.hueDegrees) {
    const angle = clip.hueDegrees * Math.PI / 180;
    const c = Math.cos(angle), s = Math.sin(angle);
    filters.push(matrix([
      .213+.787*c-.213*s, .715-.715*c-.715*s, .072-.072*c+.928*s,
      .213-.213*c+.143*s, .715+.285*c+.140*s, .072-.072*c-.283*s,
      .213-.213*c-.787*s, .715-.715*c+.715*s, .072+.928*c+.072*s,
    ]));
  }
  const amount = clip.sepia;
  if (amount) filters.push(matrix([.393,.769,.189,.349,.686,.168,.272,.534,.131]
    .map((v,i) => amount*v + (i%4 === 0 ? 1-amount : 0))));
  return filters;
}
