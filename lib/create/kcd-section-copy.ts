import { duplicateSubtreeOp, type NodeId, keyBetween, type KcdDocument, type PageId } from "@/lib/creative-core";

export function sectionCopy(target: KcdDocument, pageId: PageId, source: KcdDocument, id: NodeId) {
  const root = source.nodes[id];
  if (!target.pages.some(p => p.id === pageId) || !root || root.parentId !== null || root.type !== "section") {
    throw new Error("Choose an existing native section and destination page.");
  }
  const last = Object.values(target.nodes)
    .filter(node => node.pageId === pageId && node.parentId === null)
    .map(node => node.orderKey).sort().at(-1) ?? null;
  const copy = duplicateSubtreeOp(source, id, { parentId: null, orderKey: keyBetween(last, null) },
    () => crypto.randomUUID() as NodeId);
  for (const node of copy.nodes) node.pageId = pageId;
  return copy;
}
