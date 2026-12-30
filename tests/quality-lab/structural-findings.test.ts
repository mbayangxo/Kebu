import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { QUALITY_LAB_SCORES } from "@/lib/quality-lab/scores";
import {
  MOCK_ASTRA_INDEPENDENT_BRIEF_1,
  MOCK_ASTRA_THROUGH_KEBU_BRIEF_1,
} from "@/lib/quality-lab/runs/astra-mock-fixtures";

/**
 * This test file's job is narrow: mechanically verify the Quality Lab's own concrete claims
 * (docs/KEBU_CREATIVE_QUALITY_LAB.md) rather than let them stand only as prose. It does NOT
 * import the real D32 schemas — work/d32-creative-director-yande-access is still unmerged and
 * out of this branch's scope per this task's own instruction — so the two schemas below are a
 * hand-copied MIRROR of lib/yande/parallax-edit.ts and lib/yande/motion-edit.ts as they stood at
 * commit 7852d2a63040d7702fcff9e3a72eeae79af1d1e1 on that branch (read via `git show`, 2026-12-29).
 * TODO once D32 lands on canonical: delete this mirror and import the real
 * `parallaxEditPatchSchema`/`motionEditPatchSchema` directly instead.
 */
const MIRROR_parallaxEditPatchSchema = z.object({
  enabled: z.boolean().optional(),
  axis: z.enum(["x", "y", "both"]).optional(),
  xSpeed: z.number().min(-3).max(3).optional(),
  ySpeed: z.number().min(-3).max(3).optional(),
  xDistancePx: z.number().min(0).max(2000).optional(),
  yDistancePx: z.number().min(0).max(2000).optional(),
  easing: z.enum(["linear", "smooth", "in", "out", "hold", "in-out-quad"]).optional(),
  pinEnabled: z.boolean().optional(),
  pinStartOffsetPx: z.number().min(-2000).max(2000).optional(),
  pinDurationPx: z.number().min(100).max(20000).optional(),
  pinRelease: z.enum(["snap", "fade"]).optional(),
  scroll: z.boolean().optional(),
  mouseEnabled: z.boolean().optional(),
  mouseStrength: z.number().min(0).max(1).optional(),
  touchEnabled: z.boolean().optional(),
  touchStrength: z.number().min(0).max(1).optional(),
  reducedMotion: z.enum(["disable", "static", "fade"]).optional(),
});

const MIRROR_motionEditPatchSchema = z.object({
  preset: z.enum(["fade", "rise", "slide-left", "slide-right", "zoom", "spin", "float", "bob"]).optional(),
  trigger: z.enum(["load", "enter"]).optional(),
  duration: z.number().int().min(50).max(20000).optional(),
  delay: z.number().int().min(0).max(5000).optional(),
  distance: z.number().finite().min(0).max(200).optional(),
  easing: z.enum(["linear", "ease", "ease-in", "ease-out", "ease-in-out"]).optional(),
  enabled: z.boolean().optional(),
});

/** Geometry/position fields this lab's own research confirms are NEVER patchable through any D32 tool (parallax-edit.ts/canvas-edit.ts/motion-edit.ts all explicitly exclude moving or resizing the element itself). */
const FORBIDDEN_GEOMETRY_FIELDS = ["x", "y", "width", "height", "left", "top", "position", "transform"];

function loadJsonRun(file: string): Record<string, unknown> {
  const full = path.resolve(__dirname, "../../lib/quality-lab/runs", file);
  return JSON.parse(readFileSync(full, "utf8")) as Record<string, unknown>;
}

describe("Kebu Creative Quality Lab — structural findings are mechanically true, not just asserted in prose", () => {
  it("brief 1's through-Kebu patches validate against the real (mirrored) parallax/motion schemas", () => {
    const run = loadJsonRun("brief1-restaurant-hero.claude-through-kebu.json");
    const calls = run.toolCalls as Array<{ capability: string; patch: unknown }>;
    const motionCall = calls.find((c) => c.capability === "motion")!;
    const parallaxCall = calls.find((c) => c.capability === "parallax")!;

    expect(() => MIRROR_motionEditPatchSchema.parse(motionCall.patch)).not.toThrow();
    expect(() => MIRROR_parallaxEditPatchSchema.parse(parallaxCall.patch)).not.toThrow();
  });

  it("brief 2's through-Kebu fallback patch validates against the real (mirrored) motion schema", () => {
    const run = loadJsonRun("brief2-kinetic-label.claude-through-kebu.json");
    const fallback = run.bestAvailableFallback as { patch: unknown };
    expect(() => MIRROR_motionEditPatchSchema.parse(fallback.patch)).not.toThrow();
  });

  it("neither through-Kebu run ever proposes a geometry/position field — the load-bearing constraint this lab names repeatedly", () => {
    for (const file of ["brief1-restaurant-hero.claude-through-kebu.json", "brief2-kinetic-label.claude-through-kebu.json"]) {
      const raw = JSON.stringify(loadJsonRun(file));
      for (const field of FORBIDDEN_GEOMETRY_FIELDS) {
        expect(raw).not.toMatch(new RegExp(`"${field}"\\s*:`));
      }
    }
  });

  it("brief 2's through-Kebu run honestly reports the stagger technique as dropped, not silently substituted", () => {
    const run = loadJsonRun("brief2-kinetic-label.claude-through-kebu.json");
    const dropped = run.droppedTechniques as Array<{ technique: string }>;
    expect(dropped.some((d) => /stagger/i.test(d.technique))).toBe(true);
    expect(String(run.structuralFinding)).toMatch(/zero viable path|not a constrained or lower-fidelity/i);
  });

  it("every mocked Astra fixture is explicitly flagged mocked and names no real artifact path", () => {
    for (const fixture of [MOCK_ASTRA_INDEPENDENT_BRIEF_1, MOCK_ASTRA_THROUGH_KEBU_BRIEF_1]) {
      expect(fixture.mocked).toBe(true);
      expect(fixture.artifactPath).toMatch(/^MOCKED/);
    }
  });

  it("no score for a not-yet-measured dimension (performance/cost/reliability/responsiveness) is ever a fabricated number", () => {
    for (const result of QUALITY_LAB_SCORES) {
      for (const s of result.scores) {
        if (s.scoredBy === "not_scored_this_round") {
          expect(s.score).toBeNull();
          expect(s.reasoning.length).toBeGreaterThan(0);
        } else {
          expect(s.score).not.toBeNull();
        }
      }
    }
  });

  it("the claude_through_kebu run for brief 2 scores lower on creative_quality than claude_independent, consistent with the documented capability gap", () => {
    const independent = QUALITY_LAB_SCORES.find((r) => r.artifact.mode === "claude_independent" && r.artifact.briefId === "brief-2-kinetic-label")!;
    const throughKebu = QUALITY_LAB_SCORES.find((r) => r.artifact.mode === "claude_through_kebu" && r.artifact.briefId === "brief-2-kinetic-label")!;
    const score = (r: typeof independent, dim: string) => r.scores.find((s) => s.dimension === dim)!.score!;
    expect(score(throughKebu, "creative_quality")).toBeLessThan(score(independent, "creative_quality"));
  });
});
