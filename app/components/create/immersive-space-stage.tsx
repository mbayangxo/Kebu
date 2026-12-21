"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import type * as Three from "three";
import "./immersive-space.css";
import {
  cameraFlight,
  lookAround,
  quadMatrix3d,
  type CameraPose,
  type ImmersiveSpace,
  type Vec3,
} from "@/lib/create/immersive-space";
import type { BuiltSpace } from "@/lib/create/immersive-space-three";

export type SpaceStageHandle = {
  /** Binary glTF of the current scene (for Blender and other 3D tools). */
  exportGlb: () => Promise<Blob | null>;
  /** The camera as the visitor sees it now (for "use this view" in the editor). */
  currentPose: () => CameraPose | null;
  cameraStream: () => MediaStream | undefined;
  /**
   * Render the current view to an image, with each chapter's marker position
   * (0–1 of the frame). Used to make original stills of a space, e.g. a
   * lightweight fallback for visitors without 3D.
   */
  captureStill: (type?: "image/webp" | "image/jpeg" | "image/png", quality?: number) => {
    dataUrl: string;
    width: number;
    height: number;
    hotspots: { stopId: string; label: string; x: number; y: number; visible: boolean }[];
  } | null;
};

type Runtime = {
  renderer: Three.WebGLRenderer;
  scene: Three.Scene;
  camera: Three.PerspectiveCamera;
  built: BuiltSpace;
  THREE: typeof Three;
  envTarget: Three.WebGLRenderTarget;
};

/** The Three.js renderer requires WebGL 2. Release the capability probe immediately. */
export function canUseWebGL(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const c = document.createElement("canvas");
    const context = c.getContext("webgl2");
    context?.getExtension("WEBGL_lose_context")?.loseContext();
    return context !== null;
  } catch {
    return false;
  }
}

/**
 * Renders an ImmersiveSpace with three.js and flies the camera between its
 * stops. Interaction (drag, keys, tilt) belongs to the parent, which passes a
 * normalised `look` offset; hotspots are real buttons pinned to 3D anchors.
 * Draws only while something moves; reduced motion jumps between stops and
 * keeps the sky still.
 */
export const ImmersiveSpaceStage = forwardRef<SpaceStageHandle, {
  space: ImmersiveSpace;
  stop: number;
  look: { x: number; y: number };
  reducedMotion: boolean;
  onSelectStop?: (index: number) => void;
  onReady?: () => void;
  onFail?: (reason: string) => void;
  /** Accessible name for the canvas. */
  label: string;
  /** Hotspot buttons duplicate other controls: keep them out of the tab order. */
  hotspotsInTabOrder?: boolean;
  /** Live HTML pinned onto a television screen in the scene, with true perspective. */
  screen?: { objectId: string; width: number; height: number; children: ReactNode };
}>(function ImmersiveSpaceStage({ space, stop, look, reducedMotion, onSelectStop, onReady, onFail, label, hotspotsInTabOrder = false, screen }, ref) {
  const screenEl = useRef<HTMLDivElement>(null);
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const spots = useRef<(HTMLButtonElement | null)[]>([]);
  const runtime = useRef<Runtime | null>(null);
  const state = useRef({
    pose: null as CameraPose | null,
    from: null as CameraPose | null,
    to: null as CameraPose | null,
    startedAt: 0,
    duration: 1400,
    chapter: "",
    waypoints: [] as CameraPose[],
    look: { x: 0, y: 0 },
    wantLook: look,
    frame: 0,
    dirty: true,
    /** Rolling render cost; slow devices drop the sky drift and resolution. */
    cost: 0,
    lite: false,
    /** Gap between consecutive rendered frames (catches a slow GPU, not just slow JS). */
    gap: 0,
    lastRender: 0,
  });
  const callbacks = useRef({ onSelectStop, onReady, onFail });
  callbacks.current = { onSelectStop, onReady, onFail };
  const [ready, setReady] = useState(false);
  const spaceKey = JSON.stringify(space);

  // Build (and rebuild when the spec changes — Studio edits stream in here).
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const el = canvas.current;
    if (!el) return;
    (async () => {
      try {
        const THREE = await import("three");
        const { RoomEnvironment } = await import("three/examples/jsm/environments/RoomEnvironment.js");
        const { buildSpace } = await import("@/lib/create/immersive-space-three");
        if (cancelled) return;
        const parsedSpace = JSON.parse(spaceKey) as ImmersiveSpace;
        const built = await buildSpace(THREE, parsedSpace, { motion: !reducedMotion, signal: controller.signal });
        if (cancelled) {
          built.dispose();
          return;
        }
        let rt = runtime.current;
        if (!rt) {
          const renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: false });
          renderer.outputColorSpace = THREE.SRGBColorSpace;
          renderer.toneMapping = THREE.ACESFilmicToneMapping;
          renderer.shadowMap.enabled = true;
          renderer.shadowMap.type = THREE.PCFShadowMap;
          // Refresh shadows on geometry changes and during object motion.
          renderer.shadowMap.autoUpdate = false;
          renderer.setPixelRatio(Math.min(1.75, window.devicePixelRatio || 1));
          const scene = new THREE.Scene();
          const pmrem = new THREE.PMREMGenerator(renderer);
          const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
          pmrem.dispose();
          scene.environment = envTarget.texture;
          const camera = new THREE.PerspectiveCamera(55, 1, 0.03, 120);
          rt = { renderer, scene, camera, THREE, envTarget, built: null as unknown as BuiltSpace };
        } else {
          rt.scene.remove(rt.built.root);
          rt.built.dispose();
        }
        rt.built = built;
        rt.scene.add(built.root);
        rt.renderer.shadowMap.needsUpdate = true;
        rt.scene.background = new THREE.Color(parsedSpace.time === "night" ? "#060b1c" : "#0b1430");
        rt.scene.environmentIntensity = parsedSpace.time === "night" ? 0.3 : parsedSpace.time === "sunset" ? 0.7 : 1;
        rt.renderer.toneMappingExposure = parsedSpace.lighting.exposure * (parsedSpace.time === "night" ? 0.72 : parsedSpace.time === "sunset" ? 0.92 : 1);
        runtime.current = rt;
        state.current.dirty = true;
        setReady(true);
        callbacks.current.onReady?.();
      } catch (err) {
        if (!cancelled) callbacks.current.onFail?.(err instanceof Error ? err.message : "webgl");
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [spaceKey, reducedMotion]);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const onContextLost = () => {
      setReady(false);
      callbacks.current.onFail?.("webgl context lost");
    };
    el.addEventListener("webglcontextlost", onContextLost);
    return () => el.removeEventListener("webglcontextlost", onContextLost);
  }, []);

  // Full teardown on unmount.
  useEffect(() => () => {
    const rt = runtime.current;
    if (!rt) return;
    rt.built.dispose();
    rt.envTarget.dispose();
    rt.renderer.dispose();
    runtime.current = null;
  }, []);

  // Fly to the chosen stop.
  useEffect(() => {
    const s = state.current;
    const chosen = space.stops[Math.max(0, Math.min(space.stops.length - 1, stop))]!;
    const el = host.current;
    const portrait = el ? el.clientHeight > el.clientWidth * 1.15 : false;
    const target = (portrait && chosen.portraitCamera) || chosen.camera;
    const to: CameraPose = { position: [...target.position] as Vec3, target: [...target.target] as Vec3, fov: target.fov };
    const entering = s.chapter !== chosen.id && !!s.pose;
    s.chapter = chosen.id;
    s.waypoints = entering ? chosen.waypoints ?? [] : [];
    s.duration = entering ? (chosen.flightSeconds ?? 1.4) * 1000 : 0;
    s.from = s.duration && !reducedMotion ? s.pose : null;
    s.to = to;
    s.startedAt = performance.now();
    if (!s.from) s.pose = to;
    s.dirty = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stop, spaceKey, reducedMotion]);

  useEffect(() => {
    state.current.wantLook = look;
    state.current.dirty = true;
  }, [look]);

  // Render loop: runs only while the camera moves, the look eases or the sky drifts.
  useEffect(() => {
    if (!ready) return;
    const s = state.current;
    const box = { w: 0, h: 0 };
    const resize = () => {
      const el = host.current, rt = runtime.current;
      if (!el || !rt) return;
      box.w = el.clientWidth || 1;
      box.h = el.clientHeight || 1;
      rt.renderer.setSize(box.w, box.h, false);
      rt.camera.aspect = box.w / box.h;
      rt.camera.updateProjectionMatrix();
      s.dirty = true;
    };
    resize();
    const observer = new ResizeObserver(resize);
    if (host.current) observer.observe(host.current);
    let visible = !document.hidden;
    const onVis = () => { visible = !document.hidden; s.dirty = true; };
    document.addEventListener("visibilitychange", onVis);

    const loop = (now: number) => {
      s.frame = requestAnimationFrame(loop);
      const rt = runtime.current;
      if (!rt || !visible || !s.to) return;
      let moving = false;
      if (s.from && !reducedMotion) {
        const t = Math.min(1, (now - s.startedAt) / s.duration);
        s.pose = cameraFlight(s.from, s.to, s.waypoints, t);
        if (t < 1) moving = true; else s.from = null;
      } else s.pose = s.to;
      const k = reducedMotion ? 1 : 0.14;
      s.look.x += (s.wantLook.x - s.look.x) * k;
      s.look.y += (s.wantLook.y - s.look.y) * k;
      if (Math.abs(s.wantLook.x - s.look.x) + Math.abs(s.wantLook.y - s.look.y) > 0.0005) moving = true;
      const skyMoved = rt.built.tick(s.lite ? Infinity : now / 1000) && !s.lite;
      if (rt.built.objectsMoved) {
        rt.renderer.shadowMap.needsUpdate = true;
        moving = true;
      }
      if (!moving && !skyMoved && !s.dirty) return;
      s.dirty = false;
      const pose = lookAround(s.pose!, s.look);
      rt.camera.position.set(...pose.position);
      rt.camera.fov = pose.fov;
      rt.camera.updateProjectionMatrix();
      rt.camera.lookAt(...pose.target);
      const t0 = performance.now();
      rt.renderer.render(rt.scene, rt.camera);
      s.cost = s.cost * 0.85 + (performance.now() - t0) * 0.15;
      if (s.lastRender && now - s.lastRender < 500) s.gap = s.gap * 0.8 + (now - s.lastRender) * 0.2;
      s.lastRender = now;
      if (!s.lite && (s.cost > 45 || s.gap > 90)) {
        // Too slow for smooth motion here: keep the scene, stop ambient animation, lower resolution.
        s.lite = true;
        rt.renderer.setPixelRatio(1);
        resize();
      }
      // Pin live screen content onto the TV glass.
      const sc = screenRef.current, el = screenEl.current;
      const corners = sc ? rt.built.screens.get(sc.objectId) : undefined;
      if (sc && el && corners) {
        const pts = corners.map((c) => c.clone().project(rt.camera));
        const inFront = pts.every((p) => p.z < 1);
        const m = inFront ? quadMatrix3d(sc.width, sc.height, pts.map((p) => [((p.x + 1) / 2) * box.w, ((1 - p.y) / 2) * box.h])) : null;
        el.style.transform = m ?? "scale(0)";
      }
      // Pin hotspot buttons to their 3D anchors.
      space.stops.forEach((st, i) => {
        const btn = spots.current[i];
        if (!btn || !st.hotspot) return;
        const origin = rt.built.anchors.get(`${st.hotspot.objectId}@origin`);
        if (!origin) return;
        const p = new rt.THREE.Vector3(origin.x + st.hotspot.offset[0], origin.y + st.hotspot.offset[1], origin.z + st.hotspot.offset[2]);
        p.project(rt.camera);
        const onScreen = p.z < 1 && p.x > -1.05 && p.x < 1.05 && p.y > -1.05 && p.y < 1.05;
        btn.style.transform = `translate(${((p.x + 1) / 2) * box.w}px, ${((1 - p.y) / 2) * box.h}px)`;
        btn.dataset.visible = onScreen ? "true" : "false";
      });
    };
    s.frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(s.frame);
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [ready, reducedMotion, space.stops]);

  useImperativeHandle(ref, () => ({
    async exportGlb() {
      const rt = runtime.current;
      if (!rt) return null;
      const { exportSpaceGlb } = await import("@/lib/create/immersive-space-three");
      return exportSpaceGlb(rt.THREE, rt.built);
    },
    cameraStream() {
      state.current.dirty = true;
      return runtime.current?.renderer.domElement.captureStream(30);
    },
    currentPose() {
      const s = state.current;
      return s.pose ? lookAround(s.pose, s.look) : null;
    },
    captureStill(type = "image/webp", quality = 0.82) {
      const rt = runtime.current, s = state.current;
      if (!rt || !s.pose) return null;
      const pose = lookAround(s.pose, s.look);
      rt.camera.position.set(...pose.position);
      rt.camera.fov = pose.fov;
      rt.camera.updateProjectionMatrix();
      rt.camera.lookAt(...pose.target);
      // Render and read back in the same task, so the drawing buffer is still intact.
      rt.renderer.render(rt.scene, rt.camera);
      const canvasEl = rt.renderer.domElement;
      const dataUrl = canvasEl.toDataURL(type, quality);
      const hotspots = space.stops.flatMap((st) => {
        if (!st.hotspot) return [];
        const origin = rt.built.anchors.get(`${st.hotspot.objectId}@origin`);
        if (!origin) return [];
        const p = new rt.THREE.Vector3(origin.x + st.hotspot.offset[0], origin.y + st.hotspot.offset[1], origin.z + st.hotspot.offset[2]).project(rt.camera);
        const visible = p.z < 1 && p.x > -0.95 && p.x < 0.95 && p.y > -0.95 && p.y < 0.95;
        return [{ stopId: st.id, label: st.hotspot.label, x: Math.round(((p.x + 1) / 2) * 1000) / 1000, y: Math.round(((1 - p.y) / 2) * 1000) / 1000, visible }];
      });
      return { dataUrl, width: canvasEl.width, height: canvasEl.height, hotspots };
    },
  }), [space.stops]);

  // Click on the 3D scene: if it hits an object that a stop points at, go there.
  const down = useRef<{ x: number; y: number } | null>(null);
  function pick(clientX: number, clientY: number) {
    const rt = runtime.current, el = host.current;
    if (!rt || !el) return;
    const r = el.getBoundingClientRect();
    const ray = new rt.THREE.Raycaster();
    ray.setFromCamera(new rt.THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), rt.camera);
    const hit = ray.intersectObject(rt.built.root, true).find((h) => typeof h.object.userData.objectId === "string");
    const id = hit?.object.userData.objectId as string | undefined;
    if (!id) return;
    const i = space.stops.findIndex((st) => st.hotspot?.objectId === id);
    if (i >= 0) callbacks.current.onSelectStop?.(i);
  }

  return (
    <div
      ref={host}
      className="kebu-space-stage"
      data-ready={ready ? "true" : "false"}
      data-testid="space-stage"
      onPointerDown={(e) => { down.current = { x: e.clientX, y: e.clientY }; }}
      onPointerUp={(e) => {
        const d = down.current;
        down.current = null;
        if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6 && !(e.target as HTMLElement).closest("button, a")) pick(e.clientX, e.clientY);
      }}
      style={{ position: "absolute", inset: 0, overflow: "hidden" }}
    >
      <canvas ref={canvas} role="img" aria-label={label} style={{ display: "block", width: "100%", height: "100%" }} />
      {screen ? (
        <div ref={screenEl} className="kebu-space-screen" data-testid="space-screen"
          style={{ position: "absolute", left: 0, top: 0, width: screen.width, height: screen.height, transformOrigin: "0 0", transform: "scale(0)", pointerEvents: "none" }}>
          {screen.children}
        </div>
      ) : null}
      {space.stops.map((st, i) => st.hotspot ? (
        <button
          key={st.id}
          ref={(b) => { spots.current[i] = b; }}
          type="button"
          className="kebu-space-spot"
          data-visible="false"
          aria-pressed={i === stop}
          aria-label={st.hotspot.label}
          title={st.hotspot.label}
          tabIndex={hotspotsInTabOrder ? 0 : -1}
          aria-hidden={hotspotsInTabOrder ? undefined : true}
          onClick={() => callbacks.current.onSelectStop?.(i)}
        >
          <span aria-hidden="true" />
        </button>
      ) : null)}
    </div>
  );
});
