"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { Device, NativeParallax } from "@/lib/creative-core";
import { getParallaxEngine } from "./parallax-engine";

/**
 * Per-element scroll/mouse/touch parallax + pinning. Sits between an element's position wrapper
 * (`data-kcd-node-id`) and its own rotate/scale wrapper (`data-kcd-transform-for`) so the
 * `translate` this sets never collides with that `transform` — they are independent CSS
 * properties and compose in the browser's own fixed order (translate, then rotate/scale).
 *
 * Visible SSR content either way: with no JS, a pinned element just renders where its spacer
 * puts it (sticky's default, unanimated position) and a non-pinned one renders in normal flow.
 *
 * Non-pinned progress comes from the element's own getBoundingClientRect() changing as the
 * page scrolls ("while it crosses the viewport" — see parallax-engine.ts's
 * viewportOffsetProgress). That requires every ancestor between this element and the real
 * scrolling container to be in NORMAL FLOW. A `position: sticky` (or `fixed`) ancestor that is
 * currently stuck holds its own rect nearly constant across most of the scroll range, which
 * freezes every non-pinned child's progress together while it's stuck — confirmed directly by
 * instrumented trace (scroll 0/300/900/1500 inside a sticky card showed near-zero drift on
 * every child, not just one). Use `pin.enabled` for a genuinely sticky-feeling element instead
 * of wrapping it in `position: sticky` yourself.
 */
export function KcdNativeParallax({ id, parallax, device, runtime, children }: {
  id: string; parallax?: NativeParallax; device: Device; runtime: boolean; children: ReactNode;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);
  const playbackDevice = runtime ? undefined : device;

  useEffect(() => {
    const el = bodyRef.current;
    const view = el?.ownerDocument.defaultView;
    if (!el || !view || !parallax) return;
    const spacer = parallax.pin.enabled ? spacerRef.current : null;
    const currentDevice = (): Device => runtime ? view.innerWidth <= 640 ? "mobile" : view.innerWidth <= 1024 ? "tablet" : "desktop" : playbackDevice!;
    const engine = getParallaxEngine(view);
    const unregister = engine.register(id, {
      el, pinSpacer: spacer,
      getParallax: () => parallax,
      getDevice: currentDevice,
      onUpdate: (state) => {
        el.style.translate = `${state.x}px ${state.y}px`;
        el.style.opacity = state.opacity === null ? "" : String(state.opacity);
      },
    });
    // A real accessible fallback for reduced motion, not a silent no-op: the element still
    // arrives (once, gently) instead of staying motionless with no transition at all.
    let fallback: IntersectionObserver | undefined;
    if (runtime && parallax.reducedMotion === "fade" && view.matchMedia("(prefers-reduced-motion: reduce)").matches && typeof el.animate === "function") {
      fallback = new view.IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: "ease-out", fill: "backwards" });
          fallback?.disconnect();
        }
      }, { threshold: 0.1 });
      fallback.observe(el);
    }
    return () => { unregister(); fallback?.disconnect(); el.style.translate = ""; el.style.opacity = ""; };
  }, [id, parallax, playbackDevice, runtime]);

  if (!parallax) return <>{children}</>;
  if (parallax.pin.enabled) {
    return (
      <div data-kcd-pin-spacer-for={id} ref={spacerRef} style={{ position: "relative", height: parallax.pin.durationPx }}>
        <div data-kcd-parallax-for={id} ref={bodyRef} style={{ position: "sticky", top: parallax.pin.startOffsetPx, width: "100%" }}>
          {children}
        </div>
      </div>
    );
  }
  return <div data-kcd-parallax-for={id} ref={bodyRef} style={{ width: "100%", height: "100%" }}>{children}</div>;
}
