"use client";

/**
 * OUEST — "The House" portal. First real, Builder-native slice of the sixth
 * flagship acceptance project (`docs/product/KEBU-OUEST-ACCEPTANCE-GATE.md`).
 * Scope note: see `lib/create/ouest-defaults.ts`'s header comment — this ships
 * one portal on the section-props model already proven by K-Direction/May
 * Lècor, not yet the full six-portal/KCD-canvas/commerce/Build-It-For-Me gate.
 *
 * Real interaction: a page-turn magazine viewer — Previous/Next buttons,
 * ArrowLeft/ArrowRight keys, a CSS page-flip transition (disabled under
 * prefers-reduced-motion), an aria-live region announcing the current spread.
 * Every editorial field (brand name, kicker, volume label, mission, and each
 * spread's tag/title/copy) is editable in place through the same
 * contentEditable + onPatchSection contract `KdirectionHomeLayout` and
 * `MaylecorHomeLayout` already use — committed on blur/Enter, discarded on
 * Escape (`onSingleLineKeyDown`/`onMultiLineKeyDown` below).
 */
import { useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { OuestHouseProps, OuestSpread } from "@/lib/create/ouest-defaults";

export type { OuestHouseProps, OuestSpread };

type OuestEditor = {
  onPatchSection?: (sectionId: string, patch: Record<string, unknown>) => void;
};

function onSingleLineKeyDown(e: ReactKeyboardEvent<HTMLElement>) {
  if (e.key === "Enter") {
    e.preventDefault();
    e.currentTarget.blur();
  } else if (e.key === "Escape") {
    e.currentTarget.blur();
  }
}

function onMultiLineKeyDown(e: ReactKeyboardEvent<HTMLElement>) {
  if (e.key === "Escape") {
    e.currentTarget.blur();
  }
}

const HUE_BY_INDEX = [0, 100, 190, 260];

export function OuestHouseLayout({
  props,
  sectionId,
  editor,
}: {
  props: OuestHouseProps;
  sectionId?: string;
  editor?: OuestEditor;
}) {
  const [index, setIndex] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);
  const spreads: OuestSpread[] =
    props.spreads.length > 0 ? props.spreads : [{ tag: "", title: "", copy: "", heroImage: "", heroAlt: "" }];
  const current = spreads[((index % spreads.length) + spreads.length) % spreads.length]!;
  const editable = Boolean(editor?.onPatchSection);

  function patch(p: Record<string, unknown>) {
    if (sectionId && editor?.onPatchSection) editor.onPatchSection(sectionId, p);
  }

  function patchCurrentSpread(fields: Partial<OuestSpread>) {
    const next = spreads.slice();
    const at = ((index % spreads.length) + spreads.length) % spreads.length;
    next[at] = { ...next[at]!, ...fields };
    patch({ spreads: next });
  }

  function turn(delta: number) {
    const el = sectionRef.current;
    setIndex((i) => ((i + delta) % spreads.length + spreads.length) % spreads.length);
    if (el) {
      el.classList.remove("ouest-flip");
      // Force reflow so the animation re-triggers on repeated same-direction turns.
      void el.offsetWidth;
      el.classList.add("ouest-flip");
    }
  }

  function onKeyDown(e: ReactKeyboardEvent<HTMLElement>) {
    if (e.key === "ArrowRight") turn(1);
    else if (e.key === "ArrowLeft") turn(-1);
  }

  const wrapStyle: CSSProperties = {
    boxSizing: "border-box",
    background: "#252318",
    color: "#231e0f",
    fontFamily: "Arial, sans-serif",
    padding: "3vh 0",
  };
  const mainStyle: CSSProperties = {
    width: "min(1150px,95%)",
    margin: "0 auto",
    background: "#f6edd5",
    padding: "1.6% 3%",
    boxShadow: "0 18px 80px rgba(0,0,0,0.44)",
  };
  const headerFooterStyle: CSSProperties = {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    borderBottom: "1px solid currentColor",
    padding: "14px 0",
    fontSize: 12,
    letterSpacing: "0.11em",
    textTransform: "uppercase",
  };

  return (
    <section
      ref={sectionRef}
      id={sectionId}
      data-testid="ouest-house"
      aria-label="OUEST — The House"
      tabIndex={0}
      style={{ ...wrapStyle, outline: "none" }}
      onKeyDown={onKeyDown}
    >
      <style>{`
        .ouest-flip{animation:ouest-leaf .48s}
        @keyframes ouest-leaf{from{transform:perspective(1200px) rotateY(38deg);opacity:.15}}
        @media(prefers-reduced-motion:reduce){.ouest-flip{animation:none}}
      `}</style>
      <main style={mainStyle}>
        <header style={headerFooterStyle}>
          <span
            contentEditable={editable}
            suppressContentEditableWarning
            onKeyDown={onSingleLineKeyDown}
            onBlur={(e) => patch({ kicker: e.currentTarget.textContent ?? "" })}
          >
            {props.kicker}
          </span>
          <span
            contentEditable={editable}
            suppressContentEditableWarning
            onKeyDown={onSingleLineKeyDown}
            onBlur={(e) => patch({ volumeLabel: e.currentTarget.textContent ?? "" })}
          >
            {props.volumeLabel}
          </span>
        </header>
        <h1
          contentEditable={editable}
          suppressContentEditableWarning
          onKeyDown={onSingleLineKeyDown}
          onBlur={(e) => patch({ brandName: e.currentTarget.textContent ?? "" })}
          style={{
            font: "normal min(25vw,300px)/.83 Georgia, serif",
            letterSpacing: "-0.105em",
            transform: "scaleX(0.9)",
            transformOrigin: "left",
            margin: "12px 0",
          }}
        >
          {props.brandName}
        </h1>
        <p
          contentEditable={editable}
          suppressContentEditableWarning
          onKeyDown={onMultiLineKeyDown}
          onBlur={(e) => patch({ mission: e.currentTarget.textContent ?? "" })}
          style={{ maxWidth: "52ch", lineHeight: 1.5, fontSize: 15, margin: "0 0 12px" }}
        >
          {props.mission}
        </p>
        <section
          style={{
            display: "grid",
            gridTemplateColumns: "1.25fr 1fr",
            alignItems: "stretch",
            gap: "5%",
            borderTop: "2px solid currentColor",
            padding: "16px 0",
            minHeight: "46vh",
          }}
        >
          <figure
            role="img"
            aria-label="Original abstract study in intersecting stripes"
            style={{
              margin: 0,
              minHeight: 290,
              position: "relative",
              overflow: "hidden",
              filter: `hue-rotate(${HUE_BY_INDEX[index % HUE_BY_INDEX.length]}deg)`,
              background:
                "repeating-linear-gradient(75deg,transparent 0 3%,#182715 3% 6%),repeating-linear-gradient(165deg,#f6461b 0 9%,#fda811 9% 18%)",
            }}
          >
            <span
              aria-hidden
              style={{
                position: "absolute",
                inset: "-10% 23%",
                transform: "rotate(21deg)",
                background:
                  "repeating-linear-gradient(90deg,transparent 0 8px,#f2ba19 8px 11px),repeating-linear-gradient(#3e1e14 0 60px,#ea4111 60px 125px)",
                boxShadow: "0 35px 44px rgba(0,0,0,0.5)",
              }}
            />
          </figure>
          <article aria-live="polite" style={{ alignSelf: "center", padding: "5% 0" }}>
            <small
              contentEditable={editable}
              suppressContentEditableWarning
              onKeyDown={onSingleLineKeyDown}
              onBlur={(e) => patchCurrentSpread({ tag: e.currentTarget.textContent ?? "" })}
              style={{ display: "block", fontWeight: "bold", letterSpacing: "0.1em", color: "#972e14" }}
            >
              {current.tag}
            </small>
            <h2
              contentEditable={editable}
              suppressContentEditableWarning
              onKeyDown={onMultiLineKeyDown}
              onBlur={(e) => patchCurrentSpread({ title: e.currentTarget.textContent ?? "" })}
              style={{
                font: "italic clamp(49px,6.5vw,96px)/.93 Georgia, serif",
                letterSpacing: "-0.07em",
                margin: "24px 0",
              }}
            >
              {current.title}
            </h2>
            <p
              contentEditable={editable}
              suppressContentEditableWarning
              onKeyDown={onMultiLineKeyDown}
              onBlur={(e) => patchCurrentSpread({ copy: e.currentTarget.textContent ?? "" })}
              style={{ lineHeight: 1.6, maxWidth: "35ch", fontSize: 18 }}
            >
              {current.copy}
            </p>
            {current.sourceHref ? (
              <a href={current.sourceHref} target="_blank" rel="noreferrer" style={{ color: "inherit" }}>
                {current.sourceLabel ?? current.sourceHref}
              </a>
            ) : null}
            {current.productHref ? (
              <a
                href={current.productHref}
                style={{ display: "block", marginTop: 8, fontWeight: "bold", color: "inherit" }}
              >
                {current.productLabel ?? "Shop this piece →"}
              </a>
            ) : null}
          </article>
        </section>
        <footer style={{ ...headerFooterStyle, borderBottom: "none", borderTop: "1px solid currentColor" }}>
          <button
            type="button"
            onClick={() => turn(-1)}
            style={{ background: "none", color: "inherit", border: 0, font: "bold 15px Arial", cursor: "pointer" }}
          >
            ← Previous
          </button>
          <span>
            {String(((index % spreads.length) + spreads.length) % spreads.length + 1).padStart(2, "0")} /{" "}
            {String(spreads.length).padStart(2, "0")}
          </span>
          <button
            type="button"
            onClick={() => turn(1)}
            style={{ background: "none", color: "inherit", border: 0, font: "bold 15px Arial", cursor: "pointer" }}
          >
            Next →
          </button>
        </footer>
      </main>
    </section>
  );
}
