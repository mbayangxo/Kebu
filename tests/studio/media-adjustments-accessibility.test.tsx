// @vitest-environment jsdom
/**
 * Real, rendered-DOM behavioral accessibility coverage (COS21) for the Studio
 * media adjustments panel -- not the source-string-assertion pattern used
 * elsewhere in this suite (ux-consistency-closure.test.ts etc., which only
 * check that an attribute literally appears in a component's source text).
 * This renders the actual component with @testing-library/react and drives
 * it with real keyboard events, so a label that LOOKS right in source but
 * isn't actually associated with its control -- or a value that reads back
 * wrong after a keypress -- would fail here.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StudioMediaAdjustmentsPanel } from "@/app/components/studio/studio-media-adjustments-panel";
import type { CanvasLayer } from "@/lib/studio/canvas-document";

// No global setupFiles registers @testing-library/react's auto-cleanup for this
// "node"-by-default project, so each render() would otherwise keep appending to
// document.body across tests in this file.
afterEach(cleanup);

const baseLayer = {
  id: "l1",
  type: "image",
  name: "Photo",
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  rotation: 0,
  opacity: 1,
  locked: false,
} as unknown as CanvasLayer;

describe("StudioMediaAdjustmentsPanel (COS21: real rendered keyboard/label behavior)", () => {
  it("associates every slider with its real, readable label -- not just a nearby <span>", () => {
    render(<StudioMediaAdjustmentsPanel layer={baseLayer} onChange={() => {}} />);
    // getByLabelText only succeeds when the <label> and <input> are really
    // associated (wrapping or htmlFor/id) -- a cosmetic-only label would fail this.
    for (const name of ["Brightness", "Contrast", "Saturation", "Grayscale", "Blur"]) {
      const slider = screen.getByLabelText(name) as HTMLInputElement;
      expect(slider.type).toBe("range");
    }
  });

  it("every slider is a real, separately focusable, keyboard-operable control (Tab order)", async () => {
    const user = userEvent.setup();
    render(<StudioMediaAdjustmentsPanel layer={baseLayer} onChange={() => {}} />);
    const resetButton = screen.getByRole("button", { name: "Reset" });
    const sliders = ["Brightness", "Contrast", "Saturation", "Grayscale", "Blur"].map((n) => screen.getByLabelText(n));

    resetButton.focus();
    expect(document.activeElement).toBe(resetButton);
    for (const slider of sliders) {
      await user.tab();
      expect(document.activeElement).toBe(slider);
    }
  });

  it("a keyboard-driven value change on a focused slider produces a real onChange with the component's own unit conversion applied", () => {
    // ArrowRight-steps-a-focused-<input type=range"> is native browser behavior
    // (the browser itself moves the value and fires input/change -- neither
    // React nor this component implement it), and jsdom does not simulate that
    // native widget stepping. What IS this component's own real logic, and what
    // this test actually exercises: once the browser produces that change event
    // with a new DOM value, does the handler convert it correctly (100 -> 1.00,
    // not 100)? fireEvent.change reproduces exactly the event shape a real
    // keypress would have already produced by the time it reaches this handler.
    const onChange = vi.fn();
    render(<StudioMediaAdjustmentsPanel layer={baseLayer} onChange={onChange} />);
    const brightness = screen.getByLabelText("Brightness") as HTMLInputElement;
    expect(brightness.tabIndex).not.toBe(-1);
    expect(brightness.disabled).toBe(false);
    fireEvent.change(brightness, { target: { value: "101" } });
    expect(onChange).toHaveBeenCalledWith({ brightness: 1.01 });
  });

  it("the Reset button is reachable and activatable from the keyboard alone (Enter), and clears every adjustment", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const layerWithEdits = { ...baseLayer, brightness: 1.4, contrast: 0.6, saturation: 2, grayscale: 0.5, blur: 6 } as unknown as CanvasLayer;
    render(<StudioMediaAdjustmentsPanel layer={layerWithEdits} onChange={onChange} />);
    const resetButton = screen.getByRole("button", { name: "Reset" });
    resetButton.focus();
    await user.keyboard("{Enter}");
    expect(onChange).toHaveBeenCalledWith({ brightness: 1, contrast: 1, saturation: 1, grayscale: 0, blur: 0 });
  });

  it("the displayed percentage/px readout stays in sync with the real control value a screen reader's accessible description would read", () => {
    const edited = { ...baseLayer, brightness: 1.25 } as unknown as CanvasLayer;
    render(<StudioMediaAdjustmentsPanel layer={edited} onChange={() => {}} />);
    const brightness = screen.getByLabelText("Brightness") as HTMLInputElement;
    expect(brightness.value).toBe("125");
    // getByText itself throws if no match exists, so finding it is the assertion.
    expect(screen.getByText("125%").tagName).toBe("SPAN");
  });
});
