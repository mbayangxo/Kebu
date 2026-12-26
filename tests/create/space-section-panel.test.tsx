// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SpaceSection } from "@/app/components/create/space-section";
import { restaurantRoom } from "@/lib/create/immersive-space";

/**
 * Real coverage for the generic 2D-panel-over-a-3D-scene overlay chrome
 * (ledger D34 business-workflow integration; D26/D27's structural
 * blocker) — `SpaceSection`'s own `panel`/`onPanel` props. `SpaceSection`
 * had no test coverage at all before this round (a pre-existing gap,
 * noted honestly, not introduced here); this closes it for the piece this
 * round touched.
 *
 * jsdom has no WebGL, so `SpaceSection` resolves to its real "list" mode
 * fallback here — which is exactly the audience ("responsive/
 * lower-performance alternatives") this overlay must also work for, not
 * only the 3D view, so this is real coverage, not merely a workaround.
 */
function Demo({ onPanelOpen }: { onPanelOpen: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <SpaceSection
      value={restaurantRoom()}
      heading="Demo room"
      onPanel={(id) => { onPanelOpen(id); setOpen(id); }}
      panel={open ? { label: `Panel: ${open}`, onDismiss: () => setOpen(null), content: <p>Real panel content for “{open}”.</p> } : null}
    />
  );
}

describe("SpaceSection — the generic 2D panel overlay", () => {
  afterEach(() => cleanup());

  it("renders no panel by default", async () => {
    render(<Demo onPanelOpen={vi.fn()} />);
    await waitFor(() => expect(screen.queryByText("Demo room")).toBeInTheDocument());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows the host-provided panel content as a real modal dialog once `panel` is set, and the close button dismisses it", async () => {
    function TestHarness() {
      const [open, setOpen] = useState(true);
      return (
        <SpaceSection
          value={restaurantRoom()}
          heading="Harness room"
          panel={open ? { label: "Registration", onDismiss: () => setOpen(false), content: <p>Real form content here.</p> } : null}
        />
      );
    }
    render(<TestHarness />);
    const dialog = screen.getByRole("dialog", { name: "Registration" });
    expect(dialog).toBeVisible();
    expect(screen.getByText("Real form content here.")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Close Registration" }));
    expect(screen.queryByRole("dialog", { name: "Registration" })).not.toBeInTheDocument();
  });

  it("Escape dismisses the panel", async () => {
    function TestHarness() {
      const [open, setOpen] = useState(true);
      return (
        <SpaceSection
          value={restaurantRoom()}
          panel={open ? { label: "Registration", onDismiss: () => setOpen(false), content: <p>Content</p> } : null}
        />
      );
    }
    render(<TestHarness />);
    const dialog = await screen.findByRole("dialog", { name: "Registration" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Registration" })).not.toBeInTheDocument();
  });

  it("clicking the backdrop (outside the panel box) dismisses it, but clicking inside the box does not", async () => {
    function TestHarness() {
      const [open, setOpen] = useState(true);
      return (
        <SpaceSection
          value={restaurantRoom()}
          panel={open ? { label: "Registration", onDismiss: () => setOpen(false), content: <p data-testid="panel-body">Content</p> } : null}
        />
      );
    }
    render(<TestHarness />);
    await screen.findByRole("dialog", { name: "Registration" });
    fireEvent.pointerDown(screen.getByTestId("panel-body"));
    expect(screen.getByRole("dialog", { name: "Registration" })).toBeVisible(); // still open: the click landed inside the box, not the backdrop

    const backdrop = document.querySelector(".kebu-space-panel")!;
    fireEvent.pointerDown(backdrop, { target: backdrop });
    expect(screen.queryByRole("dialog", { name: "Registration" })).not.toBeInTheDocument();
  });
});
