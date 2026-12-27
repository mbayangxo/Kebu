export async function automaticCutout(
  image: { width: number; height: number; pixels: Uint8ClampedArray },
  mode: "point" | "portrait" | "salient",
  signal: AbortSignal,
  point?: { x: number; y: number },
) {
  const canvas = document.createElement("canvas");
  const { width, height } = image;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image editing is unavailable in this browser.");
  ctx.putImageData(new ImageData(new Uint8ClampedArray(image.pixels), width, height), 0, 0);
  const response = await fetch(mode === "salient" ? "/api/create/segment/salient" : "/api/create/segment", {
    method: "POST", signal, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode, point, imageUrl: canvas.toDataURL("image/png") }),
  });
  if (!response.ok) throw new Error(response.status === 401 ? "Sign in to use automatic selection." : "Selection unavailable. Try a manual tool.");
  const body = await response.json();
  if (body.width !== width || body.height !== height || !body.maskPngBase64) throw new Error("Selection did not match this image.");
  const maskImage = new Image();
  maskImage.src = "data:image/png;base64," + body.maskPngBase64;
  await maskImage.decode();
  ctx.drawImage(maskImage, 0, 0);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) mask[i] = rgba[i * 4]!;
  return mask;
}
