/**
 * Emoji & Sticker Studio — original, parametric vector characters.
 *
 * A sticker is a STRUCTURED spec (closed enums + two hex colors), never arbitrary SVG
 * or HTML. `renderStickerSvg` is the only thing that turns a spec into markup, and it
 * only ever emits paths/shapes it generates itself from that closed vocabulary — the
 * same "structured data, never arbitrary SVG/HTML" rule `lib/studio/elements-pack.ts`
 * already follows for the Design canvas's Elements. This is deliberately NOT the
 * device's native emoji font (what the Motion Editor's "Animated stickers" quick-insert
 * and the Design canvas's "stickers" Elements category both use today, per
 * docs/STUDIO-IMMERSIVE-CHECKLIST.md's Dec 18 audit) — every pixel here is Kebu's own,
 * reproducible from the spec alone, and exportable as a real file.
 */
import { z } from "zod";

export const FACE_SHAPES = ["circle", "rounded-square", "blob", "heart", "star"] as const;
export type FaceShape = (typeof FACE_SHAPES)[number];

export const EYE_STYLES = ["happy", "wink", "surprised", "closed", "heart", "star", "sleepy", "angry"] as const;
export type EyeStyle = (typeof EYE_STYLES)[number];

export const MOUTH_STYLES = ["smile", "open-laugh", "surprised-o", "smirk", "sad", "neutral", "tongue-out"] as const;
export type MouthStyle = (typeof MOUTH_STYLES)[number];

export const ACCESSORIES = ["none", "sunglasses", "party-hat", "halo", "sparkles", "tears-of-joy"] as const;
export type Accessory = (typeof ACCESSORIES)[number];

const hex = z.string().trim().regex(/^#[0-9a-f]{6}$/i, "Use a 6-digit hex color");

export const stickerSpecSchema = z.object({
  faceShape: z.enum(FACE_SHAPES).default("circle"),
  eyes: z.enum(EYE_STYLES).default("happy"),
  mouth: z.enum(MOUTH_STYLES).default("smile"),
  blush: z.boolean().default(false),
  accessory: z.enum(ACCESSORIES).default("none"),
  baseColor: hex.default("#FFD43B"),
  accentColor: hex.default("#2B2118"),
});
export type StickerSpec = z.infer<typeof stickerSpecSchema>;

export function defaultStickerSpec(): StickerSpec {
  return stickerSpecSchema.parse({});
}

/** Ten named character expressions — the founder's "character expressions" requirement. */
export const EXPRESSION_PRESETS: Record<string, Partial<StickerSpec>> = {
  happy: { eyes: "happy", mouth: "smile", blush: true, accessory: "none" },
  laughing: { eyes: "happy", mouth: "open-laugh", blush: true, accessory: "none" },
  loving: { eyes: "heart", mouth: "smile", blush: true, accessory: "none" },
  surprised: { eyes: "surprised", mouth: "surprised-o", blush: false, accessory: "none" },
  cool: { eyes: "closed", mouth: "smirk", blush: false, accessory: "sunglasses" },
  celebrating: { eyes: "star", mouth: "open-laugh", blush: true, accessory: "party-hat" },
  sleepy: { eyes: "sleepy", mouth: "neutral", blush: false, accessory: "none" },
  sad: { eyes: "closed", mouth: "sad", blush: false, accessory: "none" },
  winking: { eyes: "wink", mouth: "smirk", blush: true, accessory: "none" },
  angelic: { eyes: "happy", mouth: "smile", blush: true, accessory: "halo" },
  crying_laughing: { eyes: "closed", mouth: "open-laugh", blush: true, accessory: "tears-of-joy" },
  angry: { eyes: "angry", mouth: "sad", blush: false, accessory: "none" },
} as const;
export type ExpressionPresetName = keyof typeof EXPRESSION_PRESETS;

export function stickerFromExpression(preset: ExpressionPresetName, overrides: Partial<StickerSpec> = {}): StickerSpec {
  return stickerSpecSchema.parse({ ...EXPRESSION_PRESETS[preset], ...overrides });
}

// ── Pure, closed-vocabulary path generators ──────────────────────────────────────
// Every function below takes only already-validated enum/hex values and returns a
// fixed SVG fragment. None of them accept or echo free-form text.

const VB = 160; // viewBox is always 0 0 160 160
const CX = 80;
const CY = 86; // face center sits slightly below vertical middle to leave room for hats/halos

function faceShapePath(shape: FaceShape, fill: string): string {
  switch (shape) {
    case "circle":
      return `<circle cx="${CX}" cy="${CY}" r="58" fill="${fill}"/>`;
    case "rounded-square":
      return `<rect x="${CX - 56}" y="${CY - 56}" width="112" height="112" rx="28" fill="${fill}"/>`;
    case "blob":
      return `<path d="M80 26c34 0 56 24 58 54 2 28-20 54-58 54s-60-24-58-52S46 26 80 26Z" fill="${fill}"/>`;
    case "heart":
      return `<path d="M80 142s-54-32-54-70a30 30 0 0 1 54-18 30 30 0 0 1 54 18c0 38-54 70-54 70Z" fill="${fill}"/>`;
    case "star": {
      const points: string[] = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 58 : 26;
        const a = (Math.PI / 5) * i - Math.PI / 2;
        points.push(`${(CX + r * Math.cos(a)).toFixed(1)},${(CY + r * Math.sin(a)).toFixed(1)}`);
      }
      return `<polygon points="${points.join(" ")}" fill="${fill}"/>`;
    }
  }
}

function eyesPath(style: EyeStyle, fill: string): string {
  const lx = CX - 20;
  const rx = CX + 20;
  const ey = CY - 8;
  switch (style) {
    case "happy":
      return `<path d="M${lx - 9} ${ey} a9 9 0 0 1 18 0" stroke="${fill}" stroke-width="5" stroke-linecap="round" fill="none"/><path d="M${rx - 9} ${ey} a9 9 0 0 1 18 0" stroke="${fill}" stroke-width="5" stroke-linecap="round" fill="none"/>`;
    case "wink":
      return `<circle cx="${lx}" cy="${ey}" r="6" fill="${fill}"/><path d="M${rx - 9} ${ey} h18" stroke="${fill}" stroke-width="5" stroke-linecap="round"/>`;
    case "surprised":
      return `<circle cx="${lx}" cy="${ey}" r="8" fill="${fill}"/><circle cx="${rx}" cy="${ey}" r="8" fill="${fill}"/>`;
    case "closed":
      return `<path d="M${lx - 9} ${ey} h18" stroke="${fill}" stroke-width="5" stroke-linecap="round"/><path d="M${rx - 9} ${ey} h18" stroke="${fill}" stroke-width="5" stroke-linecap="round"/>`;
    case "heart": {
      const heartAt = (x: number) => `<path d="M${x} ${ey + 7} c-6-9 -17-3 -10 6 3 4 10 8 10 8s7-4 10-8c7-9 -4-15 -10-6Z" fill="${fill}"/>`;
      return heartAt(lx) + heartAt(rx);
    }
    case "star": {
      const starAt = (x: number) => `<polygon points="${x},${ey - 8} ${x + 3},${ey - 2} ${x + 9},${ey - 2} ${x + 4},${ey + 2} ${x + 6},${ey + 8} ${x},${ey + 4} ${x - 6},${ey + 8} ${x - 4},${ey + 2} ${x - 9},${ey - 2} ${x - 3},${ey - 2}" fill="${fill}"/>`;
      return starAt(lx) + starAt(rx);
    }
    case "sleepy":
      return `<path d="M${lx - 9} ${ey + 2} q9 -8 18 0" stroke="${fill}" stroke-width="5" stroke-linecap="round" fill="none"/><path d="M${rx - 9} ${ey + 2} q9 -8 18 0" stroke="${fill}" stroke-width="5" stroke-linecap="round" fill="none"/>`;
    case "angry":
      return `<path d="M${lx - 9} ${ey - 6} l18 6" stroke="${fill}" stroke-width="5" stroke-linecap="round"/><circle cx="${lx}" cy="${ey + 2}" r="5" fill="${fill}"/><path d="M${rx - 9} ${ey + 6} l18 -6" stroke="${fill}" stroke-width="5" stroke-linecap="round"/><circle cx="${rx}" cy="${ey + 2}" r="5" fill="${fill}"/>`;
  }
}

function mouthPath(style: MouthStyle, fill: string): string {
  const my = CY + 22;
  switch (style) {
    case "smile":
      return `<path d="M${CX - 16} ${my} q16 14 32 0" stroke="${fill}" stroke-width="5" stroke-linecap="round" fill="none"/>`;
    case "open-laugh":
      return `<path d="M${CX - 18} ${my - 4} q18 26 36 0 q-18 18 -36 0Z" fill="${fill}"/>`;
    case "surprised-o":
      return `<circle cx="${CX}" cy="${my}" r="9" fill="${fill}"/>`;
    case "smirk":
      return `<path d="M${CX - 14} ${my + 2} q10 10 26 -2" stroke="${fill}" stroke-width="5" stroke-linecap="round" fill="none"/>`;
    case "sad":
      return `<path d="M${CX - 16} ${my + 8} q16 -14 32 0" stroke="${fill}" stroke-width="5" stroke-linecap="round" fill="none"/>`;
    case "neutral":
      return `<path d="M${CX - 14} ${my} h28" stroke="${fill}" stroke-width="5" stroke-linecap="round"/>`;
    case "tongue-out":
      return `<path d="M${CX - 16} ${my - 2} q16 14 32 0Z" fill="${fill}"/><path d="M${CX - 6} ${my + 4} q6 10 12 0Z" fill="#E8577A"/>`;
  }
}

function accessoryPath(accessory: Accessory, accent: string): string {
  switch (accessory) {
    case "none":
      return "";
    case "sunglasses":
      return `<rect x="${CX - 34}" y="${CY - 18}" width="26" height="16" rx="6" fill="#111"/><rect x="${CX + 8}" y="${CY - 18}" width="26" height="16" rx="6" fill="#111"/><rect x="${CX - 8}" y="${CY - 14}" width="16" height="4" fill="#111"/>`;
    case "party-hat":
      return `<polygon points="${CX},${CY - 92} ${CX - 22},${CY - 46} ${CX + 22},${CY - 46}" fill="${accent}"/><circle cx="${CX}" cy="${CY - 94}" r="5" fill="#FFD43B"/>`;
    case "halo":
      return `<ellipse cx="${CX}" cy="${CY - 76}" rx="20" ry="7" fill="none" stroke="#F5D76E" stroke-width="5"/>`;
    case "sparkles":
      return [[CX - 48, CY - 40], [CX + 50, CY - 20], [CX - 40, CY + 36]]
        .map(([x, y]) => `<path d="M${x} ${y - 7} l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2Z" fill="#FFD43B"/>`)
        .join("");
    case "tears-of-joy":
      return `<path d="M${CX - 46} ${CY - 2} q-4 10 2 16 q6 -2 4 -12Z" fill="#74C0FC"/><path d="M${CX + 46} ${CY - 2} q4 10 -2 16 q-6 -2 -4 -12Z" fill="#74C0FC"/>`;
  }
}

function blushPath(enabled: boolean): string {
  if (!enabled) return "";
  return `<ellipse cx="${CX - 36}" cy="${CY + 8}" rx="9" ry="6" fill="#FF8FA3" opacity="0.6"/><ellipse cx="${CX + 36}" cy="${CY + 8}" rx="9" ry="6" fill="#FF8FA3" opacity="0.6"/>`;
}

/**
 * Renders a validated StickerSpec to a self-contained SVG string (viewBox 0 0 160
 * 160). Deterministic: the same spec always renders the same markup, so it's safe to
 * regenerate from a saved spec rather than storing rendered markup.
 */
export function renderStickerSvg(input: unknown): string {
  const spec = stickerSpecSchema.parse(input);
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VB} ${VB}" width="${VB}" height="${VB}" role="img" aria-label="sticker">`,
    faceShapePath(spec.faceShape, spec.baseColor),
    blushPath(spec.blush),
    eyesPath(spec.eyes, spec.accentColor),
    mouthPath(spec.mouth, spec.accentColor),
    accessoryPath(spec.accessory, spec.accentColor),
    `</svg>`,
  ];
  return parts.join("");
}

/**
 * data: URI form, for direct use as an <img src> without a separate export step.
 * URL-encoded (not base64) so this works identically in the browser and on the
 * server without a Buffer polyfill — same convention as the rest of this codebase
 * (e.g. app/create/demo/dklns-fixture/dklns-fixture.tsx).
 */
export function stickerSvgDataUri(input: unknown): string {
  const svg = renderStickerSvg(input);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
