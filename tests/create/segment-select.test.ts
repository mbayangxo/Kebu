import { describe, expect, it } from "vitest";
import { buildSegmentSelectSystemPrompt, segmentSelectionSchema } from "@/lib/yande/segment-select";
import { subjectFromAutomaticMask } from "@/lib/create/product-photo";
import { fullMask } from "@/lib/create/cutout-mask";

describe("buildSegmentSelectSystemPrompt", () => {
  it("states whether a candidate point was supplied and whether the subject is a person", () => {
    const withPoint = buildSegmentSelectSystemPrompt({ instruction: "cut out the dress", hasCandidatePoint: true, mainSubjectIsPerson: false });
    expect(withPoint).toContain("WAS already supplied");
    const withoutPoint = buildSegmentSelectSystemPrompt({ instruction: "cut out the dress", hasCandidatePoint: false, mainSubjectIsPerson: true });
    expect(withoutPoint).toContain("was NOT already supplied");
    expect(withoutPoint).toContain("is a person");
  });

  it("instructs the model never to invent a pixel coordinate", () => {
    const prompt = buildSegmentSelectSystemPrompt({ instruction: "just the vase, not the flowers", hasCandidatePoint: false, mainSubjectIsPerson: false });
    expect(prompt.toLowerCase()).toContain("never invent a pixel coordinate");
  });

  it("includes the real instruction verbatim", () => {
    const prompt = buildSegmentSelectSystemPrompt({ instruction: "remove the plain backdrop behind her", hasCandidatePoint: false, mainSubjectIsPerson: true });
    expect(prompt).toContain("remove the plain backdrop behind her");
  });
});

describe("segmentSelectionSchema", () => {
  it("accepts a real mode choice", () => {
    expect(segmentSelectionSchema.safeParse({ mode: "portrait" }).success).toBe(true);
  });
  it("accepts an honest needsPoint answer with no invented mode", () => {
    const parsed = segmentSelectionSchema.safeParse({ needsPoint: true, reason: "Can't locate the vase without a click." });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.mode).toBeUndefined();
  });
  it("rejects an invalid mode rather than silently accepting it", () => {
    expect(segmentSelectionSchema.safeParse({ mode: "invent-a-coordinate" }).success).toBe(false);
  });
});

describe("subjectFromAutomaticMask", () => {
  it("wraps an automatic mask in the same ProductSubject shape a manual one already uses", () => {
    const mask = fullMask(10, 10);
    const subject = subjectFromAutomaticMask("s1", "Automatic subject", mask, 2);
    expect(subject).toEqual({ id: "s1", name: "Automatic subject", mask, feather: 2 });
  });
});
