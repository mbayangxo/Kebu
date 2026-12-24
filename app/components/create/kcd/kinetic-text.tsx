"use client";

import { useEffect, useRef, type CSSProperties, type ElementType } from "react";
import { nativeMotionEnabled, nativeMotionFrames, type Device, type NativeMotion } from "@/lib/creative-core";
import { splitTitle } from "@/lib/create/scene-tracks";

/**
 * Kinetic typography (item 8), generalized: any text element can split its own content into
 * words or letters and play its entrance preset on each, staggered — not only the one hardcoded
 * maylecor scene-tracks section this capability previously lived in exclusively. Reuses
 * `splitTitle` (the same word/letter segmentation `scene-tracks.ts` already uses) and
 * `nativeMotionFrames`/the Web Animations API (the same entrance technique `KcdNativeMotion`
 * already uses for a whole element) — a per-character variant of the same engine, not a second
 * one: the frames, the easing and the native-vs-reduced-motion rule are identical.
 */
export function KcdKineticText({ id, text, tag, style, attributes, motion, device, runtime }: {
  id: string; text: string; tag: string; style: CSSProperties; attributes?: Record<string, unknown>;
  motion: NativeMotion; device: Device; runtime: boolean;
}) {
  const hostRef = useRef<HTMLElement>(null);
  const playbackDevice = runtime ? undefined : device;
  const units = splitTitle(text, motion.kinetic === "letters" ? "letters" : "words");

  useEffect(() => {
    const host = hostRef.current;
    const view = host?.ownerDocument.defaultView;
    if (!host || !view) return;
    const reduced = view.matchMedia("(prefers-reduced-motion: reduce)");
    const currentDevice = (): Device => runtime ? (view.innerWidth <= 640 ? "mobile" : view.innerWidth <= 1024 ? "tablet" : "desktop") : playbackDevice!;
    let activeDevice = currentDevice();
    let animations: Animation[] = [];
    let observer: IntersectionObserver | undefined;
    let played = false;
    const cancel = () => { animations.forEach((a) => a.cancel()); animations = []; observer?.disconnect(); observer = undefined; };
    const eligible = () => !reduced.matches && typeof host.animate === "function" && nativeMotionEnabled(motion, activeDevice);
    const play = () => {
      if (!eligible() || !host.getClientRects().length) return;
      cancel();
      const spans = Array.from(host.querySelectorAll<HTMLElement>("[data-kcd-kinetic-unit]"));
      animations = spans.map((span, i) =>
        span.animate(nativeMotionFrames(motion), { duration: motion.duration, delay: motion.delay + i * (motion.stagger ?? 40), easing: motion.easing, fill: "both" }));
    };
    const arm = () => {
      if (!runtime || played) return;
      if (motion.trigger === "load") { played = true; play(); }
      else if (typeof view.IntersectionObserver === "function") {
        observer = new view.IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { played = true; play(); } }, { threshold: 0.1 });
        observer.observe(host);
      }
    };
    const preference = () => { cancel(); played = false; if (!reduced.matches) arm(); };
    const resize = () => { const next = currentDevice(); if (next !== activeDevice) { activeDevice = next; cancel(); played = false; arm(); } };
    host.addEventListener("kcd-motion-replay", play);
    reduced.addEventListener("change", preference);
    view.addEventListener("resize", resize);
    arm();
    return () => {
      cancel();
      host.removeEventListener("kcd-motion-replay", play);
      reduced.removeEventListener("change", preference);
      view.removeEventListener("resize", resize);
    };
  }, [id, text, motion, playbackDevice, runtime]);

  const Tag = tag as ElementType;
  return (
    <Tag ref={hostRef} {...attributes} data-kcd-appearance-for={id} data-kcd-kinetic-for={id} style={style}>
      {units.map((unit, i) => (
        // No persistent opacity override: visible by default (safe with JS off or reduced
        // motion — see KcdNativeMotion's own entrance for the same reasoning), WAAPI's own
        // keyframe playback is what actually shows the fade while an animation is active.
        <span key={i} data-kcd-kinetic-unit style={{ display: "inline-block" }}>
          {unit === " " ? "\u00A0" : unit}
        </span>
      ))}
    </Tag>
  );
}
