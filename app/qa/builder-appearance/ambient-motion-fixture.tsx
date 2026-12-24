"use client";

import { KcdPrimitiveSubtree } from "@/app/components/create/kcd/primitive-subtree";
import type { KcdDocument, NodeId } from "@/lib/creative-core";

const pageId = "eeeeeeee-0000-4000-8000-000000000001" as unknown as KcdDocument["pages"][number]["id"];
const sectionId = "eeeeeeee-0000-4000-8000-000000000002" as NodeId;
const spinId = "eeeeeeee-0000-4000-8000-000000000003" as NodeId;
const floatId = "eeeeeeee-0000-4000-8000-000000000004" as NodeId;

const document: KcdDocument = {
  schemaVersion: "kcd-1", id: "ambient-motion-fixture", kind: "site", title: "Ambient motion QA", tokens: {}, meta: {},
  pages: [{ id: pageId, slug: "home", title: "Home", orderKey: "V", deviceLayout: {}, layoutVersion: 1 }],
  nodes: {
    [sectionId]: { id: sectionId, type: "section", typeVersion: 1, pageId, parentId: null, orderKey: "V", props: {}, overrides: {}, version: 1 },
    [spinId]: {
      id: spinId, type: "image", typeVersion: 1, pageId, parentId: sectionId, orderKey: "V",
      props: { src: "/templates/maylecor/logo-circle-seal.png" }, overrides: {}, version: 1,
      motion: { version: 1, preset: "spin", trigger: "load", duration: 400, delay: 0, distance: 0, easing: "linear", enabled: true },
    },
    [floatId]: {
      id: floatId, type: "image", typeVersion: 1, pageId, parentId: sectionId, orderKey: "V",
      props: { src: "/templates/maylecor/logo-circle-seal.png" }, overrides: {}, version: 1,
      motion: { version: 1, preset: "float", trigger: "load", duration: 400, delay: 0, distance: 12, easing: "ease-in-out", enabled: true },
    },
  },
} as unknown as KcdDocument;

/** Real, network-free QA fixture for the two new continuous/ambient native motion presets
 * (spin, float — item 10's prerequisite for decomposing legally-blonde-hero, whose real
 * default layer motions are exactly spin/float/bob): proves they genuinely loop (WAAPI
 * iterations: Infinity), not a one-shot entrance that quietly stops. A short 400ms duration
 * keeps the real-browser assertion fast without changing the preset's own semantics. */
export function AmbientMotionFixture() {
  return (
    <section aria-label="Ambient motion fixture" data-testid="ambient-motion-fixture">
      <KcdPrimitiveSubtree document={document} rootId={sectionId} device="desktop" siteBase="" responsive />
    </section>
  );
}

export const ambientMotionFixtureIds = { spinId: String(spinId), floatId: String(floatId) };
