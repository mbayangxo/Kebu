"use client";
/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import dynamic from "next/dynamic";
import { kdirectionAircraft, type ImmersiveSpace, type TimeOfDay } from "@/lib/create/immersive-space";
import { canUseWebGL, type SpaceStageHandle } from "@/app/components/create/immersive-space-stage";
import "./cabin.css";

const ImmersiveSpaceStage = dynamic(
  () => import("@/app/components/create/immersive-space-stage").then((m) => m.ImmersiveSpaceStage),
  { ssr: false },
);

/**
 * K-Direction cabin.
 *
 * 3D view (default): K-Direction's own aircraft interior, built from original
 * procedural geometry and materials (lib/create/immersive-space*.ts) — the
 * same editable engine Studio and Builder use for any business space. The
 * camera flies between five stops; visitors look around by dragging, moving
 * the pointer, tilting a phone or using the arrow keys. Day / sunset / night.
 *
 * Lite view: the earlier look-around photograph, kept as the fallback for
 * browsers without WebGL and for data-saver visitors. It is a panning photo,
 * not 3D. (Photo provenance is still awaiting owner confirmation.)
 *
 * Reduced motion: no fly-through, drift or pulse; every stop still reachable.
 */

type Stop = {
  id: string;
  title: string;
  heading: string;
  body: string;
  link?: { label: string; href: string };
  /** Focal point in photo coordinates (0–1) and zoom when this stop is active. */
  focus: { x: number; y: number; zoom: number };
  /** Hotspot position in photo coordinates. */
  spot?: { x: number; y: number; label: string };
};

const STOPS: Stop[] = [
  { id: "cabin", title: "Cabin", heading: "Welcome aboard", body: "Flight KD001. Look around, then pick a seat, a window or the cabin door.", focus: { x: 0.5, y: 0.47, zoom: 1 } },
  {
    id: "artists", title: "Artists", heading: "May Lècor", body: "Seat 1A · New York → Dakar · KD001. Your boarding pass is printing.",
    link: { label: "Enter May’s world", href: "https://www.maylecor.com/" },
    focus: { x: 0.22, y: 0.6, zoom: 1.85 }, spot: { x: 0.2, y: 0.45, label: "Seat 1A: May Lècor" },
  },
  {
    id: "destinations", title: "Destinations", heading: "New York → Dakar", body: "Independent music between two cities. The label’s route, in both directions.",
    link: { label: "About the label", href: "https://www.k-direction.com/about" },
    focus: { x: 0.9, y: 0.32, zoom: 1.9 }, spot: { x: 0.92, y: 0.33, label: "Window: destinations" },
  },
  {
    id: "label", title: "The label", heading: "K Direction", body: "Independent music from New York to Dakar. Meet the label behind the artists.",
    link: { label: "About the label", href: "https://www.k-direction.com/about" },
    focus: { x: 0.495, y: 0.36, zoom: 2.1 }, spot: { x: 0.495, y: 0.37, label: "Cabin door: the label" },
  },
  {
    id: "contact", title: "Contact", heading: "Get in touch", body: "Bookings, press and partnerships.",
    link: { label: "Contact the team", href: "https://www.k-direction.com/contact" },
    focus: { x: 0.1, y: 0.62, zoom: 2.1 }, spot: { x: 0.035, y: 0.61, label: "Side console: contact" },
  },
];

/** Photo size and the windows (photo coordinates) that get drifting clouds. */
const PHOTO = { w: 1672, h: 941 };
const WINDOWS = [
  { x: 0.005, y: 0.09, w: 0.13, h: 0.44 }, { x: 0.19, y: 0.2, w: 0.055, h: 0.22 },
  { x: 0.86, y: 0.09, w: 0.135, h: 0.44 }, { x: 0.755, y: 0.2, w: 0.055, h: 0.22 },
  { x: 0.48, y: 0.29, w: 0.04, h: 0.11 },
];

/** Camera state → transform for a photo sized to cover the stage with look-around room. */
export function cabinCamera(stage: { w: number; h: number }, focus: Stop["focus"], look: { x: number; y: number }) {
  const cover = Math.max(stage.w / PHOTO.w, stage.h / PHOTO.h) * 1.14; // 14% extra so there is room to look around
  const scale = cover * focus.zoom;
  const w = PHOTO.w * scale, h = PHOTO.h * scale;
  // Centre the focal point, nudge by the look offset, then clamp so no edge shows.
  let x = stage.w / 2 - focus.x * w - look.x * stage.w * 0.06;
  let y = stage.h / 2 - focus.y * h - look.y * stage.h * 0.05;
  x = Math.min(0, Math.max(stage.w - w, x));
  y = Math.min(0, Math.max(stage.h - h, y));
  return { x, y, scale, w, h, cover, zoom: focus.zoom };
}

type View = "3d" | "photo";

function prefersLite(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return Boolean(c?.saveData) || !canUseWebGL();
}

export function Cabin() {
  const dialog = useRef<HTMLDialogElement>(null);
  const stageApi = useRef<SpaceStageHandle>(null);
  const [view, setView] = useState<View>("3d");
  const [time, setTime] = useState<TimeOfDay>("day");
  const [baseSpace] = useState<ImmersiveSpace>(() => kdirectionAircraft());
  const space = useMemo<ImmersiveSpace>(() => ({ ...baseSpace, time }), [baseSpace, time]);
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const trigger = useRef<HTMLButtonElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [stop, setStop] = useState(0);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [stage, setStage] = useState({ w: 1280, h: 720 });
  const [passOpen, setPassOpen] = useState(false);
  const drag = useRef<{ x: number; y: number; look: { x: number; y: number } } | null>(null);
  const current = STOPS[stop]!;
  const cam = cabinCamera(stage, current.focus, look);

  const measure = useCallback(() => {
    const el = stageRef.current;
    if (el) setStage({ w: el.clientWidth || 1, h: el.clientHeight || 1 });
  }, []);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);

  // Phone tilt (only where the browser gives orientation without a permission prompt).
  useEffect(() => {
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null || !dialog.current?.open) return;
      setLook({ x: Math.max(-1, Math.min(1, e.gamma / 30)), y: Math.max(-1, Math.min(1, (e.beta - 45) / 40)) });
    };
    window.addEventListener("deviceorientation", onTilt);
    return () => window.removeEventListener("deviceorientation", onTilt);
  }, []);

  function go(i: number) {
    setStop(i);
    setLook({ x: 0, y: 0 });
    setPassOpen(STOPS[i]!.id === "artists");
  }

  // The world keeps a fixed layout size (cover scale) and zooms with a transform, so
  // the fly-through animates on the compositor instead of re-laying out each frame.
  const worldStyle = {
    width: PHOTO.w * cam.cover, height: PHOTO.h * cam.cover,
    transform: `translate3d(${cam.x}px, ${cam.y}px, 0) scale(${cam.zoom})`,
    "--zoom": cam.zoom,
  } as CSSProperties;

  return (
    <>
      <button ref={trigger} type="button" aria-haspopup="dialog" onClick={() => {
        go(0);
        if (prefersLite()) setView("photo");
        dialog.current?.showModal();
        requestAnimationFrame(measure);
      }}>Enter the cabin　↗</button>
      <dialog className="kd-cabin kd-cabin-3d" ref={dialog} aria-label="Explore the K Direction cabin" data-stop={current.id} data-view={view}
        onClose={() => { setPassOpen(false); trigger.current?.focus(); }}
        onKeyDown={(e) => {
          const step = 0.25;
          if (e.key === "ArrowLeft") setLook((l) => ({ ...l, x: Math.max(-1, l.x - step) }));
          else if (e.key === "ArrowRight") setLook((l) => ({ ...l, x: Math.min(1, l.x + step) }));
          else if (e.key === "ArrowUp") setLook((l) => ({ ...l, y: Math.max(-1, l.y - step) }));
          else if (e.key === "ArrowDown") setLook((l) => ({ ...l, y: Math.min(1, l.y + step) }));
          else return;
          if ((e.target as HTMLElement).closest("input, select, textarea")) return;
          e.preventDefault();
        }}>
        <div className="kd-stage" ref={stageRef}
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest("button, a")) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, look };
            dialog.current?.setAttribute("data-dragging", "");
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (d) {
              setLook({
                x: Math.max(-1, Math.min(1, d.look.x - (e.clientX - d.x) / (stage.w * 0.35))),
                y: Math.max(-1, Math.min(1, d.look.y - (e.clientY - d.y) / (stage.h * 0.35))),
              });
            } else if (e.pointerType === "mouse" && view === "photo") {
              // Passive mouse-look only in the photo view: in 3D it would make the
              // pinned markers drift away from the cursor as it approaches them.
              const box = e.currentTarget.getBoundingClientRect();
              setLook({ x: ((e.clientX - box.left) / box.width - 0.5) * 0.8, y: ((e.clientY - box.top) / box.height - 0.5) * 0.6 });
            }
          }}
          onPointerUp={() => { drag.current = null; dialog.current?.removeAttribute("data-dragging"); }}
          onPointerCancel={() => { drag.current = null; dialog.current?.removeAttribute("data-dragging"); }}>
          {view === "3d" ? (
            <ImmersiveSpaceStage
              ref={stageApi}
              space={space}
              stop={stop}
              look={look}
              reducedMotion={reduced}
              onSelectStop={go}
              onFail={() => setView("photo")}
              label={`K Direction aircraft cabin in 3D, ${current.title.toLowerCase()} view, ${time}`}
            />
          ) : (
          <div className="kd-world" style={worldStyle} data-testid="kd-world">
            <img className="kd-photo" src="/templates/kd-cabin.webp" alt="Inside the K Direction cabin: blue leather seats, wood panelling and cloud-filled windows" draggable={false} />
            {WINDOWS.map((w, i) => (
              <div key={i} aria-hidden="true" className="kd-sky" style={{ left: `${w.x * 100}%`, top: `${w.y * 100}%`, width: `${w.w * 100}%`, height: `${w.h * 100}%` }}><i /><i /></div>
            ))}
            {STOPS.map((s, i) => s.spot ? (
              // Pointer and touch shortcuts on the photo. The destination buttons below do
              // the same thing for keyboard and screen-reader users, so these stay out of
              // the tab order and the accessibility tree instead of being announced twice.
              <button key={s.id} type="button" className="kd-spot" aria-pressed={i === stop} aria-label={s.spot.label} title={s.spot.label}
                tabIndex={-1} aria-hidden="true"
                style={{ left: `${s.spot.x * 100}%`, top: `${s.spot.y * 100}%` }} onClick={() => go(i)}>
                <span aria-hidden="true" />
              </button>
            ) : null)}
          </div>
          )}
        </div>
        <div className="kd-cabin-progress" aria-hidden="true">{STOPS.map((s, i) => <span key={s.id} data-active={i === stop} />)}</div>
        <div className="kd-row">
          <strong>K ↗　 DIRECTION　 /　 KD001</strong>
          <div className="kd-row-tools">
            {view === "3d" ? (
              <button type="button" className="kd-time" aria-label={`Time of day: ${time}. Change`}
                onClick={() => setTime((t) => (t === "day" ? "sunset" : t === "sunset" ? "night" : "day"))}>
                {time === "day" ? "Day" : time === "sunset" ? "Sunset" : "Night"}
              </button>
            ) : null}
            <button type="button" className="kd-viewmode" aria-pressed={view === "photo"}
              onClick={() => { setView((v) => (v === "3d" ? "photo" : "3d")); requestAnimationFrame(measure); }}>
              {view === "3d" ? "Lite view" : "3D view"}
            </button>
            <button type="button" onClick={() => dialog.current?.close()}>Exit ✕</button>
          </div>
        </div>
        <div className="kd-console">
          <div key={current.id} aria-live="polite">
            <h2>{current.heading}</h2><p>{current.body}</p>
            {current.link ? <a href={current.link.href}>{current.link.label} ↗</a> : null}
          </div>
          <div className="kd-cabin-controls">
            <button type="button" disabled={stop === 0} onClick={() => go(Math.max(0, stop - 1))}>← Previous</button>
            <span>0{stop + 1} / 0{STOPS.length}</span>
            <button type="button" disabled={stop === STOPS.length - 1} onClick={() => go(Math.min(STOPS.length - 1, stop + 1))}>Next →</button>
          </div>
          <nav aria-label="Cabin destinations">{STOPS.map((s, i) => <button key={s.id} type="button" aria-pressed={i === stop} onClick={() => go(i)}>{s.title}</button>)}</nav>
          <p className="kd-hint">{view === "3d" ? "Drag, tilt or use the arrow keys to look around. Tap a glowing marker to fly there." : "Lite view: a photo you can pan. Drag, tilt or use the arrow keys."}</p>
        </div>
        {passOpen ? (
          <aside className="kd-pass" aria-label="Boarding pass: May Lècor, KD001">
            <div className="kd-pass-main">
              <small>Boarding pass · K Direction</small>
              <strong>May Lècor</strong>
              <dl>
                <div><dt>From</dt><dd>NYC</dd></div><div><dt>To</dt><dd>DKR</dd></div>
                <div><dt>Flight</dt><dd>KD001</dd></div><div><dt>Seat</dt><dd>1A</dd></div>
              </dl>
            </div>
            <div className="kd-pass-stub" aria-hidden="true"><span>KD001</span><i /></div>
          </aside>
        ) : null}
      </dialog>
    </>
  );
}
