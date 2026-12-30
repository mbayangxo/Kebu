// @vitest-environment jsdom
/**
 * Real, rendered-DOM coverage for KcdBrandBrainControls' "Ask Yandé" flow — mirrors
 * tests/create/creative-preset-controls.test.tsx's own shape, adapted to this component's
 * real load-then-select lifecycle (profiles + the project's binding are both fetched once the
 * <details> is opened) and real revision-freshness re-check on apply.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { emptyDocument, node } from "../creative-core/helpers";
import { newBrandBrain } from "@/lib/create/brand-brain";
import type { NodeId, Op } from "@/lib/creative-core";
import { KcdBrandBrainControls } from "@/app/components/create/kcd/brand-brain-controls";

afterEach(cleanup);

const document = emptyDocument();
const selectedId = "33333333-3333-4333-8333-333333333333" as NodeId;
document.nodes[selectedId] = node({ id: selectedId, type: "text", pageId: document.pages[0].id, parentId: null, orderKey: "a0", props: { text: "Hello" } });
const savedRecord = { id: "22222222-2222-4222-8222-222222222222", revision: 1, profile: newBrandBrain() };

function stubFetch(extra: (url: string, init?: RequestInit) => Promise<Response> | null) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    // The real apply() always re-fetches the target profile by id for a real freshness check
    // before committing — the exact path this capability's own "Ask" button reuses unchanged.
    if (url === `/api/studio/brand-brain?id=${savedRecord.id}`) return new Response(JSON.stringify({ profiles: [savedRecord] }), { status: 200 });
    if (url === "/api/studio/brand-brain") return new Response(JSON.stringify({ profiles: [savedRecord] }), { status: 200 });
    if (url === `/api/projects/${document.id}/brand-brain`) {
      return new Response(JSON.stringify({ binding: { projectId: document.id, profileId: savedRecord.id, revision: 1 }, record: savedRecord, unavailable: false }), { status: 200 });
    }
    const handled = extra(url, init);
    if (handled) return handled;
    throw new Error("unexpected fetch: " + url);
  });
}

async function openPanel() {
  const submit = vi.fn((_label: string, ops: Op[]) => Promise.resolve(ops));
  const user = userEvent.setup();
  render(<KcdBrandBrainControls document={document} selectedId={selectedId} disabled={false} submit={submit} />);
  await user.click(screen.getByText("Brand Brain · saved direction"));
  await screen.findByLabelText("Ask Yandé which Brand Brain profile to apply");
  return { user, submit };
}

describe("KcdBrandBrainControls — Ask Yandé", () => {
  it("applies the real chosen profile through the exact same apply()/brandBrainApplication path a manual selection already uses", async () => {
    const fetchMock = stubFetch((url, init) => {
      if (url === "/api/create/brand-brain-apply-suggestion") {
        const body = JSON.parse(init!.body as string);
        expect(body.profiles).toEqual([{ id: savedRecord.id, name: savedRecord.profile.brand.name }]);
        expect(body.instruction).toBe("apply the main brand profile");
        return Promise.resolve(new Response(JSON.stringify({ chosenId: savedRecord.id }), { status: 200 }));
      }
      return null;
    });
    vi.stubGlobal("fetch", fetchMock);
    const { user, submit } = await openPanel();
    await user.type(screen.getByLabelText("Ask Yandé which Brand Brain profile to apply"), "apply the main brand profile");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(submit).toHaveBeenCalled());
    await screen.findByText(/Applied to \d+ element/);
    vi.unstubAllGlobals();
  });

  it("shows the honest 'wasn't sure' message, and never calls submit, when Yandé returns no chosen id", async () => {
    const fetchMock = stubFetch((url) => (url === "/api/create/brand-brain-apply-suggestion" ? Promise.resolve(new Response(JSON.stringify({ chosenId: null }), { status: 200 })) : null));
    vi.stubGlobal("fetch", fetchMock);
    const { user, submit } = await openPanel();
    await user.type(screen.getByLabelText("Ask Yandé which Brand Brain profile to apply"), "do something vague");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Yande wasn't sure which profile you meant — try being more specific.");
    expect(submit).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("surfaces the server's specific error (a hallucinated profile id) rather than a generic message", async () => {
    const fetchMock = stubFetch((url) => (url === "/api/create/brand-brain-apply-suggestion" ? Promise.resolve(new Response(JSON.stringify({ error: "Yandé tried to apply a profile that isn't among your real saved Brand Brain profiles." }), { status: 422 })) : null));
    vi.stubGlobal("fetch", fetchMock);
    const { user, submit } = await openPanel();
    await user.type(screen.getByLabelText("Ask Yandé which Brand Brain profile to apply"), "apply something that doesn't exist");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Yandé tried to apply a profile that isn't among your real saved Brand Brain profiles.");
    expect(submit).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
