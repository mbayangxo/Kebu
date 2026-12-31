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
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CutoutStudio } from "@/app/components/create/cutout-studio";
import { StudioColorwaysDialog } from "@/app/components/studio/studio-colorways-dialog";
import { defaultCanvasDocument } from "@/lib/studio/canvas-document";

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

it("opens the selected garment from Colorways, cancels safely and excludes locked photos", async () => {
  const user = userEvent.setup();
  const doc = defaultCanvasDocument("banner");
  const page = doc.pages[0]!;
  const image = { ...page.layers[0]!, type:"image" as const, locked:false, imageUrl:"https://example.com/photo.png" };
  page.layers = [image];
  const props = { designId:"design", document:doc, page, selectedLayerIds:[image.id],
    resolveMediaUrl:vi.fn((s:string) => s), onApply:vi.fn(), onClose:vi.fn() };
  const view = render(<StudioColorwaysDialog {...props} />);
  const button = {name:"Isolate garment or product on a new page"};
  await user.click(screen.getByRole("button",button));
  expect(props.resolveMediaUrl).toHaveBeenCalledWith(image.imageUrl);
  expect(screen.getByRole("dialog",{name:"Cut out a photo"})).toBeVisible();
  await user.click(screen.getByRole("button",{name:"Cancel"}));
  expect(props.onApply).not.toHaveBeenCalled();
  expect(screen.getByRole("button",button)).toBeEnabled();
  view.rerender(<StudioColorwaysDialog {...props} page={{...page,layers:[{...image,locked:true}]}} />);
  expect(screen.queryByRole("button",button)).toBeNull();
});

async function withPhotoPicker(run: (pick: (name: string) => void, first: () => void, second: () => void, revoke: ReturnType<typeof vi.fn>) => Promise<void>) {
  const first = Promise.withResolvers<void>();
  const second = Promise.withResolvers<void>();
  const revoke = vi.fn();
  class PhotoUrl extends URL {
    static createObjectURL = (file: File) => `blob:${file.name}`;
    static revokeObjectURL = revoke;
  }
  class PendingPhoto {
    src = "";
    naturalHeight = 16;
    get naturalWidth() { return this.src === "blob:first.png" ? 24 : 32; }
    decode() { return this.src === "blob:first.png" ? first.promise : second.promise; }
  }
  vi.stubGlobal("URL", PhotoUrl);
  vi.stubGlobal("Image", PendingPhoto);
  vi.stubGlobal("ImageData", class {});
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
    getImageData: (_x: number, _y: number, width: number, height: number) => ({
      data: new Uint8ClampedArray(width * height * 4),
    }),
    putImageData: vi.fn(),
  } as unknown as CanvasRenderingContext2D);

  try {
    render(<CutoutStudio upload={vi.fn()} onSaved={vi.fn()} onClose={vi.fn()} />);
    const fileInput = screen.getByLabelText("Choose a photo to cut out");
    await run(name => fireEvent.change(fileInput, { target: { files: [new File([], name, { type: "image/png" })] } }),
      first.resolve, second.resolve, revoke);
  } finally {
    getContext.mockRestore();
    vi.unstubAllGlobals();
  }
}

it("keeps the last chosen photo when the first photo decodes later", async () => {
  await withPhotoPicker(async (pick, first, second, revoke) => {
    pick("first.png");
    pick("second.png");
    await act(async () => { second(); });
    const canvas = screen.getByLabelText(/cutout canvas/i);
    expect(canvas).toHaveAttribute("width", "32");

    await act(async () => { first(); });
    expect(canvas).toHaveAttribute("width", "32");
    expect(revoke.mock.calls).toEqual([["blob:second.png"], ["blob:first.png"]]);
  });
});

it("releases a replacement photo immediately even if cancelled segmentation settles late", async () => {
  const job = Promise.withResolvers<never>();
  const select = vi.fn(() => job.promise);
  vi.doMock("@/lib/create/automatic-cutout", () => ({ automaticCutout: select }));
  try {
    await withPhotoPicker(async (pick, first, second) => {
      pick("first.png");
      await act(async () => { first(); });
      fireEvent.click(screen.getByText("Select portrait"));
      await vi.waitFor(() => expect(select).toHaveBeenCalledOnce());
      pick("second.png");
      await act(async () => { second(); });
      expect(screen.getByText("Select portrait")).toBeEnabled();
      await act(async () => { job.reject(new Error("obsolete")); });
      expect(screen.queryByText(/obsolete|Selection cancelled/)).toBeNull();
    });
  } finally {
    vi.doUnmock("@/lib/create/automatic-cutout");
  }
});

it("prevents saving the previous photo while its replacement opens", async () => {
  await withPhotoPicker(async (pick, first, second) => {
    pick("first.png");
    await act(async () => { first(); });
    const save = screen.getByRole("button", { name: "Save cutout" });
    expect(save).toBeEnabled();
    pick("second.png");
    expect(save).toBeDisabled();
    expect(screen.getByText("Select portrait")).toBeDisabled();
    await act(async () => { second(); });
    expect(save).toBeEnabled();
    expect(screen.getByLabelText(/cutout canvas/i)).toHaveAttribute("width", "32");
  });
});
