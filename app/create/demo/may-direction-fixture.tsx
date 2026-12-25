"use client";

/**
 * May Lècor creative-direction PROPOSAL viewer — Creative Quality Acceptance Gate, §4
 * (docs/KEBU_CREATIVE_QUALITY_ACCEPTANCE_GATE.md). Renders one of three independent, substantially
 * different creative directions (lib/create/may-creative-directions.ts) through the real native
 * primitive renderer (KcdPrimitiveSubtree) — the same renderer every shipped Builder/Studio page
 * uses. This is a proposal for owner review, built with an agent manually operating the same
 * native tools a customer has access to — it is NOT Yandé autonomously generating or judging
 * creative quality (no AI credential is configured in this environment, and Yandé has no code
 * path into this engine regardless — see docs/KEBU_DEFERRED_ITEMS_LEDGER.md D32). Nothing here
 * writes to May's real saved project or her shipped `lib/create/maylecor-*` site.
 */
import { useMemo } from "react";
import { PAGE_A } from "@/tests/creative-core/helpers";
import { KcdPrimitiveSubtree } from "@/app/components/create/kcd/primitive-subtree";
import { idSource } from "@/tests/creative-core/helpers";
import { buildMayDirectionA, buildMayDirectionB, buildMayDirectionC, buildMayDirectionD } from "@/lib/create/may-creative-directions";
import type { NodeId } from "@/lib/creative-core";

export type MayDirectionKey = "a" | "b" | "c" | "d";

const BUILDERS = { a: buildMayDirectionA, b: buildMayDirectionB, c: buildMayDirectionC, d: buildMayDirectionD } as const;
const NAMESPACE: Record<MayDirectionKey, number> = { a: 0x4d41, b: 0x4d42, c: 0x4d43, d: 0x4d44 };

export function MayDirectionFixture({ direction }: { direction: MayDirectionKey }) {
  const scene = useMemo(() => BUILDERS[direction](PAGE_A, idSource(NAMESPACE[direction])), [direction]);
  const roots = useMemo(
    () => Object.values(scene.document.nodes).filter((n) => n.parentId === null).sort((a, b) => a.orderKey.localeCompare(b.orderKey)),
    [scene.document],
  );
  return (
    <div data-fixture="may-direction" data-fixture-direction={direction}>
      <div style={{ position: "fixed", top: 0, left: 0, right: 0, zIndex: 50, background: "#111", color: "#fff", padding: "10px 16px", fontSize: 13, display: "flex", justifyContent: "space-between", gap: 12 }}>
        <strong>May Lècor — creative direction proposal {scene.label}</strong>
        <span style={{ opacity: 0.75, maxWidth: 640, textAlign: "right" }}>{scene.rationale}</span>
      </div>
      <div style={{ paddingTop: 44, position: "relative" }}>
        {roots.map((root) => (
          <KcdPrimitiveSubtree key={root.id} document={scene.document} rootId={root.id as NodeId} device="desktop" siteBase="" responsive />
        ))}
      </div>
    </div>
  );
}
