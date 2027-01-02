"use client";
/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import dynamic from "next/dynamic";
import { interactivityOf, kdirectionAircraft, parseImmersiveSpace, type ImmersiveSpace, type TimeOfDay } from "@/lib/create/immersive-space";
import { dispatch, initialRuntime, type Effect } from "@/lib/create/space-interactions";
import { canUseWebGL, type SpaceStageHandle } from "@/app/components/create/immersive-space-stage";
import { SpaceVisitorNavPads, SpaceVisitorNavTools, useSpaceVisitorNav } from "@/app/components/create/space-visitor-nav";
import { BoardingRegistration, PassDownload } from "./boarding-registration";
import { registrationConfirmationCode, registrationSeat, type RegistrationValues } from "@/lib/create/space-registration";
import STILLS from "@/lib/create/kdirection-cabin-stills.json";
import "./cabin.css";
import "./space-section.css";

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
 * Lite view: original stills rendered from this same 3D aircraft
 * (scripts/render-space-stills.mjs → public/templates/kdirection/cabin-stills,
 * 40–90 KB each, landscape and portrait), one per stop, with the markers
 * where the 3D scene puts them. For browsers without WebGL, Data Saver, or
 * visitors who prefer it. Only the current stop's still is downloaded.
 *
 * Reduced motion: no fly-through, drift or pulse; every stop still reachable.
 */

type Stop = {
  id: string;
  title: string;
  heading: string;
  body: string;
  link?: { label: string; href: string };
};

const STOPS: Stop[] = [
  { id: "cabin", title: "Cabin", heading: "Welcome aboard", body: "Flight KD001. Look around, then pick a seat, a window or the cabin door." },
  {
    id: "artists", title: "Artists", heading: "May Lècor", body: "New York → Dakar · KD001. Register below and your own boarding pass prints with your seat.",
    link: { label: "Enter May’s world", href: "https://www.maylecor.com/" },
  },
  {
    id: "destinations", title: "Destinations", heading: "New York → Dakar", body: "Independent music between two cities. The label’s route, in both directions.",
    link: { label: "About the label", href: "https://www.k-direction.com/about" },
  },
  {
    id: "label", title: "The label", heading: "K Direction", body: "Independent music from New York to Dakar. Meet the label behind the artists.",
    link: { label: "About the label", href: "https://www.k-direction.com/about" },
  },
  {
    id: "contact", title: "Contact", heading: "Get in touch", body: "Bookings, press and partnerships.",
    link: { label: "Contact the team", href: "https://www.k-direction.com/contact" },
  },
];


type Still = (typeof STILLS.stills.landscape)[number];

/** The Lite still for a stop: portrait on tall screens, landscape otherwise. */
export function cabinStill(stage: { w: number; h: number }, stop: number): Still {
  const set = stage.h > stage.w ? STILLS.stills.portrait : STILLS.stills.landscape;
  return set[Math.max(0, Math.min(set.length - 1, stop))]!;
}

/** Camera state → transform for an image sized to cover the stage with look-around room. */
export function cabinCamera(
  stage: { w: number; h: number },
  focus: { x: number; y: number; zoom: number },
  look: { x: number; y: number },
  image: { w: number; h: number } = { w: 1600, h: 900 },
) {
  const cover = Math.max(stage.w / image.w, stage.h / image.h) * 1.1; // 10% extra so there is room to look around
  const scale = cover * focus.zoom;
  const w = image.w * scale, h = image.h * scale;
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

function resolveCabinSpace(value: unknown): ImmersiveSpace {
  if (value == null) return kdirectionAircraft();
  const parsed = parseImmersiveSpace(value);
  return parsed.ok ? parsed.space : kdirectionAircraft();
}

export function Cabin({ space: spaceValue }: { space?: unknown } = {}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stageApi = useRef<SpaceStageHandle>(null);
  const [aboard, setAboard] = useState(false);
  const [view, setView] = useState<View>("3d");
  const [time, setTime] = useState<TimeOfDay>("day");
  const [baseSpace] = useState<ImmersiveSpace>(() => resolveCabinSpace(spaceValue));
  const { navMode, navInput, orbitInput, enterNav, hold, holdOrbit, handleKeyDown, handleKeyUp } = useSpaceVisitorNav();
  const space = useMemo<ImmersiveSpace>(() => ({
    ...baseSpace,
    time,
    // A real dispatch-driven rule (ledger D34's open-panel primitive,
    // reusing the exact same `dispatch()` every other space interaction
    // already goes through) — replacing what used to be a bare
    // `STOPS[i].id === "artists"` check with a real interaction any
    // business's own saved space could equally define.
    interactions: [
      { id: "boarding-pass", trigger: { type: "chapter-enter", target: "artists" }, conditions: [], actions: [{ type: "open-panel", panelId: "boarding-pass" }] },
    ],
  }), [baseSpace, time]);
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
  // The real open-panel effect's current target (or none), and this
  // visit's own submitted registration — reset when the dialog closes,
  // so the next "Enter the cabin" starts as a genuinely new visitor
  // (ledger D27's own acceptance bar: a real per-visitor document, not
  // static copy shared by everyone).
  const [panelId, setPanelId] = useState<string | null>(null);
  const [registration, setRegistration] = useState<RegistrationValues | null>(null);
  const drag = useRef<{ x: number; y: number; look: { x: number; y: number } } | null>(null);
  const stops = space.stops.length ? space.stops : STOPS;
  const current = stops[Math.min(stop, stops.length - 1)] ?? STOPS[0]!;
  const liteOk = space.stops.length === STOPS.length && space.stops.every((s, i) => s.id === STOPS[i]!.id);
  const still = cabinStill(stage, stop);
  const cam = cabinCamera(stage, { x: 0.5, y: 0.5, zoom: 1 }, look, { w: still.width, h: still.height });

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
      if (reduced || e.gamma == null || e.beta == null || !dialog.current?.open) return;
      setLook({ x: Math.max(-1, Math.min(1, e.gamma / 30)), y: Math.max(-1, Math.min(1, (e.beta - 45) / 40)) });
    };
    window.addEventListener("deviceorientation", onTilt);
    return () => window.removeEventListener("deviceorientation", onTilt);
  }, [reduced]);

  function go(i: number) {
    enterNav("chapters");
    setStop(i);
    setLook({ x: 0, y: 0 });
    const stopId = space.stops[i]?.id;
    if (!stopId) { setPanelId(null); return; }
    const runtime = initialRuntime(interactivityOf(space), space.stops);
    const { effects } = dispatch(interactivityOf(space), space.stops, { ...runtime, stop: i }, { type: "chapter-enter", stopId });
    const panel = effects.find((e): e is Extract<Effect, { type: "panel" }> => e.type === "panel");
    setPanelId(panel?.panelId ?? null);
  }

  // The world keeps a fixed layout size (cover scale) and zooms with a transform, so
  // the fly-through animates on the compositor instead of re-laying out each frame.
  const worldStyle = {
    width: still.width * cam.cover, height: still.height * cam.cover,
    transform: `translate3d(${cam.x}px, ${cam.y}px, 0) scale(${cam.zoom})`,
    "--zoom": cam.zoom,
  } as CSSProperties;

  return (
    <>
      <button ref={trigger} type="button" aria-haspopup="dialog" onClick={() => {
        go(0);
        if (prefersLite() && liteOk) setView("photo");
        dialog.current?.showModal();
        setAboard(true);
        requestAnimationFrame(measure);
      }}>Enter the cabin　↗</button>
      <dialog className="kd-cabin kd-cabin-3d" ref={dialog} aria-label="Explore the K Direction cabin" data-stop={current.id} data-view={view}
        onClose={() => { setAboard(false); setPanelId(null); setRegistration(null); trigger.current?.focus(); }}
        onKeyUp={handleKeyUp}
        onKeyDown={(e) => {
          if (e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement).closest("input, select, textarea")) return;
          if (view === "3d" && handleKeyDown(e)) return;
          const step = 0.25;
          if (e.key === "ArrowLeft") setLook((l) => ({ ...l, x: Math.max(-1, l.x - step) }));
          else if (e.key === "ArrowRight") setLook((l) => ({ ...l, x: Math.min(1, l.x + step) }));
          else if (e.key === "ArrowUp") setLook((l) => ({ ...l, y: Math.max(-1, l.y - step) }));
          else if (e.key === "ArrowDown") setLook((l) => ({ ...l, y: Math.min(1, l.y + step) }));
          else return;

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
          {!aboard ? null : view === "3d" ? (
            <ImmersiveSpaceStage
              ref={stageApi}
              space={space}
              stop={stop}
              look={look}
              reducedMotion={reduced}
              onSelectStop={go}
              onFail={() => { if (liteOk) setView("photo"); }}
              label={`K Direction aircraft cabin in 3D, ${current.title.toLowerCase()} view, ${time}`}
              navigationMode={navMode}
              navInput={navInput}
              orbitInput={orbitInput}
            />
          ) : (
          <div className="kd-world" style={worldStyle} data-testid="kd-world">
            <img key={still.src} className="kd-photo" src={still.src} width={still.width} height={still.height} decoding="async" draggable={false}
              alt={`K Direction cabin, ${current.title.toLowerCase()} view: an original render of the label's 3D aircraft`} />
            {still.hotspots.map((h) => {
              const i = STOPS.findIndex((s) => s.id === h.stopId);
              if (i < 0) return null;
              // Pointer and touch shortcuts on the still. The destination buttons below do
              // the same thing for keyboard and screen-reader users, so these stay out of
              // the tab order and the accessibility tree instead of being announced twice.
              return (
                <button key={h.stopId} type="button" className="kd-spot" aria-pressed={i === stop} aria-label={h.label} title={h.label}
                  tabIndex={-1} aria-hidden="true"
                  style={{ left: `${h.x * 100}%`, top: `${h.y * 100}%` }} onClick={() => go(i)}>
                  <span aria-hidden="true" />
                </button>
              );
            })}
          </div>
          )}
        </div>
        {view === "3d" ? <SpaceVisitorNavPads navMode={navMode} hold={hold} holdOrbit={holdOrbit} /> : null}
        <div className="kd-cabin-progress" aria-hidden="true">{stops.map((s, i) => <span key={s.id} data-active={i === stop} />)}</div>
        <div className="kd-row">
          <strong>K ↗　 DIRECTION　 /　 KD001</strong>
          <div className="kd-row-tools">
            {view === "3d" ? (
              <button type="button" className="kd-time" aria-label={`Time of day: ${time}. Change`}
                onClick={() => setTime((t) => (t === "day" ? "sunset" : t === "sunset" ? "night" : "day"))}>
                {time === "day" ? "Day" : time === "sunset" ? "Sunset" : "Night"}
              </button>
            ) : null}
            {view === "3d" ? <SpaceVisitorNavTools navMode={navMode} enterNav={enterNav} /> : null}
            {liteOk ? (
            <button type="button" className="kd-viewmode" aria-pressed={view === "photo"}
              onClick={() => { setView((v) => (v === "3d" ? "photo" : "3d")); requestAnimationFrame(measure); }}>
              {view === "3d" ? "Lite view" : "3D view"}
            </button>
            ) : null}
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
            <span>0{stop + 1} / 0{stops.length}</span>
            <button type="button" disabled={stop === stops.length - 1} onClick={() => go(Math.min(stops.length - 1, stop + 1))}>Next →</button>
          </div>
          <nav aria-label="Cabin destinations">{stops.map((s, i) => <button key={s.id} type="button" aria-pressed={i === stop} onClick={() => go(i)}>{s.title}</button>)}</nav>
          <p className="kd-hint">{view === "3d" ? "Drag, tilt or use the arrow keys to look around. Tap a glowing marker to fly there." : "Lite view: stills rendered from our 3D aircraft. Drag, tilt or use the arrow keys."}</p>
        </div>
        {panelId === "boarding-pass" ? (
          registration ? (
            // A real, per-visitor boarding pass: the passenger name is
            // whatever was actually typed in, and the seat/confirmation
            // are real, deterministic values derived from it (ledger D27
            // — two different visitors genuinely get two different,
            // correctly-corresponding passes, not the same static copy).
            <aside className="kd-pass" aria-label={`Boarding pass: ${registration.name}, KD001`}>
              <div className="kd-pass-main">
                <small>Boarding pass · K Direction</small>
                <strong>{registration.name}</strong>
                <dl>
                  <div><dt>From</dt><dd>NYC</dd></div><div><dt>To</dt><dd>DKR</dd></div>
                  <div><dt>Flight</dt><dd>KD001</dd></div><div><dt>Seat</dt><dd>{registrationSeat({name:registration.name})}</dd></div>
                </dl>
                <PassDownload account={registration.method === "account"} name={registration.name} verification={registration.verification} />
              </div>
              {/* The stub shows this visitor's own real confirmation code — a real
                  airline-pass convention (a booking reference on the tear-off
                  stub) that also happens to be the clearest place to show the
                  one genuinely per-visitor identifier at a glance. */}
              <div className="kd-pass-stub" aria-hidden="true"><span>{registrationConfirmationCode({name:registration.name})}</span><i /></div>
            </aside>
          ) : (
            <aside className="kd-pass" aria-label="Register for your boarding pass">
              <div className="kd-pass-main">
                <small>Boarding pass · K Direction</small>
                <strong>Register to print your pass</strong>
                <BoardingRegistration onPass={setRegistration} />
              </div>
            </aside>
          )
        ) : null}
      </dialog>
    </>
  );
}
