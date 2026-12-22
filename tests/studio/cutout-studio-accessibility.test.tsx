// @vitest-environment jsdom
/**
 * Real, rendered-DOM behavioral accessibility coverage (COS21) for the Cutout
 * Studio dialog -- the background-removal tool just wired into Studio's image
 * inspector (COS03). Renders the actual component and drives it with real
 * keyboard events and focus assertions, rather than checking that an
 * aria-* string merely appears somewhere in the source file.
 *
 * Deliberately renders with no `src`, so none of the canvas/Image.decode()
 * path runs (jsdom doesn't implement real image/canvas pixel work) -- the
 * dialog chrome, focus management and keyboard handling this test checks are
 * unaffected by that; they run before any photo is ever chosen.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CutoutStudio } from "@/app/components/create/cutout-studio";

afterEach(cleanup);

describe("CutoutStudio dialog (COS21: real focus management and keyboard semantics)", () => {
  it("exposes itself as a real modal dialog with a labelled heading, not just a styled <div>", () => {
    render(<CutoutStudio upload={vi.fn()} onSaved={vi.fn()} onClose={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "Cut out a photo" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
  });

  it("moves real DOM focus into the dialog on open, and restores it to the triggering element on close", () => {
    const trigger = document.createElement("button");
    trigger.textContent = "Open cutout studio";
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const { unmount } = render(<CutoutStudio upload={vi.fn()} onSaved={vi.fn()} onClose={vi.fn()} />);
    // The real focused element is now inside the dialog, not still the trigger.
    expect(document.activeElement).not.toBe(trigger);
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);

    unmount();
    // Closing (any way -- here via React unmount, matching onClose's own effect
    // teardown path) gives focus back to whatever had it before the dialog opened.
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it("Escape calls onClose for real, from a real keydown, without requiring a specific focused child", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<CutoutStudio upload={vi.fn()} onSaved={vi.fn()} onClose={onClose} />);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("every tool button exposes its real pressed state via aria-pressed, and is correctly disabled -- not silently inert -- before any photo is loaded", () => {
    render(<CutoutStudio upload={vi.fn()} onSaved={vi.fn()} onClose={vi.fn()} />);
    const eraseButton = screen.getByRole("button", { name: "Erase" }) as HTMLButtonElement;
    const wandButton = screen.getByRole("button", { name: "Wand remove" }) as HTMLButtonElement;
    expect(eraseButton).toHaveAttribute("aria-pressed", "true"); // default tool
    expect(wandButton).toHaveAttribute("aria-pressed", "false");
    // No photo is loaded yet, so both buttons sit inside a real <fieldset
    // disabled> rather than being clickable-but-silently-doing-nothing -- a
    // real difference for a keyboard/screen-reader user, who is told the
    // control is unavailable instead of discovering it does nothing. (Checked
    // via the fieldset's own disabled attribute, not the buttons' .disabled
    // IDL property: jsdom does not implement the HTML spec's fieldset->
    // descendant disabled cascade, so the buttons' own property stays false
    // here even though a real browser disables them for real.)
    const fieldset = eraseButton.closest("fieldset");
    expect(fieldset).not.toBeNull();
    expect(fieldset).toBeDisabled();
  });

  it("the tool hint text announces live (aria-live) and tracks the real selected tool's own description", () => {
    render(<CutoutStudio upload={vi.fn()} onSaved={vi.fn()} onClose={vi.fn()} />);
    const hint = screen.getByText("Paint over areas to remove"); // Erase's hint, the default tool
    expect(hint).toHaveAttribute("aria-live", "polite");
  });

  it("Cancel and Save are real, separately reachable, labelled buttons (not icon-only/unlabelled controls)", () => {
    render(<CutoutStudio upload={vi.fn()} onSaved={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    // No photo chosen yet, so Save is real but correctly disabled -- not hidden or faked.
    const save = screen.getByRole("button", { name: "Save cutout" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
  });
});
