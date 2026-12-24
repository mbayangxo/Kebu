/**
 * Confirms `loadGenerationTarget` forwards the brief's `mode` into
 * `loadExperienceContext` as `requireDirection: mode !== "inspect"` — the
 * other half of the fix in tests/creative-core/experience-engine-context-inspect.test.ts.
 * `loadExperienceContext` itself is mocked here since its own behavior is
 * already covered there; this test is only about the forwarding.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { context } = vi.hoisted(() => ({
  context: vi.fn(async () => ({
    document: { pages: [], nodes: {} },
    record: { dna: null, revision: 0 },
    binding: { profileId: null, revision: 0 },
    profile: null,
    source: { dnaRevision: 0, bindingRevision: 0, profileId: null, profileRevision: 0, versions: {} },
  })),
}));
vi.mock("@/lib/create/experience-engine-context", () => ({ loadExperienceContext: context }));

import { loadGenerationTarget } from "@/lib/generation/targets";

describe("loadGenerationTarget — forwards mode to the Experience-DNA gate", () => {
  it("requires Site direction (requireDirection: true) for generate/revise, and for no mode at all", async () => {
    await loadGenerationTarget({} as never, "builder", "proj-1", "owner-1", false, "generate");
    expect(context).toHaveBeenLastCalledWith({}, "proj-1", "owner-1", { requireDirection: true });
    await loadGenerationTarget({} as never, "builder", "proj-1", "owner-1", false, "revise");
    expect(context).toHaveBeenLastCalledWith({}, "proj-1", "owner-1", { requireDirection: true });
    await loadGenerationTarget({} as never, "builder", "proj-1", "owner-1");
    expect(context).toHaveBeenLastCalledWith({}, "proj-1", "owner-1", { requireDirection: true });
  });

  it("does not require Site direction for inspect mode", async () => {
    await loadGenerationTarget({} as never, "builder", "proj-1", "owner-1", false, "inspect");
    expect(context).toHaveBeenLastCalledWith({}, "proj-1", "owner-1", { requireDirection: false });
  });
});
