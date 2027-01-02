"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import {
  advanceTimelines,
  dispatch,
  initialRuntime,
  sampleTimeline,
  type Interactivity,
  type RuntimeEvent,
  type RuntimeState,
  type Surface,
  type SurfaceState,
} from "@/lib/create/space-interactions";
import type { ImmersiveSpace } from "@/lib/create/immersive-space";
import type { StageScreen } from "@/app/components/create/immersive-space-stage";
import "./space-surfaces.css";

const isVideo = (src?: string) => Boolean(src && /\.(mp4|webm|mov)(\?|#|$)/i.test(src));

/** Pixel size of the HTML panel for a screen; matches the object's aspect. */
export function surfacePixelSize(objectType: string | undefined, size?: number[]): { width: number; height: number } {
  switch (objectType) {
    case "phone": return { width: 360, height: 760 };
    case "laptop": return { width: 800, height: 490 };
    case "billboard": { const [w = 3, h = 1.7] = size ?? []; return { width: 960, height: Math.round((960 * h) / w) }; }
    case "cinema-screen": { const [w = 5.4, h = 2.6] = size ?? []; return { width: 1200, height: Math.round((1200 * h) / w) }; }
    case "frame": { const [w = 0.8, h = 1] = size ?? []; return { width: 600, height: Math.round((600 * (h - 0.08)) / (w - 0.08)) }; }
    default: return { width: 640, height: 490 };
  }
}

/** One item on a 3D screen: image or video, with look (clean / CRT / LED) and power. */
export function SurfaceView({ surface, state, videoTime }: { surface: Surface; state: SurfaceState; videoTime: number | null }) {
  const item = surface.items[Math.min(state.index, surface.items.length - 1)]!;
  const video = useRef<HTMLVideoElement>(null);
  const src = item.videoSrc ?? (isVideo(item.src) ? item.src : undefined);
  useEffect(() => {
    const v = video.current;
    if (!v || videoTime != null) return;
    if (state.playing && state.on) void v.play().catch(() => undefined); else v.pause();
  }, [state.playing, state.on, src, videoTime]);
  const seek = useCallback(() => {
    const v = video.current;
    if (!v || videoTime == null || !Number.isFinite(v.duration)) return;
    // Scroll / timeline sync: the playhead follows, it does not play on its own.
    v.pause();
    v.currentTime = Math.min(v.duration - 0.05, Math.max(0, videoTime * v.duration));
  }, [videoTime]);
  useEffect(seek, [seek]);
  return (
    <div className={`kebu-surface kebu-surface--${surface.look}`} data-on={state.on ? "true" : "false"} data-fit={surface.fit}>
      {src ? (
        <video ref={video} key={src} src={src} poster={isVideo(item.src) ? undefined : item.src} muted={surface.playback.muted} loop={surface.playback.loop} playsInline preload={videoTime == null ? "metadata" : "auto"} onLoadedMetadata={seek} data-sync={videoTime == null ? undefined : "true"} />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={item.src} src={item.src} alt="" draggable={false} />
      )}
      {item.title ? <b className="kebu-surface-title">{item.title}</b> : null}
      <i className="kebu-surface-fx" />
    </div>
  );
}

type Act = { type: "event"; event: RuntimeEvent } | { type: "tick"; dt: number } | { type: "set"; state: RuntimeState };

/**
 * Runs a space's surfaces, interaction rules and timelines for a visitor.
 * Returns stage props (screens, poses, onObjectClick) and helpers the host
 * wires to its chapter, keyboard and scroll handling.
 */
export function useSpaceRuntime(space: ImmersiveSpace, opts: {
  reducedMotion: boolean; stop: number; scroll: number; onChapter: (i: number) => void;
  /**
   * A visitor reached a real portal to a DIFFERENT saved space (ledger
   * D34's `enter-portal` action) — this hook never resolves `spaceId`
   * itself (it has no registry of other spaces), the same way it never
   * performs `open-link`'s navigation itself; the host decides what that
   * id means and swaps `space` accordingly. Omit it and a portal rule is
   * schema-valid but silently does nothing here, same as any other
   * unhandled host effect would.
   */
  onPortal?: (spaceId: string, stopId?: string) => void;
  /**
   * A visitor reached a real 2D panel — a form, a generated per-visitor
   * document, a checkout (ledger D26/D27's structural blocker) — hosted
   * alongside the 3D scene (ledger D34 §business-workflow integration).
   * This hook never resolves `panelId` to actual content itself, the same
   * way it never resolves a portal's `spaceId`; the host decides what a
   * given id renders. Omit it and an open-panel rule is schema-valid but
   * silently does nothing here.
   */
  onPanel?: (panelId: string) => void;
}) {
  const inter: Interactivity = useMemo(() => ({
    surfaces: space.surfaces ?? [], interactions: space.interactions ?? [], timelines: space.timelines ?? [], state: space.state ?? {},
  }), [space.surfaces, space.interactions, space.timelines, space.state]);
  type Box = { rt: RuntimeState; effects: ReturnType<typeof dispatch>["effects"]; seq: number };
  const reducer = useCallback((b: Box, a: Act): Box => {
    if (a.type === "set") return { rt: a.state, effects: [], seq: b.seq };
    if (a.type === "tick") return { ...b, rt: advanceTimelines(inter, b.rt, a.dt) };
    const r = dispatch(inter, space.stops, b.rt, a.event);
    return { rt: r.state, effects: r.effects.length ? [...b.effects, ...r.effects] : b.effects, seq: r.effects.length ? b.seq + 1 : b.seq };
  }, [inter, space.stops]);
  const [box, send] = useReducer(reducer, undefined, (): Box => ({ rt: initialRuntime(inter, space.stops), effects: [], seq: 0 }));
  const state = box.rt;
  const onChapter = useRef(opts.onChapter);
  useEffect(() => { onChapter.current = opts.onChapter; });
  const onPortal = useRef(opts.onPortal);
  useEffect(() => { onPortal.current = opts.onPortal; });
  const onPanel = useRef(opts.onPanel);
  useEffect(() => { onPanel.current = opts.onPanel; });

  // Spec edited in Builder: start the runtime again from the new rules.
  useEffect(() => { send({ type: "set", state: initialRuntime(inter, space.stops) }); send({ type: "event", event: { type: "load" } }); }, [inter, space.stops]);

  // Host side effects produced by rules (each batch handled once, by sequence number).
  const handled = useRef(0);
  useEffect(() => {
    if (box.seq === handled.current) return;
    handled.current = box.seq;
    const last = box.effects.at(-1);
    for (const e of box.effects) {
      if (e.type === "chapter" && e === box.effects.filter((x) => x.type === "chapter").at(-1)) onChapter.current(e.index);
      else if (e.type === "open-link" && e === last) window.location.assign(e.href);
      else if (e.type === "portal" && e === last) onPortal.current?.(e.spaceId, e.stopId);
      else if (e.type === "panel" && e === last) onPanel.current?.(e.panelId);
    }
    send({ type: "set", state: box.rt });
  }, [box]);

  // Chapter changes are events too.
  const lastStop = useRef(opts.stop);
  useEffect(() => {
    if (lastStop.current === opts.stop) return;
    lastStop.current = opts.stop;
    const id = space.stops[opts.stop]?.id;
    if (id) send({ type: "event", event: { type: "chapter-enter", stopId: id } });
  }, [opts.stop, space.stops]);

  // Scroll-past triggers.
  const lastScroll = useRef(opts.scroll);
  useEffect(() => {
    const from = lastScroll.current;
    lastScroll.current = opts.scroll;
    if (from !== opts.scroll) send({ type: "event", event: { type: "scroll", from, to: opts.scroll } });
  }, [opts.scroll]);

  // Clock: time-driven timelines and timer triggers (paused under reduced motion).
  const running = !opts.reducedMotion && (Object.values(state.timelines).some((t) => t.direction !== 0) || inter.interactions.some((r) => r.trigger.type === "timer"));
  useEffect(() => {
    if (!running) return;
    let frame = 0, last = performance.now(), elapsed = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const prev = elapsed;
      elapsed += dt;
      send({ type: "tick", dt });
      if (Math.floor(elapsed * 2) !== Math.floor(prev * 2)) send({ type: "event", event: { type: "timer", elapsed, previous: prev } });
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [running]);

  // Timeline playheads → object poses.
  const nStops = Math.max(1, space.stops.length - 1);
  const timelineTime = (id: string) => {
    const t = inter.timelines.find((x) => x.id === id);
    if (!t) return 0;
    if (t.drive === "scroll") return opts.scroll * t.duration;
    if (t.drive === "chapter") return (opts.stop / nStops) * t.duration;
    return state.timelines[id]?.time ?? 0;
  };
  const poses: Record<string, Partial<Record<"x" | "y" | "z" | "rotationY" | "scale", number>>> = {};
  for (const t of inter.timelines) {
    for (const [obj, p] of Object.entries(sampleTimeline(t, timelineTime(t.id)))) poses[obj] = { ...(poses[obj] ?? {}), ...p };
  }

  const objects = space.objects;
  const screens: StageScreen[] = inter.surfaces.map((sf) => {
    const obj = objects.find((o) => o.id === sf.objectId);
    const size = surfacePixelSize(obj?.type, obj?.size);
    const sync = sf.playback.sync;
    const t = sync === "timeline" && sf.playback.timelineId ? inter.timelines.find((x) => x.id === sf.playback.timelineId) : undefined;
    const videoTime = sync === "scroll" ? opts.scroll : t ? timelineTime(t.id) / t.duration : null;
    return { objectId: sf.objectId, ...size, children: <SurfaceView surface={sf} state={state.surfaces[sf.id] ?? { index: 0, playing: true, on: true }} videoTime={videoTime} /> };
  });

  return {
    state,
    screens,
    poses,
    hasRules: inter.interactions.length > 0,
    onObjectClick: (objectId: string) => {
      send({ type: "event", event: { type: "click", target: objectId } });
      const sf = inter.surfaces.find((x) => x.objectId === objectId);
      if (sf) send({ type: "event", event: { type: "click", target: sf.id } });
    },
    onKey: (key: string) => send({ type: "event", event: { type: "key", key } }),
    onObjectHover: (objectId: string | null) => {
      if (!objectId) return;
      send({ type: "event", event: { type: "hover", target: objectId } });
    },
    interactiveIds: [...new Set([
      ...inter.interactions.flatMap((r) => (r.trigger.type === "click" ? [r.trigger.target] : [])).flatMap((t) => [t, ...inter.surfaces.filter((s) => s.id === t).map((s) => s.objectId)]),
      ...(space.characters ?? []).map((c) => c.id),
    ])],
  };
}
