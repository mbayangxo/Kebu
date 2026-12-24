"use client";

/**
 * Real-browser QA fixture for decomposing `legally-blonde-hero` (May Lècor's actual hero — a
 * free-form cutout collage, not a heading/body hero) into native primitives. Builds a real
 * `legacy-section:legally-blonde-hero` document matching May's real defaultMaylecorKsendrProps()
 * shape (minus the chrome fields this conversion intentionally refuses), runs the REAL
 * `decomposeLegacySection()` once at mount, and renders the REAL resulting native tree through
 * the REAL renderer (`KcdPrimitiveSubtree`) — so a Playwright test against this page exercises
 * the real conversion, not a hand-typed stand-in for what it should produce.
 */
import { useMemo } from "react";
import type { KcdDocument, KcdNode, NodeId } from "@/lib/creative-core";
import { decomposeLegacySection } from "@/lib/create/kcd-section-decomposition";
import { KcdPrimitiveSubtree } from "@/app/components/create/kcd/primitive-subtree";

const pageId = "ffffffff-0000-4000-8000-000000000001" as unknown as KcdDocument["pages"][number]["id"];
const rootId = "ffffffff-0000-4000-8000-000000000002" as NodeId;

function legacyDocument(): KcdDocument {
  const props: Record<string, unknown> = {
    title: "MAY LECOR", subtitle: "English pop artist. Music, visuals, and May's world.", brandLabel: "MAY LECOR",
    backgroundLayer: "/templates/maylecor/pink-paper-original.webp",
    titleLogo: "/templates/maylecor/logo-circle-seal.png",
    cutoutLeft: "/templates/maylecor/cutout-left.png", cutoutRight: "/templates/maylecor/cutout-right.png", cutoutAccent: "/templates/maylecor/cutout-accent.png",
    cutoutSparkle: "", macbook: "", sparkleGif: "",
    heroPhoto: "/templates/maylecor/hero-photo.png",
    accentColor: "#E9006B", displayFont: "Steelfish", motionEnabled: true, showExtras: false, titleAsText: false, appearance: "light",
    scrollMode: "parallax",
    layerScales: { titleLogo: 0.85, cutoutAccent: 0.52, cutoutLeft: 0.55, cutoutRight: 0.36, heroPhoto: 0.34 },
    layerScroll: { cutoutLeft: { x: -160, y: -32 }, cutoutRight: { x: 160, y: 24 }, cutoutAccent: { x: -96, y: -72 }, "may-city-skyline": { x: 64, y: 80 } },
    layerMotions: { cutoutLeft: "bob", cutoutRight: "float", cutoutAccent: "bob", titleLogo: "spin" },
    hiddenLayers: ["macbook", "cutoutSparkle", "sparkleGif"],
    layerMoves: {}, layerPositions: {}, layerZIndex: {}, layerOpacity: {}, layerRotation: {},
    layerLinks: { cutoutRight: "/music" },
    lockedLayers: [],
    extraCutouts: [{ id: "may-city-skyline", src: "/templates/maylecor/city-skyline.png", alt: "New York skyline", href: "", topPct: 42, leftPct: 28, widthPct: 68, rotate: 0, zIndex: 5, parallaxRole: "city" }],
    sectionMinHeightPx: 720,
  };
  const node: KcdNode = { id: rootId, type: "legacy-section:legally-blonde-hero", typeVersion: 1, pageId, parentId: null, orderKey: "V", props, overrides: {}, version: 1 };
  return {
    schemaVersion: "kcd-1", id: "legally-blonde-decomposition-fixture", kind: "site", title: "Legally Blonde decomposition QA", tokens: {}, meta: {},
    pages: [{ id: pageId, slug: "home", title: "Home", orderKey: "V", deviceLayout: {}, layoutVersion: 1 }],
    nodes: { [rootId]: node },
  } as unknown as KcdDocument;
}

export function LegallyBlondeDecompositionFixture() {
  // Real conversion, real output — computed once; this is the exact function/data shape
  // May Lècor's own hero will go through. A DETERMINISTIC id generator is required here: the
  // default `newNodeId` is random, and this component renders once on the server and once again
  // on the client during hydration — two independent random-id runs would genuinely disagree,
  // a real SSR/client hydration mismatch this exact fixture hit before this fix.
  const document = useMemo(() => {
    let n = 0;
    const createId = () => (`ffffffff-0000-4000-8000-${String(10 + ++n).padStart(12, "0")}`) as unknown as KcdNode["id"];
    const legacy = legacyDocument();
    const plan = decomposeLegacySection(legacy, rootId, createId);
    const nodes: Record<string, KcdNode> = {};
    for (const n2 of plan.nodes) nodes[n2.id] = n2;
    return { ...legacy, nodes } as KcdDocument;
  }, []);
  return (
    <section aria-label="Legally Blonde decomposition fixture" data-testid="legally-blonde-decomposition-fixture">
      <p className="text-xs">Real decomposeLegacySection() output for May Lècor&apos;s real hero shape — synthetic data only.</p>
      <div style={{ height: "60vh" }} aria-hidden />
      <div data-testid="legally-blonde-decomposition-scroll-area" style={{ position: "relative" }}>
        <KcdPrimitiveSubtree document={document} rootId={rootId} device="desktop" siteBase="" responsive />
      </div>
      <div style={{ height: "60vh" }} aria-hidden />
    </section>
  );
}
