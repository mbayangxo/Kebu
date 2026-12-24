/**
 * Regression test for a real, verified bug found while wiring Build-It-For-Me
 * sites into the existing generation/inspection/repair engine
 * (lib/generation/*, docs/handoffs/CLAUDE_SHARED_GENERATION_REPAIR_2026-10-26.md):
 *
 * `loadExperienceContext` unconditionally required a saved Experience DNA
 * ("Site direction") record — `if (!record.dna) throw ...` — even for a pure
 * `inspect`-mode generation run, which makes no model call and never reads
 * `record.dna` for anything (contracts.ts forces `maxRepairs: 0` in that
 * mode). Since an ordinary site created through Build-It-For-Me's
 * "Describe it — Yande designs" flow never separately saves Experience DNA,
 * every inspect-mode request against it failed with "Save Site direction
 * before generating a plan." — i.e. the already-built, already-tested real
 * browser-inspection engine (lib/generation/browser.ts) was unreachable for
 * the single most common kind of Builder project.
 *
 * Fix: `loadExperienceContext` takes `{ requireDirection?: boolean }`
 * (default true, preserving existing generate/revise behavior exactly) and
 * `loadGenerationTarget` forwards the brief's own `mode` so `inspect` passes
 * `requireDirection: false`. This test exercises the real function with a
 * minimal fake Supabase client — not a full integration mock of
 * `loadExperienceContext` itself, so the actual branch under test runs.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/create/kcd-project-document", () => ({
  loadKcdDocument: vi.fn(async () => ({ pages: [], nodes: {} })),
}));

import { loadExperienceContext, ExperienceContextError } from "@/lib/create/experience-engine-context";

type Row = Record<string, unknown> | null;

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_ID = "22222222-2222-4222-8222-222222222222";

const validDna = {
  version: 1 as const,
  goal: "Sell skincare online",
  audience: "Dakar shoppers",
  visitorAction: "Buy a starter kit",
  experience: "",
  references: [] as never[],
  pages: [{ slug: "home", title: "Home", purpose: "Welcome" }],
};

function fakeSupabase(opts: { dnaRow: Row; attachedRow: Row; projectRow?: Row }) {
  const projectRow = opts.projectRow !== undefined
    ? opts.projectRow
    : { id: PROJECT_ID, title: "Test site", theme: {}, seo: {}, site_chrome: {}, document_schema_version: "kcd-1" };
  return {
    from(table: string) {
      const result =
        table === "projects" ? { data: projectRow, error: null } :
        table === "project_experience_dna" ? { data: opts.dnaRow, error: null } :
        table === "project_brand_brains" ? { data: opts.attachedRow, error: null } :
        { data: null, error: null };
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => result,
      };
      return query;
    },
  };
}

describe("loadExperienceContext — requireDirection (the inspect-mode gate fix)", () => {
  it("still requires saved Site direction by default (unchanged behavior for generate/revise)", async () => {
    const db = fakeSupabase({ dnaRow: null, attachedRow: null });
    await expect(loadExperienceContext(db as never, PROJECT_ID, OWNER_ID)).rejects.toThrow(ExperienceContextError);
    await expect(loadExperienceContext(db as never, PROJECT_ID, OWNER_ID)).rejects.toThrow(/Save Site direction/);
  });

  it("still requires saved Site direction when requireDirection is explicitly true", async () => {
    const db = fakeSupabase({ dnaRow: null, attachedRow: null });
    await expect(loadExperienceContext(db as never, PROJECT_ID, OWNER_ID, { requireDirection: true })).rejects.toThrow(/Save Site direction/);
  });

  it("succeeds with no saved Experience DNA when requireDirection is false (inspect mode)", async () => {
    const db = fakeSupabase({ dnaRow: null, attachedRow: null });
    const context = await loadExperienceContext(db as never, PROJECT_ID, OWNER_ID, { requireDirection: false });
    expect(context.record.dna).toBeNull();
    expect(context.record.revision).toBe(0);
    expect(context.document).toEqual({ pages: [], nodes: {} });
    expect(context.source.dnaRevision).toBe(0);
  });

  it("still succeeds normally when Site direction IS saved, regardless of requireDirection", async () => {
    const db = fakeSupabase({ dnaRow: { project_id: PROJECT_ID, revision: 3, dna: validDna }, attachedRow: null });
    const withGate = await loadExperienceContext(db as never, PROJECT_ID, OWNER_ID);
    expect(withGate.record.dna).toEqual(validDna);
    const withoutGate = await loadExperienceContext(db as never, PROJECT_ID, OWNER_ID, { requireDirection: false });
    expect(withoutGate.record.dna).toEqual(validDna);
  });

  it("other real failures (missing project) are unaffected by requireDirection", async () => {
    const missing = fakeSupabase({ dnaRow: null, attachedRow: null, projectRow: null });
    await expect(loadExperienceContext(missing as never, PROJECT_ID, OWNER_ID, { requireDirection: false })).rejects.toThrow(/Could not load this site/);
  });
});
