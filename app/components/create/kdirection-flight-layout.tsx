"use client";
/* eslint-disable @next/next/no-img-element */

import { useRef, useState } from "react";
import { Cabin } from "./cabin";
import { SiteImageUpload } from "@/app/components/create/site-image-upload";
import { defaultKdirectionFlightProps } from "@/lib/create/kdirection-defaults";
import "./label-flight.css";

export type KdirectionFlightLink = { label: string; href: string };

export type KdirectionFlightProps = {
  airlineName: string;
  flightCode: string;
  headerBrand: string;
  headlineLine1: string;
  headlineLine2: string;
  navLabelLabel: string;
  navLabelHref: string;
  navLabelText: string;
  navContactLabel: string;
  navContactHref: string;
  heroWindowImage: string;
  heroWindowAlt: string;
  boardingArtistName: string;
  boardingRoute: string;
  boardingSubtitle: string;
  boardingPrimaryLabel: string;
  boardingPrimaryHref: string;
  boardingSecondaryLabel: string;
  departuresLabel: string;
  bookingEmail: string;
  bookingLabel: string;
  artistKicker: string;
  pressImage: string;
  pressImageAlt: string;
  pressCaption: string;
  artistBio: string;
  artistLinks: KdirectionFlightLink[];
  footerTagline: string;
  footerLinkLabel: string;
  footerLinkHref: string;
  /** Optional saved immersive-space document for the cabin. Invalid or missing values keep the default KD001 aircraft. */
  space?: unknown;
};

type KdEditor = {
  onPatchSection?: (sectionId: string, patch: Record<string, unknown>) => void;
};

/** Enter commits (blur), Escape discards (restore original text and blur). */
function onSingleLineKeyDown(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key === "Enter") {
    e.preventDefault();
    e.currentTarget.blur();
  } else if (e.key === "Escape") {
    e.currentTarget.blur();
  }
}

function Editable({
  value,
  editable,
  onCommit,
  className,
  as: Tag = "span",
}: {
  value: string;
  editable: boolean;
  onCommit: (v: string) => void;
  className?: string;
  as?: "span" | "h1" | "h2" | "p";
}) {
  return (
    <Tag
      className={className}
      contentEditable={editable}
      suppressContentEditableWarning
      onKeyDown={editable ? onSingleLineKeyDown : undefined}
      onBlur={(e: React.FocusEvent<HTMLElement>) => {
        if (!editable) return;
        onCommit(e.currentTarget.textContent?.trim() ?? value);
      }}
      onClick={(e: React.MouseEvent) => editable && e.stopPropagation()}
    >
      {value}
    </Tag>
  );
}

/**
 * K-Direction's real live home (www.k-direction.com today): the "Taking
 * flight." airline / KD001 / boarding-pass hero, the real native 3D cabin
 * (<Cabin/> — same engine Builder/Studio offer any business), a departures
 * list and an artist-feature section.
 *
 * Every piece of copy, every link and both photos are real editable props
 * now (not a hardcoded component the Builder editor couldn't reach) — this
 * is what closes the editor/live mismatch: opening this project's home
 * section in the Builder used to show a completely different, stale design
 * (`KdirectionHomeLayout`'s "classic" collage) than what visitors actually
 * saw live. `site-renderer.tsx` no longer special-cases this by project id;
 * any project whose `kdirection-home` section has `layout: "flight"` gets
 * this real, editable, reusable component.
 */
export function KdirectionFlightLayout({
  flight,
  projectId,
  sectionId,
  editor,
}: {
  flight?: Partial<KdirectionFlightProps>;
  projectId?: string;
  sectionId?: string;
  editor?: KdEditor;
}) {
  const props: KdirectionFlightProps = { ...defaultKdirectionFlightProps(), ...(flight ?? {}) };
  const editable = Boolean(editor?.onPatchSection && sectionId);
  const [open, setOpen] = useState(false);
  const boardingOrigin = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);

  function patch(next: Record<string, unknown>) {
    if (!sectionId || !editor?.onPatchSection) return;
    editor.onPatchSection(sectionId, { flight: { ...props, ...next } });
  }

  function board(next: boolean) {
    setOpen(next);
    requestAnimationFrame(() => {
      if (next) root.current?.querySelector<HTMLAnchorElement>("#ticket a")?.focus();
      else boardingOrigin.current?.focus();
    });
  }

  function updateArtistLink(index: number, patchLink: Partial<KdirectionFlightLink>) {
    const next = props.artistLinks.map((l, i) => (i === index ? { ...l, ...patchLink } : l));
    patch({ artistLinks: next });
  }

  return (
    <div
      ref={root}
      className={open ? "kd-flight board" : "kd-flight"}
      onKeyDown={(e) => {
        if (open && e.key === "Escape") board(false);
      }}
    >
      <header>
        <b>
          <Editable
            as="span"
            value={props.headerBrand}
            editable={editable}
            onCommit={(v) => patch({ headerBrand: v || defaultKdirectionFlightProps().headerBrand })}
          />
        </b>
        <nav>
          <a href={`#departures`}>{props.navLabelLabel}</a>
          <a href={props.navLabelHref}>{props.navLabelText}</a>
          <a href={props.navContactHref}>{props.navContactLabel}</a>
        </nav>
      </header>
      <main>
        <div id="window">
          {editable ? (
            <div className="kd-edit-image">
              <img src={props.heroWindowImage} alt={props.heroWindowAlt} />
              <SiteImageUpload
                projectId={projectId ?? ""}
                kind="section"
                label="Replace window photo"
                value={props.heroWindowImage}
                onChange={(url) => patch({ heroWindowImage: url })}
              />
            </div>
          ) : (
            <img src={props.heroWindowImage} alt={props.heroWindowAlt} />
          )}
        </div>
        <svg id="flight" viewBox="0 0 800 420" aria-hidden="true">
          <path
            d="M10 390 Q555 400 752 38"
            fill="none"
            stroke="#3655a7"
            strokeDasharray="6 9"
            strokeWidth="2"
          />
          <path
            id="plane"
            fill="#102f94"
            d="M35 0Q32-5 23-5H7L-8-34H-15L-9-5H-25L-32-15H-36L-33 0L-36 15H-32L-25 5H-9L-15 34H-8L7 5H23Q32 5 35 0"
          />
        </svg>
        <section id="start">
          <small>
            <Editable
              value={props.airlineName}
              editable={editable}
              onCommit={(v) => patch({ airlineName: v || defaultKdirectionFlightProps().airlineName })}
            />
            　 /　{" "}
            <Editable
              value={props.flightCode}
              editable={editable}
              onCommit={(v) => patch({ flightCode: v || defaultKdirectionFlightProps().flightCode })}
            />
          </small>
          <h1>
            <Editable
              as="span"
              value={props.headlineLine1}
              editable={editable}
              onCommit={(v) => patch({ headlineLine1: v || defaultKdirectionFlightProps().headlineLine1 })}
            />
            <br />
            <i>
              <Editable
                as="span"
                value={props.headlineLine2}
                editable={editable}
                onCommit={(v) => patch({ headlineLine2: v || defaultKdirectionFlightProps().headlineLine2 })}
              />
            </i>
          </h1>
          <Cabin space={props.space} />
        </section>
        <section id="ticket">
          <small>
            Boarding pass　 /　{" "}
            <Editable
              value={props.flightCode}
              editable={editable}
              onCommit={(v) => patch({ flightCode: v || defaultKdirectionFlightProps().flightCode })}
            />
          </small>
          <h2>
            <Editable
              as="span"
              value={props.boardingArtistName}
              editable={editable}
              onCommit={(v) => patch({ boardingArtistName: v || defaultKdirectionFlightProps().boardingArtistName })}
            />
          </h2>
          <p>
            <Editable
              value={props.boardingRoute}
              editable={editable}
              onCommit={(v) => patch({ boardingRoute: v || defaultKdirectionFlightProps().boardingRoute })}
            />
            <br />
            <Editable
              value={props.boardingSubtitle}
              editable={editable}
              onCommit={(v) => patch({ boardingSubtitle: v || defaultKdirectionFlightProps().boardingSubtitle })}
            />
          </p>
          <hr />
          <a href={props.boardingPrimaryHref}>{props.boardingPrimaryLabel}</a>
          <br />
          <a className="cta" href="#artist-feature">
            {props.boardingSecondaryLabel}
          </a>
          <button onClick={() => board(false)}>Back</button>
        </section>
      </main>
      <div id="departures">
        <small>{props.departuresLabel}</small>
        <button
          aria-controls="ticket"
          aria-expanded={open}
          onClick={(event) => {
            boardingOrigin.current = event.currentTarget;
            board(true);
          }}
        >
          <span>
            {props.flightCode}　 {props.boardingArtistName}
          </span>
          <span>{props.boardingRoute}</span>
          <span>Board ↗</span>
        </button>
        <a href={`mailto:${props.bookingEmail}`}>{props.bookingLabel}</a>
      </div>
      <section id="artist-feature" aria-labelledby="artist-feature-title">
        <figure>
          {editable ? (
            <div className="kd-edit-image">
              <img src={props.pressImage} alt={props.pressImageAlt} loading="lazy" />
              <SiteImageUpload
                projectId={projectId ?? ""}
                kind="section"
                label="Replace press photo"
                value={props.pressImage}
                onChange={(url) => patch({ pressImage: url })}
              />
            </div>
          ) : (
            <img src={props.pressImage} alt={props.pressImageAlt} loading="lazy" />
          )}
          <figcaption>{props.pressCaption}</figcaption>
        </figure>
        <div>
          <p className="kd-artist-kicker">{props.artistKicker}</p>
          <h2 id="artist-feature-title">
            <Editable as="span" value={props.boardingArtistName} editable={editable} onCommit={(v) => patch({ boardingArtistName: v })} />
          </h2>
          <p>
            <Editable
              value={props.artistBio}
              editable={editable}
              onCommit={(v) => patch({ artistBio: v || defaultKdirectionFlightProps().artistBio })}
            />
          </p>
          <nav aria-label={`${props.boardingArtistName} artist links`}>
            {props.artistLinks.map((link, i) =>
              editable ? (
                <span key={i} className="kd-edit-link">
                  <input
                    value={link.label}
                    onChange={(e) => updateArtistLink(i, { label: e.target.value })}
                  />
                  <input
                    value={link.href}
                    onChange={(e) => updateArtistLink(i, { href: e.target.value })}
                  />
                </span>
              ) : (
                <a key={i} href={link.href}>
                  {link.label}
                </a>
              ),
            )}
          </nav>
        </div>
      </section>
      <footer>
        <span>
          <Editable
            value={props.footerTagline}
            editable={editable}
            onCommit={(v) => patch({ footerTagline: v || defaultKdirectionFlightProps().footerTagline })}
          />
        </span>
        <a href={props.footerLinkHref}>{props.footerLinkLabel}</a>
      </footer>
    </div>
  );
}
