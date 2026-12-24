"use client";

import { KcdPrimitiveSubtree } from "@/app/components/create/kcd/primitive-subtree";
import type { KcdDocument, NodeId } from "@/lib/creative-core";

const pageId = "eeeeeeee-0000-4000-8000-000000000001" as unknown as KcdDocument["pages"][number]["id"];
const triggerId = "eeeeeeee-0000-4000-8000-000000000002" as NodeId;
const targetId = "eeeeeeee-0000-4000-8000-000000000003" as NodeId;

const document: KcdDocument = {
  schemaVersion: "kcd-1", id: "interaction-action-fixture", kind: "site", title: "Click action QA", tokens: {}, meta: {},
  pages: [{ id: pageId, slug: "home", title: "Home", orderKey: "V", deviceLayout: {}, layoutVersion: 1 }],
  nodes: {
    [triggerId]: {
      id: triggerId, type: "section", typeVersion: 1, pageId, parentId: null, orderKey: "V",
      props: { minHeightVh: 0, background: "#334" }, overrides: {}, version: 1,
      interactionAction: { version: 1, trigger: "click", action: "toggle-visibility", targetNodeId: targetId },
    },
    [targetId]: { id: targetId, type: "section", typeVersion: 1, pageId, parentId: null, orderKey: "W", props: { minHeightVh: 0, background: "#433" }, overrides: {}, version: 1 },
  },
} as unknown as KcdDocument;

/** Real, network-free QA fixture for the generalized click-action capability (item 6): clicking
 * the trigger section toggles whether the target section is shown. */
export function InteractionActionFixture() {
  return (
    <section aria-label="Click action fixture" data-testid="interaction-action-fixture">
      <KcdPrimitiveSubtree document={document} rootId={triggerId} device="desktop" siteBase="" responsive />
      <KcdPrimitiveSubtree document={document} rootId={targetId} device="desktop" siteBase="" responsive />
    </section>
  );
}
