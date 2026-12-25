import { describe, expect, it } from "vitest";
import { isCapabilityFunctional, providersForCapability, YANDE_CAPABILITIES, YANDE_CAPABILITY_STATUS } from "@/lib/yande/capabilities";

/**
 * Guards the single source-of-truth status table (queue item #13) against silent drift: every
 * declared capability has a real entry, "functional" always names at least one real provider,
 * and "missing" never does (a missing capability with a provider listed would be a
 * contradiction — either it's served or it isn't).
 */
describe("YANDE_CAPABILITY_STATUS", () => {
  it("has exactly one status entry per declared capability — no gaps, no extras", () => {
    expect(Object.keys(YANDE_CAPABILITY_STATUS).sort()).toEqual([...YANDE_CAPABILITIES].sort());
  });

  for (const capability of YANDE_CAPABILITIES) {
    it(`"${capability}" is internally consistent (functional <=> has a provider)`, () => {
      const entry = YANDE_CAPABILITY_STATUS[capability];
      if (entry.status === "functional") {
        expect(entry.providers.length).toBeGreaterThan(0);
      } else {
        expect(entry.providers).toEqual([]);
      }
      expect(entry.note.length).toBeGreaterThan(0);
    });
  }

  it("matches the real, confirmed-by-audit state: only reasoning/coding/visual_understanding are functional today", () => {
    const functional = YANDE_CAPABILITIES.filter((c) => isCapabilityFunctional(c));
    expect(functional.sort()).toEqual(["coding", "reasoning", "visual_understanding"].sort());
  });

  it("image_generation, video_generation, audio, 3d and video_analysis are honestly reported missing, not simulated", () => {
    for (const capability of ["image_generation", "video_generation", "audio", "3d", "video_analysis"] as const) {
      expect(YANDE_CAPABILITY_STATUS[capability].status).toBe("missing");
      expect(providersForCapability(capability)).toEqual([]);
    }
  });
});
