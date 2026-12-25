/**
 * The single shared cursor-tracking runtime for Builder — one pointer listener, one rAF loop
 * per hosting document (editor canvas, each device-preview iframe, and the published site all
 * use the same engine), no matter how many tracked elements register. Deliberately separate
 * from parallax-engine.ts's own pointer listener: parallax computes one viewport-relative
 * offset applied identically everywhere; this computes, per element, the vector from THAT
 * element's own live center to the cursor — different math, so a different (cheap, passive)
 * listener rather than overloading parallax's.
 *
 * Pure DOM + math; no React. `native-cursor-track.tsx` is the thin React lifecycle wrapper
 * around `register`/`unregister`.
 */
import { cursorTrackOffsetAt, nativeCursorTrackEnabled, type NativeCursorTrack } from "@/lib/creative-core";
import type { Device } from "@/lib/creative-core";

export interface CursorTrackVisualState {
  /** px offset applied via the CSS `translate` property (never `transform`) — composes with an
   * element's own authored rotate/scale instead of fighting over the same property. */
  x: number;
  y: number;
}

type Getter<T> = () => T;

export interface CursorTrackRegistration {
  el: HTMLElement;
  getTrack: Getter<NativeCursorTrack | undefined>;
  getDevice: Getter<Device>;
  onUpdate: (state: CursorTrackVisualState) => void;
}

export interface CursorTrackEngine {
  register(id: string, reg: CursorTrackRegistration): () => void;
  /** Elements currently registered (test/debug observability). */
  size(): number;
  destroy(): void;
}

const engines = new WeakMap<Window, CursorTrackEngine>();

function reduced(view: Window): boolean {
  return view.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

export function getCursorTrackEngine(view: Window): CursorTrackEngine {
  const existing = engines.get(view);
  if (existing) return existing;

  const registrations = new Map<string, CursorTrackRegistration>();
  let cursor = { x: 0, y: 0 }; // last known page (clientX/clientY-equivalent) cursor position
  let frame: number | null = null;
  let destroyed = false;

  function computeOne(reg: CursorTrackRegistration): CursorTrackVisualState | null {
    const track = reg.getTrack();
    if (!track) return null;
    const device = reg.getDevice();
    if (!nativeCursorTrackEnabled(track, device)) return null;
    if (reduced(view) && track.reducedMotion === "disable") return { x: 0, y: 0 };
    const rect = reg.el.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const offset = cursorTrackOffsetAt(track, centerX, centerY, cursor.x, cursor.y);
    return { x: offset.x, y: offset.y };
  }

  function tick() {
    frame = null;
    if (destroyed) return;
    for (const reg of registrations.values()) {
      const state = computeOne(reg);
      if (state) reg.onUpdate(state);
    }
  }

  function schedule() {
    if (frame === null) frame = view.requestAnimationFrame(tick);
  }

  function onPointerMove(event: PointerEvent) {
    cursor = { x: event.clientX, y: event.clientY };
    schedule();
  }
  const onScroll = () => schedule(); // element centers move with scroll; re-evaluate
  const onResize = () => schedule();
  const onReducedChange = () => schedule();

  view.addEventListener("pointermove", onPointerMove, { passive: true });
  view.addEventListener("scroll", onScroll, { passive: true });
  view.addEventListener("resize", onResize);
  const reducedQuery = view.matchMedia?.("(prefers-reduced-motion: reduce)");
  reducedQuery?.addEventListener?.("change", onReducedChange);

  const engine: CursorTrackEngine = {
    register(id, reg) {
      registrations.set(id, reg);
      schedule();
      return () => {
        registrations.delete(id);
      };
    },
    size: () => registrations.size,
    destroy() {
      destroyed = true;
      view.removeEventListener("pointermove", onPointerMove);
      view.removeEventListener("scroll", onScroll);
      view.removeEventListener("resize", onResize);
      reducedQuery?.removeEventListener?.("change", onReducedChange);
      if (frame !== null) view.cancelAnimationFrame(frame);
      registrations.clear();
      engines.delete(view);
    },
  };
  engines.set(view, engine);
  return engine;
}

/** Test/debug only: drop a view's cached engine so a fresh one is created. */
export function _resetCursorTrackEngineForTesting(view: Window): void {
  engines.get(view)?.destroy();
}
