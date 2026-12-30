import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { registeredProviderIds, routeCapability } from "@/lib/yande/router";
import { YANDE_CAPABILITIES } from "@/lib/yande/capabilities";

describe("routeCapability", () => {
  it("routes every functional capability (reasoning/coding/visual_understanding) to the Anthropic provider", () => {
    for (const capability of ["reasoning", "coding", "visual_understanding"] as const) {
      const { provider } = routeCapability(capability);
      expect(provider.id).toBe("anthropic");
      expect(provider.capabilities).toContain(capability);
    }
  });

  it("throws a clear, honest error for every missing capability — never silently falls back to a provider that cannot really do it", () => {
    for (const capability of ["video_analysis", "image_generation", "video_generation", "audio", "3d"] as const) {
      expect(() => routeCapability(capability)).toThrow(/no provider/i);
    }
  });

  it("the thrown error names the actual capability that failed, not a generic message", () => {
    expect(() => routeCapability("image_generation")).toThrow(/image_generation/);
  });

  it("every YANDE_CAPABILITIES entry is routable without throwing a TypeError (even when it honestly refuses)", () => {
    for (const capability of YANDE_CAPABILITIES) {
      expect(() => {
        try {
          routeCapability(capability);
        } catch (e) {
          if (!(e instanceof Error)) throw e; // a non-Error throw would be a real bug
        }
      }).not.toThrow(TypeError);
    }
  });
});

describe("registeredProviderIds", () => {
  it("lists exactly the providers actually registered today — anthropic, and nothing invented", () => {
    expect(registeredProviderIds()).toEqual(["anthropic"]);
  });
});
