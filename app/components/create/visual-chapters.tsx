"use client";

import { useEffect, useRef, useState } from "react";
import { ChapterScene, chapterArtFor, type ChapterArt } from "@/app/components/create/chapter-illustrations";
import "./visual-chapters.css";

export type VisualChapter = { title?: string; alt?: string; copy?: string; href?: string; src?: string; art?: ChapterArt };

/**
 * Editorial visual chapters: the section pins while the visitor scrolls, and
 * each chapter's original illustration moves in layers (back, main, detail)
 * as its words arrive; a progress rail lets visitors jump between chapters.
 * Narrow screens and reduced motion get the same chapters as a stacked
 * story whose scenes animate in once, without pinning.
 */
export function VisualChapters({ heading, items, palette }: { heading?: string; items: VisualChapter[]; palette?: { a?: string; b?: string; c?: string } }) {
  const host = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  const [pinned, setPinned] = useState(false);
  const n = items.length;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const mq = window.matchMedia("(min-width: 760px) and (prefers-reduced-motion: no-preference)");
    const decide = () => setPinned(mq.matches);
    decide();
    mq.addEventListener("change", decide);
    return () => mq.removeEventListener("change", decide);
  }, []);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    if (!pinned) {
      el.style.removeProperty("--vch-t");
      // Stacked: reveal each chapter once as it enters.
      const io = new IntersectionObserver((entries) => {
        for (const e of entries) if (e.isIntersecting) (e.target as HTMLElement).dataset.seen = "true";
      }, { threshold: 0.3 });
      el.querySelectorAll<HTMLElement>(".vch-chapter").forEach((c) => io.observe(c));
      return () => io.disconnect();
    }
    let frame = 0;
    const read = () => {
      frame = 0;
      const r = el.getBoundingClientRect();
      const run = Math.max(1, r.height - window.innerHeight);
      const t = Math.max(0, Math.min(n - 1, (-r.top / run) * (n - 1)));
      el.style.setProperty("--vch-t", t.toFixed(4));
      el.querySelectorAll<HTMLElement>(".vch-chapter").forEach((c, i) => c.style.setProperty("--d", (t - i).toFixed(4)));
      setActive(Math.round(t));
    };
    const queue = () => { if (!frame) frame = requestAnimationFrame(read); };
    read();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("scroll", queue); window.removeEventListener("resize", queue); };
  }, [pinned, n]);

  const jump = (i: number) => {
    const el = host.current;
    if (!el) return;
    if (!pinned) { el.querySelectorAll<HTMLElement>(".vch-chapter")[i]?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    const top = el.getBoundingClientRect().top + window.scrollY;
    const run = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + (run * i) / Math.max(1, n - 1) + 1, behavior: "smooth" });
  };

  const style = {
    ["--ch-a" as string]: palette?.a ?? "#d6336c",
    ["--ch-b" as string]: palette?.b ?? "#4a0f24",
    ["--ch-c" as string]: palette?.c ?? "#ffe3ee",
    ["--vch-n" as string]: String(n),
  };

  return (
    <section ref={host} className="vch" data-pinned={pinned ? "true" : "false"} style={style} aria-label={heading || "Chapters"}>
      <div className="vch-sticky">
        {heading ? <h2 className="vch-heading">{heading}</h2> : null}
        <div className="vch-chapters">
          {items.map((it, i) => {
            const title = it.title || it.alt || `Chapter ${i + 1}`;
            const art = it.art ?? chapterArtFor(`${title} ${it.copy ?? ""}`, i);
            return (
              <article key={i} className="vch-chapter" data-active={pinned ? String(i === active) : undefined} aria-hidden={pinned && i !== active ? true : undefined}>
                <div className="vch-words">
                  <span className="vch-num">{String(i + 1).padStart(2, "0")}<small> / {String(n).padStart(2, "0")}</small></span>
                  <h3>{title}</h3>
                  {it.copy ? <p>{it.copy}</p> : null}
                  {it.href ? <a href={it.href} tabIndex={pinned && i !== active ? -1 : undefined}>Read more <span aria-hidden="true">→</span></a> : null}
                </div>
                <div className="vch-art">
                  <ChapterScene art={art} label={`Illustration: ${title}`} />
                  {it.src ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="vch-photo" src={it.src} alt="" loading="lazy" decoding="async" />
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
        {n > 1 ? (
          <nav className="vch-rail" aria-label={`${heading || "Chapters"} — jump to`}>
            {items.map((it, i) => (
              <button key={i} type="button" aria-current={i === active ? "step" : undefined} onClick={() => jump(i)}>
                <span className="vch-dot" aria-hidden="true" />
                <span className="vch-rail-label">{it.title || it.alt || `Chapter ${i + 1}`}</span>
              </button>
            ))}
          </nav>
        ) : null}
      </div>
    </section>
  );
}
