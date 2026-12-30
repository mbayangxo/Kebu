"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  parseImmersiveSpace,
  SPACE_PRESETS,
  type ImmersiveSpace,
  type TimeOfDay,
  type Vec3,
} from "@/lib/create/immersive-space";
import { canUseWebGL, type SpaceStageHandle } from "@/app/components/create/immersive-space-stage";
import { useSpaceRuntime } from "@/app/components/create/space-surfaces";
import { SpaceRenderPanel } from "@/app/components/create/space-render-panel";
import "./space-section.css";

const ImmersiveSpaceStage = dynamic(
  () => import("@/app/components/create/immersive-space-stage").then((m) => m.ImmersiveSpaceStage),
  { ssr: false, loading: () => <div className="kebu-space-stage" data-ready="false" style={{ position: "absolute", inset: 0 }} /> },
);

export type SpacePresetId = keyof typeof SPACE_PRESETS;
export type SectionMedia = { src?: string; alt?: string; videoSrc?: string; href?: string; copy?: string };

/**
 * A preset not yet customised shows the section's own pictures and videos on
 * its screens (spread across them in order), instead of the sample artwork.
 * Once the owner edits the space, its saved surfaces are used as they are.
 */
export function withSectionMedia(space: ImmersiveSpace, items?: SectionMedia[]): ImmersiveSpace {
  const media = (items ?? []).filter((m): m is SectionMedia & { src: string } => Boolean(m.src && (m.src.startsWith("https://") || m.src.startsWith("/"))));
  if (!media.length || !space.surfaces?.length) return space;
  const surfaces = space.surfaces.map((sf, k) => {
    const take = sf.items.length > 1 ? Math.min(media.length, Math.max(2, sf.items.length)) : 1;
    const picked = Array.from({ length: take }, (_, j) => media[(k + j * space.surfaces!.length) % media.length]!);
    return { ...sf, items: picked.map((m) => ({ src: m.src, title: m.alt || undefined, videoSrc: m.videoSrc && (m.videoSrc.startsWith("https://") || m.videoSrc.startsWith("/")) ? m.videoSrc : undefined, href: m.href && (m.href.startsWith("https://") || m.href.startsWith("/")) ? m.href : undefined })) };
  });
  return { ...space, surfaces };
}

/** Saved section value → a valid space (or a reason it can't be shown). */
export function resolveSectionSpace(value: unknown, preset?: string, items?: SectionMedia[]): { ok: true; space: ImmersiveSpace } | { ok: false; error: string } {
  if (value == null && preset && preset in SPACE_PRESETS) return { ok: true, space: withSectionMedia(SPACE_PRESETS[preset as SpacePresetId](), items) };
  if (value == null) return { ok: true, space: SPACE_PRESETS.restaurant() };
  return parseImmersiveSpace(value);
}

/**
 * Builder block: an editable 3D space any business can place on its site —
 * an aircraft cabin, a dining room, a lobby. Stops are chapters with a camera,
 * text and a link; visitors use the menu, Previous/Next, markers in the
 * scene, drag, tilt or arrow keys. Without WebGL (or with Data Saver on) the
 * same chapters show as a readable list — nothing is lost.
 */
export function SpaceSection({
  value,
  preset,
  items,
  heading,
  editor,
  onPortal,
  onPanel,
  panel,
}: {
  value: unknown;
  preset?: string;
  /** The section's gallery items, shown on a preset's screens. */
  items?: SectionMedia[];
  heading?: string;
  /** Builder preview: lets the author save the current camera to a stop. */
  editor?: { onPatch: (patch: { space: ImmersiveSpace }) => void; projectId?: string } | null;
  /**
   * A visitor reached a real portal to another saved space (ledger D34's
   * `enter-portal` action). This component never resolves `spaceId` to an
   * actual environment itself — that is the embedding site's own
   * identity/content decision, the same way it never performs an
   * `open-link` navigation itself. Omit it and a portal rule is
   * schema-valid but does nothing visible here.
   */
  onPortal?: (spaceId: string, stopId?: string) => void;
  /**
   * A visitor reached a real 2D panel (a form, a generated per-visitor
   * document, a checkout — ledger D26/D27's structural blocker, ledger
   * D34's business-workflow integration). `panelId` names whatever the
   * embedding site wants to show; it decides what that means and responds
   * by setting its own `panel` prop — this component never resolves it.
   */
  onPanel?: (panelId: string) => void;
  /**
   * The actual 2D overlay to show over the 3D scene right now (or `null`
   * for none) — a real form, a real generated document, anything. This
   * component owns only the overlay's chrome (backdrop, Escape-to-close,
   * the close button); the content, and what closing it means, belong to
   * whoever embeds this block. Generic on purpose: this is not
   * K-Direction's ticket counter, it is the primitive underneath it.
   */
  panel?: { label: string; content: React.ReactNode; onDismiss: () => void } | null;
}) {
  const resolved = useMemo(() => resolveSectionSpace(value, preset, items), [value, preset, items]);
  const [stop, setStop] = useState(0);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [time, setTime] = useState<TimeOfDay | null>(null);
  const [mode, setMode] = useState<"3d" | "list" | "pending">("pending");
  const [reduced, setReduced] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const host = useRef<HTMLElement>(null);

  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    const saveData = Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
    // Decided after mount: the server can't know about WebGL or Data Saver.
    const t = window.setTimeout(() => setMode(canUseWebGL() && !saveData ? "3d" : "list"), 0);
    return () => {
      mq.removeEventListener("change", sync);
      window.clearTimeout(t);
    };
  }, []);

  if (!resolved.ok) {
    return (
      <section className="kebu-space-section" data-state="invalid">
        <p role="alert">This 3D space needs review in the editor: {resolved.error}. Your content is preserved.</p>
      </section>
    );
  }
  return <SpaceSectionBody base={resolved.space} heading={heading} editor={editor} onPortal={onPortal} onPanel={onPanel} panel={panel} mode={mode} setMode={setMode} reduced={reduced}
    stop={stop} setStop={setStop} look={look} setLook={setLook} time={time} setTime={setTime} saved={saved} setSaved={setSaved} host={host} />;
}

type BodyProps = {
  base: ImmersiveSpace; heading?: string; editor?: { onPatch: (patch: { space: ImmersiveSpace }) => void; projectId?: string } | null;
  onPortal?: (spaceId: string, stopId?: string) => void;
  onPanel?: (panelId: string) => void;
  panel?: { label: string; content: React.ReactNode; onDismiss: () => void } | null;
  mode: "3d" | "list" | "pending"; setMode: (m: "3d" | "list") => void; reduced: boolean;
  stop: number; setStop: (n: number) => void; look: { x: number; y: number }; setLook: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
  time: TimeOfDay | null; setTime: (t: TimeOfDay) => void; saved: string | null; setSaved: (s: string) => void;
  host: React.RefObject<HTMLElement | null>;
};

function SpaceSectionBody({ base, heading, editor, onPortal, onPanel, panel, mode, setMode, reduced, stop, setStop, look, setLook, time, setTime, saved, setSaved, host }: BodyProps) {
  const api = useRef<SpaceStageHandle>(null);
  const drag = useRef<{ x: number; y: number; look: { x: number; y: number } } | null>(null);
  const [scroll, setScroll] = useState(0);
  useEffect(() => {
    // Section scroll progress 0..1 (drives scroll timelines, scroll-synced video and scroll triggers).
    let frame = 0;
    const read = () => {
      frame = 0;
      const el = host.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const total = r.height + window.innerHeight;
      setScroll(Math.max(0, Math.min(1, (window.innerHeight - r.top) / total)));
    };
    const queue = () => { if (!frame) frame = requestAnimationFrame(read); };
    read();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("scroll", queue); window.removeEventListener("resize", queue); };
  }, [host]);
  const space: ImmersiveSpace = time && time !== base.time ? { ...base, time } : base;
  const i = Math.min(stop, space.stops.length - 1);
  const current = space.stops[i]!;
  const go = (n: number) => {
    setStop(Math.max(0, Math.min(space.stops.length - 1, n)));
    setLook({ x: 0, y: 0 });
  };
  const runtime = useSpaceRuntime(space, { reducedMotion: reduced, stop: i, scroll, onChapter: go, onPortal, onPanel });
  const activeTime = time ?? base.time;

  if (mode === "list") {
    return (
      <section ref={host} className="kebu-space-section" data-state="list" aria-label={heading || space.name}>
        {heading ? <h2 className="kebu-space-title">{heading}</h2> : null}
        <ol className="kebu-space-list">
          {space.stops.map((s) => (
            <li key={s.id}>
              {space.stills?.[s.id] ? <SpaceStill stills={space.stills[s.id]!} alt={`${s.title} — still render of ${space.name}`} /> : null}
              <h3>{s.heading}</h3>
              <p>{s.body}</p>
              {s.link ? <a href={s.link.href}>{s.link.label} ↗</a> : null}
            </li>
          ))}
        </ol>
        {panel ? <SpaceOverlayPanel key="space-overlay" label={panel.label} onDismiss={panel.onDismiss}>{panel.content}</SpaceOverlayPanel> : null}
      </section>
    );
  }

  return (
    <section
      ref={host}
      className="kebu-space-section"
      data-state={mode}
      aria-roledescription="3D space"
      aria-label={heading || space.name}
      // Clicking the scene focuses the space, so keyboard rules and arrow keys work without tabbing in.
      tabIndex={-1}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).closest("input, select, textarea")) return;
        const step = 0.25;
        if (e.key === "ArrowLeft") setLook((l) => ({ ...l, x: Math.max(-1, l.x - step) }));
        else if (e.key === "ArrowRight") setLook((l) => ({ ...l, x: Math.min(1, l.x + step) }));
        else if (e.key === "ArrowUp") setLook((l) => ({ ...l, y: Math.max(-1, l.y - step) }));
        else if (e.key === "ArrowDown") setLook((l) => ({ ...l, y: Math.min(1, l.y + step) }));
        else { if (e.key.length === 1 || /^F\d+$/.test(e.key)) runtime.onKey(e.key); return; }
        e.preventDefault();
      }}
    >
      <div
        className="kebu-space-viewport"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("button, a")) return;
          // Capture only once it is really a drag, so a plain click still reaches the scene (objects, screens, rules).
          drag.current = { x: e.clientX, y: e.clientY, look };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
            if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          const box = e.currentTarget.getBoundingClientRect();
          setLook({
            x: Math.max(-1, Math.min(1, d.look.x - (e.clientX - d.x) / (box.width * 0.35))),
            y: Math.max(-1, Math.min(1, d.look.y - (e.clientY - d.y) / (box.height * 0.35))),
          });
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      >
        {mode === "3d" ? (
          <ImmersiveSpaceStage
            ref={api}
            space={space}
            stop={i}
            look={look}
            reducedMotion={reduced}
            onSelectStop={go}
            onFail={() => setMode("list")}
            label={`${space.name} in 3D, ${current.title} view`}
            screens={runtime.screens}
            poses={runtime.poses}
            onObjectClick={runtime.onObjectClick}
            onObjectHover={runtime.onObjectHover}
            interactiveIds={runtime.interactiveIds}
          />
        ) : null}
      </div>
      {heading ? <h2 className="kebu-space-title">{heading}</h2> : null}
      <div className="kebu-space-tools">
        <button
          type="button"
          aria-label={`Time of day: ${activeTime}. Change`}
          onClick={() => setTime(activeTime === "day" ? "sunset" : activeTime === "sunset" ? "night" : "day")}
        >
          {activeTime === "day" ? "Day" : activeTime === "sunset" ? "Sunset" : "Night"}
        </button>
        <button type="button" onClick={() => setMode("list")}>Text view</button>
      </div>
      <div className="kebu-space-console">
        <div key={current.id} aria-live="polite">
          <h3>{current.heading}</h3>
          <p>{current.body}</p>
          {current.link ? <a href={current.link.href}>{current.link.label} ↗</a> : null}
        </div>
        <div className="kebu-space-controls">
          <button type="button" disabled={i === 0} onClick={() => go(i - 1)}>← Previous</button>
          <span>{String(i + 1).padStart(2, "0")} / {String(space.stops.length).padStart(2, "0")}</span>
          <button type="button" disabled={i === space.stops.length - 1} onClick={() => go(i + 1)}>Next →</button>
        </div>
        <nav aria-label={`${heading || space.name} stops`}>
          {space.stops.map((s, n) => (
            <button key={s.id} type="button" aria-pressed={n === i} onClick={() => go(n)}>{s.title}</button>
          ))}
        </nav>
        {editor ? (
          <div className="kebu-space-author">
            <button
              type="button"
              onClick={() => {
                const pose = api.current?.currentPose();
                if (!pose) return;
                const r = (v: number) => Math.round(v * 100) / 100;
                const camera = {
                  position: pose.position.map(r) as Vec3,
                  target: pose.target.map(r) as Vec3,
                  fov: r(pose.fov),
                };
                editor.onPatch({ space: { ...base, stops: base.stops.map((s, n) => (n === i ? { ...s, camera } : s)) } });
                setLook({ x: 0, y: 0 });
                setSaved(current.title);
              }}
            >
              Use this view for “{current.title}”
            </button>
            {saved ? <small role="status">Saved the camera for “{saved}”.</small> : <small>Drag or use arrow keys to frame the shot first.</small>}
            {mode === "3d" ? <SpaceRenderPanel api={api} space={space} currentStop={i} projectId={editor.projectId} onPatch={(next) => editor.onPatch({ space: { ...base, stills: next.stills } })} /> : null}
          </div>
        ) : null}
      </div>
      {panel ? <SpaceOverlayPanel key="space-overlay" label={panel.label} onDismiss={panel.onDismiss}>{panel.content}</SpaceOverlayPanel> : null}
    </section>
  );
}

/**
 * The real, generic overlay chrome for a 2D panel hosted over a 3D scene
 * (ledger D34 business-workflow integration; D26/D27's structural
 * blocker). Owns only the backdrop, Escape-to-close, focus-on-open and the
 * close button — never the content itself, which the embedding site
 * supplies (a form, a generated document, a checkout, anything).
 */
export function SpaceOverlayPanel({ label, onDismiss, children }: { label: string; onDismiss: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  return (
    <div className="kebu-space-panel" onPointerDown={(e) => { if (e.target === e.currentTarget) onDismiss(); }}>
      <div
        ref={box}
        className="kebu-space-panel-box"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onDismiss(); } }}
      >
        <button type="button" className="kebu-space-panel-close" aria-label={`Close ${label}`} onClick={onDismiss}>×</button>
        {children}
      </div>
    </div>
  );
}

/** A chapter's rendered still: portrait version on tall screens, lazy-loaded. */
function SpaceStill({ stills, alt }: { stills: { landscape?: string; portrait?: string }; alt: string }) {
  const main = stills.landscape ?? stills.portrait;
  if (!main) return null;
  return (
    <picture className="kebu-space-still">
      {stills.portrait && stills.landscape ? <source media="(orientation: portrait)" srcSet={stills.portrait} /> : null}
      <img src={main} alt={alt} loading="lazy" decoding="async" />
    </picture>
  );
}
