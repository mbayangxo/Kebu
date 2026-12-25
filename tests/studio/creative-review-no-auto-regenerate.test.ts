import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Structural guard for Creative Review Room's own hard requirement (roadmap §12):
 * "rejection is never auto-interpreted as regenerate." This is not just a comment in
 * lib/studio/creative-review.ts — this test fails the build if that file (or the review-item
 * API routes that call it) ever imports anything that could call an AI generation/regeneration
 * path, directly or by re-export. A decision (approve/reject) must only ever be able to write
 * decision/decision_note/decided_by/decided_at/is_favorite/archived_at/locked_layer_ids.
 */

const ROOT = join(__dirname, "..", "..");

// Anything that could call out to generate/regenerate a creative concept. Deliberately broad
// (matches by substring, case-insensitive) so a new generation module added later still trips
// this guard rather than silently slipping through.
const FORBIDDEN_IMPORT_SUBSTRINGS = [
  "yande",
  "ad-concepts-generate",
  "generation/engine",
  "generation/provider",
  "generation/api",
  "anthropic",
];

const GUARDED_FILES = [
  "lib/studio/creative-review.ts",
  "app/api/create/designs/[id]/review-items/route.ts",
  "app/api/create/designs/[id]/review-items/[itemId]/route.ts",
];

function importSpecifiers(source: string): string[] {
  const specifiers: string[] = [];
  const re = /(?:from|import)\s*["']([^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) specifiers.push(m[1]);
  return specifiers;
}

describe("Creative Review Room decisions never trigger regeneration (structural guard)", () => {
  for (const relPath of GUARDED_FILES) {
    it(`${relPath} imports nothing that could call AI generation/regeneration`, () => {
      const source = readFileSync(join(ROOT, relPath), "utf8");
      const specifiers = importSpecifiers(source);
      const offenders = specifiers.filter((spec) =>
        FORBIDDEN_IMPORT_SUBSTRINGS.some((bad) => spec.toLowerCase().includes(bad)),
      );
      expect(offenders, `${relPath} imports a generation-capable module: ${offenders.join(", ")}`).toEqual([]);
    });
  }

  it("decideReviewItem's own source only ever writes decision/decision_note/decided_by/decided_at", async () => {
    const source = readFileSync(join(ROOT, "lib/studio/creative-review.ts"), "utf8");
    const fnStart = source.indexOf("export async function decideReviewItem");
    expect(fnStart).toBeGreaterThan(-1);
    const fnEnd = source.indexOf("\nexport async function setReviewItemFavorite", fnStart);
    expect(fnEnd).toBeGreaterThan(fnStart);
    const fnSource = source.slice(fnStart, fnEnd);

    // The only .update({...}) call in this function must be exactly these four fields —
    // never, say, canvas/design content, and never anything naming "generate"/"regenerate".
    expect(fnSource).not.toMatch(/generate|regenerate/i);
    const updateMatch = fnSource.match(/\.update\(\{([\s\S]*?)\}\)/);
    expect(updateMatch).not.toBeNull();
    const fields = [...(updateMatch?.[1].matchAll(/^\s*(\w+):/gm) ?? [])].map((m) => m[1]);
    expect(new Set(fields)).toEqual(new Set(["decision", "decision_note", "decided_by", "decided_at"]));
  });
});
