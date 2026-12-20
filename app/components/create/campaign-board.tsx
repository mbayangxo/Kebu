"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import "./campaign-board.css";
import { VisibleVideo } from "./visible-video";

export type BoardItem = { src: string; videoSrc?: string; alt?: string; copy?: string; href?: string; group?: string };

const isVideo = (src: string) => /\.(mp4|webm|mov)(\?|#|$)/i.test(src);

/** Seeded scatter so the same items always land in the same designed layout. */
function seeded(i: number) {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export type BoardCard = { i: number; x: number; y: number; w: number; h: number; r: number };

/**
 * Designed scatter: columns of cards with three sizes, a slight seeded tilt
 * and staggered offsets, so a campaign reads like a pinned studio wall rather
 * than a grid. Pure and deterministic (tested).
 */
export function boardLayout(count: number, opts: { columns?: number; gap?: number } = {}) {
  const columns = Math.max(2, Math.min(6, opts.columns ?? Math.ceil(Math.sqrt(count * 1.6))));
  const gap = opts.gap ?? 56;
  const widths = [300, 380, 460];
  const heights = new Array(columns).fill(120);
  const cards: BoardCard[] = [];
  const colW = 470 + gap;
  for (let i = 0; i < count; i++) {
    const col = heights.indexOf(Math.min(...heights));
    const w = widths[(i * 7 + col) % 3]!;
    const h = Math.round(w * (0.72 + seeded(i) * 0.55));
    const x = 120 + col * colW + (colW - gap - w) / 2 + (seeded(i + 31) - 0.5) * 60;
    const y = Math.round(heights[col]! + (seeded(i + 7) - 0.5) * 40);
    cards.push({ i, x: Math.round(x), y: Math.round(y), w, h, r: Math.round((seeded(i + 3) - 0.5) * 6 * 10) / 10 });
    heights[col] = y + h + gap + 60;
  }
  const width = 240 + columns * colW;
  const height = Math.round(Math.max(...heights) + 120);
  return { cards, width, height };
}

type View = { x: number; y: number; z: number };

/**
 * Builder block: a draggable campaign board for agencies and creative studios.
 * Pan the whole board (drag, wheel, arrow keys, minimap), zoom (pinch,
 * ctrl/⌘+wheel, buttons), move individual cards, filter by discipline, and
 * open a case with a shared-element transition from the card. Index view and
 * reduced motion keep everything reachable without the canvas.
 */
export function CampaignBoard({ items, heading, accent = "#e0ff21" }: { items: BoardItem[]; heading?: string; accent?: string }) {
  const list = useMemo(() => items.filter((i) => i.src), [items]);
  // Phones get two columns so cards stay readable; desktops get the full wall.
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = matchMedia("(max-width: 700px)");
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const layout = useMemo(() => boardLayout(list.length, narrow ? { columns: 2, gap: 40 } : {}), [list.length, narrow]);
  const groups = useMemo(() => Array.from(new Set(list.map((i) => i.group).filter(Boolean))) as string[], [list]);
  const [group, setGroup] = useState("");
  const [mode, setMode] = useState<"board" | "index">("board");
  const [view, setView] = useState<View>({ x: 0, y: 0, z: 0.6 });
  const [moved, setMoved] = useState<Record<number, { x: number; y: number }>>({});
  const [open, setOpen] = useState<number | null>(null);
  const [reduced, setReduced] = useState(false);
  const [cursor, setCursor] = useState<{ x: number; y: number; label: string } | null>(null);
  // The board depends on the viewport size; render it after mount so server and client HTML agree.
  const [mounted, setMounted] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setMounted(true), 0); return () => window.clearTimeout(t); }, []);
  const viewport = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ kind: "pan" | "card" | "pinch"; startView: View; sx: number; sy: number; card?: number; cardEl?: HTMLElement | null; cardStart?: { x: number; y: number }; dist?: number; moved: boolean; vx: number; vy: number; t: number } | null>(null);
  const inertia = useRef(0);

  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const size = () => {
    const el = viewport.current;
    return { w: el?.clientWidth || 1, h: el?.clientHeight || 1 };
  };
  const clampView = useCallback((v: View): View => {
    const { w, h } = size();
    const z = Math.max(0.2, Math.min(1.6, v.z));
    const bw = layout.width * z, bh = layout.height * z;
    const pad = 160;
    const x = bw + pad * 2 < w ? (w - bw) / 2 : Math.min(pad, Math.max(w - bw - pad, v.x));
    const y = bh + pad * 2 < h ? (h - bh) / 2 : Math.min(pad, Math.max(h - bh - pad, v.y));
    return { x, y, z };
  }, [layout.width, layout.height]);

  /** Fit a set of cards (all visible ones by default) into view. */
  const fit = useCallback((indexes?: number[]) => {
    const { w, h } = size();
    const ids = indexes ?? layout.cards.map((c) => c.i);
    if (!ids.length) return;
    const boxes = ids.map((i) => ({ ...layout.cards[i]!, ...(moved[i] ?? {}) }));
    const minX = Math.min(...boxes.map((b) => b.x)) - 60, minY = Math.min(...boxes.map((b) => b.y)) - 60;
    const maxX = Math.max(...boxes.map((b) => b.x + b.w)) + 60, maxY = Math.max(...boxes.map((b) => b.y + b.h)) + 60;
    const ideal = Math.min(w / (maxX - minX), h / (maxY - minY));
    // On small screens never shrink cards past readability; start at the top-left instead.
    const floor = w < 700 ? 0.42 : 0.2;
    const z = Math.max(floor, Math.min(1, ideal));
    const fits = ideal >= floor;
    setView(clampView({
      z,
      x: fits ? (w - (maxX - minX) * z) / 2 - minX * z : 12 - minX * z,
      y: fits ? (h - (maxY - minY) * z) / 2 - minY * z : 12 - minY * z,
    }));
  }, [layout.cards, moved, clampView]);

  const visible = useMemo(() => list.map((it, i) => (!group || it.group === group ? i : -1)).filter((i) => i >= 0), [list, group]);
  useLayoutEffect(() => {
    if (mode === "board" && mounted) fit(visible);
    // Re-fit when the filter or mode changes, not on every card move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group, mode, list.length, mounted, narrow]);
  useEffect(() => {
    const onResize = () => setView((v) => clampView(v));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [clampView]);

  const zoomAt = (factor: number, cx?: number, cy?: number) => setView((v) => {
    const { w, h } = size();
    const px = cx ?? w / 2, py = cy ?? h / 2;
    const z = Math.max(0.2, Math.min(1.6, v.z * factor));
    return clampView({ z, x: px - ((px - v.x) / v.z) * z, y: py - ((py - v.y) / v.z) * z });
  });

  // Wheel: pan; ctrl/⌘ + wheel or trackpad pinch: zoom. Non-passive so the page doesn't scroll away.
  useEffect(() => {
    const el = viewport.current;
    if (!el || mode !== "board") return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top);
      else setView((v) => clampView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, clampView]);

  function openCase(i: number, from: HTMLElement) {
    opener.current = from;
    const run = () => {
      setOpen(i);
      requestAnimationFrame(() => {
        const d = dialog.current;
        if (d && !d.open) d.showModal();
        // Shared-element transition: the case image grows out of the card's image.
        const img = from.querySelector("img, video") as HTMLElement | null;
        const target = d?.querySelector(".cb-case-media") as HTMLElement | null;
        if (!img || !target || reduced) return;
        const a = img.getBoundingClientRect(), b = target.getBoundingClientRect();
        if (!b.width || !b.height) return;
        target.animate([
          { transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})`, borderRadius: "4px" },
          { transform: "none", borderRadius: "0px" },
        ], { duration: 520, easing: "cubic-bezier(.2,.8,.2,1)" });
      });
    };
    run();
  }
  const close = () => dialog.current?.close();
  const step = (d: number) => {
    if (open == null || visible.length < 2) return;
    const pos = visible.indexOf(open);
    const next = visible[(pos + d + visible.length) % visible.length]!;
    if (dialog.current) dialog.current.scrollTop = 0;
    setOpen(next);
  };

  if (!list.length) return null;
  const current = open != null ? list[open] : null;

  return (
    <section className="cb" style={{ "--cb-accent": accent } as CSSProperties} aria-label={heading || "Campaign board"} data-mode={mode}>
      <header className="cb-bar">
        {heading ? <h2>{heading}</h2> : null}
        <div className="cb-filters" role="group" aria-label="Filter projects">
          {["", ...groups].map((g) => (
            <button key={g || "all"} type="button" aria-pressed={group === g} onClick={() => setGroup(g)}>
              {g || "All"} <sup>{g ? list.filter((i) => i.group === g).length : list.length}</sup>
            </button>
          ))}
        </div>
        <div className="cb-tools">
          {mode === "board" ? <>
            <button type="button" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.25)}>−</button>
            <button type="button" aria-label="Zoom in" onClick={() => zoomAt(1.25)}>+</button>
            <button type="button" onClick={() => { setMoved({}); fit(visible); }}>Fit</button>
          </> : null}
          <button type="button" aria-pressed={mode === "index"} onClick={() => setMode((m) => (m === "board" ? "index" : "board"))}>
            {mode === "board" ? "Index" : "Board"}
          </button>
        </div>
      </header>

      {mode === "index" ? (
        <ol className="cb-index">
          {visible.map((i) => {
            const it = list[i]!;
            return (
              <li key={i}>
                <button type="button" onClick={(e) => openCase(i, e.currentTarget)}>
                  <span className="cb-num">{String(i + 1).padStart(2, "0")}</span>
                  <span className="cb-index-media"><Media item={it} /></span>
                  <strong>{it.alt || `Project ${i + 1}`}</strong>
                  <em>{it.group}</em>
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <div
          ref={viewport}
          className="cb-viewport"
          tabIndex={0}
          role="region"
          aria-roledescription="draggable board"
          aria-label="Campaign board. Drag or use arrow keys to move; plus and minus to zoom; Tab to the projects."
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            const d = e.shiftKey ? 240 : 80;
            if (e.key === "ArrowLeft") setView((v) => clampView({ ...v, x: v.x + d }));
            else if (e.key === "ArrowRight") setView((v) => clampView({ ...v, x: v.x - d }));
            else if (e.key === "ArrowUp") setView((v) => clampView({ ...v, y: v.y + d }));
            else if (e.key === "ArrowDown") setView((v) => clampView({ ...v, y: v.y - d }));
            else if (e.key === "+" || e.key === "=") zoomAt(1.2);
            else if (e.key === "-") zoomAt(1 / 1.2);
            else if (e.key === "0") fit(visible);
            else return;
            e.preventDefault();
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            cancelAnimationFrame(inertia.current);
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            e.currentTarget.setPointerCapture(e.pointerId);
            const cardEl = (e.target as HTMLElement).closest<HTMLElement>("[data-card]");
            if (pointers.current.size === 2) {
              const [p, q] = [...pointers.current.values()];
              gesture.current = { kind: "pinch", startView: view, sx: (p!.x + q!.x) / 2, sy: (p!.y + q!.y) / 2, dist: Math.hypot(p!.x - q!.x, p!.y - q!.y), moved: true, vx: 0, vy: 0, t: performance.now() };
              return;
            }
            const i = cardEl ? Number(cardEl.dataset.card) : undefined;
            gesture.current = {
              kind: cardEl ? "card" : "pan", startView: view, sx: e.clientX, sy: e.clientY, card: i, cardEl,
              cardStart: i != null ? (moved[i] ?? { x: layout.cards[i]!.x, y: layout.cards[i]!.y }) : undefined,
              moved: false, vx: 0, vy: 0, t: performance.now(),
            };
          }}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            if (e.pointerType === "mouse") {
              const over = (e.target as HTMLElement).closest<HTMLElement>("[data-card]");
              setCursor({ x: e.clientX - r.left, y: e.clientY - r.top, label: over ? "Open / drag" : "Drag" });
            }
            const g = gesture.current;
            if (!g || !pointers.current.has(e.pointerId)) return;
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (g.kind === "pinch" && pointers.current.size >= 2) {
              const [p, q] = [...pointers.current.values()];
              const dist = Math.hypot(p!.x - q!.x, p!.y - q!.y);
              const z = Math.max(0.2, Math.min(1.6, g.startView.z * (dist / (g.dist || dist))));
              const cx = g.sx - r.left, cy = g.sy - r.top;
              setView(clampView({ z, x: cx - ((cx - g.startView.x) / g.startView.z) * z, y: cy - ((cy - g.startView.y) / g.startView.z) * z }));
              return;
            }
            const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
            if (!g.moved && Math.hypot(dx, dy) < 6) return;
            g.moved = true;
            const now = performance.now(), dt = Math.max(1, now - g.t);
            g.vx = (e.movementX || 0) / dt * 16; g.vy = (e.movementY || 0) / dt * 16; g.t = now;
            if (g.kind === "card" && g.card != null) {
              setMoved((m) => ({ ...m, [g.card!]: { x: g.cardStart!.x + dx / view.z, y: g.cardStart!.y + dy / view.z } }));
            } else setView(clampView({ ...g.startView, x: g.startView.x + dx, y: g.startView.y + dy }));
          }}
          onPointerUp={(e) => {
            pointers.current.delete(e.pointerId);
            const g = gesture.current;
            gesture.current = null;
            if (!g) return;
            if (!g.moved && g.kind === "card" && g.card != null) {
              // The viewport holds pointer capture, so use the card found on pointer down.
              if (g.cardEl) openCase(g.card, g.cardEl);
              return;
            }
            if (g.kind === "pan" && g.moved && !reduced) {
              // Glide to a stop.
              let vx = g.vx, vy = g.vy;
              const glide = () => {
                vx *= 0.92; vy *= 0.92;
                if (Math.abs(vx) + Math.abs(vy) < 0.3) return;
                setView((v) => clampView({ ...v, x: v.x + vx, y: v.y + vy }));
                inertia.current = requestAnimationFrame(glide);
              };
              inertia.current = requestAnimationFrame(glide);
            }
          }}
          onPointerCancel={(e) => { pointers.current.delete(e.pointerId); gesture.current = null; }}
          onPointerLeave={() => setCursor(null)}
        >
          {mounted ? <><div className="cb-world" style={{ width: layout.width, height: layout.height, transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.z})` }}>
            {layout.cards.map((c) => {
              const it = list[c.i]!;
              const p = moved[c.i] ?? c;
              const dim = group && it.group !== group;
              return (
                <button
                  key={c.i}
                  type="button"
                  data-card={c.i}
                  className="cb-card"
                  aria-haspopup="dialog"
                  aria-label={`${it.alt || `Project ${c.i + 1}`}${it.group ? `, ${it.group}` : ""}. Open case`}
                  tabIndex={dim ? -1 : 0}
                  data-dim={dim ? "true" : "false"}
                  style={{ left: p.x, top: p.y, width: c.w, height: c.h, "--r": `${c.r}deg`, zIndex: moved[c.i] ? 3 : 1 } as CSSProperties}
                  onFocus={() => {
                    const { w, h } = size();
                    setView((v) => {
                      const sx = v.x + p.x * v.z, sy = v.y + p.y * v.z;
                      if (sx > 20 && sy > 20 && sx + c.w * v.z < w - 20 && sy + c.h * v.z < h - 20) return v;
                      return clampView({ ...v, x: w / 2 - (p.x + c.w / 2) * v.z, y: h / 2 - (p.y + c.h / 2) * v.z });
                    });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openCase(c.i, e.currentTarget); }
                  }}
                >
                  <Media item={it} />
                  <span className="cb-tag">{String(c.i + 1).padStart(2, "0")}{it.group ? ` · ${it.group}` : ""}</span>
                  <span className="cb-title">{it.alt}</span>
                </button>
              );
            })}
          </div>
          <Minimap layout={layout} view={view} size={size} moved={moved} dim={(i) => Boolean(group && list[i]!.group !== group)}
            onJump={(x, y) => setView((v) => { const { w, h } = size(); return clampView({ ...v, x: w / 2 - x * v.z, y: h / 2 - y * v.z }); })} /></> : null}
          {cursor ? <span className="cb-cursor" aria-hidden="true" style={{ transform: `translate(${cursor.x}px, ${cursor.y}px)` }}>{cursor.label}</span> : null}
          <p className="cb-help">Drag to explore · ⌘/Ctrl + scroll or pinch to zoom · drag a card to move it</p>
        </div>
      )}

      <dialog ref={dialog} className="cb-case" aria-label={current ? `${current.alt ?? "Project"} case` : "Project case"}
        onClose={() => { setOpen(null); opener.current?.focus({ preventScroll: true }); }}
        onClick={(e) => { if (e.target === e.currentTarget) close(); }}
        onKeyDown={(e) => { if ((e.target as HTMLElement).closest("video,input") || e.altKey || e.metaKey || e.ctrlKey) return;
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault(); step(e.key === "ArrowRight" ? 1 : -1);
          } }}>
        {current ? (
          <div className="cb-case-body">
            <div className="cb-case-media" key={open}><Media item={current} controls /></div>
            <div className="cb-case-copy">
              <small>{String(visible.indexOf(open!) + 1).padStart(2, "0")} / {String(visible.length).padStart(2, "0")}{current.group ? ` · ${current.group}` : ""}</small>
              <h3 aria-live="polite"><span key={open}>{current.alt || "Project"}</span></h3>
              {current.copy ? <p>{current.copy}</p> : null}
              {current.href ? <a href={current.href}>Open project ↗</a> : null}
              <nav aria-label="Projects">
                <button type="button" disabled={visible.length<2} onClick={() => step(-1)}>← Previous</button>
                <button type="button" disabled={visible.length<2} onClick={() => step(1)}>Next →</button>
                <button type="button" onClick={close}>Close ✕</button>
              </nav>
            </div>
          </div>
        ) : null}
      </dialog>
    </section>
  );
}

function Media({ item, controls }: { item: BoardItem; controls?: boolean }) {
  if (controls && item.videoSrc && /^(https:\/\/|\/(?![\/\\]))/i.test(item.videoSrc)) {
    return <video controls playsInline preload="none" poster={item.src} src={item.videoSrc} aria-label={item.alt || "Campaign film"} />;
  }
  if (isVideo(item.src)) {
    if(!controls)return <VisibleVideo src={item.src} label={item.alt}/>;
    return <video src={item.src} muted loop playsInline controls preload="metadata" aria-label={item.alt} />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={item.src} alt={item.alt ?? ""} loading="lazy" decoding="async" draggable={false} />;
}

function Minimap({ layout, view, size, moved, dim, onJump }: {
  layout: ReturnType<typeof boardLayout>;
  view: View;
  size: () => { w: number; h: number };
  moved: Record<number, { x: number; y: number }>;
  dim: (i: number) => boolean;
  onJump: (x: number, y: number) => void;
}) {
  const s = Math.min(150 / layout.width, 120 / layout.height);
  const W = Math.round(layout.width * s), H = Math.round(layout.height * s);
  const { w, h } = size();
  return (
    <div className="cb-minimap" style={{ width: W, height: H }} aria-hidden="true"
      onPointerDown={(e) => {
        e.stopPropagation();
        const r = e.currentTarget.getBoundingClientRect();
        onJump((e.clientX - r.left) / s, (e.clientY - r.top) / s);
      }}>
      {layout.cards.map((c) => {
        const p = moved[c.i] ?? c;
        return <i key={c.i} data-dim={dim(c.i) ? "true" : "false"} style={{ left: p.x * s, top: p.y * s, width: c.w * s, height: c.h * s }} />;
      })}
      {(() => {
        // Viewport rectangle, clipped to the map.
        const l = Math.max(0, (-view.x / view.z) * s), t = Math.max(0, (-view.y / view.z) * s);
        const r = Math.min(W, ((-view.x + w) / view.z) * s), btm = Math.min(H, ((-view.y + h) / view.z) * s);
        return <b style={{ left: l, top: t, width: Math.max(4, r - l), height: Math.max(4, btm - t) }} />;
      })()}
    </div>
  );
}
