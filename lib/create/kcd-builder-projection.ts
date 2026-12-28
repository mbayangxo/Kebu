import type { KcdDocument, NodeId } from "@/lib/creative-core";
import { documentToRows, type ProjectRows, type SectionRow } from "@/lib/create/kcd-adapter";
import { writeRowProps } from "@/lib/create/kcd-adapter/sections";

export type BuilderRows = Omit<ProjectRows, "sections"> & { sections: Array<SectionRow & { props: Record<string, unknown> }> };

/** Full projection is a load/structure boundary, never a per-keystroke serialization boundary. */
export function initialBuilderRows(document: KcdDocument): BuilderRows {
  const rows = documentToRows(document);
  return { ...rows, sections: rows.sections.map((row) => ({ ...row, props: writeRowProps(document.nodes[row.id as NodeId]) })) };
}

export function projectBuilderEdit(before: KcdDocument, after: KcdDocument, rows: BuilderRows): BuilderRows {
  if (before === after) return rows;
  if (before.title !== after.title || before.id !== after.id || before.meta !== after.meta || before.tokens !== after.tokens || before.pages.length !== after.pages.length
      || after.pages.some((page, index) => page !== before.pages[index])) return initialBuilderRows(after);
  // Each stored section represents one node, including nested KCD nodes.
  // Walk the existing projection once. Copy the row array only on the first edit.
  if (Object.keys(after.nodes).length !== rows.sections.length) return initialBuilderRows(after);
  let sections = rows.sections;
  for (let i = 0; i < sections.length; i++) {
    const row = sections[i];
    const id = row.id as NodeId;
    const node = after.nodes[id];
    const old = before.nodes[id];
    if (!node || !old) return initialBuilderRows(after);
    if (node === old) continue;
    if (node.pageId !== old.pageId || node.parentId !== old.parentId ||
        node.orderKey !== old.orderKey || node.type !== old.type) return initialBuilderRows(after);
    if (sections === rows.sections) sections = rows.sections.slice();
    sections[i] = { ...row, props: writeRowProps(node), node_version: node.version, type_version: node.typeVersion };
  }
  return sections === rows.sections ? rows : { ...rows, sections };
}
