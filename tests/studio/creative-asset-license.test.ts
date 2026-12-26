import { describe, expect, it } from "vitest";
import { buildLicenseSnapshot, licenseSnapshotSchema } from "@/lib/studio/creative-asset-license";

describe("buildLicenseSnapshot", () => {
  it("snapshots the license note's real text and a real capture timestamp", () => {
    const now = new Date("2026-12-25T10:00:00.000Z");
    const snapshot = buildLicenseSnapshot("Commercial use allowed, attribution required.", now);
    expect(snapshot.noteAtAcquisition).toBe("Commercial use allowed, attribution required.");
    expect(snapshot.capturedAt).toBe("2026-12-25T10:00:00.000Z");
    expect(licenseSnapshotSchema.safeParse(snapshot).success).toBe(true);
  });

  it("falls back to the same default note the listing itself defaults to, for a blank note", () => {
    const snapshot = buildLicenseSnapshot("   ");
    expect(snapshot.noteAtAcquisition).toBe("Free to use in your Kebu designs.");
  });

  it("truncates an overlong note to the same 300-char bound the listing's own field enforces", () => {
    const long = "x".repeat(500);
    const snapshot = buildLicenseSnapshot(long);
    expect(snapshot.noteAtAcquisition).toHaveLength(300);
  });

  it("two acquisitions of the same listing at different times capture two independent, immutable snapshots", () => {
    const first = buildLicenseSnapshot("Non-commercial only.", new Date("2026-01-01T00:00:00.000Z"));
    // The seller edits their listing's note later...
    const second = buildLicenseSnapshot("Commercial use now allowed.", new Date("2026-06-01T00:00:00.000Z"));
    expect(first.noteAtAcquisition).toBe("Non-commercial only.");
    expect(second.noteAtAcquisition).toBe("Commercial use now allowed.");
    expect(first.capturedAt).not.toBe(second.capturedAt);
  });
});
