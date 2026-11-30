"use client";
import type { MouseEvent } from "react";
import "./creative-sections.css";

type Navigation = { siteBase?: string; onNavigatePage?: (slug: string) => void };

function pageLink(path: string, { siteBase = "", onNavigatePage }: Navigation) {
  path = /^\/(?!\/)[a-zA-Z0-9/_-]*$/.test(path) ? path : "/";
  return {
    href: siteBase.replace(/\/$/, "") + path,
    onClick: onNavigatePage ? (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      onNavigatePage(path === "/" ? "home" : path.slice(1));
    } : undefined,
  };
}

export function CrtScreen({ title, caption, entryLabel, entryHref, ...navigation }: Navigation & {
  title: string; caption: string; entryLabel: string; entryHref: string;
}) {
  return (
    <section className="kebu-crt">
      <div className="kebu-crt-console">
        <div className="kebu-crt-screen">
          <div className="kebu-crt-snow" aria-hidden="true" />
          <div className="kebu-crt-door" aria-hidden="true" />
          <div className="kebu-crt-content">
            <h1>{title}</h1>
            <p>{caption}</p>
            <a {...pageLink(entryHref, navigation)}>{entryLabel} <span aria-hidden="true">↗</span></a>
          </div>
        </div>
        <div className="kebu-crt-controls">
          <span aria-hidden="true" />
          <label><input type="checkbox" /> Pause static</label>
        </div>
      </div>
    </section>
  );
}

const directions = [["up","↑"],["right","→"],["down","↓"],["left","←"]] as const;

export function DirectionGrid({ title, caption, links, ...navigation }: Navigation & {
  title: string; caption: string;
  links: Record<typeof directions[number][0], {label: string; href: string}>;
}) {
  return (
    <section className="kebu-compass">
      <div className="kebu-compass-title">
        <span className="kebu-compass-mark" aria-hidden="true"><i /><i /><i /></span>
        <h1>{title}</h1><p>{caption}</p>
      </div>
      <nav className="kebu-compass-links" aria-label="Explore the label">
        {directions.map(([position, arrow]) =>
          <a key={position} className={`kebu-compass-${position}`} {...pageLink(links[position].href, navigation)}>
            <span aria-hidden="true">{arrow}</span> {links[position].label}
          </a>
        )}
      </nav>
    </section>
  );
}

export function EditorialCover({
  title, caption, eyebrow, imageUrl, imageAlt, entryLabel, entryHref, ...navigation
}: Navigation & {
  title: string; caption: string; eyebrow?: string; imageUrl?: string; imageAlt?: string;
  entryLabel: string; entryHref: string;
}) {
  return (
    <section className="kebu-cover">
      <div className="kebu-cover-copy">
        {eyebrow && <p className="kebu-cover-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        <p className="kebu-cover-caption">{caption}</p>
        <a {...pageLink(entryHref, navigation)}>{entryLabel} <span aria-hidden="true">↗</span></a>
      </div>
      {imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="kebu-cover-image" src={imageUrl} alt={imageAlt ?? ""} />
      )}
    </section>
  );
}
