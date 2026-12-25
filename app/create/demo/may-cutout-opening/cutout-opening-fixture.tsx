"use client";

/**
 * May Lècor — opening composition built from real newly-extracted photographic cutouts.
 * See lib/create/may-cutout-library-opening.ts for the full rationale and layer breakdown.
 * This is a single composition, not a full page/site — per the owner's 2026-12-25 instruction to
 * present this in isolation before any further full-page proposal.
 */
import { useMemo } from "react";
import { PAGE_A, idSource } from "@/tests/creative-core/helpers";
import { KcdPrimitiveSubtree } from "@/app/components/create/kcd/primitive-subtree";
import { buildMayCutoutLibraryOpening } from "@/lib/create/may-cutout-library-opening";
import type { NodeId } from "@/lib/creative-core";

export function MayCutoutOpeningFixture() {
  const scene = useMemo(() => buildMayCutoutLibraryOpening(PAGE_A, idSource(0x4d4c)), []);
  const roots = useMemo(
    () => Object.values(scene.document.nodes).filter((n) => n.parentId === null).sort((a, b) => a.orderKey.localeCompare(b.orderKey)),
    [scene.document],
  );
  return (
    <div data-fixture="may-cutout-opening">
      <div style={{ position: "fixed", top: 0, left: 0, right: 0, zIndex: 50, background: "#111", color: "#fff", padding: "10px 16px", fontSize: 12, display: "flex", flexDirection: "column", gap: 4 }}>
        <strong>May Lècor — opening composition, built from real newly-extracted cutouts (not a full page)</strong>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", opacity: 0.85 }}>
          {scene.layers.map((l) => (<span key={l.id} title={l.describes}>{l.name}</span>))}
        </div>
      </div>
      <div style={{ paddingTop: 56, position: "relative" }}>
        {roots.map((root) => (
          <KcdPrimitiveSubtree key={root.id} document={scene.document} rootId={root.id as NodeId} device="desktop" siteBase="" responsive />
        ))}
      </div>
    </div>
  );
}
