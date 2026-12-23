import { physicalMotion } from "./physical-motion";
import { z } from "zod";

/**
 * Shared camera choreography for 3D scenes. The OBJ renderer (model-stage) and the
 * glTF renderer (gltf-stage) both read these values, so a scene keeps the same
 * motion when an owner swaps a simple OBJ for a textured GLB.
 */
export const CAMERA_PATHS = ["orbit", "rise", "push", "sweep"] as const;
export const OBJECT_MOTIONS = ["still", "turn", "lift"] as const;
export type CameraPath = (typeof CAMERA_PATHS)[number];
export type ObjectMotion = (typeof OBJECT_MOTIONS)[number];
export type CameraPose = { yaw: number; tilt: number; zoom: number; lift: number };

const unit = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 1);
export const smoothstep = (t: number) => { const u = unit(t); return u * u * (3 - 2 * u); };

/** progress 0–1 along the scene; `spin` is the visitor's own drag rotation (radians). */
export function cameraPose(path: string | undefined, motion: string | undefined, progress: number, spin = 0): CameraPose {
  const u = smoothstep(progress);
  const yaw = (Number.isFinite(spin) ? spin : 0) + (path === "orbit" || !path ? u * 2.3 : path === "sweep" ? u - 0.5 : 0) + (motion === "turn" ? u * Math.PI * 2 : 0);
  const tilt = path === "rise" ? u * 1.35 - 0.7 : -0.18;
  const zoom = path === "push" ? 0.62 + 0.38 * u : 1;
  const lift = motion === "lift" ? 0.25 * (u - 1) : 0;
  return { yaw, tilt, zoom, lift };
}

/** Model-space hotspot: x/y/z are in the model's normalised unit sphere (−1…1). */
export const hotspotSchema = z.object({
  label: z.string().trim().min(1).max(60),
  x: z.number().min(-1.5).max(1.5),
  y: z.number().min(-1.5).max(1.5),
  z: z.number().min(-1.5).max(1.5),
  detail: z.string().trim().max(240).optional(),
  href: z.string().trim().max(500).refine((v) => !v || /^(https:\/\/|\/(?!\/)|#)[^\s\\]*$/i.test(v)).optional(),
});
export const hotspotsSchema = z.array(hotspotSchema).max(12);
export type Hotspot = z.infer<typeof hotspotSchema>;

/** glTF/GLB files go to the PBR renderer; anything else keeps the OBJ path. */
export function modelFormat(url: string): "gltf" | "obj" {
  const path = url.split(/[?#]/)[0].toLowerCase();
  return path.endsWith(".glb") || path.endsWith(".gltf") ? "gltf" : "obj";
}

/** Upper bound for a fetched model, enforced while streaming. */
export const MAX_MODEL_BYTES = 25 * 1024 * 1024;

/**
 * Streams a model with a hard byte cap, so an oversized upload can't stall
 * the page. Shared by every three.js-based model viewer (`gltf-stage.tsx`,
 * the immersive-space engine's own mesh import) — one streaming/cap
 * implementation, not a copy per caller.
 */
export async function fetchModel(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
  if (!response.ok || !response.body) throw new Error("unavailable");
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > MAX_MODEL_BYTES) throw new Error("too-large");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_MODEL_BYTES) { await reader.cancel(); throw new Error("too-large"); }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.byteLength; }
  return out.buffer;
}

export const cameraKeysSchema=z.array(z.object({
  at:z.number().int().min(0).max(100),
  yaw:z.number().min(-720).max(720),
  tilt:z.number().min(-85).max(85),
  zoom:z.number().min(.3).max(2),
  lift:z.number().min(-.75).max(.75),
  ease:z.enum(["linear","smooth","hold","settle"]),
})).min(2).max(16).refine(keys=>keys.every((key,i)=>!i||keys[i-1].at<key.at),"Order camera keys by time");
export type CameraKey=z.infer<typeof cameraKeysSchema>[number];

export function directedPose(keys:CameraKey[]|undefined,path:string|undefined,motion:string|undefined,progress:number,spin=0):CameraPose{
  if(!keys?.length)return cameraPose(path,motion,progress,spin);
  const at=unit(progress)*100;
  const end=keys.findIndex(k=>k.at>=at);
  const b=keys[end<0?keys.length-1:end];
  const a=end>0?keys[end-1]:b;
  const fraction=a===b?1:unit((at-a.at)/(b.at-a.at));
  const t=a.ease==="settle"?physicalMotion("settle",fraction):a.ease==="smooth"?smoothstep(fraction):a.ease==="hold"&&fraction<1?0:fraction;
  const interpolate=(field:keyof CameraPose)=>a[field]+(b[field]-a[field])*t;
  const object=cameraPose("custom",motion,progress,spin);
  return {yaw:interpolate("yaw")*Math.PI/180+object.yaw,tilt:interpolate("tilt")*Math.PI/180,
    zoom:interpolate("zoom"),lift:interpolate("lift")+object.lift};
}
