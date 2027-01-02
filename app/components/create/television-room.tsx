"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { screeningRoom, type ImmersiveSpace } from "@/lib/create/immersive-space";
import { canUseWebGL } from "@/app/components/create/immersive-space-stage";
import { InteractiveGallery } from "@/app/components/create/interactive-gallery";
import { resolveSectionSpace, SpaceOverlayPanel } from "@/app/components/create/space-section";
import { SpaceVisitorNavPads, SpaceVisitorNavTools, useSpaceVisitorNav } from "@/app/components/create/space-visitor-nav";
import { ScreeningReservation, ScreeningPassDownload, screeningEventKey } from "@/app/components/create/screening-reservation";
import { RegistrationPassQR } from "@/app/components/create/registration-pass-qr";
import { registrationConfirmationCode, registrationSeat, type RegistrationValues } from "@/lib/create/space-registration";
import "./space-section.css";
import "./television-room.css";

const ImmersiveSpaceStage = dynamic(
  () => import("@/app/components/create/immersive-space-stage").then((m) => m.ImmersiveSpaceStage),
  { ssr: false, loading: () => <div className="kebu-space-stage" data-ready="false" style={{ position: "absolute", inset: 0 }} /> },
);

export type Channel = { src: string; videoSrc?: string; alt?: string; copy?: string; href?: string; group?: string };

const SCREEN = { width: 640, height: 490 };

/**
 * Builder block: an original 3D screening room whose vintage television plays
 * the section's gallery as channels. Channel up/down, number keys, the
 * channel knob in the scene and a channel guide all change the picture, with
 * static between channels (none under reduced motion) and a power switch.
 * The picture is real HTML pinned to the 3D glass, so it stays sharp and
 * links stay links. Without WebGL or with Data Saver: the 2D TV gallery.
 */
export function TelevisionRoom({ channels, heading, space: spaceValue }: { channels: Channel[]; heading?: string; space?: unknown }) {
  const resolved = useMemo(() => resolveSectionSpace(spaceValue ?? screeningRoom()), [spaceValue]);
  const list = useMemo(() => channels.filter((c) => c.src), [channels]);
  const [mode, setMode] = useState<"pending" | "3d" | "flat">("pending");
  const [reduced, setReduced] = useState(false);
  const [stop, setStop] = useState(0);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [channel, setChannel] = useState(0);
  const film = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [on, setOn] = useState(true);
  const [tuning, setTuning] = useState(false);
  const [group, setGroup] = useState("");
  // A real, per-visitor screening reservation (ledger D26/D27 — proves
  // the registration/pass primitive generic by actual reuse at a
  // second real site, not only K-Direction's cabin). Scoped by whichever
  // film is showing when the panel opens, reset when it closes.
  const [reserving, setReserving] = useState(false);
  const [reservedFilm, setReservedFilm] = useState("");
  const [reservation, setReservation] = useState<RegistrationValues | null>(null);
  const [verification, setVerification] = useState<string | null>(null);
  const digits = useRef<{ value: string; timer: number }>({ value: "", timer: 0 });
  const drag = useRef<{ x: number; y: number; look: { x: number; y: number } } | null>(null);
  const tuneTimer = useRef(0);
  const { navMode, navInput, orbitInput, enterNav, hold, holdOrbit, handleKeyDown, handleKeyUp } = useSpaceVisitorNav();

  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    const saveData = Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
    const t = window.setTimeout(() => setMode(canUseWebGL() && !saveData ? "3d" : "flat"), 0);
    return () => { mq.removeEventListener("change", sync); window.clearTimeout(t); window.clearTimeout(tuneTimer.current); };
  }, []);

  if (!list.length) return null;
  if (mode === "flat" || !resolved.ok) return <InteractiveGallery heading={heading} layout="television" items={list} />;
  const space: ImmersiveSpace = resolved.space;
  const tv = space.objects.find((o) => o.type === "television")?.id;
  const n = ((channel % list.length) + list.length) % list.length;
  const current = list[n]!;
  const source = current.videoSrc && /^(https:\/\/|\/(?![\/\\]))/i.test(current.videoSrc) ? current.videoSrc : undefined;
  const stopFilm = () => {
    film.current?.pause();
    setPlaying(false);
    setFailed(false);
  };
  const tune = (next: number) => {
    stopFilm();
    setOn(true);
    setChannel(((next % list.length) + list.length) % list.length);
    if (reduced) return;
    setTuning(true);
    window.clearTimeout(tuneTimer.current);
    tuneTimer.current = window.setTimeout(() => setTuning(false), 380);
  };
  const selected = list.flatMap((item,i)=>!group || item.group===group ? [i] : []);
  const advance = (delta:number) => {
    if (!selected.length) { setGroup(""); tune(n+delta); return; }
    const pos=selected.indexOf(n);
    tune(selected[pos<0 ? 0 : (pos+delta+selected.length)%selected.length]!);
  };
  const groups = Array.from(new Set(list.map((c) => c.group).filter(Boolean))) as string[];

  return (
    <section
      className="kebu-space-section kebu-tv-room"
      data-state={mode}
      data-power={on ? "on" : "off"}
      aria-roledescription="3D screening room"
      aria-label={heading || "Screening room"}
      onKeyUp={handleKeyUp}
      onKeyDown={(e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest("video, input, select, textarea")) return;
        if (handleKeyDown(e)) return;
        if (/^[0-9]$/.test(e.key)) {
          // Type a channel number like a remote: digits within a second combine.
          const d = digits.current;
          window.clearTimeout(d.timer);
          d.value = (d.value + e.key).slice(-2);
          const target = Number(d.value) - 1;
          if (target >= 0 && target < list.length) { if (!selected.includes(target)) setGroup(""); tune(target); }
          d.timer = window.setTimeout(() => { d.value = ""; }, 1000);
          return;
        }
        if (e.key === "PageUp" || e.key === "+") advance(1);
        else if (e.key === "PageDown" || e.key === "-") advance(-1);
        else if (e.key === "ArrowLeft") setLook((l) => ({ ...l, x: Math.max(-1, l.x - 0.25) }));
        else if (e.key === "ArrowRight") setLook((l) => ({ ...l, x: Math.min(1, l.x + 0.25) }));
        else return;
        e.preventDefault();
      }}
    >
      <div
        className="kebu-space-viewport"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("button, a")) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, look };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const b = e.currentTarget.getBoundingClientRect();
          setLook({ x: Math.max(-1, Math.min(1, d.look.x - (e.clientX - d.x) / (b.width * 0.35))), y: Math.max(-1, Math.min(1, d.look.y - (e.clientY - d.y) / (b.height * 0.35))) });
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      >
        {mode === "3d" ? (
          <ImmersiveSpaceStage
            space={space}
            stop={stop}
            look={look}
            reducedMotion={reduced}
            onSelectStop={(i) => (i === stop ? advance(1) : (setStop(i), setLook({ x: 0, y: 0 })))}
            onFail={() => setMode("flat")}
            navigationMode={navMode}
            navInput={navInput}
            orbitInput={orbitInput}
            label={`Screening room in 3D. The television shows channel ${n + 1}: ${current.alt ?? ""}`}
            screen={tv ? {
              objectId: tv,
              ...SCREEN,
              children: (
                <div className="kebu-tv-picture" data-tuning={tuning ? "true" : "false"}>
                  {source && on && !failed ?
                    <video key={n+":"+source} ref={film} src={source} poster={current.src} playsInline preload="none"
                      onPlaying={() => setPlaying(true)} onPause={() => setPlaying(false)}
                      onError={() => { setPlaying(false); setFailed(true); }} /> :
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img key={current.src} src={current.src} alt="" draggable={false} />}
                  <i className="kebu-tv-scan" />
                  <i className="kebu-tv-static" />
                  <b className="kebu-tv-osd">CH {String(n + 1).padStart(2, "0")}</b>
                  <i className="kebu-tv-off" />
                </div>
              ),
            } : undefined}
          />
        ) : null}
      </div>
      <SpaceVisitorNavPads navMode={navMode} hold={hold} holdOrbit={holdOrbit} />
      {heading ? <h2 className="kebu-space-title">{heading}</h2> : null}
      <div className="kebu-space-tools">
        <button type="button" aria-pressed={on} onClick={() => { stopFilm(); setOn((v) => !v); }}>{on ? "Power off" : "Power on"}</button>
        <SpaceVisitorNavTools navMode={navMode} enterNav={enterNav} />
        <button type="button" onClick={() => { stopFilm(); setMode("flat"); }}>Flat view</button>
        {on ? <button type="button" onClick={() => { setReservedFilm(current.alt || `Channel ${n + 1}`); setReserving(true); }}>Reserve a seat for this screening</button> : null}
      </div>
      <div className="kebu-space-console">
        <div key={on ? current.src : "off"} aria-live="polite">
          {on ? <>
            <small className="kebu-tv-channel">Channel {String(n + 1).padStart(2, "0")}{current.group ? ` · ${current.group}` : ""}</small>
            <h3>{current.alt || `Channel ${n + 1}`}</h3>
            {current.copy ? <p>{current.copy}</p> : null}
            {failed && source ? <p role="status">Playback unavailable. <a href={source}>Open film directly ↗</a></p> : null}
            {current.href ? <a href={current.href}>Watch ↗</a> : null}
          </> : <><h3>Off air</h3><p>Turn the set on to keep watching.</p></>}
        </div>
        <div className="kebu-space-controls">
          {source && on && !failed && mode === "3d" && tv ? <button type="button" onClick={() => {
            const el = film.current;
            if (!el) return;
            if (!el.paused) el.pause();
            else void el.play().catch(error => {
              if (film.current === el && error.name !== "AbortError") setFailed(true);
            });
          }}>{playing ? "Pause film" : "Play film"}</button> : null}
          <button type="button" aria-label="Previous channel" onClick={() => advance(-1)}>CH −</button>
          <span>{String(n + 1).padStart(2, "0")} / {String(list.length).padStart(2, "0")}</span>
          <button type="button" aria-label="Next channel" onClick={() => advance(1)}>CH +</button>
        </div>
        <nav aria-label="Camera">
          {space.stops.map((s, i) => (
            <button key={s.id} type="button" aria-pressed={i === stop} onClick={() => { enterNav("chapters"); setStop(i); setLook({ x: 0, y: 0 }); }}>{s.title}</button>
          ))}
        </nav>
        <details className="kebu-tv-guide">
          <summary>Channel guide ({selected.length})</summary>
          {groups.length > 1 ? (
            <div role="group" aria-label="Filter channels" className="kebu-tv-groups">
              {["", ...groups].map((g) => <button key={g || "all"} type="button" aria-pressed={group === g} onClick={() => {
                setGroup(g);
                if(g && current.group!==g) tune(list.findIndex(item=>item.group===g));
              }}>{g || "All"}</button>)}
            </div>
          ) : null}
          <ol>
            {list.map((c, i) => (!group || c.group === group) ? (
              <li key={i}><button type="button" aria-current={i === n ? "true" : undefined} onClick={() => tune(i)}>
                <span>{String(i + 1).padStart(2, "0")}</span> {c.alt || `Channel ${i + 1}`}
              </button></li>
            ) : null)}
          </ol>
        </details>
        <p className="kebu-tv-hint">Tip: type a channel number, or press + and −. Drag to look around.</p>
      </div>
      {reserving ? (
        <SpaceOverlayPanel
          label={reservation ? `Screening ticket: ${reservation.name}, ${reservedFilm}` : "Reserve a seat for this screening"}
          onDismiss={() => { setReserving(false); setReservation(null); setVerification(null); }}
        >
          {reservation ? (
            <aside className="tv-pass" aria-label={`Screening ticket: ${reservation.name}, ${reservedFilm}`}>
              <div className="tv-pass-main">
                <small>Screening ticket · NDAOAN House</small>
                <strong>{reservation.name}</strong>
                <dl>
                  <div><dt>Film</dt><dd>{reservedFilm}</dd></div>
                  <div><dt>Seat</dt><dd>{registrationSeat({ name: reservation.name!, film: reservedFilm })}</dd></div>
                </dl>
                <ScreeningPassDownload name={reservation.name!} film={reservedFilm} />
                {verification && <RegistrationPassQR event={screeningEventKey(reservedFilm)} verification={verification} />}
              </div>
              <div className="tv-pass-stub" aria-hidden="true">
                <span>{registrationConfirmationCode({ name: reservation.name!, film: reservedFilm })}</span>
                <i />
              </div>
            </aside>
          ) : (
            <aside className="tv-pass" aria-label="Reserve a seat for this screening">
              <div className="tv-pass-main">
                <small>Screening ticket · NDAOAN House</small>
                <strong>Reserve your seat for {reservedFilm}</strong>
                <ScreeningReservation film={reservedFilm} onPass={(values, r) => { setReservation(values); setVerification(r); }} />
              </div>
            </aside>
          )}
        </SpaceOverlayPanel>
      ) : null}
    </section>
  );
}
