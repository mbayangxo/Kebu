import { describe, expect, it } from "vitest";
import { defaultOuestHouseProps, defaultOuestSpreads, OUEST_UNESCO_KENTE_URL } from "@/lib/create/ouest-defaults";
import { sectionPropsSchemas } from "@/lib/create/website-schema";

describe("OUEST — The House defaults", () => {
  it("produces real, distinct brand content (not generic placeholder copy)", () => {
    const props = defaultOuestHouseProps();
    expect(props.brandName).toBe("OUEST");
    expect(props.kicker).toBe("Indigenous African fashion");
    expect(props.spreads.length).toBeGreaterThanOrEqual(3);
    for (const spread of props.spreads) {
      expect(spread.title.length).toBeGreaterThan(0);
      expect(spread.copy.length).toBeGreaterThan(20);
    }
  });

  it("cites a real, verifiable external source on the craft spread, never a placeholder link", () => {
    const [, craft] = defaultOuestSpreads();
    expect(craft!.sourceHref).toBe(OUEST_UNESCO_KENTE_URL);
    expect(craft!.sourceHref).toMatch(/^https:\/\/ich\.unesco\.org\//);
  });

  it("never renders the five unbuilt portals as clickable navigation — only names them as upcoming", () => {
    const spreads = defaultOuestSpreads();
    const last = spreads[spreads.length - 1]!;
    expect(last.copy).toMatch(/not yet open/i);
    // No spread carries an href pointing at another portal route.
    for (const spread of spreads) {
      expect(spread.productHref).toBeUndefined();
    }
  });

  it("validates against the real section-props schema registered for ouest-house", () => {
    const parsed = sectionPropsSchemas["ouest-house"].parse(defaultOuestHouseProps());
    expect(parsed.brandName).toBe("OUEST");
    expect(parsed.spreads).toHaveLength(4);
  });

  it("round-trips a partial, Builder-style patch (only edited fields change)", () => {
    const base = defaultOuestHouseProps();
    const patched = sectionPropsSchemas["ouest-house"].parse({ ...base, brandName: "OUEST Test" });
    expect(patched.brandName).toBe("OUEST Test");
    expect(patched.spreads[0]!.title).toBe(base.spreads[0]!.title);
  });
});
