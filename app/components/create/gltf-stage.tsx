"use client";

import { useEffect, useRef, useState } from "react";
import type * as Three from "three";
import { directedPose, type CameraKey, MAX_MODEL_BYTES, type Hotspot } from "@/lib/create/model-camera";

const noHotspots:Hotspot[]=[];
type Runtime = {
  sample:(clip:number|undefined,t:number)=>void;
  clips:string[];
  render: (pose: { yaw: number; tilt: number; zoom: number; lift: number }) => void;
  project: (points: Hotspot[]) => ({ left: number; top: number; visible: boolean })[];
  setLight: (light: number) => void;
  dispose: () => void;
};

/** Streams a model with a hard byte cap, so an oversized upload can't stall the page. */
async function fetchModel(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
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

/** Builds the three.js scene: PBR materials as authored, studio environment light, soft ground shadow. */
async function createRuntime(canvas: HTMLCanvasElement, data: ArrayBuffer, url: string, light: number): Promise<Runtime> {
  const THREE = await import("three");
  const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
  const { RoomEnvironment } = await import("three/examples/jsm/environments/RoomEnvironment.js");

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = environment;

  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(2.5, 4, 3);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 0.5; key.shadow.camera.far = 12;
  key.shadow.radius = 4;
  const fill = new THREE.HemisphereLight(0xffffff, 0x8a7f74, 0.6);
  scene.add(key, fill);

  const base = url.split(/[?#]/)[0].replace(/[^/]*$/, "");
  const gltf = await new GLTFLoader().parseAsync(data, base);
  const model = gltf.scene;
  // Normalise into a unit sphere at the origin so camera paths and hotspots
  // mean the same thing for every model.
  const box = new THREE.Box3().setFromObject(model);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  if (!Number.isFinite(sphere.radius) || sphere.radius <= 0) throw new Error("empty");
  const holder = new THREE.Group();
  const centered=new THREE.Group();
  centered.position.sub(sphere.center);
  centered.add(model);
  const mixer=new THREE.AnimationMixer(model);
  let selected:number|undefined;
  let action:Three.AnimationAction|undefined;
  const sample=(clip:number|undefined,t:number)=>{
    if(clip!==selected){
      mixer.stopAllAction();
      selected=clip;
      const animation=clip===undefined?undefined:gltf.animations[clip];
      action=animation?mixer.clipAction(animation).reset().setLoop(THREE.LoopOnce,1).play():undefined;
      if(action)action.paused=true;
    }
    if(action){
      action.time=action.getClip().duration*Math.max(0,Math.min(1,t));
      mixer.update(0);
    }
  };
  holder.scale.setScalar(1 / sphere.radius);
  holder.add(centered);
  model.traverse((o) => { const m = o as Three.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  scene.add(holder);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.22 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const floor = (box.min.y - sphere.center.y) / sphere.radius - 0.002;

  const setLight = (value: number) => {
    const l = Math.max(0, Math.min(100, value)) / 100;
    key.intensity = 0.6 + l * 3.6;
    renderer.toneMappingExposure = 0.65 + l * 0.7;
  };
  setLight(light);

  let last = { yaw: 0, tilt: 0, zoom: 1, lift: 0 };
  const resize = () => {
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  };
  const render = (pose: typeof last) => {
    last = pose;
    resize();
    holder.position.y = pose.lift;
    ground.position.y = floor + pose.lift;
    const distance = 3.3 / Math.max(0.3, pose.zoom);
    camera.position.set(
      distance * Math.sin(pose.yaw) * Math.cos(pose.tilt),
      -distance * Math.sin(pose.tilt),
      distance * Math.cos(pose.yaw) * Math.cos(pose.tilt),
    );
    camera.lookAt(0, pose.lift * 0.5, 0);
    renderer.render(scene, camera);
  };
  const point = new THREE.Vector3();
  const project = (points: Hotspot[]) => points.map((p) => {
    point.set(p.x, p.y + last.lift, p.z).project(camera);
    return { left: (point.x + 1) * 50, top: (1 - point.y) * 50, visible: point.z < 1 && Math.abs(point.x) <= 1.05 && Math.abs(point.y) <= 1.05 };
  });
  const dispose = () => {
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
    scene.traverse((o) => {
      const m = o as Three.Mesh;
      m.geometry?.dispose?.();
      const materials = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of materials) {
        for (const value of Object.values(mat)) if (value && (value as Three.Texture).isTexture) (value as Three.Texture).dispose();
        mat.dispose();
      }
    });
    environment.dispose();
    pmrem.dispose();
    renderer.dispose();
  };
  return { render, project, setLight, dispose, sample, clips:gltf.animations.slice(0,256).map((clip,i)=>clip.name||"Animation "+(i+1)) };
}

/**
 * PBR glTF/GLB stage for Scene Studio. Same camera paths, object motion,
 * drag/keyboard rotation and reduced-motion rules as the OBJ stage, plus
 * authored materials/textures, environment lighting and model-space hotspots.
 */
export function GltfStage({ url, progress, light = 65, path = "orbit", motion = "still", tempo = 850, hotspots = noHotspots, cameraKeys, animationClip, onClips, editor }: {
  url: string;
  progress: number | null;
  light?: number;
  path?: string;
  motion?: string;
  tempo?: number;
  hotspots?: Hotspot[];
  cameraKeys?:CameraKey[];
  animationClip?:number;
  onClips?:(names:string[])=>void;
  editor?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const runtime = useRef<Runtime | null>(null);
  const [ready, setReady] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [spin, setSpin] = useState(0);
  const [spots, setSpots] = useState<{ left: number; top: number; visible: boolean }[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const drag = useRef<number | null>(null);
  const entered = useRef(false);
  const lightRef = useRef(light);
  useEffect(() => { lightRef.current = light; }, [light]);

  useEffect(() => {
    const abort = new AbortController();
    let disposed = false;
    (async () => {
      try {
        const data = await fetchModel(url, abort.signal);
        if (disposed || !canvas.current) return;
        const r = await createRuntime(canvas.current, data, url, lightRef.current);
        if (disposed) { r.dispose(); return; }
        runtime.current = r;
        setReady((v) => v + 1);
      } catch (e) {
        if (!disposed) setError(e instanceof Error && e.message === "too-large" ? "Model is larger than 25 MB · Showing the cover" : "Model unavailable · Showing the cover");
      }
    })();
    const el = canvas.current;
    const restored = () => setReady((v) => v + 1);
    el?.addEventListener("webglcontextrestored", restored);
    return () => {
      disposed = true;
      abort.abort();
      el?.removeEventListener("webglcontextrestored", restored);
      runtime.current?.dispose();
      runtime.current = null;
    };
  }, [url]);

  useEffect(()=>{if(runtime.current)onClips?.(runtime.current.clips)},[ready,onClips]);
  useEffect(() => { runtime.current?.setLight(light); }, [light, ready]);

  useEffect(() => {
    const r = runtime.current;
    if (!r) return;
    let frame = 0;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches || (progress === null && entered.current) || tempo <= 0;
    const begin = performance.now();
    const paint = (time: number) => {
      const t = reduced ? 1 : progress ?? Math.min(1, (time - begin) / tempo);
      if (t >= 1) entered.current = true;
      r.sample(animationClip,t);
      r.render(directedPose(cameraKeys,path, motion, t, spin));
      setSpots(r.project(hotspots));
      if (progress === null && t < 1) frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);
    const resize = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(paint); });
    if (canvas.current) resize.observe(canvas.current);
    return () => { cancelAnimationFrame(frame); resize.disconnect(); };
  }, [ready, progress, path, motion, tempo, spin, hotspots,cameraKeys,animationClip]);

  if (error) return <small className="ks-model-error" role="status">{error}</small>;
  const degrees = Math.round(((spin * 180) / Math.PI % 360 + 360) % 360);
  return (
    <div className="ks-model ks-gltf" data-model-ready={ready > 0 ? "true" : "false"}>
      <canvas
        ref={canvas}
        role="slider"
        aria-label="Rotate 3D model"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={degrees}
        tabIndex={0}
        style={{ width: "100%", height: "100%", display: "block", touchAction: "pan-y" }}
        onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = e.clientX - spin * 100; }}
        onPointerMove={(e) => { if (drag.current !== null && e.currentTarget.hasPointerCapture(e.pointerId)) setSpin((e.clientX - drag.current) / 100); }}
        onPointerUp={() => { drag.current = null; }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.stopPropagation(); e.preventDefault(); setSpin((s) => s + (e.key === "ArrowRight" ? 0.15 : -0.15)); }
        }}
      />
      {ready === 0 ? <small className="ks-model-loading" role="status">Loading 3D model…</small> : null}
      {hotspots.map((h, i) => {
        const s = spots[i];
        if (!s?.visible) return null;
        return (
          <div key={i} className="ks-hotspot" style={{ left: `${s.left}%`, top: `${s.top}%` }}>
            <button type="button" aria-expanded={open === i} aria-label={h.label} onClick={(e) => { e.stopPropagation(); setOpen(open === i ? null : i); }}>
              <span aria-hidden="true">{i + 1}</span>
            </button>
            {open === i ? (
              <div className="ks-hotspot-card" role="dialog" aria-label={h.label}>
                <strong>{h.label}</strong>
                {h.detail ? <p>{h.detail}</p> : null}
                {h.href ? <a href={h.href} onClick={(e) => { if (editor) e.preventDefault(); }}>Open ↗</a> : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
