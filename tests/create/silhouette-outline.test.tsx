// @vitest-environment jsdom
/**
 * Real, rendered-DOM coverage for the silhouette-following outline filter: proves
 * the SVG <filter> actually gets built with the right morphology operator for each
 * placement (dilate=outside, erode=inside), the right number of stroke rings, a
 * real feDropShadow-equivalent chain when shadow is enabled, and that the element
 * being decorated actually gets `filter: url(#...)` applied — not just that the
 * component "renders without crashing."
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useSilhouetteOutlineFilter, outlineFilterStyle } from "@/app/components/create/silhouette-outline";
import { outlineStyleSchema } from "@/lib/create/outline-style";

afterEach(cleanup);

function Harness({ style }: { style: ReturnType<typeof outlineStyleSchema.parse> }) {
  const { filterId, defs } = useSilhouetteOutlineFilter(style);
  return (
    <div>
      {defs}
      <img alt="cutout" src="data:," style={outlineFilterStyle(filterId)} data-testid="decorated" />
    </div>
  );
}

describe("useSilhouetteOutlineFilter", () => {
  it("applies no filter when the outline is disabled", () => {
    const { getByTestId, container } = render(<Harness style={outlineStyleSchema.parse({ enabled: false })} />);
    expect(getByTestId("decorated").getAttribute("style") ?? "").not.toContain("filter");
    expect(container.querySelector("filter")).toBeNull();
  });

  it("builds a dilate-based ring for the outside placement and applies the filter to the element", () => {
    const { getByTestId, container } = render(<Harness style={outlineStyleSchema.parse({ enabled: true, placement: "outside", width: 5, color: "#ff0000" })} />);
    const filterEl = container.querySelector("filter");
    expect(filterEl).not.toBeNull();
    const dilate = filterEl!.querySelector('feMorphology[operator="dilate"]');
    expect(dilate).not.toBeNull();
    expect(dilate!.getAttribute("radius")).toBe("5");
    expect(filterEl!.querySelector('feMorphology[operator="erode"]')).toBeNull();
    const flood = filterEl!.querySelector("feFlood");
    expect(flood!.getAttribute("flood-color")).toBe("#ff0000");
    const style = getByTestId("decorated").style.filter;
    expect(style).toMatch(/^url\("?#kebu-outline-/);
  });

  it("builds an erode-based ring for the inside placement", () => {
    const { container } = render(<Harness style={outlineStyleSchema.parse({ enabled: true, placement: "inside", width: 3 })} />);
    const filterEl = container.querySelector("filter")!;
    expect(filterEl.querySelector('feMorphology[operator="erode"]')).not.toBeNull();
    expect(filterEl.querySelector('feMorphology[operator="dilate"]')).toBeNull();
  });

  it("emits one ring per stroke, at increasing radii", () => {
    const { container } = render(<Harness style={outlineStyleSchema.parse({ enabled: true, placement: "outside", width: 2, strokeCount: 3, strokeOffset: 4 })} />);
    const filterEl = container.querySelector("filter")!;
    const dilates = Array.from(filterEl.querySelectorAll('feMorphology[operator="dilate"]'));
    expect(dilates.map((n) => n.getAttribute("radius"))).toEqual(["2", "6", "10"]);
  });

  it("applies a Gaussian blur to the alpha before morphology when smoothing is set", () => {
    const { container } = render(<Harness style={outlineStyleSchema.parse({ enabled: true, width: 4, smoothing: 3 })} />);
    const filterEl = container.querySelector("filter")!;
    const blur = filterEl.querySelector('feGaussianBlur[result="smoothedAlpha"]');
    expect(blur).not.toBeNull();
    expect(blur!.getAttribute("stdDeviation")).toBe("3");
    // the dilate's `in` should trace back to the smoothed alpha (via the hardening step
    // that always sits between alpha source and morphology — see "hardens..." test below),
    // not bypass smoothing and read the raw source directly.
    const harden = filterEl.querySelector('feComponentTransfer[result="hardAlpha"]')!;
    expect(harden.getAttribute("in")).toBe("smoothedAlpha");
    expect(filterEl.querySelector('feMorphology[operator="dilate"]')!.getAttribute("in")).toBe("hardAlpha");
  });

  it("hardens alpha into a near-binary step before building the ring, so a soft/feathered source edge still produces a crisp, evenly-thick band", () => {
    const { container } = render(<Harness style={outlineStyleSchema.parse({ enabled: true, width: 10 })} />);
    const filterEl = container.querySelector("filter")!;
    const harden = filterEl.querySelector('feComponentTransfer[result="hardAlpha"]')!;
    expect(harden).not.toBeNull();
    expect(harden.getAttribute("in")).toBe("SourceAlpha");
    const func = harden.querySelector("feFuncA")!;
    expect(func.getAttribute("type")).toBe("linear");
    // A steep slope collapses a graded alpha ramp into a near-step function.
    expect(Number(func.getAttribute("slope"))).toBeGreaterThan(10);
    // Both the dilate and the ring-difference composite must read the hardened alpha,
    // not the original soft SourceAlpha, on every operand.
    expect(filterEl.querySelector('feMorphology[operator="dilate"]')!.getAttribute("in")).toBe("hardAlpha");
    const diff = filterEl.querySelector('feComposite[k3="-1"]')!;
    expect([diff.getAttribute("in"), diff.getAttribute("in2")]).toContain("hardAlpha");
    expect([diff.getAttribute("in"), diff.getAttribute("in2")]).not.toContain("SourceAlpha");
  });

  it("adds a shadow layer when shadow is enabled, merged under everything else", () => {
    const { container } = render(<Harness style={outlineStyleSchema.parse({ enabled: true, width: 0, shadow: { enabled: true, color: "#111111", blur: 10, offsetY: 6 } })} />);
    const filterEl = container.querySelector("filter")!;
    expect(filterEl.querySelector('feOffset[dy="6"]')).not.toBeNull();
    const mergeNodes = Array.from(filterEl.querySelectorAll("feMergeNode")).map((n) => n.getAttribute("in"));
    expect(mergeNodes[0]).toBe("shadowFinal");
    expect(mergeNodes[mergeNodes.length - 1]).toBe("SourceGraphic");
  });

  it("places inside-stroke rings after SourceGraphic in the merge order (drawn over the subject)", () => {
    const { container } = render(<Harness style={outlineStyleSchema.parse({ enabled: true, placement: "inside", width: 4 })} />);
    const filterEl = container.querySelector("filter")!;
    const mergeNodes = Array.from(filterEl.querySelectorAll("feMergeNode")).map((n) => n.getAttribute("in"));
    const sourceIndex = mergeNodes.indexOf("SourceGraphic");
    expect(sourceIndex).toBeLessThan(mergeNodes.length - 1);
  });

  it("places outside-stroke rings before SourceGraphic in the merge order (peeking out from behind)", () => {
    const { container } = render(<Harness style={outlineStyleSchema.parse({ enabled: true, placement: "outside", width: 4 })} />);
    const filterEl = container.querySelector("filter")!;
    const mergeNodes = Array.from(filterEl.querySelectorAll("feMergeNode")).map((n) => n.getAttribute("in"));
    expect(mergeNodes[mergeNodes.length - 1]).toBe("SourceGraphic");
  });
});
