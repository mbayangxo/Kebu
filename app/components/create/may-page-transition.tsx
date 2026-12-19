"use client";

import { useEffect, useState } from "react";

const KEY = "may-page-wipe";

/**
 * May Lècor page transition: following a link inside her site rolls a pink
 * paper wipe with her seal across the screen; the next page opens by peeling
 * it away. Plain links keep working without JavaScript; reduced motion, new
 * tabs, modified clicks, downloads, hashes and other sites skip it.
 */
export function MayPageTransition() {
  const [phase, setPhase] = useState<"idle" | "cover" | "reveal">("idle");

  useEffect(() => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    let arriving = false;
    try { arriving = sessionStorage.getItem(KEY) === "1"; sessionStorage.removeItem(KEY); } catch { /* storage blocked */ }
    let t = 0, reset = 0, departure = 0;
    const clear = () => {
      window.clearTimeout(t);
      window.clearTimeout(reset);
      window.clearTimeout(departure);
      departure = 0;
    };
    if (arriving && !reduce.matches) {
      t = window.setTimeout(() => setPhase("reveal"), 0);
      reset = window.setTimeout(() => setPhase("idle"), 900);
    }
    const onClick = (e: MouseEvent) => {
      if (reduce.matches || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (!/^https?:$/.test(url.protocol) || url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
      e.preventDefault();
      if (departure) return;
      clear();
      setPhase("cover");
      departure = window.setTimeout(() => {
        try { sessionStorage.setItem(KEY, "1"); } catch { /* storage blocked */ }
        location.assign(url.href);
        reset = window.setTimeout(() => { clear(); setPhase("idle"); }, 4000);
      }, 520);
    };
    document.addEventListener("click", onClick);
    // Coming back with the back button restores a covered page from cache: uncover it.
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) { clear(); setPhase("idle"); } };
    window.addEventListener("pageshow", onShow);
    return () => { clear(); document.removeEventListener("click", onClick); window.removeEventListener("pageshow", onShow); };
  }, []);

  if (phase === "idle") return null;
  return (
    <div className="may-wipe" data-phase={phase} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/templates/maylecor/logo-circle-seal.png?v=20261218a" alt="" />
    </div>
  );
}
