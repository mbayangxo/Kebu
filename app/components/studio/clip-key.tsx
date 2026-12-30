import type { CompositionClip } from "@/lib/studio/composition";
import { parseHexColor } from "@/lib/studio/clip-color";
import { clipFilters } from "@/lib/studio/video-color";

function filterId(id: string) {
  return "studio-key-" + Array.from(id, c => c.codePointAt(0)!.toString(16)).join("-");
}

export function previewFilters(clip: CompositionClip) {
  const grade = clipFilters(clip);
  if (!clip.chromaEnabled) return grade;
  return "url(#" + filterId(clip.id) + ")" + (grade === "none" ? "" : " " + grade);
}

// Squared RGB distance, followed by a binary mask on the original alpha.
function distances(channel: number) {
  return Array.from({length: 256}, (_,i) => (((i-channel)/255)**2).toFixed(6)).join(" ");
}

export function ClipKey({clip}: {clip: CompositionClip}) {
  const color = parseHexColor(clip.chromaColor);
  if (!color || !clip.chromaEnabled) return null;
  const cutoff = clip.chromaSimilarity ** 2;
  return <filter id={filterId(clip.id)} colorInterpolationFilters="sRGB">
    <feComponentTransfer>
      <feFuncR type="table" tableValues={distances(color.r)} />
      <feFuncG type="table" tableValues={distances(color.g)} />
      <feFuncB type="table" tableValues={distances(color.b)} />
    </feComponentTransfer>
    <feColorMatrix type="matrix" values={`0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  100 100 100 0 ${-300*cutoff}`} result="mask" />
    <feComposite in="SourceGraphic" in2="mask" operator="in" />
  </filter>;
}
