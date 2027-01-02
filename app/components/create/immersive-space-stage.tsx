"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from "react";
import type * as Three from "three";
import "./immersive-space.css";
import {
  advanceFlyCamera,
  advanceOrbitCamera,
  advanceWalkCamera,
  cameraBetween,
  collidableObstaclesOf,
  initialSpawnExemptions,
  lookAround,
  quadMatrix3d,
  updateSpawnExemptions,
  type CameraPose,
  type FreeNavigationInput,
  type ImmersiveSpace,
  type ModelCollisionFootprint,
  type Vec3,
} from "@/lib/create/immersive-space";
import type { BuiltSpace } from "@/lib/create/immersive-space-three";

export type StageScreen = { objectId: string; width: number; height: number; children: ReactNode };

export type StillRequest = {
  width: number;
  height: number;
  /** Chapter to frame (its portrait camera when taller than wide); omitted = the current view. */
  stop?: number;
  /** Transparent background; with hideRoom, a product render of just the objects. */
  transparent?: boolean;
  hideRoom?: boolean;
  /** Draw what is on the screens (pictures and current video frames) into the render. */
  includeScreens?: boolean;
  type?: "image/png" | "image/webp" | "image/jpeg";
  quality?: number;
};
export type StillResult = { blob: Blob; width: number; height: number; skippedScreens: string[] };

export type VideoRequest = {
  width: number;
  height: number;
  /** Chapters to fly through, in order; omitted or empty = every chapter. */
  stops?: number[];
  /** Seconds to hold the camera at each chapter before flying to the next (min 0.5s). */
  secondsPerStop?: number;
  /** Frames per second of the recording (clamped 10-60). */
  fps?: number;
};
export type VideoResult = { blob: Blob; width: number; height: number; mimeType: string; durationMs: number };

export type SpaceStageHandle = {
  /** Render any view at any size (independent of the on-page canvas), for downloads and the asset library. */
  renderStill: (req: StillRequest) => Promise<StillResult | null>;
  /**
   * Record a flythrough video of the space's own chapters, in order, reusing
   * the same eased camera flight the live visitor navigation uses between
   * stops. Browser-native (canvas.captureStream + MediaRecorder): webm only
   * (vp9, falling back to vp8 or plain webm by what the browser actually
   * supports) — mp4 is deliberately not offered, since real-world
   * MediaRecorder mp4 support is inconsistent across browsers even where a
   * given browser reports it as supported. Captures the WebGL canvas only:
   * not the surrounding chapter text/nav chrome, and — unlike renderStill —
   * not live screen content composited per frame (named V1 limits, not
   * silent gaps). Returns null if no supported video MIME type exists.
   */
  recordFlythrough: (req: VideoRequest) => Promise<VideoResult | null>;
  /** Binary glTF of the current scene (for Blender and other 3D tools). */
  exportGlb: () => Promise<Blob | null>;
  /** The camera as the visitor sees it now (for "use this view" in the editor). */
  currentPose: () => CameraPose | null;
  /** Live MediaStream of the canvas, for recording a walkthrough video (space-recorder.tsx). */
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
  listener: Three.AudioListener;
};

/** True when this browser can draw WebGL at all (checked once, cheaply). */
export function canUseWebGL(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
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
  screen?: StageScreen;
  /** Live HTML pinned onto any number of screens (phones, laptops, billboards, frames…). */
  screens?: StageScreen[];
  /** Object offsets from timelines (see BuiltSpace.pose). */
  poses?: Record<string, Partial<Record<"x" | "y" | "z" | "rotationY" | "scale", number>>>;
  /** Any click on a scene object (after the hotspot→chapter behaviour). */
  onObjectClick?: (objectId: string) => void;
  /** Pointer rests on a scene object (mouse/pen only); null when it leaves. */
  onObjectHover?: (objectId: string | null) => void;
  /** Objects that react to clicks (shown with a pointer cursor). */
  interactiveIds?: string[];
  /**
   * Continuous navigation mode (ledger D34). "chapters" (the default) jumps
   * between fixed authored camera chapters exactly as before — every
   * existing caller is unaffected. "walk"/"fly" advance the pose every
   * frame from `navInput`; "orbit" advances it from `orbitInput`, rotating
   * around the current chapter's own authored camera target. Switching
   * away from "chapters" and back resumes the normal chapter flight from
   * wherever the visitor ends up — it never snaps.
   */
  navigationMode?: "chapters" | "walk" | "fly" | "orbit";
  /** Per-frame walk/fly input (ledger D34); ignored outside those two modes. */
  navInput?: FreeNavigationInput;
  /** Per-frame orbit input (ledger D34); ignored outside "orbit" mode. */
  orbitInput?: { yawDelta: number; pitchDelta: number; zoom: number };
}>(function ImmersiveSpaceStage({ space, stop, look, reducedMotion, onSelectStop, onReady, onFail, label, hotspotsInTabOrder = false, screen, screens, poses, onObjectClick, onObjectHover, interactiveIds, navigationMode = "chapters", navInput, orbitInput }, ref) {
  const allScreens = screens ?? (screen ? [screen] : []);
  const screenEls = useRef<(HTMLDivElement | null)[]>([]);
  const screensRef = useRef(allScreens);
  screensRef.current = allScreens;
  const posesRef = useRef(poses);
  posesRef.current = poses;
  const navigationModeRef = useRef(navigationMode);
  navigationModeRef.current = navigationMode;
  const navInputRef = useRef(navInput);
  navInputRef.current = navInput;
  const orbitInputRef = useRef(orbitInput);
  orbitInputRef.current = orbitInput;
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const spots = useRef<(HTMLButtonElement | null)[]>([]);
  const runtime = useRef<Runtime | null>(null);
  const state = useRef({
    pose: null as CameraPose | null,
    from: null as CameraPose | null,
    to: null as CameraPose | null,
    startedAt: 0,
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
    /** Last frame's timestamp while a continuous navigation mode (walk/fly/orbit) is active — 0 right after switching modes, so that frame's dt is 0 instead of a huge jump. */
    lastMoveAt: 0,
    /**
     * Real obstacle ids the spawn-exemption mechanism (`initialSpawnExemptions`/
     * `updateSpawnExemptions`, `lib/create/immersive-space.ts`) currently exempts from
     * push-back — recomputed fresh whenever walk/fly mode is entered (an authored camera
     * stop is never collision-aware, and may legitimately spawn inside real furniture, e.g.
     * a chair placed right at a cinematic stop), then narrowed as the visitor genuinely
     * moves clear of each one. Empty, and never consulted, in "chapters"/"orbit" mode.
     */
    spawnExempt: new Set<string>() as ReadonlySet<string>,
    /**
     * True while `recordFlythrough` owns the camera/renderer for a video
     * export — the live loop below must not also drive the camera or call
     * `render()` during that window (it would otherwise race the
     * recording's own camera path, since both run on the same
     * requestAnimationFrame clock and the same renderer/canvas).
     */
    recording: false,
  });
  const callbacks = useRef({ onSelectStop, onReady, onFail, onObjectClick, onObjectHover });
  callbacks.current = { onSelectStop, onReady, onFail, onObjectClick, onObjectHover };
  const [ready, setReady] = useState(false);
  // Off by default: a real browser refuses to start audio before a visitor
  // gesture anyway, so a silent space until this toggle is clicked is both
  // the honest default and (not coincidentally) what the platform enforces.
  const [soundOn, setSoundOn] = useState(false);
  const soundRef = useRef(false);
  soundRef.current = soundOn;
  const spaceKey = JSON.stringify(space);
  // Real furniture collision for walk/fly navigation (ledger D34's own "separate, named next
  // piece" — see clampToShell's doc comment). Derived once per space edit, not per frame: this
  // walks every object the same way the renderer's own build effect does, and that cost belongs
  // there, not in the 60fps loop below. Kept in a ref (same convention as navInputRef/
  // orbitInputRef above) rather than added to the render loop's own effect dependency array, so
  // an edit that changes `space.objects` without also changing `space.shell`/`space.stops`
  // (the loop's real re-subscribe triggers) is still picked up on the very next frame, not
  // silently stale until something else happens to re-run that effect.
  const [modelFootprints, setModelFootprints] = useState<ReadonlyMap<string, ModelCollisionFootprint>>(() => new Map());
  // eslint-disable-next-line react-hooks/exhaustive-deps -- spaceKey is the real, already-established content-equality key for `space` throughout this component (see the identical pattern above).
  const collidableObstacles = useMemo(() => collidableObstaclesOf(space, modelFootprints), [spaceKey, modelFootprints]);
  const collidableObstaclesRef = useRef(collidableObstacles);
  collidableObstaclesRef.current = collidableObstacles;
  const previousObstacles = useRef(collidableObstacles);
  // A model that finishes loading can grow past the 0.4m placeholder and
  // newly overlap a visitor who was already standing there. Exempt only
  // that newly grown overlap, the same rule as spawn, so the visitor can
  // walk clear instead of being trapped by the larger footprint.
  useEffect(() => {
    const before = previousObstacles.current;
    previousObstacles.current = collidableObstacles;
    const pose = state.current.pose;
    if (!pose || (navigationMode !== "walk" && navigationMode !== "fly")) return;
    const overlappedBefore = initialSpawnExemptions(pose.position, before);
    const overlappedNow = initialSpawnExemptions(pose.position, collidableObstacles);
    const fresh = [...overlappedNow].filter((id) => !overlappedBefore.has(id));
    if (!fresh.length) return;
    state.current.spawnExempt = new Set([...state.current.spawnExempt, ...fresh]);
  }, [collidableObstacles, navigationMode]);

  // Build (and rebuild when the spec changes — Studio edits stream in here).
  useEffect(() => {
    let cancelled = false;
    const el = canvas.current;
    if (!el) return;
    (async () => {
      try {
        const THREE = await import("three");
        const { RoomEnvironment } = await import("three/examples/jsm/environments/RoomEnvironment.js");
        const { buildSpace } = await import("@/lib/create/immersive-space-three");
        if (cancelled) return;
        let rt = runtime.current;
        if (!rt) {
          const renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true, alpha: true, powerPreference: "high-performance", preserveDrawingBuffer: false });
          renderer.outputColorSpace = THREE.SRGBColorSpace;
          renderer.toneMapping = THREE.ACESFilmicToneMapping;
          renderer.shadowMap.enabled = true;
          renderer.shadowMap.type = THREE.PCFShadowMap;
          // The space is static: compute shadows once per build, not every frame.
          renderer.shadowMap.autoUpdate = false;
          renderer.setPixelRatio(Math.min(1.75, window.devicePixelRatio || 1));
          const scene = new THREE.Scene();
          const pmrem = new THREE.PMREMGenerator(renderer);
          const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
          pmrem.dispose();
          scene.environment = envTarget.texture;
          const camera = new THREE.PerspectiveCamera(55, 1, 0.03, 120);
          const listener = new THREE.AudioListener();
          camera.add(listener);
          rt = { renderer, scene, camera, THREE, envTarget, listener, built: null as unknown as BuiltSpace };
        } else {
          rt.scene.remove(rt.built.root);
          rt.built.dispose();
        }
        const parsedSpace = JSON.parse(spaceKey) as ImmersiveSpace;
        const built = await buildSpace(THREE, parsedSpace, { motion: !reducedMotion, listener: rt.listener });
        // A rebuild (the spec changed while sound was already on) keeps
        // sound on for the new objects instead of silently going quiet.
        if (soundRef.current) built.setAudioEnabled(true);
        if (cancelled) {
          built.dispose();
          return;
        }
        // Non-fatal (e.g. an imported model that failed to load, rendered as
        // a placeholder box instead) — the space still renders, but this
        // must not be silently invisible to whoever is debugging it.
        for (const w of built.warnings) console.warn("[immersive-space]", w);
        rt.built = built;
        setModelFootprints(built.modelFootprints);
        rt.scene.add(built.root);
        rt.renderer.shadowMap.needsUpdate = true;
        const openSky = parsedSpace.shell.kind === "outdoor" || parsedSpace.shell.kind === "building";
        rt.scene.background = new THREE.Color(openSky ? (parsedSpace.time === "night" ? "#0b1224" : parsedSpace.time === "sunset" ? "#e7a27a" : "#8fb7d8") : parsedSpace.time === "night" ? "#060b1c" : "#0b1430");
        rt.scene.environmentIntensity = parsedSpace.time === "night" ? 0.3 : parsedSpace.time === "sunset" ? 0.7 : 1;
        rt.renderer.toneMappingExposure = parsedSpace.lighting.exposure * (parsedSpace.time === "night" ? 0.72 : parsedSpace.time === "sunset" ? 0.92 : 1);
        runtime.current = rt;
        state.current.dirty = true;
        setReady(true);
        // Dev-only debug introspection (e.g. real-browser particle-position verification) —
        // stripped by the bundler's own dead-code elimination in a production build, the same
        // guard every dev-only QA surface in this codebase already uses.
        if (process.env.NODE_ENV === "development") (window as unknown as { __kebuSpaceStageDebug?: BuiltSpace }).__kebuSpaceStageDebug = built;
        callbacks.current.onReady?.();
      } catch (err) {
        if (!cancelled) callbacks.current.onFail?.(err instanceof Error ? err.message : "webgl");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [spaceKey, reducedMotion]);

  // Full teardown on unmount.
  useEffect(() => () => {
    const rt = runtime.current;
    if (!rt) return;
    rt.built.dispose();
    rt.envTarget.dispose();
    rt.renderer.dispose();
    void rt.listener.context.close().catch(() => {});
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
    s.from = s.pose ?? to;
    s.to = to;
    s.startedAt = performance.now();
    if (reducedMotion || !s.pose) s.pose = to;
    s.dirty = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stop, spaceKey, reducedMotion]);

  useEffect(() => {
    state.current.wantLook = look;
    state.current.dirty = true;
  }, [look]);
  // Re-render when timeline poses move objects.
  useEffect(() => { state.current.dirty = true; }, [poses]);
  // Switching navigation modes starts continuous movement's own dt clock
  // fresh, so the first frame in the new mode never applies a stale gap.
  // Entering walk/fly also establishes a fresh spawn exemption (see state.current.spawnExempt's
  // own doc comment): the pose was just set by something collision-unaware (an authored
  // stop's cameraBetween flight, or the visitor switching back from "fly"/"orbit" at whatever
  // position those left them at), so whatever it already overlaps right now must not be
  // pushed against — the real, universal fix, not a per-preset coordinate audit.
  useEffect(() => {
    state.current.lastMoveAt = 0;
    state.current.dirty = true;
    state.current.spawnExempt = navigationMode === "walk" || navigationMode === "fly"
      ? (state.current.pose ? initialSpawnExemptions(state.current.pose.position, collidableObstaclesRef.current) : new Set())
      : new Set();
  }, [navigationMode]);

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
      if (!rt || !visible || !s.to || s.recording) return;
      let moving = false;
      const mode = navigationModeRef.current;
      if (mode !== "chapters" && s.pose) {
        // Continuous free navigation (ledger D34) owns the pose directly;
        // no chapter flight is in progress while it's active — a later
        // go-to-chapter action, or switching back to "chapters", resumes
        // the normal cameraBetween flight from wherever the visitor ended
        // up (it never snaps back to the chapter's authored pose).
        const dt = s.lastMoveAt ? Math.min(0.25, (now - s.lastMoveAt) / 1000) : 0;
        s.lastMoveAt = now;
        const shell = space.shell;
        if (mode === "walk") {
          const input = navInputRef.current ?? { forward: 0, strafe: 0, rise: 0 };
          s.pose = advanceWalkCamera(s.pose, input, dt, shell, undefined, collidableObstaclesRef.current, s.spawnExempt, space.annexes ?? []);
          s.spawnExempt = updateSpawnExemptions(s.pose.position, collidableObstaclesRef.current, s.spawnExempt);
          if (input.forward || input.strafe) moving = true;
        } else if (mode === "fly") {
          const input = navInputRef.current ?? { forward: 0, strafe: 0, rise: 0 };
          s.pose = advanceFlyCamera(s.pose, input, dt, shell, undefined, collidableObstaclesRef.current, s.spawnExempt, space.annexes ?? []);
          s.spawnExempt = updateSpawnExemptions(s.pose.position, collidableObstaclesRef.current, s.spawnExempt);
          if (input.forward || input.strafe || input.rise) moving = true;
        } else {
          const input = orbitInputRef.current ?? { yawDelta: 0, pitchDelta: 0, zoom: 0 };
          const pivot = s.to?.target ?? s.pose.target;
          s.pose = advanceOrbitCamera(s.pose, pivot, input, dt);
          if (input.yawDelta || input.pitchDelta || input.zoom) moving = true;
        }
        s.from = null;
      } else if (s.from && !reducedMotion) {
        const t = Math.min(1, (now - s.startedAt) / 1400);
        s.pose = cameraBetween(s.from, s.to, t);
        // The last interpolated pose still needs rendering and hotspot projection.
        // In lite mode there may be no ambient frame to pick it up afterwards.
        moving = true;
        if (t >= 1) s.from = null;
      } else s.pose = s.to;
      const k = reducedMotion ? 1 : 0.14;
      s.look.x += (s.wantLook.x - s.look.x) * k;
      s.look.y += (s.wantLook.y - s.look.y) * k;
      if (Math.abs(s.wantLook.x - s.look.x) + Math.abs(s.wantLook.y - s.look.y) > 0.0005) moving = true;
      // Lite mode suppresses the passive sky drift to protect frame budget,
      // but authored fixture animation and rigged model playback are real
      // content the viewer is meant to watch, so tick() always runs them —
      // only the ambient sky offset update inside it is conditionally
      // skipped. (Pre-lite-mode code used to skip tick() entirely here,
      // which silently froze fixture/rig playback too once lite kicked in.)
      const skyMoved = rt.built.tick(now / 1000, s.lite);
      if (!moving && !skyMoved && !s.dirty) return;
      s.dirty = false;
      const pose = lookAround(s.pose!, s.look);
      rt.camera.position.set(...pose.position);
      rt.camera.fov = pose.fov;
      rt.camera.updateProjectionMatrix();
      rt.camera.lookAt(...pose.target);
      const ps = posesRef.current;
      if (ps) for (const [id, p] of Object.entries(ps)) rt.built.pose(id, p);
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
      // Pin live content onto every screen.
      screensRef.current.forEach((sc, k) => {
        const el = screenEls.current[k];
        const corners = rt.built.screenCorners(sc.objectId);
        if (!el || !corners) return;
        const pts = corners.map((c) => c.project(rt.camera));
        const inFront = pts.every((p) => p.z < 1);
        const m = inFront ? quadMatrix3d(sc.width, sc.height, pts.map((p) => [((p.x + 1) / 2) * box.w, ((1 - p.y) / 2) * box.h])) : null;
        el.style.transform = m ?? "scale(0)";
      });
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
  }, [ready, reducedMotion, space.stops, space.shell, space.annexes]);

  useImperativeHandle(ref, () => ({
    async exportGlb() {
      const rt = runtime.current;
      if (!rt) return null;
      const { exportSpaceGlb } = await import("@/lib/create/immersive-space-three");
      return exportSpaceGlb(rt.THREE, rt.built);
    },
    currentPose() {
      const s = state.current;
      return s.pose ? lookAround(s.pose, s.look) : null;
    },
    cameraStream() {
      state.current.dirty = true;
      return runtime.current?.renderer.domElement.captureStream(30);
    },
    renderStill: (req) => renderStillRef.current(req),
    recordFlythrough: (req) => recordFlythroughRef.current(req),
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

async function renderStillImpl(req: StillRequest): Promise<StillResult | null> {
    const rt = runtime.current, s = state.current;
    if (!rt || !s.pose) return null;
    const max = Math.min(4096, rt.renderer.capabilities.maxTextureSize || 4096);
    const width = Math.max(16, Math.min(max, Math.round(req.width)));
    const height = Math.max(16, Math.min(max, Math.round(req.height)));
    const r = rt.renderer;
    const prevSize = r.getSize(new rt.THREE.Vector2());
    const prevRatio = r.getPixelRatio();
    const prevBg = rt.scene.background;
    const prevAspect = rt.camera.aspect;
    let pose: CameraPose;
    if (req.stop != null) {
      const st = space.stops[Math.max(0, Math.min(space.stops.length - 1, req.stop))]!;
      const portrait = height > width * 1.15 && Boolean(st.portraitCamera);
      const cam = (portrait && st.portraitCamera) || st.camera;
      // Chapter cameras are framed for 16:9 (portrait ones for 9:16). For a narrower frame, widen the
      // vertical angle so the same width of the scene stays in shot instead of cropping the subject.
      const designed = portrait ? 9 / 16 : 16 / 9, aspect = width / height;
      const fov = aspect < designed
        ? Math.min(100, (2 * Math.atan(Math.tan((cam.fov * Math.PI) / 360) * (designed / aspect)) * 180) / Math.PI)
        : cam.fov;
      pose = { position: [...cam.position] as Vec3, target: [...cam.target] as Vec3, fov };
    } else pose = lookAround(s.pose, s.look);
    try {
      r.setPixelRatio(1);
      r.setSize(width, height, false);
      rt.camera.aspect = width / height;
      rt.camera.position.set(...pose.position);
      rt.camera.fov = pose.fov;
      rt.camera.updateProjectionMatrix();
      rt.camera.lookAt(...pose.target);
      if (req.transparent) { rt.scene.background = null; r.setClearColor(0x000000, 0); }
      if (req.hideRoom) rt.built.setStructureVisible(false);
      r.shadowMap.needsUpdate = true;
      r.render(rt.scene, rt.camera);
      // Copy out in the same task (the drawing buffer isn't preserved).
      const out = document.createElement("canvas");
      out.width = width;
      out.height = height;
      const ctx = out.getContext("2d")!;
      ctx.drawImage(r.domElement, 0, 0, width, height);
      const skippedScreens: string[] = [];
      if (req.includeScreens) {
        screensRef.current.forEach((sc, k) => {
          const corners = rt.built.screenCorners(sc.objectId);
          const media = screenEls.current[k]?.querySelector("video, img") as HTMLVideoElement | HTMLImageElement | null;
          if (!corners || !media) return;
          const pts = corners.map((c) => c.project(rt.camera));
          if (!pts.every((p) => p.z < 1)) return;
          const quad = pts.map((p) => [((p.x + 1) / 2) * width, ((1 - p.y) / 2) * height] as [number, number]);
          try { drawQuad(ctx, media, quad); } catch { skippedScreens.push(sc.objectId); }
        });
      }
      const type = req.type ?? (req.transparent ? "image/png" : "image/webp");
      const blob = await new Promise<Blob | null>((res) => {
        try { out.toBlob(res, type, req.quality ?? 0.86); } catch { res(null); }
      });
      if (!blob) {
        // A screen drew a picture from another site without permission, which blocks export: retry without screens.
        if (req.includeScreens) return renderStillImpl({ ...req, includeScreens: false }).then((x: StillResult | null) => (x ? { ...x, skippedScreens: screensRef.current.map((sc) => sc.objectId) } : x));
        return null;
      }
      return { blob, width, height, skippedScreens };
    } finally {
      if (req.hideRoom) rt.built.setStructureVisible(true);
      rt.scene.background = prevBg;
      r.setPixelRatio(prevRatio);
      r.setSize(prevSize.x, prevSize.y, false);
      rt.camera.aspect = prevAspect;
      rt.camera.updateProjectionMatrix();
      r.shadowMap.needsUpdate = true;
      s.dirty = true;
    }
  }

  const renderStillRef = useRef(renderStillImpl);
  useEffect(() => { renderStillRef.current = renderStillImpl; });

  /**
   * Fly the camera through the space's own chapters in authored order,
   * recording the WebGL canvas with MediaRecorder. Reuses `cameraBetween` —
   * the exact eased flight (and duration) the live chapter-to-chapter
   * navigation already uses — so the recorded motion matches what a visitor
   * actually sees, rather than inventing a new camera path.
   *
   * Sets `state.current.recording = true` for the duration: the live render
   * loop (above) early-returns while this flag is set, so only this function
   * drives the camera and calls `render()` during the recording — otherwise
   * the two would race on the same renderer/canvas and the next animation
   * frame of the live loop would stomp the recording's own camera pose.
   */
  async function recordFlythroughImpl(req: VideoRequest): Promise<VideoResult | null> {
    const rt = runtime.current, s = state.current;
    if (!rt) return null;
    const stopIndices = req.stops?.length ? req.stops : space.stops.map((_, i) => i);
    if (!stopIndices.length) return null;

    const mimeTypeCandidates = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
    const mimeType = mimeTypeCandidates.find(
      (t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t),
    );
    if (!mimeType) return null; // No supported video codec: an honest failure, not a faked result.

    const max = Math.min(4096, rt.renderer.capabilities.maxTextureSize || 4096);
    const width = Math.max(16, Math.min(max, Math.round(req.width)));
    const height = Math.max(16, Math.min(max, Math.round(req.height)));
    const fps = Math.max(10, Math.min(60, Math.round(req.fps ?? 30)));
    const holdMs = Math.max(500, (req.secondsPerStop ?? 2) * 1000);
    const FLIGHT_MS = 1400; // Same eased-flight duration the live chapter nav uses.

    const r = rt.renderer;
    const prevSize = r.getSize(new rt.THREE.Vector2());
    const prevRatio = r.getPixelRatio();
    const prevAspect = rt.camera.aspect;

    if (s.recording) return null; // Already recording: refuse rather than race a second capture.
    s.recording = true;
    try {
      r.setPixelRatio(1);
      r.setSize(width, height, false);
      rt.camera.aspect = width / height;
      rt.camera.updateProjectionMatrix();
      r.shadowMap.needsUpdate = true;

      const stream = r.domElement.captureStream(fps);
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      const stopped = new Promise<void>((resolve) => { recorder.onstop = () => resolve(); });
      recorder.start();

      const startTime = performance.now();
      const frameDelay = 1000 / fps;
      const poseAt = (stopIdx: number): CameraPose => {
        const st = space.stops[Math.max(0, Math.min(space.stops.length - 1, stopIdx))]!;
        return st.camera;
      };
      const drawPose = (pose: CameraPose) => {
        rt.camera.position.set(...pose.position);
        rt.camera.fov = pose.fov;
        rt.camera.updateProjectionMatrix();
        rt.camera.lookAt(...pose.target);
        rt.built.tick((performance.now() - startTime) / 1000);
        r.render(rt.scene, rt.camera);
      };

      for (let i = 0; i < stopIndices.length; i++) {
        const to = poseAt(stopIndices[i]!);
        if (i > 0) {
          const from = poseAt(stopIndices[i - 1]!);
          const flightStart = performance.now();
          let t = 0;
          while (t < 1) {
            t = Math.min(1, (performance.now() - flightStart) / FLIGHT_MS);
            drawPose(cameraBetween(from, to, t));
            await new Promise((res) => setTimeout(res, frameDelay));
          }
        }
        const holdStart = performance.now();
        do {
          drawPose(to);
          await new Promise((res) => setTimeout(res, frameDelay));
        } while (performance.now() - holdStart < holdMs);
      }

      recorder.stop();
      await stopped;
      const blob = new Blob(chunks, { type: mimeType });
      return { blob, width, height, mimeType, durationMs: performance.now() - startTime };
    } finally {
      s.recording = false;
      r.setPixelRatio(prevRatio);
      r.setSize(prevSize.x, prevSize.y, false);
      rt.camera.aspect = prevAspect;
      rt.camera.updateProjectionMatrix();
      r.shadowMap.needsUpdate = true;
      s.dirty = true;
    }
  }

  const recordFlythroughRef = useRef(recordFlythroughImpl);
  useEffect(() => { recordFlythroughRef.current = recordFlythroughImpl; });

  // Click on the 3D scene: if it hits an object that a stop points at, go there.
  const down = useRef<{ x: number; y: number } | null>(null);
  function hitAt(clientX: number, clientY: number): string | undefined {
    const rt = runtime.current, el = host.current;
    if (!rt || !el) return undefined;
    const r = el.getBoundingClientRect();
    const ray = new rt.THREE.Raycaster();
    ray.setFromCamera(new rt.THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), rt.camera);
    const hit = ray.intersectObject(rt.built.root, true).find((h) => typeof h.object.userData.objectId === "string");
    return hit?.object.userData.objectId as string | undefined;
  }
  const hover = useRef<{ id: string | null; at: number }>({ id: null, at: 0 });
  function move(e: React.PointerEvent) {
    if (e.pointerType === "touch" || down.current) return;
    const now = performance.now();
    if (now - hover.current.at < 120) return;
    hover.current.at = now;
    const id = hitAt(e.clientX, e.clientY) ?? null;
    if (host.current) host.current.style.cursor = id && (interactiveIds?.includes(id) || space.stops.some((st) => st.hotspot?.objectId === id)) ? "pointer" : "";
    if (id === hover.current.id) return;
    hover.current.id = id;
    callbacks.current.onObjectHover?.(id);
  }
  function pick(clientX: number, clientY: number) {
    const id = hitAt(clientX, clientY);
    if (!id) return;
    const i = space.stops.findIndex((st) => st.hotspot?.objectId === id);
    if (i >= 0) callbacks.current.onSelectStop?.(i);
    callbacks.current.onObjectClick?.(id);
  }

  return (
    <div
      ref={host}
      className="kebu-space-stage"
      data-ready={ready ? "true" : "false"}
      data-shell={space.shell.kind}
      data-testid="space-stage"
      onPointerDown={(e) => { down.current = { x: e.clientX, y: e.clientY }; }}
      onPointerMove={move}
      onPointerLeave={() => { if (hover.current.id) { hover.current.id = null; callbacks.current.onObjectHover?.(null); } }}
      onPointerUp={(e) => {
        const d = down.current;
        down.current = null;
        if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6 && !(e.target as HTMLElement).closest("button, a")) pick(e.clientX, e.clientY);
      }}
      style={{ position: "absolute", inset: 0, overflow: "hidden" }}
    >
      <canvas ref={canvas} role="img" aria-label={label} style={{ display: "block", width: "100%", height: "100%" }} />
      {allScreens.map((sc, k) => (
        <div key={sc.objectId} ref={(el) => { screenEls.current[k] = el; }} className="kebu-space-screen" data-testid="space-screen" data-object={sc.objectId}
          style={{ position: "absolute", left: 0, top: 0, width: sc.width, height: sc.height, transformOrigin: "0 0", transform: "scale(0)", pointerEvents: "none" }}>
          {sc.children}
        </div>
      ))}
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
      {space.objects.some((o) => o.audio) ? (
        <button
          type="button"
          className="kebu-space-sound"
          data-testid="space-sound-toggle"
          aria-pressed={soundOn}
          aria-label={soundOn ? "Turn sound off" : "Turn sound on"}
          title={soundOn ? "Turn sound off" : "Turn sound on"}
          onClick={() => {
            const next = !soundOn;
            setSoundOn(next);
            runtime.current?.built.setAudioEnabled(next);
          }}
        >
          <span aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
});

/**
 * Draw a picture or video frame into a perspective quad (TL TR BR BL) on a 2D
 * canvas: the quad is split into a grid of small triangles, each mapped with
 * an affine transform, which is visually exact at this subdivision.
 */
function drawQuad(ctx: CanvasRenderingContext2D, media: HTMLImageElement | HTMLVideoElement, quad: [number, number][]) {
  const sw = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
  const sh = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
  if (!sw || !sh) return;
  // Cover-fit the source into the screen's aspect.
  const qw = Math.hypot(quad[1]![0] - quad[0]![0], quad[1]![1] - quad[0]![1]);
  const qh = Math.hypot(quad[3]![0] - quad[0]![0], quad[3]![1] - quad[0]![1]);
  const target = qw / Math.max(1, qh), src = sw / sh;
  let cw = sw, ch = sh;
  if (src > target) cw = sh * target; else ch = sw / target;
  const ox = (sw - cw) / 2, oy = (sh - ch) / 2;
  const N = 10;
  const at = (u: number, v: number): [number, number] => {
    // Bilinear position inside the quad.
    const [a, b, c, d] = quad as [[number, number], [number, number], [number, number], [number, number]];
    const top = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    const bot = [d[0] + (c[0] - d[0]) * u, d[1] + (c[1] - d[1]) * u];
    return [top[0]! + (bot[0]! - top[0]!) * v, top[1]! + (bot[1]! - top[1]!) * v];
  };
  const tri = (s0: [number, number], s1: [number, number], s2: [number, number], d0: [number, number], d1: [number, number], d2: [number, number]) => {
    const den = (s1[0] - s0[0]) * (s2[1] - s0[1]) - (s2[0] - s0[0]) * (s1[1] - s0[1]);
    if (!den) return;
    const a = ((d1[0] - d0[0]) * (s2[1] - s0[1]) - (d2[0] - d0[0]) * (s1[1] - s0[1])) / den;
    const b = ((d1[1] - d0[1]) * (s2[1] - s0[1]) - (d2[1] - d0[1]) * (s1[1] - s0[1])) / den;
    const c = ((d2[0] - d0[0]) * (s1[0] - s0[0]) - (d1[0] - d0[0]) * (s2[0] - s0[0])) / den;
    const d = ((d2[1] - d0[1]) * (s1[0] - s0[0]) - (d1[1] - d0[1]) * (s2[0] - s0[0])) / den;
    ctx.save();
    ctx.beginPath();
    // Grow each triangle a hair so neighbours don't leave seams.
    const cx = (d0[0] + d1[0] + d2[0]) / 3, cy = (d0[1] + d1[1] + d2[1]) / 3;
    const g = (p: [number, number]) => [p[0] + Math.sign(p[0] - cx) * 0.6, p[1] + Math.sign(p[1] - cy) * 0.6] as const;
    ctx.moveTo(...g(d0)); ctx.lineTo(...g(d1)); ctx.lineTo(...g(d2)); ctx.closePath();
    ctx.clip();
    ctx.setTransform(a, b, c, d, d0[0] - a * s0[0] - c * s0[1], d0[1] - b * s0[0] - d * s0[1]);
    ctx.drawImage(media, 0, 0, sw, sh);
    ctx.restore();
  };
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const u0 = i / N, u1 = (i + 1) / N, v0 = j / N, v1 = (j + 1) / N;
    const s = (u: number, v: number): [number, number] => [ox + u * cw, oy + v * ch];
    tri(s(u0, v0), s(u1, v0), s(u1, v1), at(u0, v0), at(u1, v0), at(u1, v1));
    tri(s(u0, v0), s(u1, v1), s(u0, v1), at(u0, v0), at(u1, v1), at(u0, v1));
  }
}
