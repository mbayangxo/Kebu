"use client";

import { KcdPrimitiveSubtree } from "@/app/components/create/kcd/primitive-subtree";
import type { KcdDocument, NodeId } from "@/lib/creative-core";

const pageId = "dddddddd-0000-4000-8000-000000000001" as unknown as KcdDocument["pages"][number]["id"];
const sectionId = "dddddddd-0000-4000-8000-000000000002" as NodeId;
const textId = "dddddddd-0000-4000-8000-000000000003" as NodeId;

const document: KcdDocument = {
  schemaVersion: "kcd-1", id: "kinetic-text-fixture", kind: "site", title: "Kinetic typography QA", tokens: {}, meta: {},
  pages: [{ id: pageId, slug: "home", title: "Home", orderKey: "V", deviceLayout: {}, layoutVersion: 1 }],
  nodes: {
    [sectionId]: { id: sectionId, type: "section", typeVersion: 1, pageId, parentId: null, orderKey: "V", props: {}, overrides: {}, version: 1 },
    [textId]: {
      id: textId, type: "text", typeVersion: 1, pageId, parentId: sectionId, orderKey: "V",
      props: { text: "Kinetic letters", variant: "heading" }, overrides: {}, version: 1,
      motion: { version: 1, preset: "fade", trigger: "load", duration: 400, delay: 0, distance: 24, easing: "ease-out", enabled: true, kinetic: "letters", stagger: 30 },
    },
  },
} as unknown as KcdDocument;

/** Real, network-free QA fixture for kinetic typography (item 8): a load-triggered,
 * letter-by-letter entrance, generalized beyond the one hardcoded maylecor scene-tracks section
 * this previously lived in exclusively. */
export function KineticTextFixture() {
  return (
    <section aria-label="Kinetic typography fixture" data-testid="kinetic-text-fixture">
      <KcdPrimitiveSubtree document={document} rootId={sectionId} device="desktop" siteBase="" responsive />
    </section>
  );
}
