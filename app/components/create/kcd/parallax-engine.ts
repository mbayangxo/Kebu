/**
 * The single shared parallax runtime for Builder — one scroll listener, one pointer listener,
 * one rAF loop per hosting document (editor canvas, each device-preview iframe, and the
 * published site all use the same engine), no matter how many elements register. Elements
 * never get their own listeners, so a page with many parallax layers stays cheap.
 *
 * Pure DOM + math; no React. `native-parallax.tsx` is the thin React lifecycle wrapper around
 * `register`/`unregister`. Kept framework-agnostic so it is just as usable from a future
 * Studio surface without duplicating the scroll/pointer/rAF plumbing.
 */
import { clamp01, easeProgress, scrollProgress } from "@/lib/create/motion-core";
import { nativeParallaxEnabled, parallaxOffsetAt, resolveParallaxForDevice, type Device, type NativeParallax } from "@/lib/creative-core";

export interface ParallaxVisualState {
  /** px offset to apply via the CSS `translate` property (never `transform`, so it composes
   * with an element's own authored rotate/scale instead of fighting over the same property). */
  x: number;
  y: number;
  /** 0–1; only not-1 for a "fade" reduced-motion fallback or a "fade" pin release. */
  opacity: number | null;
  /** Sticky-pin placement for the spacer's inner element, or null when not pinned. */
  pin: { topPx: number } | null;
}

type Getter<T> = () => T;

export interface Registration {
  el: HTMLElement;
  pinSpacer: HTMLElement | null;
  getParallax: Getter<NativeParallax | undefined>;
  getDevice: Getter<Device>;
  onUpdate: (state: ParallaxVisualState) => void;
}

export interface ParallaxEngine {
  register(id: string, reg: Registration): () => void;
  /** Elements currently registered (test/debug observability). */
  size(): number;
  destroy(): void;
}

const engines = new WeakMap<Window, ParallaxEngine>();

function viewportOffsetProgress(rect: DOMRect, viewportHeight: number): number {
  // 0 when the element's top has just reached the bottom edge of the viewport,
  // 1 when its bottom has just cleared the top edge — the classic "while it crosses
  // the viewport" window used for not-pinned scroll parallax.
  return scrollProgress(-rect.top, -viewportHeight, rect.height);
}

/** Exact, driftless pin progress from the spacer's own live position — no manual scrollY math. */
function pinProgress(spacerRect: DOMRect, startOffsetPx: number, durationPx: number): number {
  return clamp01((startOffsetPx - spacerRect.top) / Math.max(1, durationPx));
}

function reduced(view: Window): boolean {
  return view.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

export function getParallaxEngine(view: Window): ParallaxEngine {
  const existing = engines.get(view);
  if (existing) return existing;

  const registrations = new Map<string, Registration>();
  let pointer = { nx: 0, ny: 0 }; // normalized -1..1 from viewport center
  let frame: number | null = null;
  let destroyed = false;

  function computeOne(reg: Registration): ParallaxVisualState | null {
    const parallax = reg.getParallax();
    if (!parallax) return null;
    const device = reg.getDevice();
    if (!nativeParallaxEnabled(parallax, device)) return null;
    const resolved = resolveParallaxForDevice(parallax, device);
    const isReduced = reduced(view);

    if (isReduced && resolved.reducedMotion === "disable") {
      return { x: 0, y: 0, opacity: null, pin: resolved.pin.enabled ? { topPx: resolved.pin.startOffsetPx } : null };
    }

    let progress: number;
    let pin: { topPx: number } | null = null;
    if (resolved.pin.enabled && reg.pinSpacer) {
      const spacerRect = reg.pinSpacer.getBoundingClientRect();
      progress = pinProgress(spacerRect, resolved.pin.startOffsetPx, resolved.pin.durationPx);
      pin = { topPx: resolved.pin.startOffsetPx };
    } else {
      progress = viewportOffsetProgress(reg.el.getBoundingClientRect(), view.innerHeight);
    }
    if (isReduced && resolved.reducedMotion === "static") progress = 1;

    const base = resolved.input.scroll ? parallaxOffsetAt(resolved, progress, easeProgress) : { x: 0, y: 0 };

    // Reached only when NOT (reduced-motion && reducedMotion === "disable") — see the early
    // return above — so mouse/touch-driven motion is still live under "static"/"fade".
    let px = base.x, py = base.y;
    if (resolved.input.mouse.enabled) {
      px += pointer.nx * resolved.input.mouse.strength * resolved.xDistancePx;
      py += pointer.ny * resolved.input.mouse.strength * resolved.yDistancePx;
    }
    if (resolved.input.touch.enabled) {
      px += pointer.nx * resolved.input.touch.strength * resolved.xDistancePx;
      py += pointer.ny * resolved.input.touch.strength * resolved.yDistancePx;
    }
    px = Math.max(-resolved.xDistancePx, Math.min(resolved.xDistancePx, px));
    py = Math.max(-resolved.yDistancePx, Math.min(resolved.yDistancePx, py));

    let opacity: number | null = null;
    if (resolved.pin.enabled && resolved.pin.release === "fade") {
      const releaseWindow = 0.82; // fade over the final ~18% of the pinned duration
      opacity = progress <= releaseWindow ? 1 : 1 - clamp01((progress - releaseWindow) / (1 - releaseWindow));
    }
    if (isReduced && resolved.reducedMotion === "fade" && opacity === null) {
      opacity = 1; // the React wrapper plays a one-time fade-in WAAPI animation instead of motion
    }
    return { x: px, y: py, opacity, pin };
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
    pointer = { nx: (event.clientX / view.innerWidth - 0.5) * 2, ny: (event.clientY / view.innerHeight - 0.5) * 2 };
    schedule();
  }
  function onTouchMove(event: TouchEvent) {
    const t = event.touches[0];
    if (!t) return;
    pointer = { nx: (t.clientX / view.innerWidth - 0.5) * 2, ny: (t.clientY / view.innerHeight - 0.5) * 2 };
    schedule();
  }
  const onScroll = () => schedule();
  const onResize = () => schedule();
  const onReducedChange = () => schedule();

  view.addEventListener("scroll", onScroll, { passive: true });
  view.addEventListener("resize", onResize);
  view.addEventListener("pointermove", onPointerMove, { passive: true });
  view.addEventListener("touchmove", onTouchMove, { passive: true });
  const reducedQuery = view.matchMedia?.("(prefers-reduced-motion: reduce)");
  reducedQuery?.addEventListener?.("change", onReducedChange);

  const engine: ParallaxEngine = {
    register(id, reg) {
      registrations.set(id, reg);
      schedule();
      return () => { registrations.delete(id); };
    },
    size() { return registrations.size; },
    destroy() {
      destroyed = true;
      view.removeEventListener("scroll", onScroll);
      view.removeEventListener("resize", onResize);
      view.removeEventListener("pointermove", onPointerMove);
      view.removeEventListener("touchmove", onTouchMove);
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
export function _resetParallaxEngineForTesting(view: Window): void {
  engines.get(view)?.destroy();
}
