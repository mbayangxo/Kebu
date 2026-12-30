// @vitest-environment jsdom
/**
 * Real, rendered-DOM coverage for KcdCreativePresetControls' "Ask Yandé" flow — mirrors
 * tests/create/interaction-action-controls.test.tsx's own shape, adapted to this capability's
 * selection shape (a chosen preset id resolved against the component's own already-fetched list,
 * never a merged value applied directly).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PAGE_A, node, uuidFor } from "../creative-core/helpers";
import type { NodeId, Op } from "@/lib/creative-core";
import { KcdCreativePresetControls } from "@/app/components/create/kcd/creative-preset-controls";

afterEach(cleanup);

const savedPreset = { id: "preset-1", name: "Drift and lift", source_type: "image", payload: { version: 1 as const, name: "Drift and lift", sourceType: "image", motion: { version: 1, preset: "float", trigger: "load", duration: 2000, delay: 0, distance: 20, easing: "ease-in-out", enabled: true } } };

function renderControls() {
  const selected = node({ id: uuidFor(1, 0xdd) as NodeId, type: "image", pageId: PAGE_A, parentId: null, orderKey: "a0" });
  const submit = vi.fn((_label: string, ops: () => Op[]) => ops());
  render(<KcdCreativePresetControls node={selected} submit={submit} />);
  return { submit };
}

describe("KcdCreativePresetControls — Ask Yandé", () => {
  it("applies the real chosen preset through the exact same applyCreativePresetOps/submit path a manual selection already uses", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/create/presets") return new Response(JSON.stringify({ presets: [savedPreset] }), { status: 200 });
      if (url === "/api/create/preset-apply-suggestion") {
        const body = JSON.parse(init!.body as string);
        expect(body.presets).toEqual([{ id: "preset-1", name: "Drift and lift", sourceType: "image" }]);
        expect(body.instruction).toBe("apply drift and lift");
        return new Response(JSON.stringify({ chosenId: "preset-1" }), { status: 200 });
      }
      throw new Error("unexpected fetch: " + url);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    const { submit } = renderControls();
    await screen.findByText("No saved presets yet.", { exact: false }).catch(() => {}); // settle initial load either way
    await user.type(await screen.findByLabelText("Ask Yandé which saved preset to apply"), "apply drift and lift");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(submit).toHaveBeenCalled());
    expect(submit.mock.calls[0][0]).toBe('Apply preset "Drift and lift"');
    await screen.findByText('Applied "Drift and lift" to this element.');
    vi.unstubAllGlobals();
  });

  it("shows the honest 'wasn't sure' message, and never calls submit, when Yandé returns no chosen id", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/create/presets") return new Response(JSON.stringify({ presets: [savedPreset] }), { status: 200 });
      return new Response(JSON.stringify({ chosenId: null }), { status: 200 });
    }));
    const user = userEvent.setup();
    const { submit } = renderControls();
    await user.type(await screen.findByLabelText("Ask Yandé which saved preset to apply"), "do something vague");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Yande wasn't sure which preset you meant — try being more specific.");
    expect(submit).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("surfaces the server's specific error (a hallucinated preset id) rather than a generic message", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/create/presets") return new Response(JSON.stringify({ presets: [savedPreset] }), { status: 200 });
      return new Response(JSON.stringify({ error: "Yandé tried to apply a preset that isn't among your real saved presets." }), { status: 422 });
    }));
    const user = userEvent.setup();
    const { submit } = renderControls();
    await user.type(await screen.findByLabelText("Ask Yandé which saved preset to apply"), "apply something that doesn't exist");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Yandé tried to apply a preset that isn't among your real saved presets.");
    expect(submit).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("the Ask Yandé entry point does not render while there are no real saved presets yet", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ presets: [] }), { status: 200 })));
    renderControls();
    await screen.findByText(/No saved presets yet/);
    expect(screen.queryByLabelText("Ask Yandé which saved preset to apply")).toBeNull();
    vi.unstubAllGlobals();
  });
});
