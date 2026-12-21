import sharp from "sharp";
import type { CompositionClip } from "./composition";

export function isGraphic(clip: CompositionClip) {
  return !!clip.designLayer && ["rect", "ellipse", "line", "frame", "icon"].includes(clip.designLayer.type);
}

// Keep external URLs, paint servers and arbitrary markup out of the rasterizer.
function paint(input: string | undefined, fallback: string) {
  const value = input?.trim();
  if (!value) return fallback;
  if (/^(?:#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})|[a-z]+|rgba?\([\d.,% ]+\))$/i.test(value)) return value;
  throw new Error("Unsupported graphic color");
}

export async function writeGraphic(clip: CompositionClip, path: string) {
  const layer = clip.designLayer!;
  const w = Math.round(clip.designWidth ?? 200);
  const h = Math.round(clip.designHeight ?? Math.max(48, layer.fontSize ?? 48));
  if (!(w >= 1 && w <= 4096 && h >= 1 && h <= 4096)) throw new Error("Invalid graphic dimensions");
  const line = layer.type === "line";
  const thickness = Math.min(512, Math.max(line ? 1 : 0, layer.strokeWidth ?? (line ? 2 : 0)));
  const pad = Math.ceil(thickness / 2);
  const stroke = paint(layer.stroke, line ? paint(layer.fill, "#FFFFFF") : "#111111");
  let fill = paint(layer.fill, "#E05A2B");
  let defs = "";
  if (layer.fillType === "linear_gradient") {
    const angle = (layer.gradientAngle ?? 135) * Math.PI / 180;
    const radius = Math.hypot(w, h) / 2;
    const dx = Math.cos(angle) * radius, dy = Math.sin(angle) * radius;
    defs = `<defs><linearGradient id="fill" gradientUnits="userSpaceOnUse"
      x1="${w / 2 - dx}" y1="${h / 2 - dy}" x2="${w / 2 + dx}" y2="${h / 2 + dy}">
      <stop stop-color="${paint(layer.gradientFrom, paint(layer.fill, "#FF6A00"))}"/>
      <stop offset="1" stop-color="${paint(layer.gradientTo, "#FF1F1F")}"/></linearGradient></defs>`;
    fill = "url(#fill)";
  }
  const radius = Math.max(0, Math.min(w / 2, h / 2, layer.cornerRadius ?? 0));
  let body = line ? `<path d="M0 ${h / 2} H${w}"/>`
    : layer.type === "ellipse" ? `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}"/>`
    : `<rect width="${w}" height="${h}" rx="${radius}"/>`;
  if (layer.type === "icon") {
    const glyph = (layer.text || "★").slice(0, 80).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const size = Math.max(1, Math.min(4096, layer.fontSize ?? Math.min(w, h)));
    body += `<text x="${w / 2}" y="${h / 2 + size * 0.35}" text-anchor="middle" stroke="none"
      fill="${paint(layer.color, "#FFFFFF")}" font-family="sans-serif" font-size="${size}" font-weight="700">${glyph}</text>`;
  }
  const width = w + 2 * pad, height = h + 2 * pad;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"
    viewBox="-${pad} -${pad} ${width} ${height}">${defs}<g fill="${fill}" stroke="${stroke}" stroke-width="${thickness}">${body}</g></svg>`;
  await sharp(Buffer.from(svg)).png().toFile(path);
  return { width, height, pad };
}
