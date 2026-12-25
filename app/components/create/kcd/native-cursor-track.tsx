"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { Device, NativeCursorTrack } from "@/lib/creative-core";
import { getCursorTrackEngine } from "./cursor-track-engine";

/**
 * Per-element cursor-following "eyes." Sits right after the parallax translate layer and
 * before the rotate/scale wrapper in the composition chain (see primitive-subtree.tsx), so the
 * `translate` it sets composes with both independently instead of colliding.
 *
 * Visible SSR content either way: with no JS, the element simply renders at rest (no offset).
 */
export function KcdNativeCursorTrack({ id, track, device, runtime, children }: {
  id: string; track?: NativeCursorTrack; device: Device; runtime: boolean; children: ReactNode;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const playbackDevice = runtime ? undefined : device;

  useEffect(() => {
    const el = bodyRef.current;
    const view = el?.ownerDocument.defaultView;
    if (!el || !view || !track) return;
    const currentDevice = (): Device => runtime ? view.innerWidth <= 640 ? "mobile" : view.innerWidth <= 1024 ? "tablet" : "desktop" : playbackDevice!;
    const engine = getCursorTrackEngine(view);
    const unregister = engine.register(id, {
      el,
      getTrack: () => track,
      getDevice: currentDevice,
      onUpdate: (state) => {
        el.style.translate = `${state.x}px ${state.y}px`;
      },
    });
    return () => { unregister(); el.style.translate = ""; };
  }, [id, track, playbackDevice, runtime]);

  if (!track) return <>{children}</>;
  return <div data-kcd-cursor-track-for={id} ref={bodyRef} style={{ width: "100%", height: "100%" }}>{children}</div>;
}
