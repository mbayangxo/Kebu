// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SpaceInteractionEditor } from "@/app/components/create/space-interaction-editor";
import { screeningRoom, type ImmersiveSpace } from "@/lib/create/immersive-space";

/** A real, re-rendering host — the same shape Studio's own panel is: it owns the space and re-renders the editor on every commit, so a controlled input behaves exactly as it does live. */
function Host({ onCommit, initial }: { onCommit: (s: ImmersiveSpace) => void; initial: ImmersiveSpace }) {
  const [space, setSpace] = useState(initial);
  return <SpaceInteractionEditor space={space} field="field" commit={(next) => { setSpace(next); onCommit(next); }} />;
}

/**
 * Manual accessibility proof for ledger D34's portal primitive: an author
 * must be able to create a real `enter-portal` rule through the SAME
 * no-code rule editor every other space interaction already uses — not a
 * capability that exists only in code. "Enter another space (portal)" is a
 * real option in the action dropdown, and typing a target id/chapter
 * really commits onto the space document, the same way every other field
 * here does.
 */
describe("SpaceInteractionEditor — manual portal authoring", () => {
  afterEach(() => cleanup());

  it("an author can add a rule, pick the portal action, and type a real target — it commits onto the space", async () => {
    const user = userEvent.setup();
    let latest: ImmersiveSpace | null = null;
    render(<Host initial={screeningRoom()} onCommit={(s) => { latest = s; }} />);

    await user.click(screen.getByRole("button", { name: "Add rule" }));
    const ruleId = latest!.interactions![0]!.id;

    const actionSelect = screen.getByRole("combobox", { name: `${ruleId} action 1 type` });
    await user.selectOptions(actionSelect, "enter-portal");
    expect(latest!.interactions![0]!.actions[0]).toEqual({ type: "enter-portal", spaceId: "other-space" });

    // A real author retypes the whole field in one go (select-all + type),
    // not literally an empty-then-refilled value — this field's onChange
    // (like every other required-text action field here, e.g. set-state's
    // key) deliberately never commits an empty string mid-edit, so a
    // char-by-char clear+type doesn't represent how it's actually used.
    const spaceIdInput = screen.getByRole("textbox", { name: `${ruleId} action 1 portal space` });
    fireEvent.change(spaceIdInput, { target: { value: "artist-world" } });
    expect(latest!.interactions![0]!.actions[0]).toMatchObject({ type: "enter-portal", spaceId: "artist-world" });

    const chapterInput = screen.getByRole("textbox", { name: `${ruleId} action 1 portal chapter` });
    await user.type(chapterInput, "welcome");
    expect(latest!.interactions![0]!.actions[0]).toEqual({ type: "enter-portal", spaceId: "artist-world", stopId: "welcome" });
  });

  it("“Enter another space (portal)” is a real, selectable option alongside every other action", async () => {
    const user = userEvent.setup();
    let latest: ImmersiveSpace | null = null;
    render(<Host initial={screeningRoom()} onCommit={(s) => { latest = s; }} />);
    await user.click(screen.getByRole("button", { name: "Add rule" }));
    const ruleId = latest!.interactions![0]!.id;
    const options = screen.getByRole("combobox", { name: `${ruleId} action 1 type` }).querySelectorAll("option");
    const labels = [...options].map((o) => o.textContent);
    expect(labels).toContain("Enter another space (portal)");
  });
});

/**
 * Manual accessibility proof for ledger D34's 2D-panel-on-a-3D-screen
 * primitive (D26/D27's structural blocker): an author must be able to
 * wire a click to open a real form or document through the SAME editor,
 * not a capability that exists only in code.
 */
describe("SpaceInteractionEditor — manual panel (form/document) authoring", () => {
  afterEach(() => cleanup());

  it("an author can add a rule, pick 'Open a form or document', and type a real panel id — it commits onto the space", async () => {
    const user = userEvent.setup();
    let latest: ImmersiveSpace | null = null;
    render(<Host initial={screeningRoom()} onCommit={(s) => { latest = s; }} />);

    await user.click(screen.getByRole("button", { name: "Add rule" }));
    const ruleId = latest!.interactions![0]!.id;

    const actionSelect = screen.getByRole("combobox", { name: `${ruleId} action 1 type` });
    await user.selectOptions(actionSelect, "open-panel");
    expect(latest!.interactions![0]!.actions[0]).toEqual({ type: "open-panel", panelId: "registration" });

    const panelInput = screen.getByRole("textbox", { name: `${ruleId} action 1 panel` });
    fireEvent.change(panelInput, { target: { value: "boarding-pass" } });
    expect(latest!.interactions![0]!.actions[0]).toEqual({ type: "open-panel", panelId: "boarding-pass" });
  });

  it("“Open a form or document” is a real, selectable option alongside every other action", async () => {
    const user = userEvent.setup();
    let latest: ImmersiveSpace | null = null;
    render(<Host initial={screeningRoom()} onCommit={(s) => { latest = s; }} />);
    await user.click(screen.getByRole("button", { name: "Add rule" }));
    const ruleId = latest!.interactions![0]!.id;
    const options = screen.getByRole("combobox", { name: `${ruleId} action 1 type` }).querySelectorAll("option");
    const labels = [...options].map((o) => o.textContent);
    expect(labels).toContain("Open a form or document");
  });
});
