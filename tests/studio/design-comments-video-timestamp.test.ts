import { describe, expect, it } from "vitest";
import { createCommentSchema } from "@/lib/studio/design-comments";

/**
 * Creative Review Room's "video timestamp feedback" (roadmap §12) reuses this existing
 * schema — see lib/studio/design-comments.ts's own doc comment. Real DB-level and RLS
 * coverage for the new column lives in
 * tests/studio/design-comments-collaboration.local.test.ts (the already-established harness
 * for this table); this file is the pure schema-validation layer.
 */
describe("createCommentSchema — timestampSeconds (video feedback)", () => {
  it("accepts a comment with only a timestamp (no image anchor)", () => {
    expect(createCommentSchema.safeParse({ body: "Color shifts here", timestampSeconds: 12.5 }).success).toBe(true);
  });

  it("accepts a comment with both an image anchor and a timestamp (a moving element at a frame)", () => {
    expect(
      createCommentSchema.safeParse({ body: "This logo drifts", anchorX: 0.4, anchorY: 0.6, timestampSeconds: 3 }).success,
    ).toBe(true);
  });

  it("accepts a comment with neither (a general note) — unchanged from before this field existed", () => {
    expect(createCommentSchema.safeParse({ body: "General feedback" }).success).toBe(true);
  });

  it("rejects a negative timestamp", () => {
    expect(createCommentSchema.safeParse({ body: "Bad", timestampSeconds: -1 }).success).toBe(false);
  });

  it("accepts an explicit null (clearing the field), same as the existing anchor fields", () => {
    expect(createCommentSchema.safeParse({ body: "Cleared", timestampSeconds: null }).success).toBe(true);
  });
});
