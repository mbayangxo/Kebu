"use client";

/**
 * Development-only visual QA for Advertising & Campaign Studio's genuinely distinct ad
 * archetypes (lib/studio/ad-concepts.ts). Calls the real, pure generator functions directly —
 * no network, no Supabase, nothing async — so this fixture is deterministic on both the server
 * and client render and can never hydration-mismatch (the bug class this session hit twice
 * elsewhere came specifically from a document builder's default *random* id generator running
 * independently per render; nothing here uses one).
 *
 * The box below each canvas is a minimal, QA-only layer renderer (plain absolutely-positioned
 * divs matching the real CanvasLayer schema fields) — not a stand-in for the real Studio
 * editor. A generated concept is always saved as an ordinary `create_designs` row and opened
 * through the real, already-tested `StudioCanvasEditor` at /studio/[id], exactly like every
 * other Studio generator's output; this fixture exists only to let a human see, in a real
 * browser, that the archetypes are structurally distinct and keep their safe-zone content
 * inside the canvas — not to re-prove Studio's own general canvas rendering.
 */
import { useMemo, useState } from "react";
import {
  AD_ARCHETYPES,
  buildAdConceptCanvas,
  buildCarouselAdConcept,
  applyMotionTiming,
  type AdConceptSpec,
} from "@/lib/studio/ad-concepts";
import { safeZoneRectFor } from "@/lib/studio/ad-format";
import type { CanvasDocument, CanvasLayer } from "@/lib/studio/canvas-document";
import { addBleedToCanvas, exportPrintReadyPdfBlob } from "@/lib/studio/print-export";

const COLORS = { background: "#0F0D33", accent: "#E05A2B", text: "#FFFFFF" };
const PREVIEW_WIDTH = 220;

function layerStyle(layer: CanvasLayer, scale: number): React.CSSProperties {
  const base: React.CSSProperties = {
    position: "absolute",
    left: layer.x * scale,
    top: layer.y * scale,
    width: layer.width * scale,
    height: layer.height * scale,
    transform: layer.rotation ? `rotate(${layer.rotation}deg)` : undefined,
    opacity: layer.opacity,
    borderRadius: layer.cornerRadius ? layer.cornerRadius * scale : undefined,
  };
  if (layer.type === "rect" || layer.type === "ellipse") {
    return { ...base, background: layer.fill, borderRadius: layer.type === "ellipse" ? "50%" : base.borderRadius };
  }
  if (layer.type === "image") {
    return { ...base, background: "repeating-linear-gradient(45deg,#8884,#8884 6px,#fff2 6px,#fff2 12px)" };
  }
  return base;
}

function LayerPreview({ layer, scale }: { layer: CanvasLayer; scale: number }) {
  if (layer.type === "text") {
    return (
      <div
        data-qa-layer={layer.id}
        data-qa-layer-type="text"
        style={{
          ...layerStyle(layer, scale),
          color: layer.color,
          fontSize: Math.max(6, (layer.fontSize ?? 16) * scale),
          fontWeight: (layer.fontWeight as React.CSSProperties["fontWeight"]) ?? 400,
          textAlign: layer.textAlign,
          fontStyle: layer.fontStyle,
          textDecoration: layer.textDecoration,
          textTransform: layer.textTransform,
          lineHeight: layer.lineHeight,
          overflow: "visible",
          whiteSpace: "pre-wrap",
        }}
      >
        {layer.text}
      </div>
    );
  }
  return <div data-qa-layer={layer.id} data-qa-layer-type={layer.type} style={layerStyle(layer, scale)} />;
}

function CanvasPreview({ canvas, label }: { canvas: CanvasDocument; label: string }) {
  const page = canvas.pages[0]!;
  const scale = PREVIEW_WIDTH / page.width;
  const area = canvas.adCreative?.platform ? safeZoneRectFor(canvas.adCreative.platform as Parameters<typeof safeZoneRectFor>[0]) : null;
  return (
    <figure style={{ margin: 0 }}>
      <div
        data-qa-canvas={canvas.adCreative?.archetype ?? "canvas"}
        style={{
          position: "relative",
          width: PREVIEW_WIDTH,
          height: page.height * scale,
          background: page.backgroundColor,
          overflow: "hidden",
          border: "1px solid #ccc",
        }}
      >
        {page.layers.map((layer) => (
          <LayerPreview key={layer.id} layer={layer} scale={scale} />
        ))}
        {area ? (
          <div
            data-qa-safe-zone
            style={{
              position: "absolute",
              left: area.x * scale,
              top: area.y * scale,
              width: area.width * scale,
              height: area.height * scale,
              outline: "1px dashed #0a84ff88",
              pointerEvents: "none",
            }}
          />
        ) : null}
      </div>
      <figcaption style={{ fontSize: 11, marginTop: 4, fontFamily: "system-ui" }}>{label}</figcaption>
    </figure>
  );
}

function specFor(archetype: (typeof AD_ARCHETYPES)[number]): AdConceptSpec {
  return {
    archetype,
    colors: COLORS,
    copy: {
      business: "Baobab Glow",
      headline: archetype === "quote_overlay" ? '"My skin has never looked better"' : "Glow starts here",
      subheadline: "Cold-pressed baobab oil, made in Dakar.",
      cta: "Shop now",
      slideLabel: archetype === "grid_carousel_card" ? "1 / 3" : undefined,
    },
  };
}

/** Development-only fixture — no customer data, no network, fully deterministic. */
export function AdConceptsFixture() {
  const archetypeCanvases = useMemo(
    () =>
      AD_ARCHETYPES.map((archetype) => ({
        archetype,
        canvas: buildAdConceptCanvas({
          format: archetype === "grid_carousel_card" ? "carousel" : archetype === "ugc_caption_frame" ? "ugc" : "static",
          platform: archetype === "ugc_caption_frame" ? "instagram_story" : "instagram_feed",
          spec: specFor(archetype),
        }),
      })),
    [],
  );

  const motionCanvas = useMemo(
    () => applyMotionTiming(buildAdConceptCanvas({ format: "motion", platform: "instagram_feed", spec: specFor("full_bleed_hero") })),
    [],
  );

  const carousel = useMemo(
    () =>
      buildCarouselAdConcept({
        platform: "instagram_feed",
        colors: COLORS,
        slides: [
          { business: "Baobab Glow", headline: "Step 1: Cleanse" },
          { business: "Baobab Glow", headline: "Step 2: Glow" },
          { business: "Baobab Glow", headline: "Step 3: Shine" },
        ],
      }),
    [],
  );

  // Print bleed/trim export (no product photo — zero network calls, fully offline-safe).
  const printCanvas = useMemo(() => buildAdConceptCanvas({ format: "print", platform: "print_flyer", spec: specFor("bold_split") }), []);
  const { canvas: bledCanvas, spec: bleedSpec } = useMemo(() => addBleedToCanvas(printCanvas, "print_flyer"), [printCanvas]);
  const [printExportStatus, setPrintExportStatus] = useState("Not exported yet.");

  async function runPrintExport() {
    setPrintExportStatus("Exporting…");
    const result = await exportPrintReadyPdfBlob(printCanvas, "print_flyer");
    if ("error" in result) {
      setPrintExportStatus(`Export failed: ${result.error}`);
      return;
    }
    setPrintExportStatus(`Exported: ${result.blob.size} bytes, type=${result.blob.type}`);
  }

  return (
    <main style={{ padding: 16, fontFamily: "system-ui" }}>
      <p style={{ fontSize: 12, opacity: 0.7 }}>
        QA fixture only. No customer data, no network calls — every canvas below is built by the real,
        pure generator functions directly in this render.
      </p>
      <h2 style={{ fontSize: 14, fontWeight: 700 }}>Six genuinely distinct archetypes (same business, same copy brief)</h2>
      <div data-qa-archetype-grid style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 8 }}>
        {archetypeCanvases.map(({ archetype, canvas }) => (
          <CanvasPreview key={archetype} canvas={canvas} label={archetype} />
        ))}
      </div>

      <h2 style={{ fontSize: 14, fontWeight: 700, marginTop: 24 }}>Motion format — real staggered entrance timing</h2>
      <div data-qa-motion-delays style={{ fontSize: 11, fontFamily: "monospace", marginTop: 4 }}>
        {motionCanvas.layers
          .filter((l) => l.animationDelayMs !== undefined)
          .map((l) => (
            <div key={l.id} data-qa-motion-layer={l.id}>
              {l.id}: delay={l.animationDelayMs}ms preset={l.animationPreset}
            </div>
          ))}
      </div>

      <h2 style={{ fontSize: 14, fontWeight: 700, marginTop: 24 }}>Carousel — one shared visual system across 3 real slides</h2>
      <div data-qa-carousel style={{ display: "flex", gap: 16, marginTop: 8 }}>
        {carousel.pages.map((page, i) => (
          <CanvasPreview key={page.id} canvas={{ ...carousel, pages: [page] }} label={`Slide ${i + 1}`} />
        ))}
      </div>

      <h2 style={{ fontSize: 14, fontWeight: 700, marginTop: 24 }}>Print bleed/trim export — real bleed-extended canvas + real PDF export</h2>
      <div style={{ display: "flex", gap: 16, marginTop: 8, alignItems: "flex-start" }}>
        <CanvasPreview canvas={printCanvas} label="Trim size (no bleed)" />
        <div data-qa-bled-canvas>
          <CanvasPreview canvas={bledCanvas} label={`With bleed (+${bleedSpec.bleedPx}px/side)`} />
        </div>
      </div>
      <p data-qa-print-export-status role="status" style={{ fontSize: 12, marginTop: 8 }}>{printExportStatus}</p>
      <button type="button" data-qa-print-export-button onClick={() => void runPrintExport()} style={{ marginTop: 4 }}>
        Export print-ready PDF
      </button>
    </main>
  );
}
