import { describe, expect, it } from "vitest";
import { defaultNativeMotion, nativeMotionSchema } from "@/lib/creative-core";
import { splitTitle } from "@/lib/create/scene-tracks";

describe("kinetic typography schema (item 8)", () => {
  it("motion saved before this field existed still validates — 'none' is the implicit default", () => {
    expect(nativeMotionSchema.safeParse(defaultNativeMotion).success).toBe(true);
    expect(defaultNativeMotion.kinetic).toBeUndefined();
  });

  it("accepts words/letters with a bounded stagger", () => {
    expect(nativeMotionSchema.safeParse({ ...defaultNativeMotion, kinetic: "words", stagger: 50 }).success).toBe(true);
    expect(nativeMotionSchema.safeParse({ ...defaultNativeMotion, kinetic: "letters", stagger: 0 }).success).toBe(true);
  });

  it("rejects an unknown kinetic mode or an out-of-range stagger", () => {
    expect(nativeMotionSchema.safeParse({ ...defaultNativeMotion, kinetic: "sentences" }).success).toBe(false);
    expect(nativeMotionSchema.safeParse({ ...defaultNativeMotion, kinetic: "letters", stagger: 201 }).success).toBe(false);
    expect(nativeMotionSchema.safeParse({ ...defaultNativeMotion, kinetic: "letters", stagger: -1 }).success).toBe(false);
  });

  it("reuses the exact same word/letter segmentation scene-tracks.ts already uses (no duplicate splitter)", () => {
    expect(splitTitle("Hello world", "words")).toEqual(["Hello", " ", "world"]);
    expect(splitTitle("Hi!", "letters")).toEqual(["H", "i", "!"]);
  });
});
